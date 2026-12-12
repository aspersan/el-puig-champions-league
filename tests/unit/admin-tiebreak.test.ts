import { describe, expect, it } from 'vitest'
import type { GroupStandingsDto } from '../../server/services/tournament-standings'
import { describeTiebreakError, groupTiebreaks, nextTiebreakChoice, tiebreakOptions } from '../../app/utils/admin-tiebreak'

function group(order: number[], ties: number[][], qualifiers: number, complete = true): GroupStandingsDto {
  return {
    id: 1, name: 'Grupo de prueba', complete,
    needsManualDecision: false,
    unresolvedTies: ties.map(teamIds => ({ teamIds })),
    rows: order.map((id, index) => ({
      position: index + 1,
      team: { id, name: `Equipo ${id}`, shirtColor: null, badgePath: null },
      played: 3, won: 1, drawn: 2, lost: 0,
      goalsFor: 3, goalsAgainst: 1, goalDifference: 2, points: 5, fouls: 0,
      qualifies: index < qualifiers,
      unresolvedTie: ties.some(teamIds => teamIds.includes(id)),
    })),
  }
}

describe('admin manual tiebreaks', () => {
  it('decides whether each tie crosses the cutoff using only its own members', () => {
    const standings = group([1, 2, 3, 4, 5, 6], [[1, 2], [3, 4], [5, 6]], 3)
    expect(groupTiebreaks(standings).map(tie => tie.actionable)).toEqual([false, true, false])
    expect(groupTiebreaks({ ...standings, complete: false }).map(tie => tie.actionable)).toEqual([false, false, false])
  })

  it('builds dialog options in standings order with positions, teams and stats from the selected tie only', () => {
    const standings = group([3, 1, 2, 4], [[1, 3]], 1)
    expect(tiebreakOptions(standings, { teamIds: [1, 3] })).toMatchObject([
      { position: 1, team: { id: 3 }, points: 5, goalDifference: 2, goalsFor: 3 },
      { position: 2, team: { id: 1 }, points: 5, goalDifference: 2, goalsFor: 3 },
    ])
  })

  it('offers the remaining tied teams from refreshed standings if they still cross the cutoff', () => {
    const afterFirst = group([3, 1, 2, 4], [[1, 2]], 2)
    expect(nextTiebreakChoice(afterFirst, [1, 2, 3], 3)?.options.map(row => row.team.id)).toEqual([1, 2])
    const afterSecond = group([3, 2, 1, 4], [], 2)
    expect(nextTiebreakChoice(afterSecond, [1, 2], 2)).toBeUndefined()
  })

  it('does not continue when the remaining tie is below the cutoff or unrelated to the decision', () => {
    expect(nextTiebreakChoice(group([3, 1, 2, 4], [[1, 2]], 1), [1, 2, 3], 3)).toBeUndefined()
    expect(nextTiebreakChoice(group([3, 4, 5, 1, 2], [[4, 5], [1, 2]], 2), [1, 2, 3], 3)).toBeUndefined()
  })
})

describe('Spanish manual tiebreak errors', () => {
  it.each([
    ['invalid_id', 'El enlace no es válido.'],
    ['invalid_request', 'Selecciona un equipo válido.'],
    ['unauthorized', 'La sesión ha caducado. Vuelve a iniciar sesión.'],
    ['forbidden_origin', 'No se pudo completar la solicitud. Recarga el panel e inténtalo de nuevo.'],
    ['not_found', 'El torneo ya no está disponible.'],
    ['group_not_found', 'El grupo ya no está disponible.'],
    ['team_not_found', 'El equipo ya no está disponible en este torneo.'],
    ['team_not_in_group', 'El equipo no pertenece a este grupo.'],
    ['group_not_complete', 'Finaliza todos los partidos del grupo.'],
    ['no_unresolved_tie', 'Ese equipo ya no está en un empate pendiente. Actualiza la clasificación.'],
    ['manual_tiebreak_not_configured', 'Configura el desempate manual como último criterio del torneo.'],
    ['request_failed', 'No se pudo confirmar el guardado. Actualiza los datos antes de volver a intentarlo.'],
  ])('maps %s', (error, message) => {
    expect(describeTiebreakError({ error })).toBe(message)
  })
})
