import type { GroupStandingsDto, StandingsRowDto, UnresolvedTieDto } from '../../server/services/tournament-standings'
import type { ApiErrorBody } from '../../server/utils/http-errors'

export const tiebreakBracketWarning =
  'Los partidos de eliminatoria ya generados no se reescriben. Revisa los cruces y vuelve a aplicarlos si el cuadro aún lo permite.'

export function tieCrossesCutoff(rows: readonly Pick<StandingsRowDto, 'qualifies'>[]) {
  return rows.some(row => row.qualifies) && rows.some(row => !row.qualifies)
}

export function tiebreakOptions(group: Pick<GroupStandingsDto, 'rows'>, tie: UnresolvedTieDto) {
  const teamIds = new Set(tie.teamIds)
  return group.rows.filter(row => teamIds.has(row.team.id)).sort((first, second) => first.position - second.position)
}

export function groupTiebreaks(group: GroupStandingsDto) {
  return group.unresolvedTies.map(tie => {
    const options = tiebreakOptions(group, tie)
    return {
      teamIds: tie.teamIds,
      options,
      actionable: group.complete && tieCrossesCutoff(options),
    }
  })
}

export function nextTiebreakChoice(
  group: GroupStandingsDto,
  previousTeamIds: readonly number[],
  chosenTeamId: number,
) {
  const remaining = new Set(previousTeamIds)
  remaining.delete(chosenTeamId)
  return groupTiebreaks(group).find(tie => tie.actionable && tie.teamIds.every(teamId => remaining.has(teamId)))
}

export function describeTiebreakError(error: ApiErrorBody) {
  switch (error.error) {
    case 'invalid_id': return 'El enlace no es válido.'
    case 'invalid_request': return 'Selecciona un equipo válido.'
    case 'unauthorized': return 'La sesión ha caducado. Vuelve a iniciar sesión.'
    case 'forbidden_origin': return 'No se pudo completar la solicitud. Recarga el panel e inténtalo de nuevo.'
    case 'not_found': return 'El torneo ya no está disponible.'
    case 'group_not_found': return 'El grupo ya no está disponible.'
    case 'team_not_found': return 'El equipo ya no está disponible en este torneo.'
    case 'team_not_in_group': return 'El equipo no pertenece a este grupo.'
    case 'group_not_complete': return 'Finaliza todos los partidos del grupo.'
    case 'no_unresolved_tie': return 'Ese equipo ya no está en un empate pendiente. Actualiza la clasificación.'
    case 'manual_tiebreak_not_configured': return 'Configura el desempate manual como último criterio del torneo.'
    default: return 'No se pudo confirmar el guardado. Actualiza los datos antes de volver a intentarlo.'
  }
}
