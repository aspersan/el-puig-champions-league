import { describe, expect, it } from 'vitest'
import { toApiIssues, type ApiIssue } from '../server/utils/http-errors'
import type { ZodType } from 'zod'
import {
  drawApplySchema,
  groupCreateSchema,
  groupUpdateSchema,
  teamGroupAssignmentSchema,
} from '../server/validation/group'

function accepts(schema: ZodType, input: unknown): boolean {
  return schema.safeParse(input).success
}

function issuesFor(schema: ZodType, input: unknown): ApiIssue[] {
  const result = schema.safeParse(input)

  if (result.success) {
    return []
  }

  return toApiIssues(result.error)
}

describe('groupCreateSchema', () => {
  it('trims and collapses whitespace in a group name', () => {
    expect(
      groupCreateSchema.parse({ name: '  Grupo \t  A \n Segundo  ' }),
    ).toEqual({ name: 'Grupo A Segundo' })
  })

  it('accepts names of 1 and 40 characters and rejects blank or longer names', () => {
    expect(accepts(groupCreateSchema, { name: 'A' })).toBe(true)
    expect(accepts(groupCreateSchema, { name: 'a'.repeat(40) })).toBe(true)
    expect(accepts(groupCreateSchema, { name: 'a'.repeat(41) })).toBe(false)
    expect(accepts(groupCreateSchema, { name: '' })).toBe(false)
    expect(accepts(groupCreateSchema, { name: '   ' })).toBe(false)
    expect(accepts(groupCreateSchema, { name: '\t\n' })).toBe(false)
  })

  it('rejects unknown keys', () => {
    for (const [key, value] of Object.entries({
      id: 1,
      tournamentId: 1,
      sortOrder: 1,
      teams: [],
    })) {
      expect(accepts(groupCreateSchema, { name: 'Grupo A', [key]: value })).toBe(
        false,
      )
    }
  })
})

describe('groupUpdateSchema', () => {
  it('accepts a rename and applies the same name rules', () => {
    expect(groupUpdateSchema.parse({ name: '  Grupo   B  ' })).toEqual({
      name: 'Grupo B',
    })

    expect(accepts(groupUpdateSchema, { name: '' })).toBe(false)
    expect(accepts(groupUpdateSchema, { name: 'a'.repeat(41) })).toBe(false)
  })

  it('rejects a missing name, an empty object, null and unknown keys', () => {
    expect(accepts(groupUpdateSchema, {})).toBe(false)
    expect(accepts(groupUpdateSchema, { name: null })).toBe(false)
    expect(accepts(groupUpdateSchema, { name: 'Grupo', id: 1 })).toBe(false)
    expect(accepts(groupUpdateSchema, { name: 'Grupo', sortOrder: 2 })).toBe(
      false,
    )
  })
})

describe('teamGroupAssignmentSchema', () => {
  it('accepts a positive group id or null', () => {
    expect(teamGroupAssignmentSchema.parse({ groupId: 1 })).toEqual({
      groupId: 1,
    })
    expect(teamGroupAssignmentSchema.parse({ groupId: null })).toEqual({
      groupId: null,
    })
  })

  it('rejects missing, zero, negative, fractional, unsafe and string ids', () => {
    for (const groupId of [
      undefined,
      0,
      -1,
      1.5,
      Number.MAX_SAFE_INTEGER + 1,
      '1',
    ]) {
      expect(accepts(teamGroupAssignmentSchema, { groupId })).toBe(false)
    }

    expect(accepts(teamGroupAssignmentSchema, {})).toBe(false)
  })

  it('rejects unknown keys', () => {
    expect(
      accepts(teamGroupAssignmentSchema, { groupId: 1, teamId: 2 }),
    ).toBe(false)
  })
})

