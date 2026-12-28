import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  tournaments,
  type NewTournament,
} from '../server/database/schema'
import { bumpTournamentRevision } from '../server/services/calendar'
import {
  DEFAULT_TV_DISPLAY_STATE,
  getTvDisplayState,
  updateTvDisplayState,
  type UpdateTvDisplayStateResult,
} from '../server/services/tv-display'
import { updateTournament } from '../server/services/tournaments'
import { tournamentUpdateSchema } from '../server/validation/tournament'
import {
  tvDisplayStateSchema,
  type TvDisplayState,
} from '../server/validation/tv-display'
import {
  createTestDatabase,
  destroyTestDatabase,
  type TestDatabase,
} from './helpers/database'

const OLD_UPDATED_AT = '2026-01-01T00:00:00.000Z'
const DEFAULT_DISPLAY_JSON =
  '{"mode":"full","panel":"standings","showNextMatchPopup":false}'

const SPLIT_DISPLAY: TvDisplayState = {
  mode: 'split',
  panel: 'upcoming',
  showNextMatchPopup: true,
}

const CHAMPION_DISPLAY: TvDisplayState = {
  mode: 'champion',
  panel: 'standings',
  showNextMatchPopup: false,
}

let testDatabase: TestDatabase
let db: TestDatabase['db']

beforeEach(() => {
  testDatabase = createTestDatabase()
  db = testDatabase.db
})

afterEach(() => {
  destroyTestDatabase(testDatabase)
})

function insertTournament(
  overrides: Partial<NewTournament> = {},
): number {
  const row = db
    .insert(tournaments)
    .values({ name: 'Torneo', ...overrides })
    .returning({ id: tournaments.id })
    .get()

  if (row === undefined) {
    throw new Error('Expected the tournament to be inserted')
  }

  return row.id
}

function getTournamentRow(tournamentId: number) {
  return db
    .select()
    .from(tournaments)
    .where(eq(tournaments.id, tournamentId))
    .get()
}

function requireTournamentRow(tournamentId: number) {
  const row = getTournamentRow(tournamentId)

  if (row === undefined) {
    throw new Error('Expected the tournament row to exist')
  }

  return row
}

function setStoredDisplay(tournamentId: number, value: string): void {
  db.update(tournaments)
    .set({ tvDisplayState: value })
    .where(eq(tournaments.id, tournamentId))
    .run()
}

function expectUpdated(
  result: UpdateTvDisplayStateResult,
): { display: TvDisplayState; revision: number } {
  if (result.status !== 'updated') {
    throw new Error(`Expected an updated display, got ${result.status}`)
  }

  return { display: result.display, revision: result.revision }
}

function expectUnchanged(
  result: UpdateTvDisplayStateResult,
): { display: TvDisplayState; revision: number } {
  if (result.status !== 'unchanged') {
    throw new Error(`Expected an unchanged display, got ${result.status}`)
  }

  return { display: result.display, revision: result.revision }
}

describe('getTvDisplayState', () => {
  it('returns the default display for a new tournament', () => {
    const tournamentId = insertTournament({ revision: 2 })

    expect(getTvDisplayState(db, tournamentId)).toEqual({
      display: DEFAULT_TV_DISPLAY_STATE,
      revision: 2,
    })
    expect(requireTournamentRow(tournamentId).tvDisplayState).toBe(
      DEFAULT_DISPLAY_JSON,
    )
  })

  it('returns null for a nonexistent tournament', () => {
    expect(getTvDisplayState(db, 9999)).toBeNull()
  })

  it.each([
    [DEFAULT_DISPLAY_JSON, DEFAULT_TV_DISPLAY_STATE],
    [
      '{"mode":"split","panel":"upcoming","showNextMatchPopup":true}',
      SPLIT_DISPLAY,
    ],
  ])(
    'still parses a previously stored full or split state (%s)',
    (storedValue, expectedDisplay) => {
      const tournamentId = insertTournament({ revision: 2 })
      setStoredDisplay(tournamentId, storedValue)

      expect(getTvDisplayState(db, tournamentId)).toEqual({
        display: expectedDisplay,
        revision: 2,
      })
    },
  )

  it.each([
    'not-json',
    'null',
    '[]',
    '{}',
    '{"mode":"full","panel":"standings"}',
    '{"mode":"wide","panel":"standings","showNextMatchPopup":false}',
    '{"mode":"podium","panel":"standings","showNextMatchPopup":false}',
    '{"mode":"full","panel":"none","showNextMatchPopup":false}',
    '{"mode":"full","panel":"standings","showNextMatchPopup":"true"}',
    '{"mode":"full","panel":"standings","showNextMatchPopup":false,"extra":true}',
  ])('fails closed when the stored value is %s', (storedValue) => {
    const tournamentId = insertTournament()
    setStoredDisplay(tournamentId, storedValue)

    expect(() => getTvDisplayState(db, tournamentId)).toThrow(
      /Stored tournament tv display state/,
    )

    // The error never echoes the raw stored JSON.
    try {
      getTvDisplayState(db, tournamentId)
    } catch (error) {
      expect((error as Error).message).not.toContain(storedValue)
    }
  })
})

