import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { tournaments } from '../server/database/schema'
import {
  createTournament,
  updateTournament,
} from '../server/services/tournaments'
import {
  tournamentCreateSchema,
  tournamentUpdateSchema,
} from '../server/validation/tournament'
import {
  createTestDatabase,
  destroyTestDatabase,
  type TestDatabase,
} from './helpers/database'

const OLD_TIMESTAMP = '2020-01-01T00:00:00.000Z'
const BASELINE_REVISION = 7

let testDatabase: TestDatabase
let db: TestDatabase['db']

beforeEach(() => {
  testDatabase = createTestDatabase()
  db = testDatabase.db
})

afterEach(() => {
  destroyTestDatabase(testDatabase)
})

function create(overrides: Record<string, unknown> = {}) {
  const input = tournamentCreateSchema.parse({ name: 'Torneo', ...overrides })

  return createTournament(db, input)
}

function setBaseline(tournamentId: number): void {
  db.$client
    .prepare(
      'UPDATE tournaments SET created_at = ?, updated_at = ?, revision = ? WHERE id = ?',
    )
    .run(
      OLD_TIMESTAMP,
      OLD_TIMESTAMP,
      BASELINE_REVISION,
      tournamentId,
    )
}

function readRow(tournamentId: number) {
  return db
    .select()
    .from(tournaments)
    .where(eq(tournaments.id, tournamentId))
    .get()
}

function expectUpdatedAtChanged(tournamentId: number): void {
  const row = readRow(tournamentId)

  expect(row?.updatedAt).not.toBe(OLD_TIMESTAMP)
  expect(new Date(row?.updatedAt ?? '').getTime()).toBeGreaterThan(
    new Date(OLD_TIMESTAMP).getTime(),
  )
}

const RELEVANT_CHANGES: ReadonlyArray<{
  label: string
  patch: Record<string, unknown>
}> = [
  { label: 'pointsWin', patch: { pointsWin: 4 } },
  { label: 'pointsDraw', patch: { pointsDraw: 2 } },
  { label: 'pointsLoss', patch: { pointsLoss: 1 } },
  { label: 'tiebreakers', patch: { tiebreakers: ['points', 'manual'] } },
  { label: 'qualifiersPerGroup', patch: { qualifiersPerGroup: 2 } },
]

const IRRELEVANT_CHANGES: ReadonlyArray<{
  label: string
  patch: Record<string, unknown>
}> = [
  { label: 'name', patch: { name: 'Otro torneo' } },
  { label: 'editionLabel', patch: { editionLabel: 'X Edición' } },
  { label: 'year', patch: { year: 2026 } },
  { label: 'date', patch: { date: '2026-12-18' } },
  { label: 'startTime', patch: { startTime: '09:30' } },
  { label: 'location', patch: { location: 'Patio del instituto' } },
  { label: 'notes', patch: { notes: 'Notas nuevas' } },
  { label: 'articleUrl', patch: { articleUrl: 'https://example.com/noticia' } },
  { label: 'status', patch: { status: 'finished' } },
  { label: 'completeness', patch: { completeness: 'partial' } },
  { label: 'championName', patch: { championName: 'Campeón' } },
  { label: 'runnerUpName', patch: { runnerUpName: 'Subcampeón' } },
  { label: 'thirdPlaceMatch', patch: { thirdPlaceMatch: true } },
  { label: 'knockoutStart', patch: { knockoutStart: 'quarterfinal' } },
  { label: 'durationGroupMin', patch: { durationGroupMin: 15 } },
  { label: 'durationQuarterfinalMin', patch: { durationQuarterfinalMin: 20 } },
  { label: 'durationSemifinalMin', patch: { durationSemifinalMin: 25 } },
  { label: 'durationThirdPlaceMin', patch: { durationThirdPlaceMin: 30 } },
  { label: 'durationFinalMin', patch: { durationFinalMin: 35 } },
  { label: 'breakBetweenMin', patch: { breakBetweenMin: 5 } },
]

