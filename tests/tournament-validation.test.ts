import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { tournaments } from '../server/database/schema'
import { TIEBREAKER_CRITERIA } from '../server/services/standings'
import { toTournamentDto } from '../server/services/tournaments'
import {
  tournamentCreateSchema,
  tournamentDeleteSchema,
  tournamentDuplicateSchema,
  tournamentUpdateSchema,
} from '../server/validation/tournament'
import {
  createTestDatabase,
  destroyTestDatabase,
  type TestDatabase,
} from './helpers/database'

const DURATION_FIELDS = [
  'durationGroupMin',
  'durationQuarterfinalMin',
  'durationSemifinalMin',
  'durationThirdPlaceMin',
  'durationFinalMin',
] as const

const UNKNOWN_TOURNAMENT_KEYS: Record<string, unknown> = {
  id: 1,
  revision: 1,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  coverImagePath: 'covers/tournament.webp',
}

function acceptsCreate(overrides: Record<string, unknown> = {}): boolean {
  return tournamentCreateSchema.safeParse({
    name: 'Torneo',
    ...overrides,
  }).success
}

describe('tournamentCreateSchema', () => {
  it('applies every default when only the name is provided', () => {
    const result = tournamentCreateSchema.parse({ name: '  IX Edición  ' })

    expect(result.name).toBe('IX Edición')
    expect(result.editionLabel).toBeNull()
    expect(result.year).toBeNull()
    expect(result.date).toBeNull()
    expect(result.startTime).toBeNull()
    expect(result.location).toBeNull()
    expect(result.notes).toBeNull()
    expect(result.articleUrl).toBeNull()
    expect(result.status).toBe('draft')
    expect(result.completeness).toBe('complete')
    expect(result.championName).toBeNull()
    expect(result.runnerUpName).toBeNull()
    expect(result.pointsWin).toBe(3)
    expect(result.pointsDraw).toBe(1)
    expect(result.pointsLoss).toBe(0)
    expect(result.tiebreakers).toEqual([...TIEBREAKER_CRITERIA])
    expect(result.qualifiersPerGroup).toBe(1)
    expect(result.thirdPlaceMatch).toBe(false)
    expect(result.knockoutStart).toBe('semifinal')
    expect(result.durationGroupMin).toBeNull()
    expect(result.durationQuarterfinalMin).toBeNull()
    expect(result.durationSemifinalMin).toBeNull()
    expect(result.durationThirdPlaceMin).toBeNull()
    expect(result.durationFinalMin).toBeNull()
    expect(result.breakBetweenMin).toBe(0)
  })

  it('rejects an empty, whitespace-only or too long name', () => {
    expect(acceptsCreate({ name: '' })).toBe(false)
    expect(acceptsCreate({ name: '   ' })).toBe(false)
    expect(acceptsCreate({ name: 'a'.repeat(101) })).toBe(false)
    expect(acceptsCreate({ name: 'a'.repeat(100) })).toBe(true)
  })

  it('rejects unknown keys, including the database-managed ones', () => {
    for (const [key, value] of Object.entries(UNKNOWN_TOURNAMENT_KEYS)) {
      expect(acceptsCreate({ [key]: value })).toBe(false)
      expect(
        tournamentUpdateSchema.safeParse({ name: 'Torneo', [key]: value }).success,
      ).toBe(false)
    }
  })

  it('rejects impossible dates and accepts real YYYY-MM-DD dates', () => {
    for (const date of ['2026-02-30', '2026-02-29', '2026-13-01', '18/12/2026']) {
      expect(acceptsCreate({ date })).toBe(false)
    }

    expect(acceptsCreate({ date: '2024-02-29' })).toBe(true)
    expect(acceptsCreate({ date: '2026-12-18' })).toBe(true)
  })

  it('rejects invalid times and accepts every valid HH:MM time', () => {
    for (const startTime of ['24:00', '23:60', '9:00', '09:5']) {
      expect(acceptsCreate({ startTime })).toBe(false)
    }

    expect(acceptsCreate({ startTime: '00:00' })).toBe(true)
    expect(acceptsCreate({ startTime: '23:59' })).toBe(true)
  })

  it('accepts only http and https article URLs up to 500 characters', () => {
    expect(acceptsCreate({ articleUrl: 'ftp://example.com/article' })).toBe(false)
    expect(acceptsCreate({ articleUrl: 'javascript:alert(1)' })).toBe(false)
    expect(acceptsCreate({ articleUrl: 'not a url' })).toBe(false)
    expect(acceptsCreate({ articleUrl: `https://example.com/${'a'.repeat(481)}` })).toBe(false)
    expect(acceptsCreate({ articleUrl: `https://example.com/${'a'.repeat(480)}` })).toBe(true)
    expect(acceptsCreate({ articleUrl: 'http://example.com/article' })).toBe(true)
    expect(acceptsCreate({ articleUrl: 'https://example.com/article' })).toBe(true)
  })

  it('rejects points outside 0-20 and accepts the boundaries', () => {
    for (const field of ['pointsWin', 'pointsDraw', 'pointsLoss'] as const) {
      expect(acceptsCreate({ [field]: -1 })).toBe(false)
      expect(acceptsCreate({ [field]: 21 })).toBe(false)
      expect(acceptsCreate({ [field]: 1.5 })).toBe(false)
      expect(acceptsCreate({ [field]: 0 })).toBe(true)
      expect(acceptsCreate({ [field]: 20 })).toBe(true)
    }
  })

  it('requires manual as the last element of a non-empty list of unique known tiebreakers', () => {
    expect(TIEBREAKER_CRITERIA[TIEBREAKER_CRITERIA.length - 1]).toBe('manual')
    expect(acceptsCreate({ tiebreakers: [...TIEBREAKER_CRITERIA] })).toBe(true)
    expect(acceptsCreate({ tiebreakers: ['points', 'manual'] })).toBe(true)

    expect(acceptsCreate({ tiebreakers: [] })).toBe(false)
    expect(acceptsCreate({ tiebreakers: ['points', 'points'] })).toBe(false)
    expect(acceptsCreate({ tiebreakers: ['points', 'unknown'] })).toBe(false)
    expect(acceptsCreate({ tiebreakers: ['points'] })).toBe(false)
    expect(acceptsCreate({ tiebreakers: ['manual', 'points'] })).toBe(false)
  })

  it('reports tiebreaker rule violations under the tiebreakers path', () => {
    for (const tiebreakers of [
      [],
      ['points', 'points'],
      ['points'],
      ['manual', 'points'],
    ]) {
      const result = tournamentCreateSchema.safeParse({
        name: 'Torneo',
        tiebreakers,
      })

      expect(result.success).toBe(false)

      if (!result.success) {
        expect(result.error.issues.length).toBeGreaterThan(0)
        expect(
          result.error.issues.every(
            (issue) => issue.path.length === 1 && issue.path[0] === 'tiebreakers',
          ),
        ).toBe(true)
      }
    }
  })

  it('validates qualifiers per group between 1 and 16', () => {
    expect(acceptsCreate({ qualifiersPerGroup: 0 })).toBe(false)
    expect(acceptsCreate({ qualifiersPerGroup: 17 })).toBe(false)
    expect(acceptsCreate({ qualifiersPerGroup: 1 })).toBe(true)
    expect(acceptsCreate({ qualifiersPerGroup: 16 })).toBe(true)
  })

  it('validates every duration between 1 and 240 minutes', () => {
    for (const field of DURATION_FIELDS) {
      expect(acceptsCreate({ [field]: 0 })).toBe(false)
      expect(acceptsCreate({ [field]: 241 })).toBe(false)
      expect(acceptsCreate({ [field]: 1 })).toBe(true)
      expect(acceptsCreate({ [field]: 240 })).toBe(true)
    }
  })

  it('validates the break between matches between 0 and 120 minutes', () => {
    expect(acceptsCreate({ breakBetweenMin: -1 })).toBe(false)
    expect(acceptsCreate({ breakBetweenMin: 121 })).toBe(false)
    expect(acceptsCreate({ breakBetweenMin: 0 })).toBe(true)
    expect(acceptsCreate({ breakBetweenMin: 120 })).toBe(true)
  })

  it('validates the year between 1900 and 2200', () => {
    expect(acceptsCreate({ year: 1899 })).toBe(false)
    expect(acceptsCreate({ year: 2201 })).toBe(false)
    expect(acceptsCreate({ year: 1900 })).toBe(true)
    expect(acceptsCreate({ year: 2200 })).toBe(true)
  })

  it('accepts thirdPlaceMatch only as a boolean', () => {
    expect(acceptsCreate({ thirdPlaceMatch: 1 })).toBe(false)
    expect(acceptsCreate({ thirdPlaceMatch: 'true' })).toBe(false)
    expect(acceptsCreate({ thirdPlaceMatch: true })).toBe(true)
    expect(acceptsCreate({ thirdPlaceMatch: false })).toBe(true)
  })

  it('converts empty or whitespace-only optional text to null', () => {
    const result = tournamentCreateSchema.parse({
      name: 'Torneo',
      editionLabel: '   ',
      location: '',
      notes: ' ',
      articleUrl: ' ',
      championName: ' ',
      runnerUpName: '',
    })

    expect(result.editionLabel).toBeNull()
    expect(result.location).toBeNull()
    expect(result.notes).toBeNull()
    expect(result.articleUrl).toBeNull()
    expect(result.championName).toBeNull()
    expect(result.runnerUpName).toBeNull()
  })

  it('accepts a complete configuration', () => {
    const result = tournamentCreateSchema.safeParse({
      name: 'IX Edición',
      editionLabel: 'IX Edición',
      year: 2026,
      date: '2026-12-18',
      startTime: '09:30',
      location: 'Patio del instituto',
      notes: 'Notas del torneo',
      articleUrl: 'https://example.com/noticia',
      status: 'in_progress',
      completeness: 'partial',
      championName: 'Campeón',
      runnerUpName: 'Subcampeón',
      pointsWin: 4,
      pointsDraw: 2,
      pointsLoss: 1,
      tiebreakers: ['points', 'goal_difference', 'manual'],
      qualifiersPerGroup: 2,
      thirdPlaceMatch: true,
      knockoutStart: 'quarterfinal',
      durationGroupMin: 15,
      durationQuarterfinalMin: 20,
      durationSemifinalMin: 25,
      durationThirdPlaceMin: 30,
      durationFinalMin: 35,
      breakBetweenMin: 5,
    })

    expect(result.success).toBe(true)
  })
})

