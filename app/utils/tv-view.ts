import type { MatchDto } from '../../server/services/calendar'
import type { LiveStateDto } from '../../server/services/match-live'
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

export function tvQualificationNote(
  tournament: Pick<PublicTournamentDto, 'knockoutStart' | 'qualifiersPerGroup'>,
): string {
  const round = tournament.knockoutStart === 'quarterfinal' ? 'cuartos de final' : 'semifinales'
  const count = tournament.qualifiersPerGroup
  const places = count === 1 ? 'primero de grupo' : `${count} primeros de cada grupo`
  return `Acceso a ${round}: ${places}.`
}