describe('drawApplySchema', () => {
  it('accepts a valid assignment list, including empty team arrays', () => {
    const input = {
      assignments: [
        { groupId: 2, teamIds: [10, 11] },
        { groupId: 1, teamIds: [] },
      ],
    }

    expect(drawApplySchema.parse(input)).toEqual(input)
  })

  it('accepts an empty assignments list', () => {
    expect(drawApplySchema.parse({ assignments: [] })).toEqual({
      assignments: [],
    })
  })

  it('rejects a repeated group id', () => {
    const issues = issuesFor(drawApplySchema, {
      assignments: [
        { groupId: 1, teamIds: [] },
        { groupId: 1, teamIds: [] },
      ],
    })

    expect(issues).toContainEqual({
      path: 'assignments.1.groupId',
      code: 'custom',
      message: 'Group IDs must be unique',
    })
  })

  it('rejects a team repeated inside one group', () => {
    const issues = issuesFor(drawApplySchema, {
      assignments: [{ groupId: 1, teamIds: [10, 10] }],
    })

    expect(issues).toContainEqual({
      path: 'assignments.0.teamIds.1',
      code: 'custom',
      message: 'Team IDs must be unique',
    })
  })

  it('rejects a team repeated across groups', () => {
    const issues = issuesFor(drawApplySchema, {
      assignments: [
        { groupId: 1, teamIds: [10] },
        { groupId: 2, teamIds: [10] },
      ],
    })

    expect(issues).toContainEqual({
      path: 'assignments.1.teamIds.0',
      code: 'custom',
      message: 'Team IDs must be unique',
    })
  })

  it('rejects non-canonical group and team ids', () => {
    const invalidAssignments = [
      [{ groupId: 0, teamIds: [] }],
      [{ groupId: -1, teamIds: [] }],
      [{ groupId: 1.5, teamIds: [] }],
      [{ groupId: Number.MAX_SAFE_INTEGER + 1, teamIds: [] }],
      [{ groupId: '1', teamIds: [] }],
      [{ groupId: 1, teamIds: [0] }],
      [{ groupId: 1, teamIds: [-2] }],
      [{ groupId: 1, teamIds: [1.5] }],
      [{ groupId: 1, teamIds: ['2'] }],
      [{ groupId: 1, teamIds: [Number.MAX_SAFE_INTEGER + 1] }],
    ]

    for (const assignments of invalidAssignments) {
      expect(accepts(drawApplySchema, { assignments })).toBe(false)
    }
  })

  it('rejects unknown keys at the root and inside an assignment', () => {
    expect(
      accepts(drawApplySchema, { assignments: [], tournamentId: 1 }),
    ).toBe(false)
    expect(
      accepts(drawApplySchema, {
        assignments: [{ groupId: 1, teamIds: [], extra: true }],
      }),
    ).toBe(false)
  })

  it('rejects missing or null assignments, missing teamIds and non-array values', () => {
    for (const input of [
      {},
      { assignments: null },
      { assignments: 'invalid' },
      { assignments: [{ groupId: 1 }] },
      { assignments: [{ groupId: 1, teamIds: null }] },
      { assignments: [{ groupId: 1, teamIds: 'invalid' }] },
    ]) {
      expect(accepts(drawApplySchema, input)).toBe(false)
    }
  })

  it('uses the expected messages for group names, ids and duplicates', () => {
    const nameIssues = issuesFor(groupCreateSchema, { name: 'a'.repeat(41) })
    const idIssues = issuesFor(teamGroupAssignmentSchema, { groupId: 0 })
    const duplicateIssues = issuesFor(drawApplySchema, {
      assignments: [
        { groupId: 1, teamIds: [10, 10] },
        { groupId: 1, teamIds: [] },
      ],
    })

    expect(nameIssues).toContainEqual(
      expect.objectContaining({ message: 'Expected 1-40 characters' }),
    )
    expect(idIssues).toContainEqual(
      expect.objectContaining({
        message: 'Expected a positive integer ID',
      }),
    )
    expect(duplicateIssues).toContainEqual(
      expect.objectContaining({ message: 'Group IDs must be unique' }),
    )
    expect(duplicateIssues).toContainEqual(
      expect.objectContaining({ message: 'Team IDs must be unique' }),
    )
  })

  it('never interpolates received values into validation messages', () => {
    const secretName = 'NombreSecreto'.repeat(5)
    const secretGroupId = 'grupo-secreto'
    const secretTeamId = 'equipo-secreto'

    const issues = [
      ...issuesFor(groupCreateSchema, { name: secretName }),
      ...issuesFor(drawApplySchema, {
        assignments: [{ groupId: secretGroupId, teamIds: [secretTeamId] }],
      }),
    ]

    expect(issues.length).toBeGreaterThan(0)

    for (const issue of issues) {
      expect(issue.message).not.toContain(secretName)
      expect(issue.message).not.toContain(secretGroupId)
      expect(issue.message).not.toContain(secretTeamId)
    }
  })
})
