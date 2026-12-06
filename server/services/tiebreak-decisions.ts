import { and, eq, inArray, isNotNull } from 'drizzle-orm'
import type { Database } from '../database'
import { groups, teams, tournaments } from '../database/schema'
import { bumpTournamentRevision } from './calendar'
import {
  readStandingsSnapshot,
  type StandingsSnapshotGroup,
} from './tournament-standings'

export type ChooseTieWinnerResult =
  | { status: 'chosen'; tiebreakOverride: number; revision: number }
  | { status: 'tournament_not_found' }
  | { status: 'group_not_found' }
  | { status: 'team_not_found' }
  | { status: 'team_not_in_group' }
  | { status: 'group_not_complete' }
  | { status: 'no_unresolved_tie' }
  | { status: 'manual_tiebreak_not_configured' }

export type ClearTiebreakDecisionsResult =
  | { status: 'cleared'; count: number; revision: number }
  | { status: 'tournament_not_found' }
  | { status: 'group_not_found' }

type DatabaseReader = Pick<Database, 'select'>

function readTournamentRevision(
  db: DatabaseReader,
  tournamentId: number,
): number | null {
  const row = db
    .select({ revision: tournaments.revision })
    .from(tournaments)
    .where(eq(tournaments.id, tournamentId))
    .get()

  return row === undefined ? null : row.revision
}

function groupBelongsToTournament(
  db: DatabaseReader,
  tournamentId: number,
  groupId: number,
): boolean {
  return (
    db
      .select({ id: groups.id })
      .from(groups)
      .where(
        and(eq(groups.id, groupId), eq(groups.tournamentId, tournamentId)),
      )
      .get() !== undefined
  )
}

interface GroupTeamRow {
  id: number
  groupId: number | null
}

function readTournamentTeam(
  db: DatabaseReader,
  tournamentId: number,
  teamId: number,
): GroupTeamRow | null {
  const row = db
    .select({ id: teams.id, groupId: teams.groupId })
    .from(teams)
    .where(and(eq(teams.id, teamId), eq(teams.tournamentId, tournamentId)))
    .get()

  return row ?? null
}

function findSnapshotGroup(
  groupsInSnapshot: readonly StandingsSnapshotGroup[],
  groupId: number,
): StandingsSnapshotGroup | null {
  return groupsInSnapshot.find((group) => group.id === groupId) ?? null
}

function nextOverrideForTie(
  snapshotGroup: StandingsSnapshotGroup,
  tieTeamIds: ReadonlySet<number>,
): number {
  let highestOverride: number | null = null

  for (const team of snapshotGroup.teams) {
    if (tieTeamIds.has(team.id)) {
      continue
    }

    if (
      team.tiebreakOverride !== null &&
      (highestOverride === null || team.tiebreakOverride > highestOverride)
    ) {
      highestOverride = team.tiebreakOverride
    }
  }

  return (highestOverride ?? 0) + 1
}

function isManualTiebreakConfigured(
  tiebreakers: readonly string[],
): boolean {
  if (!tiebreakers.includes('manual')) {
    return false
  }

  return tiebreakers[tiebreakers.length - 1] === 'manual'
}

export function chooseTieWinner(
  db: Database,
  tournamentId: number,
  groupId: number,
  teamId: number,
): ChooseTieWinnerResult {
  return db.transaction((tx): ChooseTieWinnerResult => {
    if (readTournamentRevision(tx, tournamentId) === null) {
      return { status: 'tournament_not_found' }
    }

    if (!groupBelongsToTournament(tx, tournamentId, groupId)) {
      return { status: 'group_not_found' }
    }

    const team = readTournamentTeam(tx, tournamentId, teamId)

    if (team === null) {
      return { status: 'team_not_found' }
    }

    if (team.groupId !== groupId) {
      return { status: 'team_not_in_group' }
    }

    const snapshot = readStandingsSnapshot(tx, tournamentId, {
      provisional: false,
    })

    if (snapshot === null) {
      throw new Error(
        `Tournament ${tournamentId} disappeared while reading standings`,
      )
    }

    const snapshotGroup = findSnapshotGroup(snapshot.groups, groupId)

    if (snapshotGroup === null) {
      throw new Error(`Group ${groupId} disappeared while reading standings`)
    }

    if (!snapshotGroup.complete) {
      return { status: 'group_not_complete' }
    }

    const tie = snapshotGroup.unresolvedTies.find((candidate) =>
      candidate.teamIds.includes(teamId),
    )

    if (tie === undefined) {
      return { status: 'no_unresolved_tie' }
    }

    if (!isManualTiebreakConfigured(snapshot.config.tiebreakers)) {
      return { status: 'manual_tiebreak_not_configured' }
    }

    const tieTeamIds = new Set(tie.teamIds)
    const nextOverride = nextOverrideForTie(snapshotGroup, tieTeamIds)

    tx.update(teams)
      .set({ tiebreakOverride: null })
      .where(
        and(
          eq(teams.tournamentId, tournamentId),
          inArray(teams.id, tie.teamIds),
          isNotNull(teams.tiebreakOverride),
        ),
      )
      .run()

    tx.update(teams)
      .set({ tiebreakOverride: nextOverride })
      .where(
        and(eq(teams.id, teamId), eq(teams.tournamentId, tournamentId)),
      )
      .run()

    bumpTournamentRevision(tx, tournamentId)

    const revision = readTournamentRevision(tx, tournamentId)

    if (revision === null) {
      throw new Error(
        `Tournament ${tournamentId} disappeared after bumping its revision`,
      )
    }

    return {
      status: 'chosen',
      tiebreakOverride: nextOverride,
      revision,
    }
  })
}

export function clearTiebreakDecisions(
  db: Database,
  tournamentId: number,
  groupId: number,
): ClearTiebreakDecisionsResult {
  return db.transaction((tx): ClearTiebreakDecisionsResult => {
    const revision = readTournamentRevision(tx, tournamentId)

    if (revision === null) {
      return { status: 'tournament_not_found' }
    }

    if (!groupBelongsToTournament(tx, tournamentId, groupId)) {
      return { status: 'group_not_found' }
    }

    const overriddenTeams = tx
      .select({ id: teams.id })
      .from(teams)
      .where(
        and(
          eq(teams.tournamentId, tournamentId),
          eq(teams.groupId, groupId),
          isNotNull(teams.tiebreakOverride),
        ),
      )
      .all()

    if (overriddenTeams.length === 0) {
      return { status: 'cleared', count: 0, revision }
    }

    tx.update(teams)
      .set({ tiebreakOverride: null })
      .where(
        and(
          eq(teams.tournamentId, tournamentId),
          eq(teams.groupId, groupId),
          isNotNull(teams.tiebreakOverride),
        ),
      )
      .run()

    bumpTournamentRevision(tx, tournamentId)

    const newRevision = readTournamentRevision(tx, tournamentId)

    if (newRevision === null) {
      throw new Error(
        `Tournament ${tournamentId} disappeared after bumping its revision`,
      )
    }

    return {
      status: 'cleared',
      count: overriddenTeams.length,
      revision: newRevision,
    }
  })
}
