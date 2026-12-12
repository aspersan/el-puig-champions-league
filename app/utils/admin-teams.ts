import type { TournamentDto } from '../../server/services/tournaments'
import type { TeamDto, TeamPlayerDto } from '../../server/services/teams'
import type { ApiErrorBody, ApiIssue } from '../../server/utils/http-errors'
import { rosterSchema, teamCreateSchema, type RosterInput, type TeamCreateInput, type TeamCreateWithRosterInput, type TeamUpdateInput } from '../../server/validation/team'

export type TeamForm = Record<keyof TeamCreateInput, string>
export type TeamFieldErrors = Partial<Record<keyof TeamForm, string>>
type StoredTeamDetails = Pick<TeamDto, keyof TeamForm>

export const MAX_TEAM_PLAYERS = 12

export type RosterRow = { key: symbol; name: string; isCaptain: boolean }
export type RosterErrors = { captain?: string; players: Partial<Record<number, string>>; limit?: string }
export type TeamValidationErrors = { fields: TeamFieldErrors; roster?: RosterErrors; message: string }

export function rosterDraft(players: readonly TeamPlayerDto[]): RosterRow[] {
  return players.map(({ name, isCaptain }) => ({ key: Symbol(), name, isCaptain }))
}

export function setRosterCaptain(rows: readonly RosterRow[], key: symbol): RosterRow[] {
  const index = rows.findIndex(row => row.key === key)
  const player = rows[index]
  if (!player || player.isCaptain) return [...rows]

  const next = [...rows]
  const promoted = { ...player, isCaptain: true }
  const captain = next[0]
  if (captain?.isCaptain) {
    next[index] = { ...captain, isCaptain: false }
    next[0] = promoted
  } else {
    next.splice(index, 1)
    next.unshift(promoted)
  }
  return next
}

export function rosterChanged(rows: readonly RosterRow[], saved: readonly TeamPlayerDto[]): boolean {
  return rows.length !== saved.length || rows.some((row, index) => {
    const player = saved[index]
    return row.name !== player?.name || row.isCaptain !== player.isCaptain
  })
}

export function buildRosterPayload(rows: readonly RosterRow[]):
  { success: true; data: RosterInput } | { success: false; issues: FieldIssue[] } {
  const captain = rows.find(row => row.isCaptain)?.name ?? null
  const result = rosterSchema.safeParse({
    captain,
    players: rows.filter(row => !row.isCaptain).map(row => row.name),
  })
  const issues: FieldIssue[] = result.success ? [] : [...result.error.issues]
  // An existing captain row must have a name. Removing the row clears the captain.
  if (captain !== null && !captain.trim()) issues.push({ path: ['captain'], code: 'too_small' })
  return result.success && !issues.length
    ? { success: true, data: result.data }
    : { success: false, issues }
}

export function withInitialRoster(team: TeamCreateInput, roster: RosterInput): TeamCreateWithRosterInput {
  return roster.captain !== null || roster.players.length ? { ...team, roster } : team
}

export function teamForm(team?: StoredTeamDetails): TeamForm {
  return {
    name: team?.name ?? '',
    shirtColor: team?.shirtColor ?? '',
    cycle: team?.cycle ?? '',
    captainEmail: team?.captainEmail ?? '',
  }
}

export function buildTeamCreate(form: TeamForm) {
  return teamCreateSchema.safeParse(form)
}

export function buildTeamPatch(current: TeamCreateInput, original: StoredTeamDetails): Partial<TeamUpdateInput> {
  return {
    ...(current.name !== original.name && { name: current.name }),
    ...(current.shirtColor !== original.shirtColor && { shirtColor: current.shirtColor }),
    ...(current.cycle !== original.cycle && { cycle: current.cycle }),
    ...(current.captainEmail !== original.captainEmail && { captainEmail: current.captainEmail }),
  }
}

