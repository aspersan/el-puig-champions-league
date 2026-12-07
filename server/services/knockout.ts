import { and, eq, ne } from 'drizzle-orm'
import type { Database } from '../database'
import { matches, tournaments, type NewMatch } from '../database/schema'
import {
  buildKnockoutBracket,
  buildKnockoutSeedOrder,
  formatBracketSourceLabel,
  formatSeedLabel,
  type KnockoutSeed,
  type KnockoutSource,
  type KnockoutStage,
} from '../utils/knockout'
import { estimateSequentialScheduledTimes } from '../utils/schedule-times'
import { bumpTournamentRevision } from './calendar'
import {
  groupNeedsManualDecision,
  readStandingsSnapshot,
} from './tournament-standings'

export type GenerateKnockoutResult =
  | { status: 'generated'; matchCount: number; revision: number }
  | { status: 'tournament_not_found' }
  | { status: 'no_groups' }
  | { status: 'groups_incomplete' }
  | { status: 'unresolved_tie' }
  | { status: 'qualifier_count_mismatch' }
  | { status: 'matches_started' }

export type DeleteKnockoutResult =
  | { status: 'deleted'; count: number }
  | { status: 'tournament_not_found' }
  | { status: 'matches_started' }

interface KnockoutDurations {
  durationQuarterfinalMin: number | null
  durationSemifinalMin: number | null
  durationThirdPlaceMin: number | null
  durationFinalMin: number | null
}

function durationForStage(
  stage: KnockoutStage,
  durations: KnockoutDurations,
): number | null {
  switch (stage) {
    case 'quarterfinal':
      return durations.durationQuarterfinalMin
    case 'semifinal':
      return durations.durationSemifinalMin
    case 'third_place':
      return durations.durationThirdPlaceMin
    case 'final':
      return durations.durationFinalMin
  }
}

function labelForSource(
  source: KnockoutSource,
  seeds: readonly KnockoutSeed[],
): string {
  if (source.kind !== 'seed') {
    return formatBracketSourceLabel(source)
  }

  const seed = seeds[source.seed - 1]

  if (seed === undefined) {
    throw new Error(`Missing seed ${source.seed} for the knockout label`)
  }

  return formatSeedLabel(seed.groupName, seed.position)
}

