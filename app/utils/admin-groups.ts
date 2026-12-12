import type { MatchDto } from '../../server/services/calendar'
import type { ApiErrorBody, ApiIssue } from '../../server/utils/http-errors'
import { groupCreateSchema } from '../../server/validation/group'

export function buildGroupName(name: string) {
  return groupCreateSchema.safeParse({ name })
}

export function groupFixtureLocks(matches: readonly Pick<MatchDto, 'stage' | 'groupId' | 'homeTeam' | 'awayTeam'>[]) {
  const groups = new Set<number>()
  const teams = new Set<number>()
  let hasGroupMatches = false

  for (const match of matches) {
    if (match.groupId !== null) groups.add(match.groupId)
    if (match.stage !== 'group') continue
    hasGroupMatches = true
    if (match.homeTeam) teams.add(match.homeTeam.id)
    if (match.awayTeam) teams.add(match.awayTeam.id)
  }

  return { groups, teams, hasGroupMatches }
}

export function groupIsTooSmall(teamCount: number) {
  return teamCount < 2
}

export type GroupAction = 'read' | 'create' | 'rename' | 'delete'
type FieldIssue = Pick<ApiIssue, 'code'> & { path: string | readonly PropertyKey[] }

export function describeGroupIssues(issues: readonly FieldIssue[] = []) {
  const hasNameIssue = issues.some(issue =>
    issue.code !== 'unrecognized_keys' && (typeof issue.path === 'string' ? issue.path : issue.path.join('.')) === 'name',
  )
  return hasNameIssue
    ? 'Introduce un nombre de entre 1 y 40 caracteres.'
    : 'Revisa los datos del formulario.'
}

export function describeGroupError(error: ApiErrorBody, action: GroupAction): string {
  switch (error.error) {
    case 'invalid_id': return 'El enlace no es válido.'
    case 'invalid_request':
      return describeGroupIssues(error.issues)
    case 'not_found':
      return action === 'rename' || action === 'delete'
        ? 'El grupo ya no está disponible en este torneo.'
        : 'El torneo ya no está disponible.'
    case 'duplicate_name': return 'Ya existe un grupo con ese nombre en este torneo.'
    case 'group_has_matches': return 'No se puede eliminar el grupo porque tiene partidos asociados.'
    case 'unauthorized': return 'La sesión ha caducado. Vuelve a iniciar sesión.'
    case 'forbidden_origin': return 'No se pudo completar la solicitud. Recarga el panel e inténtalo de nuevo.'
    default:
      if (action === 'read') return 'No se pudieron cargar los datos. Inténtalo de nuevo.'
      return 'No se pudo confirmar el guardado. Actualiza los datos antes de volver a intentarlo.'
  }
}
