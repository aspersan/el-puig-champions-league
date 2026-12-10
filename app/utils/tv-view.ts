import type { MatchDto } from '../../server/services/calendar'
import type { LiveStateDto } from '../../server/services/match-live'
import type { PublicTournamentDto } from '../../server/services/tournaments'

export function selectTvView(state: Pick<LiveStateDto, 'display' | 'liveMatch'>) {
  if (!state.liveMatch) return 'waiting'
  if (state.display.mode === 'full') return 'full'
  return state.display.panel
}

export function nextMatchPopup(
  state: Pick<LiveStateDto, 'display' | 'liveMatch'> & { upcomingMatches: readonly MatchDto[] },
  localPreview: boolean,
): MatchDto | undefined {
  if (!state.display.showNextMatchPopup && !localPreview) return

  return state.upcomingMatches[state.liveMatch ? 0 : 1]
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

export function tvGroupLabel(name: string): string {
  return /^grupo(?:\s|$)/i.test(name) ? name : `Grupo ${name}`
}

export function tvQualificationNote(
  tournament: Pick<PublicTournamentDto, 'knockoutStart' | 'qualifiersPerGroup'>,
): string {
  const round = tournament.knockoutStart === 'quarterfinal' ? 'cuartos de final' : 'semifinales'
  const count = tournament.qualifiersPerGroup
  const places = count === 1 ? 'primero de grupo' : `${count} primeros de cada grupo`
  return `Acceso a ${round}: ${places}.`
}
