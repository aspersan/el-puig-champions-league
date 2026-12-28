import type { MatchDto } from '../../server/services/calendar'
import type { AdminTournamentListDto, TournamentDto } from '../../server/services/tournaments'
import type { ApiErrorBody, ApiIssue } from '../../server/utils/http-errors'
import { tournamentCreateSchema, tournamentDuplicateSchema, tournamentUpdateSchema } from '../../server/validation/tournament'

export const tournamentStatusLabels = {
  draft: 'Borrador',
  in_progress: 'En curso',
  finished: 'Finalizado',
} satisfies Record<TournamentDto['status'], string>

export type AdminTournamentListItem = AdminTournamentListDto['tournaments'][number]
export type AdminTournamentSection = 'equipos' | 'grupos' | 'calendario' | 'eliminatorias'

export function adminTournamentPath(section: AdminTournamentSection, tournamentId: number) {
  return `/admin/${section}/${tournamentId}`
}

export function tournamentSelectionBadge(
  edition: Pick<AdminTournamentListItem, 'id' | 'isActive'>,
  defaultTournamentId: number | null,
) {
  if (edition.isActive) return 'Activo'
  if (edition.id === defaultTournamentId) return 'Predeterminado'
}

export function recoveredTournamentId(defaultId: number | null, unavailableId: string) {
  return defaultId !== null && String(defaultId) !== unavailableId ? defaultId : null
}

export const tiebreakerLabels = {
  points: 'Puntos',
  head_to_head: 'Enfrentamiento directo',
  goal_difference: 'Diferencia de goles',
  goals_for: 'Goles a favor',
  fair_play: 'Juego limpio (menos faltas)',
  manual: 'Desempate manual',
} satisfies Record<TournamentDto['tiebreakers'][number], string>

export function tournamentForm(tournament: TournamentDto) {
  return {
    name: tournament.name,
    year: String(tournament.year ?? ''),
    location: tournament.location ?? '',
    date: tournament.date ?? '',
    startTime: tournament.startTime ?? '',
    durationGroupMin: String(tournament.durationGroupMin ?? ''),
    durationQuarterfinalMin: String(tournament.durationQuarterfinalMin ?? ''),
    durationSemifinalMin: String(tournament.durationSemifinalMin ?? ''),
    durationThirdPlaceMin: String(tournament.durationThirdPlaceMin ?? ''),
    durationFinalMin: String(tournament.durationFinalMin ?? ''),
    breakBetweenMin: String(tournament.breakBetweenMin),
    pointsWin: String(tournament.pointsWin),
    pointsDraw: String(tournament.pointsDraw),
    pointsLoss: String(tournament.pointsLoss),
    qualifiersPerGroup: String(tournament.qualifiersPerGroup),
    knockoutStart: tournament.knockoutStart,
    thirdPlaceMatch: tournament.thirdPlaceMatch,
  }
}

export type TournamentForm = ReturnType<typeof tournamentForm>
type Field = keyof TournamentForm
type FieldErrors = Partial<Record<Field, string>>
type FieldIssue = Pick<ApiIssue, 'code'> & { path: string | readonly PropertyKey[] }
export type TournamentAction = 'create' | 'settings' | 'finish' | 'reopen' | 'delete' | 'setActive' | 'duplicate'
const duplicateNameSuffix = ' (copia)'

const durationMessage = 'Introduce una duración de entre 1 y 240 minutos.'
const pointsMessage = 'Introduce un número entero entre 0 y 20.'
const fieldMessages = {
  name: 'Introduce un nombre de entre 1 y 100 caracteres.',
  year: 'Introduce un año entre 1900 y 2200.',
  location: 'El lugar no puede superar los 100 caracteres.',
  date: 'Introduce una fecha válida.',
  startTime: 'Introduce una hora válida.',
  durationGroupMin: durationMessage,
  durationQuarterfinalMin: durationMessage,
  durationSemifinalMin: durationMessage,
  durationThirdPlaceMin: durationMessage,
  durationFinalMin: durationMessage,
  breakBetweenMin: 'Introduce una pausa de entre 0 y 120 minutos.',
  pointsWin: pointsMessage,
  pointsDraw: pointsMessage,
  pointsLoss: pointsMessage,
  qualifiersPerGroup: 'Introduce entre 1 y 16 clasificados por grupo.',
  knockoutStart: 'Selecciona cuartos de final o semifinales.',
  thirdPlaceMatch: 'Indica si se juega el tercer puesto.',
} satisfies Record<Field, string>

export const knockoutSettingsLockedMessage =
  'No se puede cambiar esta configuración mientras exista un cuadro de eliminatorias.'

export function tournamentFormChanged(form: TournamentForm, saved: TournamentDto) {
  const baseline = tournamentForm(saved)
  return Object.entries(baseline).some(([field, value]) => form[field as Field] !== value)
}

function optionalNumber(value: string) {
  return value.trim() === '' ? null : Number(value)
}

export function buildTournamentCreate(name: string) {
  // Use the server's name validation without expanding its defaults into the request.
  return tournamentCreateSchema.pick({ name: true }).safeParse({ name })
}

export function defaultDuplicateName(name: string) {
  const base = name.trim()
  let truncated = base.slice(0, 100 - duplicateNameSuffix.length)
  const lastCode = truncated.charCodeAt(truncated.length - 1)
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) truncated = truncated.slice(0, -1)
  return `${truncated.trimEnd()}${duplicateNameSuffix}`
}

