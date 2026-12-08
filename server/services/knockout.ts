import { and, asc, eq, ne } from 'drizzle-orm'
import type { Database } from '../database'
import { matches, teams, tournaments, type NewMatch } from '../database/schema'
import {
  buildKnockoutBracket,
  buildKnockoutSeedOrder,
  formatBracketSourceLabel,
  formatSeedLabel,
  pairKnockoutSeeds,
  planBracketAdvance,
  type BracketMatchState,
  type KnockoutBracketMatch,
  type KnockoutSeed,
  type KnockoutSeedGroup,
  type KnockoutSource,
  type KnockoutStage,
  type KnockoutStart,
} from '../utils/knockout'
import { estimateSequentialScheduledTimes } from '../utils/schedule-times'
import type { KnockoutPairingsInput } from '../validation/knockout'
import { bumpTournamentRevision } from './calendar'
import {
  groupNeedsManualDecision,
  readStandingsSnapshot,
  type StandingsSnapshot,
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

export type ApplyKnockoutPairingsResult =
  | { status: 'applied'; revision: number }
  | { status: 'tournament_not_found' }
  | { status: 'no_knockout_matches' }
  | { status: 'bracket_incomplete' }
  | { status: 'groups_incomplete' }
  | { status: 'unresolved_tie' }
  | { status: 'qualifier_count_mismatch' }
  | { status: 'matches_started' }
  | { status: 'pairings_mismatch' }
  | { status: 'match_not_found' }
  | { status: 'match_not_first_round' }
  | { status: 'team_not_found' }
  | { status: 'team_not_qualified' }
  | { status: 'team_repeated' }
  | { status: 'same_team' }
  | { status: 'dependent_match_started' }

export type AdvanceKnockoutResult =
  | { status: 'advanced'; filledCount: number; revision: number }
  | { status: 'tournament_not_found' }
  | { status: 'no_knockout_matches' }
  | { status: 'bracket_incomplete' }
  | { status: 'round_incomplete' }
  | { status: 'dependent_match_started' }

type KnockoutPairing = {
  matchId: number
  homeTeamId: number
  awayTeamId: number
}

interface KnockoutMatchRow {
  id: number
  stage: KnockoutStage
  status: BracketMatchState['status']
  homeTeamId: number | null
  awayTeamId: number | null
  homeGoals: number
  awayGoals: number
  homeLabel: string | null
  awayLabel: string | null
}

interface KnockoutTournamentConfig {
  knockoutStart: KnockoutStart
  thirdPlaceMatch: number
}

type KnockoutQualificationResult =
  | { status: 'qualified'; seeds: KnockoutSeed[] }
  | { status: 'qualifier_count_mismatch' }

const BRACKET_STAGE_ORDER: readonly KnockoutStage[] = [
  'quarterfinal',
  'semifinal',
  'third_place',
  'final',
]

function readKnockoutQualification(
  snapshot: StandingsSnapshot,
  knockoutStart: KnockoutStart,
): KnockoutQualificationResult {
  const qualifiedGroups: KnockoutSeedGroup[] = snapshot.groups.map((group) => ({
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
  const expectedQualifiedCount = knockoutStart === 'semifinal' ? 4 : 8

  if (qualifiedCount !== expectedQualifiedCount) {
    return { status: 'qualifier_count_mismatch' }
  }

  return { status: 'qualified', seeds: buildKnockoutSeedOrder(qualifiedGroups) }
}

function expectedBracketForTournament(
  tournament: KnockoutTournamentConfig,
): KnockoutBracketMatch[] {
  return buildKnockoutBracket({
    knockoutStart: tournament.knockoutStart,
    thirdPlaceMatch: tournament.thirdPlaceMatch === 1,
    seedCount: tournament.knockoutStart === 'semifinal' ? 4 : 8,
  })
}

function matchesBracketStructure(
  knockoutMatches: readonly Pick<KnockoutMatchRow, 'stage'>[],
  bracket: readonly KnockoutBracketMatch[],
): boolean {
  return BRACKET_STAGE_ORDER.every((stage) => {
    const actualCount = knockoutMatches.filter(
      (match) => match.stage === stage,
    ).length
    const expectedCount = bracket.filter((match) => match.stage === stage).length

    return actualCount === expectedCount
  })
}

function matchBracketEntries(
  knockoutMatches: readonly Pick<KnockoutMatchRow, 'id' | 'stage'>[],
  bracket: readonly KnockoutBracketMatch[],
): Map<number, KnockoutBracketMatch> {
  const entries = new Map<number, KnockoutBracketMatch>()

  for (const stage of BRACKET_STAGE_ORDER) {
    const stageMatches = knockoutMatches
      .filter((match) => match.stage === stage)
      .sort((first, second) => first.id - second.id)
    const stageEntries = bracket.filter((match) => match.stage === stage)

    stageMatches.forEach((match, index) => {
      const entry = stageEntries[index]

      if (entry !== undefined) {
        entries.set(match.id, entry)
      }
    })
  }

  return entries
}

function readKnockoutMatches(
  db: Pick<Database, 'select'>,
  tournamentId: number,
): KnockoutMatchRow[] {
  const rows = db
    .select({
      id: matches.id,
      stage: matches.stage,
      status: matches.status,
      homeTeamId: matches.homeTeamId,
      awayTeamId: matches.awayTeamId,
      homeGoals: matches.homeGoals,
      awayGoals: matches.awayGoals,
      homeLabel: matches.homeLabel,
      awayLabel: matches.awayLabel,
    })
    .from(matches)
    .where(
      and(
        eq(matches.tournamentId, tournamentId),
        ne(matches.stage, 'group'),
      ),
    )
    .orderBy(asc(matches.id))
    .all()

  return rows.filter(
    (match): match is KnockoutMatchRow => match.stage !== 'group',
  )
}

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

export function hasKnockoutMatches(
  db: Pick<Database, 'select'>,
  tournamentId: number,
): boolean {
  return (
    db
      .select({ id: matches.id })
      .from(matches)
      .where(
        and(
          eq(matches.tournamentId, tournamentId),
          ne(matches.stage, 'group'),
        ),
      )
      .get() !== undefined
  )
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

    const qualification = readKnockoutQualification(
      snapshot,
      tournament.knockoutStart,
    )

    if (qualification.status === 'qualifier_count_mismatch') {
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

    const seeds = qualification.seeds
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

function readTournamentRevision(
  db: Pick<Database, 'select'>,
  tournamentId: number,
): number {
  const tournament = db
    .select({ revision: tournaments.revision })
    .from(tournaments)
    .where(eq(tournaments.id, tournamentId))
    .get()

  if (tournament === undefined) {
    throw new Error('Tournament disappeared after the revision bump')
  }

  return tournament.revision
}

export function applyKnockoutPairings(
  db: Database,
  tournamentId: number,
  input: KnockoutPairingsInput,
): ApplyKnockoutPairingsResult {
  return db.transaction((tx): ApplyKnockoutPairingsResult => {
    const tournament = tx
      .select({
        id: tournaments.id,
        knockoutStart: tournaments.knockoutStart,
        thirdPlaceMatch: tournaments.thirdPlaceMatch,
      })
      .from(tournaments)
      .where(eq(tournaments.id, tournamentId))
      .get()

    if (tournament === undefined) {
      return { status: 'tournament_not_found' }
    }

    const knockoutMatches = readKnockoutMatches(tx, tournamentId)

    if (knockoutMatches.length === 0) {
      return { status: 'no_knockout_matches' }
    }

    const bracket = expectedBracketForTournament(tournament)

    if (!matchesBracketStructure(knockoutMatches, bracket)) {
      return { status: 'bracket_incomplete' }
    }

    const snapshot = readStandingsSnapshot(tx, tournamentId, {
      provisional: false,
    })

    if (snapshot === null) {
      return { status: 'tournament_not_found' }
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

    const qualification = readKnockoutQualification(
      snapshot,
      tournament.knockoutStart,
    )

    if (qualification.status === 'qualifier_count_mismatch') {
      return { status: 'qualifier_count_mismatch' }
    }

    const firstRoundStage: KnockoutStage = bracket.some(
      (match) => match.stage === 'quarterfinal',
    )
      ? 'quarterfinal'
      : 'semifinal'
    const firstRoundMatches = knockoutMatches.filter(
      (match) => match.stage === firstRoundStage,
    )
    const downstreamMatches = knockoutMatches.filter(
      (match) => match.stage !== firstRoundStage,
    )

    if (firstRoundMatches.some((match) => match.status !== 'scheduled')) {
      return { status: 'matches_started' }
    }

    let pairings: KnockoutPairing[]

    if (input.mode === 'classification') {
      const seedPairs = pairKnockoutSeeds(
        qualification.seeds.map((seed) => seed.teamId),
      )

      if (seedPairs.length !== firstRoundMatches.length) {
        return { status: 'bracket_incomplete' }
      }

      pairings = seedPairs.map((pair, index) => {
        const match = firstRoundMatches[index]

        if (match === undefined) {
          throw new Error('Knockout bracket is missing a first-round match')
        }

        return {
          matchId: match.id,
          homeTeamId: pair.homeTeamId,
          awayTeamId: pair.awayTeamId,
        }
      })
    } else {
      const manualPairings = input.pairings

      if (manualPairings === undefined || manualPairings.length === 0) {
        return { status: 'pairings_mismatch' }
      }

      const matchById = new Map(
        knockoutMatches.map((match) => [match.id, match] as const),
      )
      const firstRoundIds = new Set(
        firstRoundMatches.map((match) => match.id),
      )
      const inputMatchIds = manualPairings.map((pairing) => pairing.matchId)

      if (
        inputMatchIds.length !== firstRoundMatches.length ||
        new Set(inputMatchIds).size !== inputMatchIds.length
      ) {
        return { status: 'pairings_mismatch' }
      }

      for (const pairing of manualPairings) {
        const bracketMatch = matchById.get(pairing.matchId)

        if (bracketMatch === undefined) {
          return { status: 'match_not_found' }
        }

        if (bracketMatch.stage !== firstRoundStage) {
          return { status: 'match_not_first_round' }
        }
      }

      if (inputMatchIds.some((matchId) => !firstRoundIds.has(matchId))) {
        return { status: 'pairings_mismatch' }
      }

      const teamRows = tx
        .select({ id: teams.id })
        .from(teams)
        .where(eq(teams.tournamentId, tournamentId))
        .all()
      const tournamentTeamIds = new Set(teamRows.map((team) => team.id))

      for (const pairing of manualPairings) {
        if (
          !tournamentTeamIds.has(pairing.homeTeamId) ||
          !tournamentTeamIds.has(pairing.awayTeamId)
        ) {
          return { status: 'team_not_found' }
        }
      }

      const pairingIndexByTeamId = new Map<number, number>()

      for (const [index, pairing] of manualPairings.entries()) {
        for (const teamId of [pairing.homeTeamId, pairing.awayTeamId]) {
          const previousIndex = pairingIndexByTeamId.get(teamId)

          if (previousIndex !== undefined && previousIndex !== index) {
            return { status: 'team_repeated' }
          }

          if (previousIndex === undefined) {
            pairingIndexByTeamId.set(teamId, index)
          }
        }
      }

      for (const pairing of manualPairings) {
        if (pairing.homeTeamId === pairing.awayTeamId) {
          return { status: 'same_team' }
        }
      }

      const qualifiedTeamIds = new Set(
        qualification.seeds.map((seed) => seed.teamId),
      )

      for (const pairing of manualPairings) {
        if (
          !qualifiedTeamIds.has(pairing.homeTeamId) ||
          !qualifiedTeamIds.has(pairing.awayTeamId)
        ) {
          return { status: 'team_not_qualified' }
        }
      }

      pairings = manualPairings
    }

    if (downstreamMatches.some((match) => match.status !== 'scheduled')) {
      return { status: 'dependent_match_started' }
    }

    const bracketEntryByMatchId = matchBracketEntries(
      knockoutMatches,
      bracket,
    )

    for (const pairing of pairings) {
      tx.update(matches)
        .set({
          homeTeamId: pairing.homeTeamId,
          awayTeamId: pairing.awayTeamId,
          homeLabel: null,
          awayLabel: null,
        })
        .where(eq(matches.id, pairing.matchId))
        .run()
    }

    for (const match of downstreamMatches) {
      const entry = bracketEntryByMatchId.get(match.id)

      if (entry === undefined) {
        throw new Error('Missing bracket entry for a knockout match')
      }

      tx.update(matches)
        .set({
          homeTeamId: null,
          awayTeamId: null,
          homeLabel: formatBracketSourceLabel(entry.homeSource),
          awayLabel: formatBracketSourceLabel(entry.awaySource),
        })
        .where(eq(matches.id, match.id))
        .run()
    }

    bumpTournamentRevision(tx, tournamentId)

    return {
      status: 'applied',
      revision: readTournamentRevision(tx, tournamentId),
    }
  })
}

export function advanceKnockoutBracket(
  db: Database,
  tournamentId: number,
): AdvanceKnockoutResult {
  return db.transaction((tx): AdvanceKnockoutResult => {
    const tournament = tx
      .select({
        id: tournaments.id,
        knockoutStart: tournaments.knockoutStart,
        thirdPlaceMatch: tournaments.thirdPlaceMatch,
      })
      .from(tournaments)
      .where(eq(tournaments.id, tournamentId))
      .get()

    if (tournament === undefined) {
      return { status: 'tournament_not_found' }
    }

    const knockoutMatches = readKnockoutMatches(tx, tournamentId)

    if (knockoutMatches.length === 0) {
      return { status: 'no_knockout_matches' }
    }

    const bracket = expectedBracketForTournament(tournament)

    if (!matchesBracketStructure(knockoutMatches, bracket)) {
      return { status: 'bracket_incomplete' }
    }

    const plan = planBracketAdvance(
      knockoutMatches.map(
        (match): BracketMatchState => ({
          id: match.id,
          stage: match.stage,
          status: match.status,
          homeTeamId: match.homeTeamId,
          awayTeamId: match.awayTeamId,
          homeGoals: match.homeGoals,
          awayGoals: match.awayGoals,
        }),
      ),
      { thirdPlaceMatch: tournament.thirdPlaceMatch === 1 },
    )

    if (plan.status === 'dependent_match_started') {
      return { status: 'dependent_match_started' }
    }

    if (plan.status === 'round_incomplete') {
      return { status: 'round_incomplete' }
    }

    if (plan.updates.length === 0) {
      return {
        status: 'advanced',
        filledCount: 0,
        revision: readTournamentRevision(tx, tournamentId),
      }
    }

    for (const update of plan.updates) {
      tx.update(matches)
        .set({
          homeTeamId: update.homeTeamId,
          awayTeamId: update.awayTeamId,
          homeLabel: null,
          awayLabel: null,
        })
        .where(eq(matches.id, update.matchId))
        .run()
    }

    bumpTournamentRevision(tx, tournamentId)

    return {
      status: 'advanced',
      filledCount: plan.updates.length,
      revision: readTournamentRevision(tx, tournamentId),
    }
  })
}
