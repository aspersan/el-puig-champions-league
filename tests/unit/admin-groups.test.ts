import { describe, expect, it } from 'vitest'
import type { GroupListDto } from '../../server/services/groups'
import {
  buildGroupName, decideTeamDrop, describeGroupError, describeGroupIssues, groupFixtureLocks, groupIsTooSmall, resolveDrawPreview,
  teamInsertionIndex,
} from '../../app/utils/admin-groups'

const firstTeam = { id: 11, name: 'Cometas', badgePath: null, shirtColor: null }
const secondTeam = { id: 12, name: 'Meteoros', badgePath: null, shirtColor: '#DC2626' }
const membership: GroupListDto = {
  groups: [
    { id: 1, tournamentId: 7, name: 'Grupo A', sortOrder: 1, teams: [firstTeam] },
    { id: 2, tournamentId: 7, name: 'Grupo B', sortOrder: 2, teams: [] },
  ],
  unassignedTeams: [secondTeam],
}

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

  it('translates duplicate name and draw issues using the action context', () => {
    expect(describeGroupError({ error: 'duplicate_name' }, 'rename')).toBe('Ya existe un grupo con ese nombre en este torneo.')
    expect(describeGroupError({
      error: 'invalid_request',
      issues: [{ path: 'assignments.1.teamIds.0', code: 'custom', message: 'Team IDs must be unique' }],
    }, 'apply')).toBe('El reparto contiene grupos o equipos repetidos.')
    expect(describeGroupError({ error: 'team_not_found' }, 'apply')).toBe('Un equipo del reparto ya no está disponible.')
    expect(describeGroupError({ error: 'team_not_found' }, 'assign')).toBe('El equipo ya no está disponible en este torneo.')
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

describe('team drops', () => {
  const allowed = { locked: false, busy: false }

  it('assigns a team to a different group, including from the unassigned zone', () => {
    expect(decideTeamDrop({ ...allowed, fromGroupId: 1, toGroupId: 2 })).toEqual({ kind: 'assign', groupId: 2 })
    expect(decideTeamDrop({ ...allowed, fromGroupId: null, toGroupId: 2 })).toEqual({ kind: 'assign', groupId: 2 })
  })

  it('unassigns a team dropped into the unassigned zone', () => {
    expect(decideTeamDrop({ ...allowed, fromGroupId: 1, toGroupId: null })).toEqual({ kind: 'unassign' })
  })

  it('does nothing when a team is dropped into its current zone', () => {
    expect(decideTeamDrop({ ...allowed, fromGroupId: 1, toGroupId: 1 })).toEqual({ kind: 'noop' })
    expect(decideTeamDrop({ ...allowed, fromGroupId: null, toGroupId: null })).toEqual({ kind: 'noop' })
  })

  it('blocks drops for locked teams or while drag and drop is disabled', () => {
    expect(decideTeamDrop({ ...allowed, fromGroupId: 1, toGroupId: 2, locked: true })).toEqual({ kind: 'blocked', reason: 'locked' })
    expect(decideTeamDrop({ ...allowed, fromGroupId: 1, toGroupId: null, busy: true })).toEqual({ kind: 'blocked', reason: 'busy' })
  })
})

describe('team placeholder order', () => {
  const teams = [{ id: 2, name: 'Cometas' }, { id: 3, name: 'Meteoros' }]

  it('inserts first, in the middle, last, or in the only slot in an empty zone', () => {
    expect(teamInsertionIndex(teams, { id: 99, name: 'Astros' })).toBe(0)
    expect(teamInsertionIndex(teams, { id: 99, name: 'Lunas' })).toBe(1)
    expect(teamInsertionIndex(teams, { id: 1, name: 'Zodiaco' })).toBe(2)
    expect(teamInsertionIndex([], firstTeam)).toBe(0)
  })

  it('breaks identical name ties by ID', () => {
    const sameName = [{ id: 2, name: 'Cometas' }, { id: 4, name: 'Cometas' }]
    expect(teamInsertionIndex(sameName, { id: 3, name: 'Cometas' })).toBe(1)
  })

  it('matches SQLite binary ordering for mixed case and accents without treating them as ID ties', () => {
    const mixed = [{ id: 5, name: 'Astros' }, { id: 3, name: 'astros' }, { id: 1, name: 'Águilas' }]
    expect(teamInsertionIndex(mixed, { id: 99, name: 'Astros' })).toBe(1)
    expect(teamInsertionIndex(mixed, { id: 99, name: 'águilas' })).toBe(3)
  })

  it('orders a supplementary character after a lower Unicode scalar, as UTF-8 SQLite does', () => {
    expect(teamInsertionIndex([{ id: 99, name: '\uE000' }], { id: 1, name: '🚀' })).toBe(1)
  })
})

describe('draw preview', () => {
  it('resolves assigned and unassigned teams in the exact preview order without changing membership', () => {
    expect(resolveDrawPreview(membership, [
      { groupId: 2, teamIds: [12, 11] }, { groupId: 1, teamIds: [] },
    ])).toEqual([
      { id: 2, name: 'Grupo B', teams: [secondTeam, firstTeam] },
      { id: 1, name: 'Grupo A', teams: [] },
    ])
    expect(membership.groups[0]?.teams).toEqual([firstTeam])
    expect(membership.unassignedTeams).toEqual([secondTeam])
  })

  it('rejects a preview that cannot be displayed in full', () => {
    expect(resolveDrawPreview(membership, [{ groupId: 3, teamIds: [] }])).toBeNull()
    expect(resolveDrawPreview(membership, [{ groupId: 1, teamIds: [99] }])).toBeNull()
  })

  it('flags empty and one-team groups, but not groups with at least two', () => {
    expect([0, 1, 2, 3].map(groupIsTooSmall)).toEqual([true, true, false, false])
  })
})