const fieldMessages = {
  name: 'Introduce un nombre de entre 1 y 60 caracteres.',
  shirtColor: 'Selecciona un color de la lista.',
  cycle: 'El ciclo no puede superar los 80 caracteres.',
  captainEmail: 'Introduce un correo válido de hasta 254 caracteres.',
} satisfies Record<keyof TeamForm, string>

type FieldIssue = Pick<ApiIssue, 'code'> & { path: string | readonly PropertyKey[] }

export function describeTeamIssues(issues: readonly FieldIssue[] = []): TeamValidationErrors {
  const fields: TeamFieldErrors = {}
  const roster: RosterErrors = { players: {} }
  let hasRosterIssue = false
  let hasUnknownIssue = !issues.length
  for (const issue of issues) {
    const path = typeof issue.path === 'string' ? issue.path : issue.path.join('.')
    if (issue.code === 'unrecognized_keys') {
      hasUnknownIssue = true
    } else if (Object.hasOwn(fieldMessages, path)) {
      const field = path as keyof TeamForm
      fields[field] = fieldMessages[field]
    } else if (path === 'captain' || path === 'roster.captain') {
      roster.captain = fieldMessages.name
      hasRosterIssue = true
    } else if ((path === 'players' || path === 'roster.players') && issue.code === 'custom') {
      roster.limit = 'La plantilla admite hasta 12 jugadores, incluido el capitán.'
      hasRosterIssue = true
    } else {
      const row = /^(?:roster\.)?players\.(0|[1-9]\d*)$/.exec(path)
      if (row) {
        roster.players[Number(row[1])] = issue.code === 'custom' ? 'Este nombre ya está en la plantilla.' : fieldMessages.name
        hasRosterIssue = true
      } else {
        hasUnknownIssue = true
      }
    }
  }
  return {
    fields,
    ...(hasRosterIssue && { roster }),
    message: hasUnknownIssue
      ? 'No se pudieron validar los datos. Revisa el formulario.'
      : 'Revisa los campos indicados.',
  }
}

export function describeTeamError(
  error: ApiErrorBody,
  context: 'tournament' | 'team',
  action: 'read' | 'write',
): { message: string; fields?: TeamFieldErrors; roster?: RosterErrors } {
  switch (error.error) {
    case 'invalid_id':
      return { message: 'El enlace del torneo o del equipo no es válido.' }
    case 'invalid_request':
      return describeTeamIssues(error.issues)
    case 'not_found':
      return { message: context === 'team'
        ? 'El equipo ya no está disponible en este torneo.'
        : 'El torneo ya no está disponible.' }
    case 'duplicate_name':
      return {
        message: 'Revisa los campos indicados.',
        fields: { name: 'Ya existe un equipo con ese nombre en este torneo.' },
      }
    case 'team_has_matches':
      return { message: 'No se puede eliminar el equipo porque tiene partidos asociados. Antes deben eliminarse o reasignarse esos partidos donde esté permitido.' }
    case 'forbidden_origin':
      return { message: 'No se pudo completar la solicitud. Recarga el panel e inténtalo de nuevo.' }
    default:
      return { message: action === 'read'
        ? 'No se pudieron cargar los datos. Inténtalo de nuevo.'
        : 'No se pudo confirmar el guardado. Comprueba los datos antes de volver a intentarlo.' }
  }
}

export function filterTeams<T extends { name: string }>(teams: readonly T[], query: string): T[] {
  const search = query.trim().toLowerCase()
  return teams.filter(team => team.name.toLowerCase().includes(search))
}

export function isTeamRouteId(id: string): boolean {
  return /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id))
}

// The admin endpoint already sorts by date (undated last) and then by ID, descending.
export function defaultTeamTournament(tournaments: readonly Pick<TournamentDto, 'id' | 'status'>[]) {
  return tournaments.find(tournament => tournament.status === 'in_progress')
    ?? tournaments.find(tournament => tournament.status === 'finished')
}
