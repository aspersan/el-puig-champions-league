import { describe, expect, it } from 'vitest'
import {
  formatGroupLabel,
  groupSchedule,
  homeChampion,
  homePlayerCount,
  homeTitleLines,
  standingsSubtitle,
  tournamentChampion,
  tournamentDate,
} from '../../app/utils/public-tournament'
import type { MatchDto } from '../../server/services/calendar'

const match: MatchDto = {
  id: 1, tournamentId: 7, stage: 'group', groupId: 2, roundNumber: 1, matchOrder: 1,
  homeTeam: { id: 1, name: 'Cometas de Ópalo', badgePath: null, shirtColor: null },
  awayTeam: { id: 2, name: 'Club Aurora', badgePath: null, shirtColor: null },
  homeLabel: null, awayLabel: null, scheduledAt: null, status: 'finished',
  homeGoals: 2, awayGoals: 1, homeFouls: 0, awayFouls: 0,
}

describe('public schedule', () => {
  it('only adds knockout phases with fixtures and presents them in tournament order', () => {
    const schedule = groupSchedule([
      { ...match, stage: 'final', id: 3 },
      { ...match, stage: 'quarterfinal', id: 4 },
      { ...match, stage: 'third_place', id: 2 },
    ])
    expect(schedule.phases.map(phase => phase.stage)).toEqual(['group', 'quarterfinal', 'third_place', 'final'])
    expect(schedule.rounds).toEqual([])
  })

  it('groups journeys and sorts matches by match order with a stable ID tie-break', () => {
    const fixtures: MatchDto[] = [
      { ...match, id: 3, roundNumber: 2, matchOrder: 5 },
      { ...match, id: 2, matchOrder: 3 },
      { ...match, id: 5, matchOrder: 3 },
      { ...match, id: 6, roundNumber: null, matchOrder: 2 },
      match,
      { ...match, id: 7, stage: 'semifinal' },
    ]
    const result = groupSchedule(fixtures)
    expect(result.rounds).toEqual([1, 2, null])
    expect(result.byRound.get(1)?.map(item => item.id)).toEqual([1, 2, 5])
    expect(result.byRound.get(2)?.map(item => item.id)).toEqual([3])
    expect(result.byRound.get(null)?.map(item => item.id)).toEqual([6])
    expect(fixtures.map(item => item.id)).toEqual([3, 2, 5, 6, 1, 7])
  })

  it('formats the tournament wall date independently of the browser timezone', () => {
    expect(tournamentDate('2026-12-18')).toBe('18 de diciembre de 2026')
    expect(tournamentDate(null)).toBeUndefined()
  })
})

describe('champion', () => {
  const final: MatchDto = { ...match, stage: 'final' }

  it('uses the home or away winner ahead of a recorded champion', () => {
    expect(tournamentChampion(final, 'Registro anterior')).toBe('Cometas de Ópalo')
    expect(tournamentChampion({ ...final, awayGoals: 3 }, 'Registro anterior')).toBe('Club Aurora')
  })

  it('uses a recorded champion when there is no usable result', () => {
    expect(tournamentChampion({ ...final, homeTeam: null }, 'Registro anterior')).toBe('Registro anterior')
    expect(tournamentChampion({ ...final, awayGoals: 2 }, null)).toBeNull()
    expect(tournamentChampion(undefined, 'Registro anterior')).toBe('Registro anterior')
  })

  it.each(['scheduled', 'live'] as const)('does not name a champion for a %s final', status => {
    expect(tournamentChampion({ ...final, status }, 'Registro anterior')).toBeNull()
  })
})

describe('standings display', () => {
  it('formats a single place and adds the actual live group label once', () => {
    const tournament = { knockoutStart: 'semifinal', qualifiersPerGroup: 1 } as const
    expect(standingsSubtitle(tournament)).toBe('Los líderes avanzan a semifinales')
    expect(standingsSubtitle(tournament, 'Grupo A')).toBe('Los líderes avanzan a semifinales · Grupo A actualizado con el partido en curso')
    expect(formatGroupLabel('A')).toBe('Grupo A')
  })

  it('uses the configured starting round and number of advancing teams', () => {
    expect(standingsSubtitle({ knockoutStart: 'quarterfinal', qualifiersPerGroup: 2 }))
      .toBe('Los 2 primeros de cada grupo avanzan a cuartos de final')
  })
})

describe('public home', () => {
  it('balances the title and keeps a trailing edition with the preceding word', () => {
    expect(homeTitleLines('  El Puig  Champions League IX ')).toEqual(['El Puig', 'Champions League IX'])
    expect(homeTitleLines('Copa del Patio 2026')).toEqual(['Copa del', 'Patio 2026'])
    expect(homeTitleLines('Copa de la Guardia Civil')).toEqual(['Copa de la', 'Guardia Civil'])
    expect(homeTitleLines('Copa IX')).toEqual(['Copa', 'IX'])
    expect(homeTitleLines('Trofeo')).toEqual(['Trofeo'])
  })

  it('distinguishes an unknown player total from a loaded empty team list', () => {
    expect(homePlayerCount(undefined)).toBeUndefined()
    expect(homePlayerCount([])).toBe(0)
    expect(homePlayerCount([{ playerCount: 7 }, { playerCount: 3 }])).toBe(10)
  })

  it('only uses a recorded champion once the absence of a final is confirmed', () => {
    const final: MatchDto = { ...match, stage: 'final' }
    expect(homeChampion(undefined, 'Anterior')).toBeNull()
    expect(homeChampion([match], 'Anterior')).toBe('Anterior')
    expect(homeChampion([{ ...final, status: 'scheduled' }], 'Anterior')).toBeNull()
    expect(homeChampion([{ ...final, homeTeam: null }], 'Anterior')).toBeNull()
    expect(homeChampion([final], 'Anterior')).toBe('Cometas de Ópalo')
  })
})
