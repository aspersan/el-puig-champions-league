import { describe, expect, it } from 'vitest'
import type { MatchDto } from '../../server/services/calendar'
import type { GroupStandingsDto } from '../../server/services/tournament-standings'
import {
  buildManualPairings, describeKnockoutError, knockoutMatchTitle, knockoutPairingBlock,
  knockoutReadiness, knockoutRounds, manualPairingDraft, pairingOptionDisabled, type PairingDraft,
} from '../../app/utils/admin-knockout'

const semifinal = { knockoutStart: 'semifinal', thirdPlaceMatch: false } as const
const quarterfinal = { knockoutStart: 'quarterfinal', thirdPlaceMatch: true } as const

function team(id: number) {
  return { id, name: `Equipo ${id}`, shirtColor: null, badgePath: null }
}

function groups(qualifiers: number, complete = true, count = 4): GroupStandingsDto[] {
  return Array.from({ length: count }, (_, index) => ({
    id: index + 1,
    name: `Grupo ${index + 1}`,
    complete,
    needsManualDecision: false,
    unresolvedTies: [],
    rows: Array.from({ length: 4 }, (_, rank) => ({
      position: rank + 1,
      team: team(index * 4 + rank + 1),
      played: 3, won: 3 - rank, drawn: 0, lost: rank,
      goalsFor: 3 - rank, goalsAgainst: rank, goalDifference: 3 - 2 * rank, points: 3 * (3 - rank), fouls: 0,
      qualifies: rank < qualifiers,
      unresolvedTie: false,
    })),
  }))
}

function match(id: number, stage: MatchDto['stage'], patch: Partial<MatchDto> = {}): MatchDto {
  return {
    id, stage, matchOrder: id, tournamentId: 1, groupId: null, roundNumber: null,
    homeTeam: null, awayTeam: null, homeLabel: null, awayLabel: null, scheduledAt: null, status: 'scheduled',
    homeGoals: 0, awayGoals: 0, homeFouls: 0, awayFouls: 0, ...patch,
  }
}

describe('knockout readiness', () => {
  it('distinguishes no groups from existing unfinished groups', () => {
    expect(knockoutReadiness(semifinal, [], []).generationBlocks).toEqual(['no_groups'])
    expect(knockoutReadiness(semifinal, groups(1, false), []).generationBlocks).toEqual(['groups_incomplete'])
  })

  it('uses the cutoff flag, so a tie wholly inside the qualifying positions does not block', () => {
    const standings = groups(2)
    const [group] = standings
    group.unresolvedTies = [{ teamIds: [1, 2] }]
    expect(knockoutReadiness(quarterfinal, standings, []).generationBlocks).toEqual([])
    group.unresolvedTies = [{ teamIds: [2, 3] }]
    group.needsManualDecision = true
    expect(knockoutReadiness(quarterfinal, standings, []).generationBlocks).toEqual(['unresolved_tie'])
  })

  it('counts actual qualifying rows and requires exactly 4 or 8, including with a third-place match', () => {
    const result = knockoutReadiness(semifinal, groups(1), [])
    expect(result.qualifiers.map(team => team.id)).toEqual([1, 5, 9, 13])
    expect(result.generationBlocks).toEqual([])
    expect(knockoutReadiness(semifinal, groups(2), []).generationBlocks).toEqual(['qualifier_count_mismatch'])
    expect(knockoutReadiness(quarterfinal, groups(2), []).generationBlocks).toEqual([])
    expect(knockoutReadiness(quarterfinal, groups(2, true, 3), []).generationBlocks).toEqual(['qualifier_count_mismatch'])
  })

  it.each(['live', 'finished'] as const)('locks regeneration for a %s knockout match only', (status) => {
    expect(knockoutReadiness(semifinal, groups(1), [match(1, 'group', { status })]).started).toBe(false)
    const result = knockoutReadiness(semifinal, groups(1), [match(2, 'semifinal', { status })])
    expect(result.started).toBe(true)
    expect(result.generationBlocks).toEqual(['matches_started'])
  })
})

