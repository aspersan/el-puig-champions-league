import type { MatchDto } from '../../server/services/calendar'
import type { GroupListDto } from '../../server/services/groups'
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

export function decideTeamDrop({
  fromGroupId, toGroupId, locked, busy,
}: {
  fromGroupId: number | null
  toGroupId: number | null
  locked: boolean
  busy: boolean
}):
  | { kind: 'assign'; groupId: number }
  | { kind: 'unassign' }
  | { kind: 'noop' }
  | { kind: 'blocked'; reason: 'locked' | 'busy' } {
  if (locked) return { kind: 'blocked', reason: 'locked' }
  if (busy) return { kind: 'blocked', reason: 'busy' }
  if (fromGroupId === toGroupId) return { kind: 'noop' }
  return toGroupId === null ? { kind: 'unassign' } : { kind: 'assign', groupId: toGroupId }
}

type TeamOrder = Pick<GroupListDto['unassignedTeams'][number], 'id' | 'name'>

function compareTeamNameBytes(first: Uint8Array, second: Uint8Array) {
  for (const [index, byte] of first.entries()) {
    const other = second[index]
    if (other === undefined) return 1
    if (byte !== other) return byte - other
  }
  return first.length - second.length
}

export function teamInsertionIndex(teams: readonly TeamOrder[], team: TeamOrder) {
  // listGroups sorts by SQLite's default BINARY collation on UTF-8 TEXT, then by ID.
  const encoder = new TextEncoder()
  const name = encoder.encode(team.name)
  const index = teams.findIndex(current => {
    const nameOrder = compareTeamNameBytes(encoder.encode(current.name), name)
    return nameOrder > 0 || (nameOrder === 0 && current.id > team.id)
  })
  return index === -1 ? teams.length : index
}

export function groupIsTooSmall(teamCount: number) {
  return teamCount < 2
}

export type GroupAction = 'read' | 'create' | 'rename' | 'delete' | 'assign'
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
      if (action === 'assign') return 'Selecciona un grupo válido.'
      return describeGroupIssues(error.issues)
    case 'not_found':
      return action === 'rename' || action === 'delete'
        ? 'El grupo ya no está disponible en este torneo.'
        : 'El torneo ya no está disponible.'
    case 'duplicate_name': return 'Ya existe un grupo con ese nombre en este torneo.'
    case 'group_has_matches': return 'No se puede eliminar el grupo porque tiene partidos asociados.'
    case 'team_has_group_matches': return 'No se puede mover ni quitar este equipo porque tiene partidos de grupo.'
    case 'team_not_found':
      return 'El equipo ya no está disponible en este torneo.'
    case 'group_not_found':
      return 'El grupo ya no está disponible en este torneo.'
    case 'unauthorized': return 'La sesión ha caducado. Vuelve a iniciar sesión.'
    case 'forbidden_origin': return 'No se pudo completar la solicitud. Recarga el panel e inténtalo de nuevo.'
    default:
      if (action === 'read') return 'No se pudieron cargar los datos. Inténtalo de nuevo.'
      return 'No se pudo confirmar el guardado. Actualiza los datos antes de volver a intentarlo.'
  }
}
