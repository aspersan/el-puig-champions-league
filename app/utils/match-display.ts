import type { MatchStage, MatchTeamDto } from '../../server/services/calendar'

export const matchStageLabels: Record<MatchStage, string> = {
  group: 'Fase de grupos',
  quarterfinal: 'Cuartos de final',
  semifinal: 'Semifinal',
  third_place: 'Tercer puesto',
  final: 'Final',
}

export function matchSideName(team: Pick<MatchTeamDto, 'name'> | null, label: string | null): string {
  return team?.name ?? label ?? 'Por determinar'
}

export function estimatedMatchTime(scheduledAt: string | null, timeZone: string): string | null {
  if (scheduledAt === null) return null

  return new Intl.DateTimeFormat('es-ES', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone,
  }).format(new Date(scheduledAt))
}
