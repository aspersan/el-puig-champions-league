import { and, asc, eq, gte, isNotNull, sql } from 'drizzle-orm'
import type { Database } from '../database'
import { matches, teams, tournaments } from '../database/schema'
import type {
  MatchOrderInput,
  MatchShiftInput,
  MatchUpdateInput,
} from '../validation/match'
import {
  bumpTournamentRevision,
  listMatches,
  type MatchDto,
} from './calendar'

export type UpdateMatchResult =
  | { status: 'updated'; match: MatchDto }
  | { status: 'tournament_not_found' }
  | { status: 'match_not_found' }
  | { status: 'match_not_editable' }
  | { status: 'team_not_found' }
  | { status: 'team_not_in_group' }
  | { status: 'same_team' }
  | { status: 'teams_required' }

export type ReorderMatchesResult =
  | { status: 'reordered' }
  | { status: 'tournament_not_found' }
  | { status: 'ids_mismatch' }
  | { status: 'started_match_moved' }

export type ShiftScheduledTimesResult =
  | { status: 'shifted'; shiftedCount: number }
  | { status: 'tournament_not_found' }
  | { status: 'match_not_found' }

type UpdateOutcome = Exclude<UpdateMatchResult, { status: 'updated' }> | {
  status: 'updated'
}

interface MatchUpdateChanges {
  scheduledAt?: string | null
  homeTeamId?: number | null
  awayTeamId?: number | null
  homeLabel?: string | null
  awayLabel?: string | null
}

export function updateMatch(
  db: Database,
  tournamentId: number,
  matchId: number,
  input: MatchUpdateInput,
): UpdateMatchResult {
  const outcome = db.transaction((tx): UpdateOutcome => {
    const tournament = tx
      .select({ id: tournaments.id })
      .from(tournaments)
      .where(eq(tournaments.id, tournamentId))
      .get()

    if (tournament === undefined) {
      return { status: 'tournament_not_found' }
    }

    const match = tx
      .select({
        id: matches.id,
        stage: matches.stage,
        groupId: matches.groupId,
        homeTeamId: matches.homeTeamId,
        awayTeamId: matches.awayTeamId,
        status: matches.status,
      })
      .from(matches)
      .where(
        and(
          eq(matches.tournamentId, tournamentId),
          eq(matches.id, matchId),
        ),
      )
      .get()

    if (match === undefined) {
      return { status: 'match_not_found' }
    }

    if (match.status !== 'scheduled') {
      return { status: 'match_not_editable' }
    }

    const teamRows = tx
      .select({ id: teams.id, groupId: teams.groupId })
      .from(teams)
      .where(eq(teams.tournamentId, tournamentId))
      .all()
    const teamsById = new Map(teamRows.map((team) => [team.id, team]))

    if (
      input.homeTeamId !== undefined &&
      input.homeTeamId !== null &&
      !teamsById.has(input.homeTeamId)
    ) {
      return { status: 'team_not_found' }
    }

    if (
      input.awayTeamId !== undefined &&
      input.awayTeamId !== null &&
      !teamsById.has(input.awayTeamId)
    ) {
      return { status: 'team_not_found' }
    }

    const homeTeamId =
      input.homeTeamId === undefined ? match.homeTeamId : input.homeTeamId
    const awayTeamId =
      input.awayTeamId === undefined ? match.awayTeamId : input.awayTeamId

    if (homeTeamId !== null && homeTeamId === awayTeamId) {
      return { status: 'same_team' }
    }

    if (match.stage === 'group') {
      if (homeTeamId === null || awayTeamId === null) {
        return { status: 'teams_required' }
      }

      if (
        match.groupId === null ||
        teamsById.get(homeTeamId)?.groupId !== match.groupId ||
        teamsById.get(awayTeamId)?.groupId !== match.groupId
      ) {
        return { status: 'team_not_in_group' }
      }
    }

    const changes: MatchUpdateChanges = {}

    if (input.scheduledAt !== undefined) {
      changes.scheduledAt = input.scheduledAt
    }

    if (input.homeTeamId !== undefined) {
      changes.homeTeamId = input.homeTeamId
    }

    if (input.awayTeamId !== undefined) {
      changes.awayTeamId = input.awayTeamId
    }

    if (input.homeLabel !== undefined) {
      changes.homeLabel = input.homeLabel
    }

    if (input.awayLabel !== undefined) {
      changes.awayLabel = input.awayLabel
    }

    tx.update(matches)
      .set(changes)
      .where(
        and(
          eq(matches.tournamentId, tournamentId),
          eq(matches.id, matchId),
        ),
      )
      .run()

    bumpTournamentRevision(tx, tournamentId)

    return { status: 'updated' }
  })

  if (outcome.status !== 'updated') {
    return outcome
  }

  const updatedMatch = listMatches(db, tournamentId).find(
    (row) => row.id === matchId,
  )

  if (updatedMatch === undefined) {
    throw new Error('Updated match was not found after commit')
  }

  return { status: 'updated', match: updatedMatch }
}

