import type { MatchDto, MatchTeamDto } from '../../server/services/calendar'
import type { GroupStandingsDto, StandingsRowDto } from '../../server/services/tournament-standings'
import type { PublicTournamentDto } from '../../server/services/tournaments'

export type PodiumRank = 1 | 2 | 3 | 4

export interface PodiumTeam {
  id: number
  name: string
  shirtColor: string | null
  badgePath: string | null
}

export interface PodiumEntry {
  rank: PodiumRank
  team: PodiumTeam
}

export interface Podium {
  entries: readonly [PodiumEntry, PodiumEntry, PodiumEntry, PodiumEntry]
  thirdPlaceDecidedByMatch: boolean
}

export interface PodiumInput {
  tournament: PublicTournamentDto
  matches: readonly MatchDto[] | null | undefined
  groups: readonly GroupStandingsDto[] | null | undefined
}

interface DecisiveResult {
  winner: MatchTeamDto
  loser: MatchTeamDto
  winnerGoals: number
  loserGoals: number
}

interface PodiumCandidate {
  team: MatchTeamDto
  semifinalGoalsFor: number
  semifinalGoalsAgainst: number
  row: StandingsRowDto
}

function copyTeam(team: MatchTeamDto): PodiumTeam {
  return {
    id: team.id,
    name: team.name,
    shirtColor: team.shirtColor,
    badgePath: team.badgePath,
  }
}

function decisiveResult(match: MatchDto): DecisiveResult | null {
  if (match.status !== 'finished') return null
  if (match.homeTeam === null || match.awayTeam === null) return null
  if (match.homeTeam.id === match.awayTeam.id) return null
  if (match.homeGoals === match.awayGoals) return null

  if (match.homeGoals > match.awayGoals) {
    return {
      winner: match.homeTeam,
      loser: match.awayTeam,
      winnerGoals: match.homeGoals,
      loserGoals: match.awayGoals,
    }
  }

  return {
    winner: match.awayTeam,
    loser: match.homeTeam,
    winnerGoals: match.awayGoals,
    loserGoals: match.homeGoals,
  }
}

function findGroupRow(
  groups: readonly GroupStandingsDto[],
  teamId: number,
): StandingsRowDto | null {
  for (const group of groups) {
    for (const row of group.rows) {
      if (row.team.id === teamId) return row
    }
  }

  return null
}

/**
 * Fixed 3rd/4th chain for semifinal losers. Negative means `first` ranks
 * ahead (takes 3rd). It deliberately ignores tournament.tiebreakers.
 */
function compareCandidates(first: PodiumCandidate, second: PodiumCandidate): number {
  const firstSemifinalDifference = first.semifinalGoalsFor - first.semifinalGoalsAgainst
  const secondSemifinalDifference = second.semifinalGoalsFor - second.semifinalGoalsAgainst

  if (firstSemifinalDifference !== secondSemifinalDifference) {
    return secondSemifinalDifference - firstSemifinalDifference
  }

  if (first.row.points !== second.row.points) {
    return second.row.points - first.row.points
  }

  if (first.row.goalDifference !== second.row.goalDifference) {
    return second.row.goalDifference - first.row.goalDifference
  }

  if (first.row.goalsFor !== second.row.goalsFor) {
    return second.row.goalsFor - first.row.goalsFor
  }

  if (first.row.fouls !== second.row.fouls) {
    return first.row.fouls - second.row.fouls
  }

  if (first.row.position !== second.row.position) {
    return first.row.position - second.row.position
  }

  return first.team.id - second.team.id
}

/**
 * Derives the final podium from matches and group standings only. The
 * tournament status, tiebreaker configuration and manual champion fields are
 * ignored on purpose; when the podium cannot be computed it returns null.
 */
export function derivePodium(input: PodiumInput): Podium | null {
  const { matches, groups } = input

  if (
    matches === null
    || matches === undefined
    || groups === null
    || groups === undefined
    || groups.length === 0
  ) {
    return null
  }

  const finals = matches.filter(match => match.stage === 'final')
  if (finals.length !== 1) return null

  const final = finals[0]
  if (final === undefined) return null

  const finalResult = decisiveResult(final)
  if (finalResult === null) return null

  const thirdPlaceMatches = matches.filter(match => match.stage === 'third_place')
  if (thirdPlaceMatches.length > 1) return null

  let third: PodiumTeam
  let fourth: PodiumTeam
  let thirdPlaceDecidedByMatch = false

  if (thirdPlaceMatches.length === 1) {
    const thirdPlaceMatch = thirdPlaceMatches[0]
    if (thirdPlaceMatch === undefined) return null

    const thirdPlaceResult = decisiveResult(thirdPlaceMatch)
    if (thirdPlaceResult === null) return null

    third = copyTeam(thirdPlaceResult.winner)
    fourth = copyTeam(thirdPlaceResult.loser)
    thirdPlaceDecidedByMatch = true
  } else {
    const semifinals = matches.filter(match => match.stage === 'semifinal')
    if (semifinals.length !== 2) return null

    const firstSemifinal = semifinals[0]
    const secondSemifinal = semifinals[1]
    if (firstSemifinal === undefined || secondSemifinal === undefined) return null

    const firstResult = decisiveResult(firstSemifinal)
    const secondResult = decisiveResult(secondSemifinal)
    if (firstResult === null || secondResult === null) return null
    if (firstResult.loser.id === secondResult.loser.id) return null

    const firstRow = findGroupRow(groups, firstResult.loser.id)
    const secondRow = findGroupRow(groups, secondResult.loser.id)
    if (firstRow === null || secondRow === null) return null

    const firstCandidate: PodiumCandidate = {
      team: firstResult.loser,
      semifinalGoalsFor: firstResult.loserGoals,
      semifinalGoalsAgainst: firstResult.winnerGoals,
      row: firstRow,
    }
    const secondCandidate: PodiumCandidate = {
      team: secondResult.loser,
      semifinalGoalsFor: secondResult.loserGoals,
      semifinalGoalsAgainst: secondResult.winnerGoals,
      row: secondRow,
    }

    const [better, worse] = compareCandidates(firstCandidate, secondCandidate) <= 0
      ? [firstCandidate, secondCandidate]
      : [secondCandidate, firstCandidate]

    third = copyTeam(better.team)
    fourth = copyTeam(worse.team)
  }

  const entries: [PodiumEntry, PodiumEntry, PodiumEntry, PodiumEntry] = [
    { rank: 1, team: copyTeam(finalResult.winner) },
    { rank: 2, team: copyTeam(finalResult.loser) },
    { rank: 3, team: third },
    { rank: 4, team: fourth },
  ]

  return { entries, thirdPlaceDecidedByMatch }
}