describe('updateTournament revision', () => {
  for (const change of RELEVANT_CHANGES) {
    it(`bumps the revision exactly once when ${change.label} changes`, () => {
      const tournament = create()
      setBaseline(tournament.id)

      const updated = updateTournament(
        db,
        tournament.id,
        tournamentUpdateSchema.parse(change.patch),
      )

      expect(updated?.revision).toBe(BASELINE_REVISION + 1)
      expect(readRow(tournament.id)?.revision).toBe(BASELINE_REVISION + 1)
      expectUpdatedAtChanged(tournament.id)
    })
  }

  it('bumps the revision exactly once for a multi-field patch with one relevant change', () => {
    const tournament = create()
    setBaseline(tournament.id)

    const updated = updateTournament(
      db,
      tournament.id,
      tournamentUpdateSchema.parse({
        name: 'Nombre nuevo',
        notes: 'Notas nuevas',
        pointsWin: 4,
        status: 'finished',
      }),
    )

    expect(updated?.revision).toBe(BASELINE_REVISION + 1)
    expect(readRow(tournament.id)?.revision).toBe(BASELINE_REVISION + 1)
    expect(updated?.name).toBe('Nombre nuevo')
    expect(updated?.pointsWin).toBe(4)
    expectUpdatedAtChanged(tournament.id)
  })

  it('does not bump the revision when a relevant field keeps its value', () => {
    const tournament = create()
    setBaseline(tournament.id)

    const updated = updateTournament(
      db,
      tournament.id,
      tournamentUpdateSchema.parse({ pointsWin: 3 }),
    )

    expect(updated?.revision).toBe(BASELINE_REVISION)
    expect(readRow(tournament.id)?.revision).toBe(BASELINE_REVISION)
    expectUpdatedAtChanged(tournament.id)
  })

  it('does not bump the revision when a same-value relevant field comes with an unrelated change', () => {
    const tournament = create()
    setBaseline(tournament.id)

    const updated = updateTournament(
      db,
      tournament.id,
      tournamentUpdateSchema.parse({ pointsWin: 3, name: 'Nombre nuevo' }),
    )

    expect(updated?.revision).toBe(BASELINE_REVISION)
    expect(readRow(tournament.id)?.revision).toBe(BASELINE_REVISION)
    expect(updated?.name).toBe('Nombre nuevo')
    expectUpdatedAtChanged(tournament.id)
  })

  it('compares tiebreakers by parsed value rather than by raw JSON text', () => {
    const tournament = create()
    db.$client
      .prepare('UPDATE tournaments SET tiebreakers = ? WHERE id = ?')
      .run('["points", "manual"]', tournament.id)
    setBaseline(tournament.id)

    const updated = updateTournament(
      db,
      tournament.id,
      tournamentUpdateSchema.parse({ tiebreakers: ['points', 'manual'] }),
    )

    expect(updated?.revision).toBe(BASELINE_REVISION)
    expect(readRow(tournament.id)?.revision).toBe(BASELINE_REVISION)
    expectUpdatedAtChanged(tournament.id)
  })

  for (const change of IRRELEVANT_CHANGES) {
    it(`does not bump the revision when only ${change.label} changes`, () => {
      const tournament = create()
      setBaseline(tournament.id)

      const updated = updateTournament(
        db,
        tournament.id,
        tournamentUpdateSchema.parse(change.patch),
      )

      expect(updated?.revision).toBe(BASELINE_REVISION)
      expect(readRow(tournament.id)?.revision).toBe(BASELINE_REVISION)
      expectUpdatedAtChanged(tournament.id)
    })
  }

  it('returns null and mutates nothing when the tournament does not exist', () => {
    const tournament = create()
    setBaseline(tournament.id)

    const before = db.select().from(tournaments).all()
    const updated = updateTournament(
      db,
      9999,
      tournamentUpdateSchema.parse({ pointsWin: 4 }),
    )

    expect(updated).toBeNull()
    expect(db.select().from(tournaments).all()).toEqual(before)
    expect(readRow(tournament.id)?.revision).toBe(BASELINE_REVISION)
    expect(readRow(tournament.id)?.updatedAt).toBe(OLD_TIMESTAMP)
  })

  it('moves a baseline revision of 7 to 8 only for relevant changes', () => {
    const tournament = create()
    setBaseline(tournament.id)

    const sameValue = updateTournament(
      db,
      tournament.id,
      tournamentUpdateSchema.parse({ pointsWin: 3, notes: 'Notas' }),
    )
    expect(sameValue?.revision).toBe(BASELINE_REVISION)

    const relevant = updateTournament(
      db,
      tournament.id,
      tournamentUpdateSchema.parse({ pointsDraw: 2 }),
    )
    expect(relevant?.revision).toBe(BASELINE_REVISION + 1)

    const irrelevant = updateTournament(
      db,
      tournament.id,
      tournamentUpdateSchema.parse({ name: 'Otro nombre' }),
    )
    expect(irrelevant?.revision).toBe(BASELINE_REVISION + 1)
    expectUpdatedAtChanged(tournament.id)
  })
})
