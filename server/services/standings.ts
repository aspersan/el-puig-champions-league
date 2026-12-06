export type TiebreakerCriterion =
  | 'points'
  | 'head_to_head'
  | 'goal_difference'
  | 'goals_for'
  | 'fair_play'
  | 'manual'

export interface StandingsConfig {
  pointsWin: number
  pointsDraw: number
  pointsLoss: number
  tiebreakers: readonly string[]
}

export interface StandingsTeam {
  id: number
  tiebreakOverride: number | null
}

export interface StandingsMatch {
  stage: string
  status: string
  homeTeamId: number | null
  awayTeamId: number | null
  homeGoals: number
  awayGoals: number
  homeFouls: number
  awayFouls: number
}

export interface ComputeStandingsInput {
  config: StandingsConfig
  teams: readonly StandingsTeam[]
  matches: readonly StandingsMatch[]
  provisional?: boolean
}

export interface StandingRow {
  teamId: number
  position: number
  played: number
  won: number
  drawn: number
  lost: number
  goalsFor: number
  goalsAgainst: number
  goalDifference: number
  points: number
  fouls: number
  unresolvedTie: boolean
}

export interface UnresolvedTie {
  teamIds: number[]
}

export interface StandingsComputation {
  rows: StandingRow[]
  unresolvedTies: UnresolvedTie[]
}

interface CountedMatch {
  homeTeamId: number
  awayTeamId: number
  homeGoals: number
  awayGoals: number
  homeFouls: number
  awayFouls: number
}

interface TeamStats {
  teamId: number
  played: number
  won: number
  drawn: number
  lost: number
  goalsFor: number
  goalsAgainst: number
  points: number
  fouls: number
}

export const TIEBREAKER_CRITERIA: readonly TiebreakerCriterion[] = [
  'points',
  'head_to_head',
  'goal_difference',
  'goals_for',
  'fair_play',
  'manual',
]

const TIEBREAKER_CRITERIA_SET: ReadonlySet<string> = new Set(
  TIEBREAKER_CRITERIA,
)

function isTiebreakerCriterion(value: string): value is TiebreakerCriterion {
  return TIEBREAKER_CRITERIA_SET.has(value)
}

function assertKnownTiebreakers(
  tiebreakers: readonly string[],
): asserts tiebreakers is readonly TiebreakerCriterion[] {
  for (const criterion of tiebreakers) {
    if (!isTiebreakerCriterion(criterion)) {
      throw new Error(`Unknown tiebreaker criterion: "${criterion}"`)
    }
  }
}

function createEmptyStats(teamId: number): TeamStats {
  return {
    teamId,
    played: 0,
    won: 0,
    drawn: 0,
    lost: 0,
    goalsFor: 0,
    goalsAgainst: 0,
    points: 0,
    fouls: 0,
  }
}

function getStats(
  stats: ReadonlyMap<number, TeamStats>,
  teamId: number,
): TeamStats {
  const teamStats = stats.get(teamId)

  if (teamStats === undefined) {
    throw new Error(`No statistics available for team ${teamId}`)
  }

  return teamStats
}

function selectCountedMatches(input: ComputeStandingsInput): CountedMatch[] {
  const teamIds = new Set(input.teams.map((team) => team.id))
  const provisional = input.provisional ?? false
  const countedMatches: CountedMatch[] = []

  for (const match of input.matches) {
    if (match.stage !== 'group') {
      continue
    }

    if (match.homeTeamId === null || match.awayTeamId === null) {
      continue
    }

    if (!teamIds.has(match.homeTeamId) || !teamIds.has(match.awayTeamId)) {
      continue
    }

    const isCounted =
      match.status === 'finished' ||
      (provisional && match.status === 'live')

    if (!isCounted) {
      continue
    }

    countedMatches.push({
      homeTeamId: match.homeTeamId,
      awayTeamId: match.awayTeamId,
      homeGoals: match.homeGoals,
      awayGoals: match.awayGoals,
      homeFouls: match.homeFouls,
      awayFouls: match.awayFouls,
    })
  }

  return countedMatches
}

function accumulateMatch(
  stats: Map<number, TeamStats>,
  match: CountedMatch,
  config: StandingsConfig,
): void {
  const home = getStats(stats, match.homeTeamId)
  const away = getStats(stats, match.awayTeamId)

  home.played += 1
  away.played += 1

  home.goalsFor += match.homeGoals
  home.goalsAgainst += match.awayGoals
  away.goalsFor += match.awayGoals
  away.goalsAgainst += match.homeGoals

  home.fouls += match.homeFouls
  away.fouls += match.awayFouls

  if (match.homeGoals > match.awayGoals) {
    home.won += 1
    away.lost += 1
    home.points += config.pointsWin
    away.points += config.pointsLoss
    return
  }

  if (match.homeGoals < match.awayGoals) {
    away.won += 1
    home.lost += 1
    away.points += config.pointsWin
    home.points += config.pointsLoss
    return
  }

  home.drawn += 1
  away.drawn += 1
  home.points += config.pointsDraw
  away.points += config.pointsDraw
}

function addPoints(
  points: Map<number, number>,
  teamId: number,
  amount: number,
): void {
  points.set(teamId, (points.get(teamId) ?? 0) + amount)
}