export function reorderMatches(
  db: Database,
  tournamentId: number,
  input: MatchOrderInput,
): ReorderMatchesResult {
  return db.transaction((tx): ReorderMatchesResult => {
    const tournament = tx
      .select({ id: tournaments.id })
      .from(tournaments)
      .where(eq(tournaments.id, tournamentId))
      .get()

    if (tournament === undefined) {
      return { status: 'tournament_not_found' }
    }

    const matchRows = tx
      .select({
        id: matches.id,
        matchOrder: matches.matchOrder,
        status: matches.status,
      })
      .from(matches)
      .where(eq(matches.tournamentId, tournamentId))
      .orderBy(asc(matches.matchOrder), asc(matches.id))
      .all()

    if (input.matchIds.length !== matchRows.length) {
      return { status: 'ids_mismatch' }
    }

    const tournamentMatchIds = new Set(matchRows.map((match) => match.id))
    const requestedIndexById = new Map<number, number>()

    for (const [index, matchId] of input.matchIds.entries()) {
      if (
        !tournamentMatchIds.has(matchId) ||
        requestedIndexById.has(matchId)
      ) {
        return { status: 'ids_mismatch' }
      }

      requestedIndexById.set(matchId, index)
    }

    if (
      matchRows.some((match) => !requestedIndexById.has(match.id))
    ) {
      return { status: 'ids_mismatch' }
    }

    for (const match of matchRows) {
      if (match.status === 'scheduled') {
        continue
      }

      if (requestedIndexById.get(match.id) !== match.matchOrder - 1) {
        return { status: 'started_match_moved' }
      }
    }

    const isIdentical = matchRows.every(
      (match, index) => input.matchIds[index] === match.id,
    )

    if (!isIdentical) {
      const maxMatchOrder = matchRows.reduce(
        (max, match) => Math.max(max, match.matchOrder),
        0,
      )
      const offset = maxMatchOrder + matchRows.length + 1

      tx.update(matches)
        .set({
          matchOrder: sql`${matches.matchOrder} + ${offset}`,
        })
        .where(eq(matches.tournamentId, tournamentId))
        .run()

      for (const [index, matchId] of input.matchIds.entries()) {
        tx.update(matches)
          .set({ matchOrder: index + 1 })
          .where(
            and(
              eq(matches.tournamentId, tournamentId),
              eq(matches.id, matchId),
            ),
          )
          .run()
      }
    }

    bumpTournamentRevision(tx, tournamentId)

    return { status: 'reordered' }
  })
}

export function shiftScheduledTimes(
  db: Database,
  tournamentId: number,
  input: MatchShiftInput,
): ShiftScheduledTimesResult {
  return db.transaction((tx): ShiftScheduledTimesResult => {
    const tournament = tx
      .select({ id: tournaments.id })
      .from(tournaments)
      .where(eq(tournaments.id, tournamentId))
      .get()

    if (tournament === undefined) {
      return { status: 'tournament_not_found' }
    }

    const pivot = tx
      .select({ id: matches.id, matchOrder: matches.matchOrder })
      .from(matches)
      .where(
        and(
          eq(matches.tournamentId, tournamentId),
          eq(matches.id, input.fromMatchId),
        ),
      )
      .get()

    if (pivot === undefined) {
      return { status: 'match_not_found' }
    }

    const rows = tx
      .select({ id: matches.id, scheduledAt: matches.scheduledAt })
      .from(matches)
      .where(
        and(
          eq(matches.tournamentId, tournamentId),
          eq(matches.status, 'scheduled'),
          gte(matches.matchOrder, pivot.matchOrder),
          isNotNull(matches.scheduledAt),
        ),
      )
      .orderBy(asc(matches.matchOrder), asc(matches.id))
      .all()

    let shiftedCount = 0

    for (const row of rows) {
      if (row.scheduledAt === null) {
        continue
      }

      const scheduledAt = new Date(
        Date.parse(row.scheduledAt) + input.deltaMinutes * 60_000,
      ).toISOString()

      tx.update(matches)
        .set({ scheduledAt })
        .where(
          and(
            eq(matches.tournamentId, tournamentId),
            eq(matches.id, row.id),
          ),
        )
        .run()

      shiftedCount += 1
    }

    bumpTournamentRevision(tx, tournamentId)

    return { status: 'shifted', shiftedCount }
  })
}
