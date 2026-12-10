import type { MatchDto, MatchStage } from '../../server/services/calendar'
import type { PublicTournamentDto } from '../../server/services/tournaments'

const phases: readonly { stage: MatchStage; label: string }[] = [
  { stage: 'group', label: 'Fase de grupos' },
  { stage: 'quarterfinal', label: 'Cuartos' },
  { stage: 'semifinal', label: 'Semifinales' },
  { stage: 'third_place', label: 'Tercer puesto' },
  { stage: 'final', label: 'Final' },
]

export function groupSchedule(matches: readonly MatchDto[]) {
  const sorted = [...matches].sort((a, b) => a.matchOrder - b.matchOrder || a.id - b.id)
  const byPhase = phases
    .map(phase => ({ ...phase, matches: sorted.filter(match => match.stage === phase.stage) }))
    .filter(phase => phase.stage === 'group' || phase.matches.length)

  const byRound = new Map<number | null, MatchDto[]>()
  for (const match of sorted) {
    if (match.stage !== 'group') continue

    const round = byRound.get(match.roundNumber)
    if (round) round.push(match)
    else byRound.set(match.roundNumber, [match])
  }
  const rounds = [...byRound.keys()].sort((a, b) => (a ?? Infinity) - (b ?? Infinity))
  return { phases: byPhase, rounds, byRound }
}

export function tournamentChampion(final: MatchDto | undefined, recordedChampion: string | null): string | null {
  if (!final) return recordedChampion
  if (final.status !== 'finished') return null

  if (final.homeGoals > final.awayGoals) return final.homeTeam?.name ?? recordedChampion
  if (final.awayGoals > final.homeGoals) return final.awayTeam?.name ?? recordedChampion
  return recordedChampion
}

export function formatGroupLabel(name: string): string {
  return /^grupo(?:\s|$)/i.test(name) ? name : `Grupo ${name}`
}

export function standingsSubtitle(
  tournament: Pick<PublicTournamentDto, 'knockoutStart' | 'qualifiersPerGroup'>,
  liveGroup?: string,
): string {
  const round = tournament.knockoutStart === 'quarterfinal' ? 'cuartos de final' : 'semifinales'
  const count = tournament.qualifiersPerGroup
  const teams = count === 1 ? 'Los líderes' : `Los ${count} primeros de cada grupo`
  const base = `${teams} avanzan a ${round}`
  return liveGroup ? `${base} · ${formatGroupLabel(liveGroup)} actualizado con el partido en curso` : base
}

export function tournamentDate(date: string | null): string | undefined {
  if (!date) return

  return new Intl.DateTimeFormat('es-ES', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(date))
}
