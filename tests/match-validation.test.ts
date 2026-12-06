import { describe, expect, it } from 'vitest'
import { toApiIssues, type ApiIssue } from '../server/utils/http-errors'
import type { ZodType } from 'zod'
import {
  matchOrderSchema,
  matchShiftSchema,
  matchUpdateSchema,
} from '../server/validation/match'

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

describe('matchUpdateSchema', () => {
  it('accepts each field alone and all fields together', () => {
    expect(
      matchUpdateSchema.parse({ scheduledAt: '2026-12-18T09:00:00.000Z' }),
    ).toEqual({ scheduledAt: '2026-12-18T09:00:00.000Z' })
    expect(matchUpdateSchema.parse({ homeTeamId: 1 })).toEqual({
      homeTeamId: 1,
    })
    expect(matchUpdateSchema.parse({ awayTeamId: 2 })).toEqual({
      awayTeamId: 2,
    })
    expect(matchUpdateSchema.parse({ homeLabel: '1.º Grupo A' })).toEqual({
      homeLabel: '1.º Grupo A',
    })
    expect(matchUpdateSchema.parse({ awayLabel: 'Ganador semifinal' })).toEqual({
      awayLabel: 'Ganador semifinal',
    })

    expect(
      matchUpdateSchema.parse({
        scheduledAt: '2026-12-18T09:00:00.000Z',
        homeTeamId: 1,
        awayTeamId: 2,
        homeLabel: '1.º Grupo A',
        awayLabel: '2.º Grupo B',
      }),
    ).toEqual({
      scheduledAt: '2026-12-18T09:00:00.000Z',
      homeTeamId: 1,
      awayTeamId: 2,
      homeLabel: '1.º Grupo A',
      awayLabel: '2.º Grupo B',
    })
  })

  it('accepts a canonical UTC instant with milliseconds or null only', () => {
    expect(
      accepts(matchUpdateSchema, {
        scheduledAt: '2026-12-18T09:00:00.000Z',
      }),
    ).toBe(true)
    expect(accepts(matchUpdateSchema, { scheduledAt: null })).toBe(true)

    for (const scheduledAt of [
      '2026-12-18T09:00:00Z',
      '2026-12-18T09:00:00.000+01:00',
      '2026-12-18',
      '2026-02-30T09:00:00.000Z',
      '2026-12-18T24:00:00.000Z',
      123,
      true,
      [],
      {},
    ]) {
      expect(accepts(matchUpdateSchema, { scheduledAt })).toBe(false)
    }
  })

  it('accepts positive safe integer team ids or null', () => {
    for (const field of ['homeTeamId', 'awayTeamId'] as const) {
      expect(accepts(matchUpdateSchema, { [field]: 1 })).toBe(true)
      expect(accepts(matchUpdateSchema, { [field]: 42 })).toBe(true)
      expect(
        accepts(matchUpdateSchema, { [field]: Number.MAX_SAFE_INTEGER }),
      ).toBe(true)
      expect(accepts(matchUpdateSchema, { [field]: null })).toBe(true)

      for (const teamId of [
        0,
        -1,
        1.5,
        '1',
        Number.MAX_SAFE_INTEGER + 1,
        true,
      ]) {
        expect(accepts(matchUpdateSchema, { [field]: teamId })).toBe(false)
      }
    }
  })

  it('trims and collapses labels, converts blank labels to null and limits them to 40 characters', () => {
    for (const field of ['homeLabel', 'awayLabel'] as const) {
      expect(
        matchUpdateSchema.parse({
          [field]: '  1.º   Grupo \t A  ',
        }),
      ).toEqual({ [field]: '1.º Grupo A' })

      for (const label of ['', '   ', '\t\n']) {
        expect(matchUpdateSchema.parse({ [field]: label })).toEqual({
          [field]: null,
        })
      }

      expect(matchUpdateSchema.parse({ [field]: null })).toEqual({
        [field]: null,
      })
      expect(accepts(matchUpdateSchema, { [field]: 'a' })).toBe(true)
      expect(accepts(matchUpdateSchema, { [field]: 'a'.repeat(40) })).toBe(true)
      expect(accepts(matchUpdateSchema, { [field]: 'a'.repeat(41) })).toBe(false)

      for (const label of [1, true, [], {}]) {
        expect(accepts(matchUpdateSchema, { [field]: label })).toBe(false)
      }
    }
  })

  it('rejects empty, unknown-only and unknown-key updates but counts explicit null as provided', () => {
    expect(issuesFor(matchUpdateSchema, {})).toContainEqual({
      path: '',
      code: 'custom',
      message: 'At least one field must be provided',
    })
    expect(accepts(matchUpdateSchema, { stage: 'final' })).toBe(false)
    expect(
      accepts(matchUpdateSchema, { homeTeamId: 1, status: 'live' }),
    ).toBe(false)
    expect(
      accepts(matchUpdateSchema, { homeLabel: null, extra: true }),
    ).toBe(false)

    for (const input of [
      { scheduledAt: null },
      { homeTeamId: null },
      { awayTeamId: null },
      { homeLabel: null },
      { awayLabel: null },
    ]) {
      expect(accepts(matchUpdateSchema, input)).toBe(true)
    }

    expect(accepts(matchUpdateSchema, { homeTeamId: undefined })).toBe(false)
    expect(accepts(matchUpdateSchema, { scheduledAt: undefined })).toBe(false)
  })
})