describe('knockout rounds and pairing locks', () => {
  it('groups the existing stages and uses ID, not calendar order, for slot numbers', () => {
    const fixtures = [
      match(7, 'third_place'), match(5, 'semifinal'), match(4, 'quarterfinal', { matchOrder: 1 }),
      match(8, 'final'), match(1, 'quarterfinal', { matchOrder: 4 }), match(99, 'group'),
    ]
    expect(knockoutRounds(fixtures).map(round => [round.stage, round.matches.map(match => match.id)])).toEqual([
      ['quarterfinal', [1, 4]], ['semifinal', [5]], ['third_place', [7]], ['final', [8]],
    ])
    expect(knockoutMatchTitle('quarterfinal', 2)).toBe('Cuarto de final 2')
    expect(knockoutMatchTitle('semifinal', 1)).toBe('Semifinal 1')
  })

  it('requires the complete configured bracket and scheduled first-round and dependent fixtures', () => {
    const standings = groups(1)
    const block = (fixtures: MatchDto[]) => knockoutPairingBlock(semifinal, knockoutReadiness(semifinal, standings, fixtures), fixtures)
    const [first, second, final] = [match(1, 'semifinal'), match(2, 'semifinal'), match(3, 'final')]
    expect(block([])).toBe('no_knockout_matches')
    expect(block([first, final])).toBe('bracket_incomplete')
    expect(block([first, second, final])).toBeUndefined()
    expect(block([{ ...first, status: 'live' }, second, final])).toBe('matches_started')
    expect(block([first, second, { ...final, status: 'finished' }])).toBe('dependent_match_started')
  })
})

describe('manual pairings', () => {
  const firstRound = [match(1, 'semifinal', { homeTeam: team(5), awayTeam: team(11) }), match(2, 'semifinal')]
  const qualified = new Set([1, 5, 9, 13])

  it('prefills only current qualified assignments', () => {
    expect(manualPairingDraft(firstRound, qualified)).toEqual([
      { matchId: 1, homeTeamId: 5, awayTeamId: null },
      { matchId: 2, homeTeamId: null, awayTeamId: null },
    ])
  })

  it('disables already-used teams in both the other side and other fixtures, preserving its own option', () => {
    const draft = manualPairingDraft(firstRound, qualified)
    expect(pairingOptionDisabled(draft, 1, 'homeTeamId', 5)).toBe(false)
    expect(pairingOptionDisabled(draft, 1, 'awayTeamId', 5)).toBe(true)
    expect(pairingOptionDisabled(draft, 2, 'homeTeamId', 5)).toBe(true)
    expect(pairingOptionDisabled(draft, 2, 'homeTeamId', 9)).toBe(false)
  })

  it('builds a complete payload and rejects missing sides, duplicates, unqualified teams and wrong fixture IDs', () => {
    const first = { matchId: 1, homeTeamId: 5, awayTeamId: 1 }
    const second = { matchId: 2, homeTeamId: 9, awayTeamId: 13 }
    const build = (draft: PairingDraft[]) => buildManualPairings(draft, firstRound, qualified)
    expect(build([first, second])).toEqual({ mode: 'manual', pairings: [first, second] })
    expect(build([first])).toBeNull()
    expect(build([first, { ...second, awayTeamId: null }])).toBeNull()
    expect(build([first, { ...second, homeTeamId: 5 }])).toBeNull()
    expect(build([first, { ...second, homeTeamId: 13 }])).toBeNull()
    expect(build([first, { ...second, homeTeamId: 11 }])).toBeNull()
    expect(build([first, { ...second, matchId: 3 }])).toBeNull()
    expect(build([first, { ...second, matchId: 1 }])).toBeNull()
  })
})

describe('Spanish knockout errors', () => {
  it('explains qualifying counts and distinguishes pairing from deletion locks', () => {
    expect(describeKnockoutError({ error: 'qualifier_count_mismatch' }, 'generate', { expected: 8, actual: 4 }))
      .toBe('Se necesitan exactamente 8 equipos clasificados; hay 4.')
    expect(describeKnockoutError({ error: 'unresolved_tie' }, 'generate')).toBe('Resuelve el empate que afecta a la clasificación.')
    expect(describeKnockoutError({ error: 'matches_started' }, 'pairings')).toContain('primera ronda')
    expect(describeKnockoutError({ error: 'matches_started' }, 'delete')).toContain('eliminar')
  })

  it('handles invalid manual pairings and gives actionable advance feedback', () => {
    expect(describeKnockoutError({ error: 'invalid_request' }, 'pairings')).toContain('no repitas equipos')
    expect(describeKnockoutError({ error: 'pairings_mismatch' }, 'pairings')).toContain('cada partido')
    expect(describeKnockoutError({ error: 'team_repeated' }, 'pairings')).toContain('una vez')
    expect(describeKnockoutError({ error: 'team_not_qualified' }, 'pairings')).toContain('equipos clasificados')
    expect(describeKnockoutError({ error: 'round_incomplete' }, 'advance')).toBe('Aún faltan resultados para actualizar los cruces.')
    expect(describeKnockoutError({ error: 'dependent_match_started' }, 'advance')).toContain('Control en directo')
  })
})
