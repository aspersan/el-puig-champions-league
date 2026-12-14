import { describe, expect, it } from 'vitest'
import { estimatedMatchTime, matchSideName } from '../../app/utils/match-display'
import { initialsForTeam } from '../../app/utils/team-badge'

describe('matchSideName', () => {
  it('uses the team name when a bracket label also exists', () => {
    expect(matchSideName({ name: 'Pineda FC' }, '1.º Grupo A')).toBe('Pineda FC')
  })

  it('uses the bracket label when the team is unknown', () => {
    expect(matchSideName(null, '1.º Grupo A')).toBe('1.º Grupo A')
  })

  it('provides Spanish text for a slot without a team or label', () => {
    expect(matchSideName(null, null)).toBe('Por determinar')
  })
})

describe('estimatedMatchTime', () => {
  it.each([
    ['2026-12-18T08:20:00.000Z', 'Europe/Madrid', '09:20'],
    ['2026-06-18T07:20:00.000Z', 'Europe/Madrid', '09:20'],
    ['2026-12-18T08:20:00.000Z', 'Atlantic/Canary', '08:20'],
  ])('formats %s in %s', (instant, zone, expected) => {
    expect(estimatedMatchTime(instant, zone)).toBe(expected)
  })

  it('does not invent a time for an unscheduled slot', () => {
    expect(estimatedMatchTime(null, 'Europe/Madrid')).toBeNull()
  })
})

describe('initialsForTeam', () => {
  it.each([
    ['  águilas   verdes FC ', 'ÁV'],
    ['Pineda', 'P'],
  ])('uses the first letter of up to two words in %s', (name, initials) => {
    expect(initialsForTeam(name)).toBe(initials)
  })
})
