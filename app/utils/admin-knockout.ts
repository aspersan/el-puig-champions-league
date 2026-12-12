import type { MatchDto } from '../../server/services/calendar'
import type { TournamentDto } from '../../server/services/tournaments'
import type { GroupStandingsDto } from '../../server/services/tournament-standings'
import type { ApiErrorBody } from '../../server/utils/http-errors'
import { type KnockoutStage } from '../../server/utils/knockout'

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
export type KnockoutAction = 'generate' | 'delete'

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

export function describeKnockoutError(
  error: ApiErrorBody,
  action: KnockoutAction | 'read',
  counts?: { expected: number; actual: number },
): string {
  switch (error.error) {
    case 'invalid_id': return 'El enlace no es válido.'
    case 'not_found': return 'El torneo ya no está disponible.'
    case 'forbidden_origin': return 'No se pudo completar la solicitud. Recarga el panel e inténtalo de nuevo.'
    case 'no_groups': return 'Crea al menos un grupo.'
    case 'groups_incomplete': return 'Finaliza todos los partidos de grupo.'
    case 'unresolved_tie': return 'Resuelve el empate que afecta a la clasificación.'
    case 'qualifier_count_mismatch': return counts && counts.actual !== counts.expected
      ? `Se necesitan exactamente ${counts.expected} equipos clasificados; hay ${counts.actual}.`
      : 'El número de equipos clasificados no coincide con la primera ronda. Revisa la configuración y actualiza los datos.'
    case 'matches_started':
      return action === 'delete'
        ? 'No se puede eliminar el cuadro: hay partidos de eliminatoria en directo o finalizados.'
        : 'No se puede sustituir el cuadro: hay partidos de eliminatoria en directo o finalizados.'
    default: return action === 'read'
      ? 'No se pudieron cargar los datos. Inténtalo de nuevo.'
      : 'No se pudo confirmar el guardado. Actualiza los datos antes de volver a intentarlo.'
  }
}
