import type { MatchDto } from '../../server/services/calendar'
import type { TournamentDto } from '../../server/services/tournaments'
import type { GroupStandingsDto } from '../../server/services/tournament-standings'
import type { ApiErrorBody } from '../../server/utils/http-errors'
import { buildKnockoutBracket, type KnockoutStage } from '../../server/utils/knockout'

const stages = ['quarterfinal', 'semifinal', 'third_place', 'final'] as const
export const knockoutRoundLabels = {
  quarterfinal: 'Cuartos de final',
  semifinal: 'Semifinales',
  third_place: 'Tercer puesto',
  final: 'Final',
} satisfies Record<KnockoutStage, string>

type KnockoutConfig = Pick<TournamentDto, 'knockoutStart' | 'thirdPlaceMatch'>
type QualificationGroup = Pick<GroupStandingsDto, 'complete' | 'needsManualDecision' | 'rows'>
type GenerationBlock = 'no_groups' | 'groups_incomplete' | 'unresolved_tie' | 'qualifier_count_mismatch' | 'matches_started'
export type KnockoutAction = 'generate' | 'delete' | 'pairings' | 'advance'

export function knockoutMatchTitle(stage: KnockoutStage, slot: number) {
  if (stage === 'quarterfinal') return `Cuarto de final ${slot}`
  if (stage === 'semifinal') return `Semifinal ${slot}`
  return knockoutRoundLabels[stage]
}

export function knockoutRounds(matches: readonly MatchDto[]) {
  return stages.flatMap(stage => {
    // Match IDs identify bracket slots; calendar order may change independently.
    const round = matches.filter(match => match.stage === stage).sort((a, b) => a.id - b.id)
    return round.length ? [{ stage, matches: round }] : []
  })
}

export function knockoutReadiness(
  config: KnockoutConfig,
  groups: readonly QualificationGroup[],
  matches: readonly Pick<MatchDto, 'stage' | 'status'>[],
) {
  const expected = config.knockoutStart === 'quarterfinal' ? 8 : 4
  const qualifiers = groups.flatMap(group => group.rows.filter(row => row.qualifies).map(row => row.team))
  const completeGroups = groups.filter(group => group.complete).length
  const qualificationBlocks: GenerationBlock[] = []
  if (!groups.length) qualificationBlocks.push('no_groups')
  else {
    if (completeGroups !== groups.length) qualificationBlocks.push('groups_incomplete')
    if (groups.some(group => group.needsManualDecision)) qualificationBlocks.push('unresolved_tie')
    if (qualifiers.length !== expected) qualificationBlocks.push('qualifier_count_mismatch')
  }
  const started = matches.some(match => match.stage !== 'group' && match.status !== 'scheduled')
  const generationBlocks = started ? [...qualificationBlocks, 'matches_started' as const] : qualificationBlocks

  return { expected, qualifiers, completeGroups, qualificationBlocks, generationBlocks, started }
}

export function knockoutPairingBlock(
  config: KnockoutConfig,
  readiness: ReturnType<typeof knockoutReadiness>,
  matches: readonly Pick<MatchDto, 'stage' | 'status'>[],
) {
  const bracket = matches.filter(match => match.stage !== 'group')
  if (!bracket.length) return 'no_knockout_matches'
  const expected = buildKnockoutBracket({ ...config, seedCount: readiness.expected })
  if (stages.some(stage => bracket.filter(match => match.stage === stage).length !== expected.filter(match => match.stage === stage).length)) {
    return 'bracket_incomplete'
  }
  if (readiness.qualificationBlocks.length) return readiness.qualificationBlocks[0]
  if (bracket.some(match => match.stage === config.knockoutStart && match.status !== 'scheduled')) return 'matches_started'
  if (readiness.started) return 'dependent_match_started'
}

export type PairingSide = 'homeTeamId' | 'awayTeamId'
export type PairingDraft = { matchId: number } & Record<PairingSide, number | null>

export function manualPairingDraft(matches: readonly MatchDto[], qualifiedIds: ReadonlySet<number>): PairingDraft[] {
  function qualifiedId(team: MatchDto['homeTeam']) {
    return team && qualifiedIds.has(team.id) ? team.id : null
  }
  return matches.map(match => ({
    matchId: match.id, homeTeamId: qualifiedId(match.homeTeam), awayTeamId: qualifiedId(match.awayTeam),
  }))
}

