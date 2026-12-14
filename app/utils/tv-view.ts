import type { MatchDto } from '../../server/services/calendar'
import type { LiveStateDto } from '../../server/services/match-live'
import type { StandingsRowDto } from '../../server/services/tournament-standings'
import type { PublicTournamentDto } from '../../server/services/tournaments'

export function selectTvView(state: Pick<LiveStateDto, 'display' | 'liveMatch'>) {
  if (!state.liveMatch) return 'waiting'
  if (state.display.mode === 'full') return 'full'
  return state.display.panel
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

export function selectTvGroup(
  groups: readonly { id: number }[],
  manuallySelected: number | null,
  liveGroup: number | null,
): number | null {
  if (groups.some(group => group.id === manuallySelected)) return manuallySelected
  if (groups.some(group => group.id === liveGroup)) return liveGroup
  return groups[0]?.id ?? null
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
