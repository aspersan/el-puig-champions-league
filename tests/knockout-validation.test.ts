import { describe, expect, it } from 'vitest'
import type { ZodType } from 'zod'
import { toApiIssues, type ApiIssue } from '../server/utils/http-errors'
import { knockoutPairingsSchema } from '../server/validation/knockout'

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

function issuePathsFor(schema: ZodType, input: unknown): string[] {
  return issuesFor(schema, input).map((issue) => issue.path)
}

describe('knockoutPairingsSchema', () => {
  it('accepts classification mode without pairings', () => {
    expect(knockoutPairingsSchema.parse({ mode: 'classification' })).toEqual({
      mode: 'classification',
    })
  })

  it('rejects pairings in classification mode', () => {
    const input = {
      mode: 'classification',
      pairings: [
        { matchId: 1, homeTeamId: 1, awayTeamId: 2 },
      ],
    }

    expect(accepts(knockoutPairingsSchema, input)).toBe(false)
    expect(issuePathsFor(knockoutPairingsSchema, input)).toContain('pairings')
  })

  it('accepts manual mode with pairings', () => {
    const input = {
      mode: 'manual',
      pairings: [
        { matchId: 1, homeTeamId: 1, awayTeamId: 2 },
        { matchId: 2, homeTeamId: 3, awayTeamId: 4 },
      ],
    }

    expect(knockoutPairingsSchema.parse(input)).toEqual(input)
  })

  it('rejects manual mode without pairings', () => {
    const input = { mode: 'manual' }

    expect(accepts(knockoutPairingsSchema, input)).toBe(false)
    expect(issuePathsFor(knockoutPairingsSchema, input)).toContain('pairings')
  })

  it('rejects manual mode with empty pairings', () => {
    const input = { mode: 'manual', pairings: [] }

    expect(accepts(knockoutPairingsSchema, input)).toBe(false)
    expect(issuePathsFor(knockoutPairingsSchema, input)).toContain('pairings')
  })

  it('rejects duplicate match ids', () => {
    const input = {
      mode: 'manual',
      pairings: [
        { matchId: 1, homeTeamId: 1, awayTeamId: 2 },
        { matchId: 1, homeTeamId: 3, awayTeamId: 4 },
      ],
    }

    expect(accepts(knockoutPairingsSchema, input)).toBe(false)
    expect(issuePathsFor(knockoutPairingsSchema, input)).toContain(
      'pairings.1.matchId',
    )
  })

  it('rejects the same team in two pairings', () => {
    const input = {
      mode: 'manual',
      pairings: [
        { matchId: 1, homeTeamId: 1, awayTeamId: 2 },
        { matchId: 2, homeTeamId: 1, awayTeamId: 3 },
      ],
    }

    expect(accepts(knockoutPairingsSchema, input)).toBe(false)
    expect(issuePathsFor(knockoutPairingsSchema, input)).toContain(
      'pairings.1.homeTeamId',
    )
  })

  it('rejects the same team as home and away', () => {
    const input = {
      mode: 'manual',
      pairings: [
        { matchId: 1, homeTeamId: 1, awayTeamId: 1 },
      ],
    }

    expect(accepts(knockoutPairingsSchema, input)).toBe(false)
    expect(issuePathsFor(knockoutPairingsSchema, input)).toContain(
      'pairings.0.awayTeamId',
    )
  })

  it('rejects unknown keys at the root and in a pairing', () => {
    const rootInput = { mode: 'classification', extra: true }
    const pairingInput = {
      mode: 'manual',
      pairings: [
        { matchId: 1, homeTeamId: 1, awayTeamId: 2, extra: true },
      ],
    }

    expect(accepts(knockoutPairingsSchema, rootInput)).toBe(false)
    expect(issuePathsFor(knockoutPairingsSchema, rootInput)).toContain('extra')
    expect(accepts(knockoutPairingsSchema, pairingInput)).toBe(false)
    expect(issuePathsFor(knockoutPairingsSchema, pairingInput)).toContain(
      'pairings.0.extra',
    )
  })

  it.each([
    { field: 'matchId', value: 0 },
    { field: 'homeTeamId', value: 0 },
    { field: 'awayTeamId', value: 0 },
    { field: 'matchId', value: -1 },
    { field: 'homeTeamId', value: -1 },
    { field: 'awayTeamId', value: -1 },
    { field: 'matchId', value: 1.5 },
    { field: 'homeTeamId', value: 1.5 },
    { field: 'awayTeamId', value: 1.5 },
  ] as const)('rejects a $field of $value', ({ field, value }) => {
    const pairing = { matchId: 1, homeTeamId: 2, awayTeamId: 3 }
    const input = {
      mode: 'manual',
      pairings: [{ ...pairing, [field]: value }],
    }

    expect(accepts(knockoutPairingsSchema, input)).toBe(false)
    expect(issuePathsFor(knockoutPairingsSchema, input)).toContain(
      `pairings.0.${field}`,
    )
  })

  it('rejects string ids', () => {
    const input = {
      mode: 'manual',
      pairings: [
        { matchId: '1', homeTeamId: 2, awayTeamId: 3 },
      ],
    }

    expect(accepts(knockoutPairingsSchema, input)).toBe(false)
    expect(issuePathsFor(knockoutPairingsSchema, input)).toContain(
      'pairings.0.matchId',
    )
  })
})