export function generateKnockoutBracket(
  db: Database,
  tournamentId: number,
): GenerateKnockoutResult {
  return db.transaction((tx): GenerateKnockoutResult => {
    const tournament = tx
      .select({
        id: tournaments.id,
        knockoutStart: tournaments.knockoutStart,
        thirdPlaceMatch: tournaments.thirdPlaceMatch,
        durationGroupMin: tournaments.durationGroupMin,
        durationQuarterfinalMin: tournaments.durationQuarterfinalMin,
        durationSemifinalMin: tournaments.durationSemifinalMin,
        durationThirdPlaceMin: tournaments.durationThirdPlaceMin,
        durationFinalMin: tournaments.durationFinalMin,
        breakBetweenMin: tournaments.breakBetweenMin,
      })
      .from(tournaments)
      .where(eq(tournaments.id, tournamentId))
      .get()

    if (tournament === undefined) {
      return { status: 'tournament_not_found' }
    }

    const snapshot = readStandingsSnapshot(tx, tournamentId, {
      provisional: false,
    })

    if (snapshot === null) {
      return { status: 'tournament_not_found' }
    }

    if (snapshot.groups.length === 0) {
      return { status: 'no_groups' }
    }

    if (snapshot.groups.some((group) => !group.complete)) {
      return { status: 'groups_incomplete' }
    }

    if (
      snapshot.groups.some((group) =>
        groupNeedsManualDecision(group, snapshot.qualifiersPerGroup),
      )
    ) {
      return { status: 'unresolved_tie' }
    }

    const qualifiedGroups = snapshot.groups.map((group) => ({
      groupId: group.id,
      groupName: group.name,
      qualifiedTeamIds: group.rows
        .filter((row) => row.position <= snapshot.qualifiersPerGroup)
        .sort((first, second) => first.position - second.position)
        .map((row) => row.teamId),
    }))
    const qualifiedCount = qualifiedGroups.reduce(
      (total, group) => total + group.qualifiedTeamIds.length,
      0,
    )
    const expectedQualifiedCount =
      tournament.knockoutStart === 'semifinal' ? 4 : 8

    if (qualifiedCount !== expectedQualifiedCount) {
      return { status: 'qualifier_count_mismatch' }
    }

    const startedKnockoutMatch = tx
      .select({ id: matches.id })
      .from(matches)
      .where(
        and(
          eq(matches.tournamentId, tournamentId),
          ne(matches.stage, 'group'),
          ne(matches.status, 'scheduled'),
        ),
      )
      .get()

    if (startedKnockoutMatch !== undefined) {
      return { status: 'matches_started' }
    }

    const seeds = buildKnockoutSeedOrder(qualifiedGroups)
    const bracket = buildKnockoutBracket({
      knockoutStart: tournament.knockoutStart,
      thirdPlaceMatch: tournament.thirdPlaceMatch === 1,
      seedCount: seeds.length,
    })
    const groupMatchRows = tx
      .select({
        matchOrder: matches.matchOrder,
        scheduledAt: matches.scheduledAt,
      })
      .from(matches)
      .where(
        and(
          eq(matches.tournamentId, tournamentId),
          eq(matches.stage, 'group'),
        ),
      )
      .all()
    const maxGroupOrder = groupMatchRows.reduce(
      (maximum, match) => Math.max(maximum, match.matchOrder),
      0,
    )
    let latestGroupInstant: number | null = null
    let invalidGroupTime = false

    for (const match of groupMatchRows) {
      if (match.scheduledAt === null) {
        continue
      }

      const instant = Date.parse(match.scheduledAt)

      if (Number.isNaN(instant)) {
        invalidGroupTime = true
        break
      }

      if (latestGroupInstant === null || instant > latestGroupInstant) {
        latestGroupInstant = instant
      }
    }

    let startAt: string | null = null

    if (
      !invalidGroupTime &&
      latestGroupInstant !== null &&
      tournament.durationGroupMin !== null
    ) {
      startAt = new Date(
        latestGroupInstant +
          (tournament.durationGroupMin + tournament.breakBetweenMin) * 60_000,
      ).toISOString()
    }

    const scheduledTimes = estimateSequentialScheduledTimes({
      startAt,
      durationsMinutes: bracket.map((match) =>
        durationForStage(match.stage, tournament),
      ),
      breakMinutes: tournament.breakBetweenMin,
    })
    const rows: NewMatch[] = bracket.map((match, index) => ({
      tournamentId,
      stage: match.stage,
      groupId: null,
      roundNumber: null,
      matchOrder: maxGroupOrder + index + 1,
      homeTeamId: null,
      awayTeamId: null,
      homeLabel: labelForSource(match.homeSource, seeds),
      awayLabel: labelForSource(match.awaySource, seeds),
      scheduledAt: scheduledTimes[index] ?? null,
      status: 'scheduled',
    }))

    tx.delete(matches)
      .where(
        and(
          eq(matches.tournamentId, tournamentId),
          ne(matches.stage, 'group'),
        ),
      )
      .run()

    for (let offset = 0; offset < rows.length; offset += 100) {
      tx.insert(matches)
        .values(rows.slice(offset, offset + 100))
        .run()
    }

    bumpTournamentRevision(tx, tournamentId)

    const updatedTournament = tx
      .select({ revision: tournaments.revision })
      .from(tournaments)
      .where(eq(tournaments.id, tournamentId))
      .get()

    if (updatedTournament === undefined) {
      throw new Error('Tournament disappeared after the revision bump')
    }

    return {
      status: 'generated',
      matchCount: rows.length,
      revision: updatedTournament.revision,
    }
  })
}

export function deleteKnockoutBracket(
  db: Database,
  tournamentId: number,
): DeleteKnockoutResult {
  return db.transaction((tx): DeleteKnockoutResult => {
    const tournament = tx
      .select({ id: tournaments.id })
      .from(tournaments)
      .where(eq(tournaments.id, tournamentId))
      .get()

    if (tournament === undefined) {
      return { status: 'tournament_not_found' }
    }

    const startedKnockoutMatch = tx
      .select({ id: matches.id })
      .from(matches)
      .where(
        and(
          eq(matches.tournamentId, tournamentId),
          ne(matches.stage, 'group'),
          ne(matches.status, 'scheduled'),
        ),
      )
      .get()

    if (startedKnockoutMatch !== undefined) {
      return { status: 'matches_started' }
    }

    const knockoutMatches = tx
      .select({ id: matches.id })
      .from(matches)
      .where(
        and(
          eq(matches.tournamentId, tournamentId),
          ne(matches.stage, 'group'),
        ),
      )
      .all()

    if (knockoutMatches.length === 0) {
      return { status: 'deleted', count: 0 }
    }

    tx.delete(matches)
      .where(
        and(
          eq(matches.tournamentId, tournamentId),
          ne(matches.stage, 'group'),
        ),
      )
      .run()

    bumpTournamentRevision(tx, tournamentId)

    return { status: 'deleted', count: knockoutMatches.length }
  })
}