function calculateHeadToHeadPoints(
  tiedTeamIds: readonly number[],
  countedMatches: readonly CountedMatch[],
  config: StandingsConfig,
): Map<number, number> {
  const tiedTeams = new Set(tiedTeamIds)
  const points = new Map<number, number>()

  for (const teamId of tiedTeamIds) {
    points.set(teamId, 0)
  }

  for (const match of countedMatches) {
    if (!tiedTeams.has(match.homeTeamId) || !tiedTeams.has(match.awayTeamId)) {
      continue
    }

    if (match.homeGoals > match.awayGoals) {
      addPoints(points, match.homeTeamId, config.pointsWin)
      addPoints(points, match.awayTeamId, config.pointsLoss)
      continue
    }

    if (match.homeGoals < match.awayGoals) {
      addPoints(points, match.awayTeamId, config.pointsWin)
      addPoints(points, match.homeTeamId, config.pointsLoss)
      continue
    }

    addPoints(points, match.homeTeamId, config.pointsDraw)
    addPoints(points, match.awayTeamId, config.pointsDraw)
  }

  return points
}

/**
 * Returns a score where a higher value is always better. Fair play is negated
 * because fewer fouls must rank higher, and manual positions are negated
 * because the lowest configured position wins. A missing manual position is
 * placed after every configured one.
 */
function criterionScore(
  criterion: TiebreakerCriterion,
  teamId: number,
  stats: ReadonlyMap<number, TeamStats>,
  overrides: ReadonlyMap<number, number | null>,
  headToHeadPoints: ReadonlyMap<number, number> | null,
): number {
  switch (criterion) {
    case 'points':
      return getStats(stats, teamId).points

    case 'head_to_head':
      if (headToHeadPoints === null) {
        throw new Error('Head-to-head points were not calculated')
      }

      return headToHeadPoints.get(teamId) ?? 0

    case 'goal_difference': {
      const teamStats = getStats(stats, teamId)
      return teamStats.goalsFor - teamStats.goalsAgainst
    }

    case 'goals_for':
      return getStats(stats, teamId).goalsFor

    case 'fair_play':
      return -getStats(stats, teamId).fouls

    case 'manual': {
      const override = overrides.get(teamId)

      return override === null || override === undefined
        ? Number.NEGATIVE_INFINITY
        : -override
    }
  }
}

function resolveGroups(
  teamIds: readonly number[],
  criterionIndex: number,
  tiebreakers: readonly TiebreakerCriterion[],
  stats: ReadonlyMap<number, TeamStats>,
  overrides: ReadonlyMap<number, number | null>,
  countedMatches: readonly CountedMatch[],
  config: StandingsConfig,
): number[][] {
  if (teamIds.length <= 1) {
    return [[...teamIds]]
  }

  if (criterionIndex >= tiebreakers.length) {
    return [[...teamIds]]
  }

  const criterion = tiebreakers[criterionIndex]

  if (criterion === undefined) {
    return [[...teamIds]]
  }

  const headToHeadPoints =
    criterion === 'head_to_head'
      ? calculateHeadToHeadPoints(teamIds, countedMatches, config)
      : null

  const score = (teamId: number): number =>
    criterionScore(criterion, teamId, stats, overrides, headToHeadPoints)

  const sortedTeamIds = [...teamIds].sort((left, right) => {
    const leftScore = score(left)
    const rightScore = score(right)

    if (leftScore !== rightScore) {
      return rightScore - leftScore
    }

    return left - right
  })

  const groups: number[][] = []
  let currentGroup: number[] | null = null
  let currentScore = 0

  for (const teamId of sortedTeamIds) {
    const teamScore = score(teamId)

    if (currentGroup !== null && teamScore === currentScore) {
      currentGroup.push(teamId)
      continue
    }

    currentGroup = [teamId]
    currentScore = teamScore
    groups.push(currentGroup)
  }

  const resolvedGroups: number[][] = []

  for (const group of groups) {
    resolvedGroups.push(
      ...resolveGroups(
        group,
        criterionIndex + 1,
        tiebreakers,
        stats,
        overrides,
        countedMatches,
        config,
      ),
    )
  }

  return resolvedGroups
}

export function computeStandingsWithTies(
  input: ComputeStandingsInput,
): StandingsComputation {
  const tiebreakers = input.config.tiebreakers
  assertKnownTiebreakers(tiebreakers)

  const countedMatches = selectCountedMatches(input)
  const stats = new Map<number, TeamStats>()
  const overrides = new Map<number, number | null>()

  for (const team of input.teams) {
    stats.set(team.id, createEmptyStats(team.id))
    overrides.set(team.id, team.tiebreakOverride)
  }

  for (const match of countedMatches) {
    accumulateMatch(stats, match, input.config)
  }

  const groups = resolveGroups(
    input.teams.map((team) => team.id),
    0,
    tiebreakers,
    stats,
    overrides,
    countedMatches,
    input.config,
  )

  const rows: StandingRow[] = []
  const unresolvedTies: UnresolvedTie[] = []
  let position = 1

  for (const group of groups) {
    const isUnresolved = group.length > 1
    const orderedTeamIds = isUnresolved
      ? [...group].sort((left, right) => left - right)
      : group
    const hasPlayed = orderedTeamIds.some(
      (teamId) => getStats(stats, teamId).played > 0,
    )

    if (isUnresolved && hasPlayed) {
      unresolvedTies.push({ teamIds: [...orderedTeamIds] })
    }

    for (const teamId of orderedTeamIds) {
      const teamStats = getStats(stats, teamId)

      rows.push({
        teamId,
        position,
        played: teamStats.played,
        won: teamStats.won,
        drawn: teamStats.drawn,
        lost: teamStats.lost,
        goalsFor: teamStats.goalsFor,
        goalsAgainst: teamStats.goalsAgainst,
        goalDifference: teamStats.goalsFor - teamStats.goalsAgainst,
        points: teamStats.points,
        fouls: teamStats.fouls,
        unresolvedTie: isUnresolved && hasPlayed,
      })

      position += 1
    }
  }

  return { rows, unresolvedTies }
}

export function computeStandings(
  input: ComputeStandingsInput,
): StandingRow[] {
  return computeStandingsWithTies(input).rows
}
