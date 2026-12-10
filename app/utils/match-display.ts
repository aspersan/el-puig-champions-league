import type { MatchTeamDto } from '../../server/services/calendar'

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