describe('updateTvDisplayState', () => {
  it('updates the display and bumps the revision exactly once', () => {
    const tournamentId = insertTournament({
      revision: 3,
      updatedAt: OLD_UPDATED_AT,
    })

    const result = expectUpdated(
      updateTvDisplayState(db, tournamentId, SPLIT_DISPLAY),
    )

    expect(result).toEqual({ display: SPLIT_DISPLAY, revision: 4 })

    const row = requireTournamentRow(tournamentId)

    expect(row.tvDisplayState).toBe(JSON.stringify(SPLIT_DISPLAY))
    expect(row.revision).toBe(4)
    expect(row.updatedAt).not.toBe(OLD_UPDATED_AT)
    expect(getTvDisplayState(db, tournamentId)).toEqual({
      display: SPLIT_DISPLAY,
      revision: 4,
    })
  })

  it.each([
    DEFAULT_DISPLAY_JSON,
    '{"panel":"standings","showNextMatchPopup":false,"mode":"full"}',
  ])(
    'treats an identical stored state (%s) as unchanged',
    (storedValue) => {
      const tournamentId = insertTournament({
        revision: 5,
        updatedAt: OLD_UPDATED_AT,
      })
      setStoredDisplay(tournamentId, storedValue)
      const before = requireTournamentRow(tournamentId)

      const result = expectUnchanged(
        updateTvDisplayState(db, tournamentId, DEFAULT_TV_DISPLAY_STATE),
      )

      expect(result).toEqual({
        display: DEFAULT_TV_DISPLAY_STATE,
        revision: 5,
      })
      expect(requireTournamentRow(tournamentId)).toEqual(before)
      expect(requireTournamentRow(tournamentId).updatedAt).toBe(
        OLD_UPDATED_AT,
      )
    },
  )

  it('persists a champion state and bumps the revision exactly once', () => {
    const tournamentId = insertTournament({
      revision: 3,
      updatedAt: OLD_UPDATED_AT,
    })

    const result = expectUpdated(
      updateTvDisplayState(db, tournamentId, CHAMPION_DISPLAY),
    )

    expect(result).toEqual({ display: CHAMPION_DISPLAY, revision: 4 })

    const row = requireTournamentRow(tournamentId)

    expect(row.tvDisplayState).toBe(JSON.stringify(CHAMPION_DISPLAY))
    expect(row.revision).toBe(4)
    expect(row.updatedAt).not.toBe(OLD_UPDATED_AT)
    expect(getTvDisplayState(db, tournamentId)).toEqual({
      display: CHAMPION_DISPLAY,
      revision: 4,
    })
  })

  it('treats saving the identical champion state as a no-op', () => {
    const tournamentId = insertTournament({
      revision: 4,
      updatedAt: OLD_UPDATED_AT,
      tvDisplayState: JSON.stringify(CHAMPION_DISPLAY),
    })
    const before = requireTournamentRow(tournamentId)

    const result = expectUnchanged(
      updateTvDisplayState(db, tournamentId, CHAMPION_DISPLAY),
    )

    expect(result).toEqual({ display: CHAMPION_DISPLAY, revision: 4 })
    expect(requireTournamentRow(tournamentId)).toEqual(before)
  })

  it('returns tournament_not_found and changes nothing', () => {
    const tournamentId = insertTournament({ revision: 2 })
    const before = requireTournamentRow(tournamentId)

    expect(updateTvDisplayState(db, 9999, SPLIT_DISPLAY)).toEqual({
      status: 'tournament_not_found',
    })
    expect(requireTournamentRow(tournamentId)).toEqual(before)
  })

  it('fails closed on corrupted stored JSON without writing or bumping', () => {
    const tournamentId = insertTournament({ revision: 7 })
    setStoredDisplay(tournamentId, '{"mode":"full","panel":"standings"}')
    const before = requireTournamentRow(tournamentId)

    expect(() =>
      updateTvDisplayState(db, tournamentId, SPLIT_DISPLAY),
    ).toThrow(/Stored tournament tv display state/)
    expect(requireTournamentRow(tournamentId)).toEqual(before)
    expect(requireTournamentRow(tournamentId).revision).toBe(7)
  })

  it('is not affected by other tournament writes', () => {
    const tournamentId = insertTournament({ revision: 1 })

    expectUpdated(updateTvDisplayState(db, tournamentId, SPLIT_DISPLAY))

    const updated = updateTournament(
      db,
      tournamentId,
      tournamentUpdateSchema.parse({
        name: 'Nombre nuevo',
        status: 'finished',
      }),
    )

    expect(updated?.name).toBe('Nombre nuevo')

    bumpTournamentRevision(db, tournamentId)

    const row = requireTournamentRow(tournamentId)

    expect(row.revision).toBe(3)
    expect(row.tvDisplayState).toBe(JSON.stringify(SPLIT_DISPLAY))
    expect(getTvDisplayState(db, tournamentId)).toEqual({
      display: SPLIT_DISPLAY,
      revision: 3,
    })
  })
})

describe('tvDisplayStateSchema', () => {
  it('accepts the new champion mode and rejects an unknown mode', () => {
    expect(tvDisplayStateSchema.safeParse(CHAMPION_DISPLAY).success).toBe(true)
    expect(
      tvDisplayStateSchema.safeParse({
        mode: 'podium',
        panel: 'standings',
        showNextMatchPopup: false,
      }).success,
    ).toBe(false)
  })
})
