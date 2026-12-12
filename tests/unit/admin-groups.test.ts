import { describe, expect, it } from 'vitest'
import {
  buildGroupName, describeGroupError, describeGroupIssues, groupFixtureLocks, groupIsTooSmall,
} from '../../app/utils/admin-groups'

const firstTeam = { id: 11, name: 'Cometas', badgePath: null, shirtColor: null }
const secondTeam = { id: 12, name: 'Meteoros', badgePath: null, shirtColor: '#DC2626' }
describe('admin group names and validation', () => {
  it('collapses whitespace using the server schema and preserves the display case', () => {
    expect(buildGroupName('  Grupo \t Azul  ')).toMatchObject({ success: true, data: { name: 'Grupo Azul' } })
    expect(buildGroupName('A'.repeat(40)).success).toBe(true)
  })

  it('rejects empty or oversized names and translates the Zod issues', () => {
    for (const name of [' \t ', 'A'.repeat(41)]) {
      const result = buildGroupName(name)
      if (result.success) throw new Error('Expected invalid group name')
      expect(describeGroupIssues(result.error.issues)).toBe('Introduce un nombre de entre 1 y 40 caracteres.')
    }
    expect(describeGroupIssues([{ path: 'name', code: 'unrecognized_keys' }])).toBe('Revisa los datos del formulario.')
  })

  it('translates duplicate names', () => {
    expect(describeGroupError({ error: 'duplicate_name' }, 'rename')).toBe('Ya existe un grupo con ese nombre en este torneo.')
  })
})

describe('fixture-derived locks', () => {
  const knockout = { stage: 'semifinal', groupId: null, homeTeam: secondTeam, awayTeam: null } as const
  const group = { stage: 'group', groupId: 1, homeTeam: firstTeam, awayTeam: { ...secondTeam, id: 13 } } as const

  it('locks the draw, referenced groups and both teams when there is a group fixture', () => {
    expect(groupFixtureLocks([group, knockout])).toEqual({
      hasGroupMatches: true,
      groups: new Set([1]),
      teams: new Set([11, 13]),
    })
  })

  it('does not lock draw or team assignment for a knockout-only calendar', () => {
    expect(groupFixtureLocks([knockout])).toEqual({
      hasGroupMatches: false,
      groups: new Set(),
      teams: new Set(),
    })
    expect(groupFixtureLocks([{ ...knockout, groupId: 2 }]).groups.has(2)).toBe(true)
  })
})

describe('group size indicator', () => {
  it('flags empty and one-team groups, but not groups with at least two', () => {
    expect([0, 1, 2, 3].map(groupIsTooSmall)).toEqual([true, true, false, false])
  })
})
