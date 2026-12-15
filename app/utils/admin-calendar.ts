import { z } from 'zod'
import type { MatchDto } from '../../server/services/calendar'
import type { GroupListDto } from '../../server/services/groups'
import type { TournamentDto } from '../../server/services/tournaments'
import type { ApiErrorBody, ApiIssue } from '../../server/utils/http-errors'
import { DEFAULT_TOURNAMENT_TIMEZONE, estimateScheduledTimes } from '../../server/utils/schedule-times'
import { tournamentUpdateSchema } from '../../server/validation/tournament'
import { groupIsTooSmall } from './admin-groups'
import { groupSchedule, tournamentDate } from './public-tournament'

export const CALENDAR_TIME_ZONE = DEFAULT_TOURNAMENT_TIMEZONE
const madridDateTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: CALENDAR_TIME_ZONE,
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})

export type TimingSettings = Pick<TournamentDto, 'date' | 'startTime' | 'durationGroupMin' | 'breakBetweenMin'>
export type TimingForm = {
  date: string
  startTime: string
  durationGroupMin: string
  breakBetweenMin: string
}
export type TimingErrors = Partial<Record<keyof TimingForm, string>>
export type LocalKickoff = { date: string; time: string }
type FieldIssue = Pick<ApiIssue, 'code'> & { path: string | readonly PropertyKey[] }

export const timingFieldMessages = {
  date: 'Introduce una fecha válida.',
  startTime: 'Introduce una hora válida.',
  durationGroupMin: 'Introduce una duración de entre 1 y 240 minutos.',
  breakBetweenMin: 'Introduce una pausa de entre 0 y 120 minutos.',
} satisfies Record<keyof TimingForm, string>

const timingPatchSchema = z.strictObject({
  date: tournamentUpdateSchema.shape.date,
  startTime: tournamentUpdateSchema.shape.startTime,
  durationGroupMin: tournamentUpdateSchema.shape.durationGroupMin,
  breakBetweenMin: tournamentUpdateSchema.shape.breakBetweenMin,
})

export function timingForm(settings?: TimingSettings): TimingForm {
  return {
    date: settings?.date ?? '',
    startTime: settings?.startTime ?? '',
    durationGroupMin: String(settings?.durationGroupMin ?? ''),
    breakBetweenMin: String(settings?.breakBetweenMin ?? 0),
  }
}

function minutes(value: string) {
  const trimmed = value.trim()
  return trimmed === '' ? null : Number(trimmed)
}

export function buildTimingPatch(form: TimingForm, saved: TimingSettings) {
  const date = form.date.trim() || null
  const startTime = form.startTime.trim() || null
  const durationGroupMin = minutes(form.durationGroupMin)
  const breakBetweenMin = minutes(form.breakBetweenMin)
  return timingPatchSchema.safeParse({
    ...(date !== saved.date && { date }),
    ...(startTime !== saved.startTime && { startTime }),
    ...(durationGroupMin !== saved.durationGroupMin && { durationGroupMin }),
    ...(breakBetweenMin !== saved.breakBetweenMin && { breakBetweenMin }),
  })
}

export function describeTimingIssues(issues: readonly FieldIssue[] = []) {
  const fields: TimingErrors = {}
  for (const issue of issues) {
    const path = typeof issue.path === 'string' ? issue.path : issue.path.join('.')
    if (issue.code === 'unrecognized_keys') continue
    for (const field of Object.keys(timingFieldMessages) as (keyof TimingForm)[]) {
      if (field === path) fields[field] = timingFieldMessages[field]
    }
  }
  return { fields, message: Object.keys(fields).length ? 'Revisa los campos indicados.' : 'Revisa los datos del formulario.' }
}

export function timingReady(settings: TimingSettings) {
  return settings.date !== null && settings.startTime !== null && settings.durationGroupMin !== null
}

export function calendarFixtureLocks(matches: readonly Pick<MatchDto, 'stage' | 'status'>[]) {
  return {
    groupMatchesStarted: matches.some(match => match.stage === 'group' && match.status !== 'scheduled'),
    hasKnockoutMatches: matches.some(match => match.stage !== 'group'),
  }
}

export function calendarGenerationBlocks(groups: GroupListDto, locks: ReturnType<typeof calendarFixtureLocks>) {
  const errors = []
  if (!groups.groups.length) errors.push('no_groups')
  if (groups.unassignedTeams.length) errors.push('unassigned_teams')
  if (groups.groups.some(group => groupIsTooSmall(group.teams.length))) errors.push('group_too_small')
  if (locks.groupMatchesStarted) errors.push('matches_started')
  if (locks.hasKnockoutMatches) errors.push('knockout_matches_exist')
  return errors
}

export function calendarRounds(matches: readonly MatchDto[]) {
  const { rounds, byRound } = groupSchedule(matches)
  return rounds.map(number => ({ number, matches: byRound.get(number) ?? [] }))
}

export function calendarKnockoutRounds(matches: readonly MatchDto[]) {
  // The calendar uses display order, independent of how the bracket identifies its slots.
  return groupSchedule(matches).phases.filter(phase => phase.stage !== 'group')
}

