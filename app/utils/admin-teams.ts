import type { TournamentDto } from '../../server/services/tournaments'
import type { TeamDto } from '../../server/services/teams'
import type { ApiErrorBody, ApiIssue } from '../../server/utils/http-errors'
import { teamCreateSchema, type TeamCreateInput, type TeamUpdateInput } from '../../server/validation/team'

export type TeamForm = Record<keyof TeamCreateInput, string>
export type TeamFieldErrors = Partial<Record<keyof TeamForm, string>>
type StoredTeamDetails = Pick<TeamDto, keyof TeamForm>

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

export function describeTeamIssues(issues: readonly FieldIssue[] = []) {
  const fields: TeamFieldErrors = {}
  let hasUnknownIssue = !issues.length
  for (const issue of issues) {
    const path = typeof issue.path === 'string' ? issue.path : issue.path.join('.')
    if (Object.hasOwn(fieldMessages, path) && issue.code !== 'unrecognized_keys') {
      const field = path as keyof TeamForm
      fields[field] = fieldMessages[field]
    } else {
      hasUnknownIssue = true
    }
  }
  return {
    fields,
    message: hasUnknownIssue
      ? 'No se pudieron validar los datos. Revisa el formulario.'
      : 'Revisa los campos indicados.',
  }
}

export function describeTeamError(
  error: ApiErrorBody,
  context: 'tournament' | 'team',
  action: 'read' | 'write',
): { message: string; fields?: TeamFieldErrors } {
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
