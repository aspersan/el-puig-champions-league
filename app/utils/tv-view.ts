import type { MatchDto, MatchTeamDto } from '../../server/services/calendar'
import type { LiveStateDto } from '../../server/services/match-live'
import type { StandingsRowDto } from '../../server/services/tournament-standings'
import type { PublicTournamentDto } from '../../server/services/tournaments'

export type TvView = 'waiting' | 'full' | 'standings' | 'upcoming' | 'champion'

export interface TvChampionResult {
  champion: MatchTeamDto
  runnerUp: MatchTeamDto
}

export function selectTvView(
  state: Pick<LiveStateDto, 'display' | 'liveMatch'>,
  champion: TvChampionResult | null = null,
): TvView {
  if (state.liveMatch) {
    if (state.display.mode === 'full' || state.display.mode === 'champion') return 'full'
    return state.display.panel
  }

  if (state.display.mode === 'champion' && champion !== null) return 'champion'
  return 'waiting'
}

/**
 * Derives the TV champion from the single final match only. It ignores manual
 * champion fields and returns null whenever the final is not decisive.
 */
export function deriveTvChampion(
  matches: readonly MatchDto[] | null | undefined,
): TvChampionResult | null {
  if (!matches) return null

  const finals = matches.filter(match => match.stage === 'final')
  if (finals.length !== 1) return null

  const final = finals[0]
  if (final === undefined) return null
  if (final.status !== 'finished') return null
  if (final.homeTeam === null || final.awayTeam === null) return null
  if (final.homeGoals === final.awayGoals) return null

  const homeWon = final.homeGoals > final.awayGoals

  return {
    champion: homeWon ? final.homeTeam : final.awayTeam,
    runnerUp: homeWon ? final.awayTeam : final.homeTeam,
  }
}

/**
 * The TV panel lists every pending match, not only the two the live feed
 * exposes. The public matches endpoint is ordered by match order, so the
 * filtered list keeps that order.
 */
export function selectTvUpcomingMatches(
  matches: readonly MatchDto[] | undefined,
  liveMatchId: number | undefined,
): MatchDto[] {
  return matches?.filter(match => match.status === 'scheduled' && match.id !== liveMatchId) ?? []
}

export function includesLiveGroupResult(match: MatchDto | null): boolean {
  return match?.stage === 'group' && match.groupId !== null
}

export function orderTvGroups<T extends { id: number }>(
  groups: readonly T[],
  liveGroupId: number | null,
): T[] {
  if (liveGroupId === null) return [...groups]

  const liveGroup = groups.find(group => group.id === liveGroupId)
  if (!liveGroup) return [...groups]

  return [liveGroup, ...groups.filter(group => group.id !== liveGroupId)]
}

type TvGroupOrder = {
  id: number
  rows: readonly Pick<StandingsRowDto, 'team' | 'position'>[]
}

export function tvStandingsChange(previous: TvGroupOrder | undefined, current: TvGroupOrder | undefined) {
  if (!previous || !current || previous.id !== current.id) return

  const reordered = previous.rows.length !== current.rows.length
    || current.rows.some((row, index) => row.team.id !== previous.rows[index]?.team.id)
  if (!reordered && current.rows.every((row, index) => row.position === previous.rows[index]?.position)) return

  const previousPositions = new Map(previous.rows.map(row => [row.team.id, row.position]))
  const promoted = new Set<number>()
  for (const { team, position } of current.rows) {
    const previousPosition = previousPositions.get(team.id)
    if (previousPosition !== undefined && position < previousPosition) promoted.add(team.id)
  }
  return { reordered, promoted }
}

export function tvQualificationNote(
  tournament: Pick<PublicTournamentDto, 'knockoutStart' | 'qualifiersPerGroup'>,
): string {
  const round = tournament.knockoutStart === 'quarterfinal' ? 'cuartos de final' : 'semifinales'
  const count = tournament.qualifiersPerGroup
  const places = count === 1 ? 'primero de grupo' : `${count} primeros de cada grupo`
  return `Acceso a ${round}: ${places}.`
}