export function buildManualPairings(
  draft: readonly PairingDraft[],
  firstRound: readonly Pick<MatchDto, 'id'>[],
  qualifiedIds: ReadonlySet<number>,
) {
  if (!firstRound.length || draft.length !== firstRound.length) return null
  const matchIds = new Set(firstRound.map(match => match.id))
  const available = new Set(qualifiedIds)
  const pairings = []
  for (const { matchId, homeTeamId, awayTeamId } of draft) {
    if (homeTeamId === null || awayTeamId === null || !matchIds.delete(matchId)
      || !available.delete(homeTeamId) || !available.delete(awayTeamId)) return null
    pairings.push({ matchId, homeTeamId, awayTeamId })
  }
  return { mode: 'manual' as const, pairings }
}

export function pairingOptionDisabled(draft: readonly PairingDraft[], matchId: number, side: PairingSide, teamId: number) {
  return draft.some(row =>
    ((row.matchId !== matchId || side !== 'homeTeamId') && row.homeTeamId === teamId)
    || ((row.matchId !== matchId || side !== 'awayTeamId') && row.awayTeamId === teamId),
  )
}

export function describeKnockoutError(
  error: ApiErrorBody,
  action: KnockoutAction | 'read',
  counts?: { expected: number; actual: number },
): string {
  switch (error.error) {
    case 'invalid_id': return 'El enlace no es válido.'
    case 'not_found': return 'El torneo ya no está disponible.'
    case 'forbidden_origin': return 'No se pudo completar la solicitud. Recarga el panel e inténtalo de nuevo.'
    case 'invalid_request': return action === 'pairings'
      ? 'Revisa los cruces: completa todos los partidos y no repitas equipos.'
      : 'No se pudo consultar la clasificación. Actualiza la página.'
    case 'no_groups': return 'Crea al menos un grupo.'
    case 'groups_incomplete': return 'Finaliza todos los partidos de grupo.'
    case 'unresolved_tie': return 'Resuelve el empate que afecta a la clasificación.'
    case 'qualifier_count_mismatch': return counts && counts.actual !== counts.expected
      ? `Se necesitan exactamente ${counts.expected} equipos clasificados; hay ${counts.actual}.`
      : 'El número de equipos clasificados no coincide con la primera ronda. Revisa la configuración y actualiza los datos.'
    case 'matches_started':
      if (action === 'pairings') return 'Ya hay partidos de la primera ronda en directo o finalizados.'
      return action === 'delete'
        ? 'No se puede eliminar el cuadro: hay partidos de eliminatoria en directo o finalizados.'
        : 'No se puede sustituir el cuadro: hay partidos de eliminatoria en directo o finalizados.'
    case 'pairings_mismatch': return 'Indica un cruce para cada partido de la primera ronda.'
    case 'match_not_first_round': return 'Solo se pueden asignar cruces en la primera ronda.'
    case 'team_repeated': return 'Cada equipo solo puede aparecer una vez.'
    case 'same_team': return 'El equipo local y el visitante deben ser distintos.'
    case 'match_not_found': return 'Un partido del cuadro ya no está disponible.'
    case 'team_not_found': return 'Un equipo ya no está disponible en este torneo.'
    case 'team_not_qualified': return 'Solo puedes seleccionar equipos clasificados.'
    case 'no_knockout_matches': return action === 'pairings'
      ? 'Genera el cuadro antes de asignar los cruces.'
      : 'El torneo no tiene partidos de eliminatoria.'
    case 'bracket_incomplete': return 'El cuadro de eliminatorias está incompleto.'
    case 'round_incomplete': return 'Aún faltan resultados para actualizar los cruces.'
    case 'dependent_match_started': return action === 'pairings'
      ? 'No se pueden cambiar los cruces: hay un partido de una ronda posterior en directo o finalizado.'
      : 'Hay un partido dependiente en directo o finalizado. Corrígelo desde Control en directo antes de actualizar los cruces.'
    default: return action === 'read'
      ? 'No se pudieron cargar los datos. Inténtalo de nuevo.'
      : 'No se pudo confirmar el guardado. Actualiza los datos antes de volver a intentarlo.'
  }
}