export function publicationBlock(matches: readonly Pick<MatchDto, 'stage' | 'scheduledAt'>[]) {
  const groups = matches.filter(match => match.stage === 'group')
  if (!groups.length) return 'Genera el calendario de grupos antes de publicar.'
  if (groups.some(match => match.scheduledAt === null)) return 'Asigna una hora a todos los partidos de grupo antes de publicar.'
  return ''
}

export function recalculationMessage(count: number) {
  return count === 1
    ? 'Se recalculará la hora de 1 partido programado.'
    : `Se recalcularán las horas de ${count} partidos programados.`
}

export function recalculationClearedMessage(count: number) {
  return count === 1
    ? '1 partido se quedará sin hora porque falta alguna duración.'
    : `${count} partidos se quedarán sin hora porque falta alguna duración.`
}

export function kickoffToLocal(instant: string | null): LocalKickoff {
  if (instant === null) return { date: '', time: '' }
  const parts = madridDateTime.formatToParts(new Date(instant))
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(item => item.type === type)?.value ?? ''
  return {
    date: `${part('year').padStart(4, '0')}-${part('month')}-${part('day')}`,
    time: `${part('hour')}:${part('minute')}`,
  }
}

export function localKickoffToUtc({ date, time }: LocalKickoff):
  { ok: true; scheduledAt: string | null } | { ok: false; message: string } {
  if (!date && !time) return { ok: true, scheduledAt: null }
  if (!tournamentUpdateSchema.safeParse({ date, startTime: time }).success) {
    return { ok: false, message: 'Introduce una fecha y hora válidas.' }
  }

  // Use the generator's earlier instant for repeated clock times. A skipped
  // wall time cannot be saved as entered, so don't silently shift a manual edit.
  const [instant] = estimateScheduledTimes(1, {
    date, startTime: time, durationMinutes: 1, breakMinutes: 0, timezone: CALENDAR_TIME_ZONE,
  })
  if (instant) {
    const resolved = kickoffToLocal(instant)
    if (resolved.date === date && resolved.time === time) return { ok: true, scheduledAt: instant }
  }
  return { ok: false, message: 'Esa hora no existe en la zona horaria del torneo en esa fecha.' }
}

export function kickoffLabel(instant: string | null, tournamentDay: string | null) {
  if (instant === null) return 'Sin hora'
  const { date, time } = kickoffToLocal(instant)
  return date === tournamentDay ? time : `${tournamentDate(date)} · ${time}`
}

export type CalendarAction = 'read' | 'settings' | 'generate' | 'delete' | 'time' | 'publish' | 'recalculate'

export function describeCalendarError(error: ApiErrorBody, action: CalendarAction): string {
  switch (error.error) {
    case 'invalid_id': return 'El enlace no es válido.'
    case 'invalid_request':
      if (action === 'time') return 'Introduce una fecha y hora válidas.'
      if (action === 'publish') return 'No se pudo validar el estado del torneo.'
      return describeTimingIssues(error.issues).message
    case 'not_found':
      return action === 'time' ? 'El torneo o el partido ya no está disponible.' : 'El torneo ya no está disponible.'
    case 'no_groups': return 'Crea al menos un grupo.'
    case 'unassigned_teams': return 'Asigna todos los equipos a un grupo.'
    case 'group_too_small': return 'Cada grupo debe tener al menos dos equipos.'
    case 'no_calendar': return 'Todavía no hay partidos que recalcular.'
    case 'timing_incomplete': return 'Completa la fecha, la hora de inicio y la duración de partido antes de recalcular las horas.'
    case 'matches_started':
      return action === 'delete'
        ? 'No se puede eliminar el calendario: hay partidos de grupo en directo o finalizados.'
        : 'No se puede regenerar el calendario: hay partidos de grupo en directo o finalizados.'
    case 'knockout_matches_exist':
      return action === 'generate'
        ? 'No se puede generar el calendario de grupos mientras existan partidos de eliminatoria.'
        : 'No se puede cambiar la configuración de eliminatorias mientras exista un cuadro.'
    case 'match_not_editable': return 'Solo se puede editar un partido programado.'
    case 'team_not_found': return 'Uno de los equipos no pertenece a este torneo o ya no está disponible.'
    case 'team_not_in_group': return 'Los dos equipos deben pertenecer al grupo del partido.'
    case 'same_team': return 'El equipo local y el visitante deben ser distintos.'
    case 'teams_required': return 'El partido de grupo necesita dos equipos.'
    case 'unauthorized': return 'La sesión ha caducado. Vuelve a iniciar sesión.'
    case 'forbidden_origin': return 'No se pudo completar la solicitud. Recarga el panel e inténtalo de nuevo.'
    default:
      return action === 'read'
        ? 'No se pudieron cargar los datos. Inténtalo de nuevo.'
        : 'No se pudo confirmar el guardado. Actualiza los datos antes de volver a intentarlo.'
  }
}