export function buildTournamentDuplicate(name: string, date: string) {
  const trimmedDate = date.trim()
  return tournamentDuplicateSchema.safeParse({
    name: name.trim(),
    date: trimmedDate === '' ? null : trimmedDate,
  })
}

export function buildTournamentPatch(form: TournamentForm, saved: TournamentDto) {
  const normalized = {
    name: form.name.trim(),
    year: optionalNumber(form.year),
    location: form.location.trim() || null,
    date: form.date.trim() || null,
    startTime: form.startTime.trim() || null,
    durationGroupMin: optionalNumber(form.durationGroupMin),
    durationQuarterfinalMin: optionalNumber(form.durationQuarterfinalMin),
    durationSemifinalMin: optionalNumber(form.durationSemifinalMin),
    durationThirdPlaceMin: optionalNumber(form.durationThirdPlaceMin),
    durationFinalMin: optionalNumber(form.durationFinalMin),
    breakBetweenMin: optionalNumber(form.breakBetweenMin),
    pointsWin: optionalNumber(form.pointsWin),
    pointsDraw: optionalNumber(form.pointsDraw),
    pointsLoss: optionalNumber(form.pointsLoss),
    qualifiersPerGroup: optionalNumber(form.qualifiersPerGroup),
    knockoutStart: form.knockoutStart,
    thirdPlaceMatch: form.thirdPlaceMatch,
  } satisfies Record<Field, unknown>
  const changed = Object.entries(normalized).filter(([field, value]) => value !== saved[field as Field])
  return changed.length
    ? tournamentUpdateSchema.safeParse(Object.fromEntries(changed))
    : { success: true as const, data: null }
}

export function describeTournamentIssues(issues: readonly FieldIssue[] = []) {
  const fields: FieldErrors = {}
  for (const issue of issues) {
    const path = typeof issue.path === 'string' ? issue.path : issue.path.join('.')
    if (issue.code !== 'unrecognized_keys' && Object.hasOwn(fieldMessages, path)) {
      const field = path as Field
      fields[field] = fieldMessages[field]
    }
  }
  return {
    fields,
    message: Object.keys(fields).length ? 'Revisa los campos indicados.' : 'Revisa los datos del formulario.',
  }
}

export function describeTournamentError(error: ApiErrorBody, action: TournamentAction | 'read') {
  if (action === 'setActive') {
    switch (error.error) {
      case 'invalid_request': return 'Selecciona un torneo válido.'
      case 'not_found': return 'El torneo ya no está disponible. Actualiza la lista.'
      case 'unauthorized': return 'La sesión ha caducado. Vuelve a iniciar sesión.'
      default: return 'No se pudo confirmar el cambio. Actualiza la lista antes de volver a intentarlo.'
    }
  }

  if (action === 'duplicate') {
    switch (error.error) {
      case 'invalid_id': return 'El enlace no es válido.'
      case 'not_found': return 'El torneo ya no está disponible.'
      case 'invalid_request': return describeTournamentIssues(error.issues).message
      case 'unauthorized': return 'La sesión ha caducado. Vuelve a iniciar sesión.'
      case 'forbidden_origin': return 'No se pudo completar la solicitud. Recarga el panel e inténtalo de nuevo.'
      default: return 'No se pudo duplicar el torneo. Inténtalo de nuevo.'
    }
  }

  switch (error.error) {
    case 'invalid_id': return 'El enlace no es válido.'
    case 'not_found': return 'El torneo ya no está disponible.'
    case 'name_mismatch': return 'El nombre no coincide con el del torneo.'
    case 'knockout_matches_exist': return knockoutSettingsLockedMessage
    case 'forbidden_origin': return 'No se pudo completar la solicitud. Recarga el panel e inténtalo de nuevo.'
    case 'invalid_request':
      if (action === 'finish' || action === 'reopen') return 'No se pudo validar el estado del torneo.'
      if (action === 'delete') return 'Escribe el nombre del torneo para confirmar.'
      return describeTournamentIssues(error.issues).message
    default:
      return action === 'read'
        ? 'No se pudieron cargar los datos. Inténtalo de nuevo.'
        : 'No se pudo confirmar el guardado. Actualiza los datos antes de volver a intentarlo.'
  }
}

export function tournamentCloseBlock(matches: readonly Pick<MatchDto, 'stage' | 'status'>[]) {
  if (!matches.some(match => match.stage === 'final')) {
    return 'El torneo aún no tiene un partido de final.'
  }
  if (matches.some(match => match.stage === 'final' && match.status !== 'finished')) {
    return 'Finaliza el partido de la final antes de cerrar el torneo.'
  }
  if (matches.some(match => match.status !== 'finished')) {
    return 'Finaliza todos los partidos pendientes antes de cerrar el torneo.'
  }
  return ''
}

export function canOfferTournamentClose(
  status: TournamentDto['status'],
  matches: readonly Pick<MatchDto, 'stage' | 'status'>[],
): boolean {
  return status === 'in_progress' && tournamentCloseBlock(matches) === ''
}

export function tournamentResult(
  tournament: Pick<TournamentDto, 'championName' | 'runnerUpName'>,
  matches: readonly MatchDto[],
) {
  const final = matches.find(match => match.stage === 'final')
  if (!final) return { champion: tournament.championName, runnerUp: tournament.runnerUpName }
  if (final.status !== 'finished' || final.homeGoals === final.awayGoals) return

  const homeWon = final.homeGoals > final.awayGoals
  return {
    champion: (homeWon ? final.homeTeam : final.awayTeam)?.name ?? null,
    runnerUp: (homeWon ? final.awayTeam : final.homeTeam)?.name ?? null,
  }
}