describe('tournamentUpdateSchema', () => {
  it('accepts a partial update and rejects an empty object', () => {
    expect(tournamentUpdateSchema.safeParse({ name: 'Nuevo nombre' }).success).toBe(true)
    expect(tournamentUpdateSchema.safeParse({ status: 'finished' }).success).toBe(true)
    expect(tournamentUpdateSchema.safeParse({ notes: 'Notas' }).success).toBe(true)
    expect(tournamentUpdateSchema.safeParse({}).success).toBe(false)
  })

  it('applies the same field rules when a field is present', () => {
    expect(tournamentUpdateSchema.safeParse({ name: '   ' }).success).toBe(false)
    expect(tournamentUpdateSchema.safeParse({ date: '2026-02-30' }).success).toBe(false)
    expect(tournamentUpdateSchema.safeParse({ startTime: '24:00' }).success).toBe(false)
    expect(tournamentUpdateSchema.safeParse({ tiebreakers: [] }).success).toBe(false)
    expect(
      tournamentUpdateSchema.safeParse({ tiebreakers: ['points', 'manual'] }).success,
    ).toBe(true)
  })

  it('rejects an update whose tiebreakers do not end with manual', () => {
    for (const tiebreakers of [['points'], ['manual', 'points']]) {
      const result = tournamentUpdateSchema.safeParse({ tiebreakers })

      expect(result.success).toBe(false)

      if (!result.success) {
        expect(result.error.issues[0]?.path).toEqual(['tiebreakers'])
      }
    }
  })

  it('converts empty optional text to null', () => {
    const result = tournamentUpdateSchema.parse({ notes: '   ', location: '' })

    expect(result.notes).toBeNull()
    expect(result.location).toBeNull()
  })
})