describe('matchOrderSchema', () => {
  it('accepts a non-empty list of unique positive ids', () => {
    expect(matchOrderSchema.parse({ matchIds: [3, 1, 2] })).toEqual({
      matchIds: [3, 1, 2],
    })
    expect(matchOrderSchema.parse({ matchIds: [7] })).toEqual({
      matchIds: [7],
    })
  })

  it('rejects an empty or missing list', () => {
    expect(issuesFor(matchOrderSchema, { matchIds: [] })).toContainEqual({
      path: 'matchIds',
      code: 'too_small',
      message: 'Expected at least one match ID',
    })
    expect(accepts(matchOrderSchema, {})).toBe(false)
  })

  it('rejects duplicate ids at the repeated index', () => {
    expect(issuesFor(matchOrderSchema, { matchIds: [1, 2, 1] })).toContainEqual(
      {
        path: 'matchIds.2',
        code: 'custom',
        message: 'Match IDs must be unique',
      },
    )
    expect(issuesFor(matchOrderSchema, { matchIds: [5, 5] })).toContainEqual({
      path: 'matchIds.1',
      code: 'custom',
      message: 'Match IDs must be unique',
    })
  })

  it('rejects invalid ids, non-arrays and unknown keys', () => {
    for (const matchIds of [
      [0],
      [-1],
      [1.5],
      ['1'],
      [Number.MAX_SAFE_INTEGER + 1],
      [null],
    ]) {
      expect(accepts(matchOrderSchema, { matchIds })).toBe(false)
    }

    for (const matchIds of [null, 'invalid', {}, 1]) {
      expect(accepts(matchOrderSchema, { matchIds })).toBe(false)
    }

    expect(accepts(matchOrderSchema, { matchIds: [1], extra: true })).toBe(
      false,
    )
    expect(
      accepts(matchOrderSchema, { matchIds: [1], tournamentId: 1 }),
    ).toBe(false)
  })
})

describe('matchShiftSchema', () => {
  it('accepts the delta bounds and values in between', () => {
    for (const deltaMinutes of [-720, -1, 1, 720]) {
      expect(
        matchShiftSchema.parse({ fromMatchId: 4, deltaMinutes }),
      ).toEqual({ fromMatchId: 4, deltaMinutes })
    }
  })

  it('rejects zero, out-of-range, fractional and string deltas', () => {
    for (const deltaMinutes of [
      0,
      -721,
      721,
      1.5,
      '15',
      null,
      undefined,
    ]) {
      expect(
        accepts(matchShiftSchema, { fromMatchId: 1, deltaMinutes }),
      ).toBe(false)
    }
  })

  it('rejects a missing or invalid pivot and unknown keys', () => {
    expect(accepts(matchShiftSchema, { deltaMinutes: 10 })).toBe(false)
    expect(accepts(matchShiftSchema, { fromMatchId: 1 })).toBe(false)

    for (const fromMatchId of [0, -1, 1.5, '1', null]) {
      expect(
        accepts(matchShiftSchema, { fromMatchId, deltaMinutes: 10 }),
      ).toBe(false)
    }

    expect(
      accepts(matchShiftSchema, {
        fromMatchId: 1,
        deltaMinutes: 10,
        extra: true,
      }),
    ).toBe(false)
  })
})

describe('match validation messages', () => {
  it('never interpolates received values into validation messages', () => {
    const secretScheduledAt = 'fecha-secreta-que-no-es-un-instante'
    const secretLabel = 'EtiquetaSecreta'.repeat(4)
    const secretTeamId = 'equipo-secreto'
    const secretMatchId = 'partido-secreto'
    const secretDelta = 'delta-secreto'

    const issues = [
      ...issuesFor(matchUpdateSchema, {
        scheduledAt: secretScheduledAt,
        homeTeamId: secretTeamId,
        homeLabel: secretLabel,
      }),
      ...issuesFor(matchOrderSchema, { matchIds: [secretMatchId] }),
      ...issuesFor(matchShiftSchema, {
        fromMatchId: secretMatchId,
        deltaMinutes: secretDelta,
      }),
    ]

    expect(issues.length).toBeGreaterThan(0)

    for (const issue of issues) {
      expect(issue.message).not.toContain(secretScheduledAt)
      expect(issue.message).not.toContain(secretLabel)
      expect(issue.message).not.toContain(secretTeamId)
      expect(issue.message).not.toContain(secretMatchId)
      expect(issue.message).not.toContain(secretDelta)
    }
  })

  it('uses the expected messages for ids, labels, instants, order and shift', () => {
    expect(issuesFor(matchUpdateSchema, { homeTeamId: 0 })).toContainEqual(
      expect.objectContaining({
        message: 'Expected a positive integer ID',
      }),
    )
    expect(
      issuesFor(matchUpdateSchema, { homeLabel: 'a'.repeat(41) }),
    ).toContainEqual(
      expect.objectContaining({
        message: 'Expected 1-40 characters',
      }),
    )
    expect(
      issuesFor(matchUpdateSchema, { scheduledAt: '2026-12-18' }),
    ).toContainEqual(
      expect.objectContaining({
        message:
          'Expected a UTC ISO instant with milliseconds (YYYY-MM-DDTHH:mm:ss.sssZ)',
      }),
    )
    expect(issuesFor(matchOrderSchema, { matchIds: [] })).toContainEqual(
      expect.objectContaining({
        message: 'Expected at least one match ID',
      }),
    )
    expect(
      issuesFor(matchShiftSchema, { fromMatchId: 1, deltaMinutes: 0 }),
    ).toContainEqual(
      expect.objectContaining({
        message: 'Expected a non-zero integer between -720 and 720',
      }),
    )
  })
})