describe('tournamentDeleteSchema', () => {
  it('requires a string confirmName', () => {
    expect(tournamentDeleteSchema.safeParse({ confirmName: 'Torneo' }).success).toBe(true)
    expect(tournamentDeleteSchema.safeParse({}).success).toBe(false)
    expect(tournamentDeleteSchema.safeParse({ confirmName: 1 }).success).toBe(false)
  })
})

describe('tournamentDuplicateSchema', () => {
  it('trims the name and defaults the date to null when omitted', () => {
    expect(tournamentDuplicateSchema.parse({ name: '  X Edición  ' })).toEqual({
      name: 'X Edición',
      date: null,
    })
  })

  it('accepts a null date or a real YYYY-MM-DD date', () => {
    expect(
      tournamentDuplicateSchema.parse({ name: 'Torneo', date: null }),
    ).toEqual({ name: 'Torneo', date: null })
    expect(
      tournamentDuplicateSchema.parse({ name: 'Torneo', date: '2024-02-29' }),
    ).toEqual({ name: 'Torneo', date: '2024-02-29' })
    expect(
      tournamentDuplicateSchema.safeParse({ name: 'Torneo', date: '2027-12-17' })
        .success,
    ).toBe(true)
  })

  it('rejects a missing, empty, whitespace-only or too long name', () => {
    expect(tournamentDuplicateSchema.safeParse({}).success).toBe(false)
    expect(tournamentDuplicateSchema.safeParse({ name: '' }).success).toBe(false)
    expect(tournamentDuplicateSchema.safeParse({ name: '   ' }).success).toBe(false)
    expect(
      tournamentDuplicateSchema.safeParse({ name: 'a'.repeat(101) }).success,
    ).toBe(false)
    expect(
      tournamentDuplicateSchema.safeParse({ name: 'a'.repeat(100) }).success,
    ).toBe(true)
  })

  it('rejects invalid dates', () => {
    for (const date of [
      '2026-02-30',
      '2026-02-29',
      '2026-13-01',
      '18/12/2026',
      '2026-12-18T00:00:00.000Z',
      20261218,
    ]) {
      expect(
        tournamentDuplicateSchema.safeParse({ name: 'Torneo', date }).success,
      ).toBe(false)
    }
  })

  it('rejects unknown keys such as status, configuration, ids and group data', () => {
    const unknownKeys: Record<string, unknown> = {
      id: 1,
      revision: 1,
      status: 'in_progress',
      completeness: 'partial',
      editionLabel: 'IX Edición',
      year: 2026,
      startTime: '09:30',
      location: 'Patio',
      notes: 'Notas',
      coverImagePath: 'covers/tournament.webp',
      articleUrl: 'https://example.com/noticia',
      championName: 'Campeón',
      runnerUpName: 'Subcampeón',
      pointsWin: 4,
      pointsDraw: 2,
      pointsLoss: 1,
      tiebreakers: ['points', 'manual'],
      qualifiersPerGroup: 2,
      thirdPlaceMatch: true,
      knockoutStart: 'quarterfinal',
      durationGroupMin: 15,
      breakBetweenMin: 5,
      groups: [{ name: 'Grupo A', sortOrder: 1 }],
      teams: [],
      matches: [],
      players: [],
      sourceId: 1,
    }

    for (const [key, value] of Object.entries(unknownKeys)) {
      const result = tournamentDuplicateSchema.safeParse({
        name: 'Torneo',
        [key]: value,
      })

      expect(result.success, key).toBe(false)

      if (!result.success) {
        expect(
          result.error.issues.some(
            (issue) =>
              issue.code === 'unrecognized_keys'
              && issue.keys.includes(key),
          ),
          key,
        ).toBe(true)
      }
    }
  })
})

describe('legacy stored tiebreakers', () => {
  let testDatabase: TestDatabase

  beforeEach(() => {
    testDatabase = createTestDatabase()
  })

  afterEach(() => {
    destroyTestDatabase(testDatabase)
  })

  it('loads a stored list without manual while input validation rejects it', () => {
    const legacyTiebreakers = ['points', 'goal_difference']

    testDatabase.db
      .insert(tournaments)
      .values({
        name: 'Torneo heredado',
        tiebreakers: JSON.stringify(legacyTiebreakers),
      })
      .run()

    const row = testDatabase.db.select().from(tournaments).get()

    if (row === undefined) {
      throw new Error('Expected the legacy tournament row to exist')
    }

    expect(toTournamentDto(row).tiebreakers).toEqual(legacyTiebreakers)
    expect(
      tournamentCreateSchema.safeParse({
        name: 'Torneo',
        tiebreakers: legacyTiebreakers,
      }).success,
    ).toBe(false)
    expect(
      tournamentUpdateSchema.safeParse({ tiebreakers: legacyTiebreakers }).success,
    ).toBe(false)
  })
})
