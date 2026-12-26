import { describe, expect, it } from 'vitest'
import {
  PUBLIC_TOURNAMENT_STORAGE_KEY,
  clearStoredPublicTournamentId,
  parsePublicTournamentId,
  planPublicTournamentSelection,
  publicTournamentLink,
  publicTournamentOptionLabel,
  publicTournamentQuery,
  readStoredPublicTournamentId,
  resolvePublicTournamentSelection,
  writeStoredPublicTournamentId,
  type StorageLike,
} from '../../app/utils/public-tournament-selection'

const editions = [
  { id: 7, name: 'El Puig Champions League IX', year: 2026 },
  { id: 4, name: 'El Puig Champions League VIII', year: 2025 },
]
const list = { current: 7, tournaments: editions }

describe('parsePublicTournamentId', () => {
  it('accepts only strings with a positive safe integer id', () => {
    expect(parsePublicTournamentId('3')).toBe(3)
    expect(parsePublicTournamentId('12')).toBe(12)
    expect(parsePublicTournamentId(String(Number.MAX_SAFE_INTEGER))).toBe(Number.MAX_SAFE_INTEGER)
  })

  it.each([
    '', '0', '-1', '1.5', 'abc', '03', ' 3', '+3', '9007199254740993',
    ['3'], [], undefined, null, 3,
  ])('rejects %j', value => {
    expect(parsePublicTournamentId(value)).toBeNull()
  })
})

describe('resolvePublicTournamentSelection', () => {
  it('prefers a published query id over stored and current', () => {
    expect(resolvePublicTournamentSelection(list, { requestedId: '4', storedId: '7' }))
      .toEqual({ tournament: editions[1], source: 'query' })
    expect(resolvePublicTournamentSelection(list, { requestedId: '4', storedId: '4' }))
      .toEqual({ tournament: editions[1], source: 'query' })
  })

  it('falls back to current, not to stored, when a valid query id is missing or is a draft', () => {
    expect(resolvePublicTournamentSelection(list, { requestedId: '99', storedId: '4' }))
      .toEqual({ tournament: editions[0], source: 'current' })
    expect(resolvePublicTournamentSelection(list, { requestedId: '3', storedId: '4' }))
      .toEqual({ tournament: editions[0], source: 'current' })
  })

  it('ignores a malformed query and then applies the stored id', () => {
    for (const requestedId of ['', '0', '-1', '1.5', 'abc', ['4'], undefined, null]) {
      expect(resolvePublicTournamentSelection(list, { requestedId, storedId: '4' }))
        .toEqual({ tournament: editions[1], source: 'stored' })
    }
  })

  it('uses a published stored id only when no valid query id applies', () => {
    expect(resolvePublicTournamentSelection(list, { storedId: '4' }))
      .toEqual({ tournament: editions[1], source: 'stored' })
    expect(resolvePublicTournamentSelection(list, { storedId: parsePublicTournamentId('4') }))
      .toEqual({ tournament: editions[1], source: 'stored' })
  })

  it('falls back to current when the stored id is invalid or missing', () => {
    expect(resolvePublicTournamentSelection(list, { storedId: 'abc' }))
      .toEqual({ tournament: editions[0], source: 'current' })
    expect(resolvePublicTournamentSelection(list, { storedId: '99' }))
      .toEqual({ tournament: editions[0], source: 'current' })
  })

  it('uses current when neither query nor stored selects a published edition', () => {
    expect(resolvePublicTournamentSelection(list, {})).toEqual({ tournament: editions[0], source: 'current' })
    expect(resolvePublicTournamentSelection({ current: 7, tournaments: [editions[1]] }, {}))
      .toEqual({ tournament: null, source: 'none' })
  })

  it('returns none for an empty list or when nothing valid is available', () => {
    expect(resolvePublicTournamentSelection({ current: null, tournaments: [] }, { requestedId: '3', storedId: '4' }))
      .toEqual({ tournament: null, source: 'none' })
    expect(resolvePublicTournamentSelection({ current: null, tournaments: [] }, {}))
      .toEqual({ tournament: null, source: 'none' })
    expect(resolvePublicTournamentSelection({ current: 99, tournaments: editions }, { storedId: '99' }))
      .toEqual({ tournament: null, source: 'none' })
  })

  it('keeps a valid stored or query selection when current is invalid or null', () => {
    expect(resolvePublicTournamentSelection({ current: 99, tournaments: editions }, { storedId: '4' }))
      .toEqual({ tournament: editions[1], source: 'stored' })
    expect(resolvePublicTournamentSelection({ current: null, tournaments: editions }, { requestedId: '4' }))
      .toEqual({ tournament: editions[1], source: 'query' })
  })
})

describe('selection helpers', () => {
  it('builds the explicit query or an empty object', () => {
    expect(publicTournamentQuery(4)).toEqual({ torneo: '4' })
    expect(publicTournamentQuery(null)).toEqual({})
    expect(publicTournamentQuery(undefined)).toEqual({})
    expect(publicTournamentQuery(0)).toEqual({})
  })

  it('does not pin the admin-current edition and pins any other selection', () => {
    expect(planPublicTournamentSelection(7, 7)).toEqual({ storedId: null, query: {} })
    expect(planPublicTournamentSelection(4, 7)).toEqual({ storedId: 4, query: { torneo: '4' } })
    expect(planPublicTournamentSelection(4, null)).toEqual({ storedId: 4, query: { torneo: '4' } })
  })

  it('carries the selection query on public links and keeps clean links clean', () => {
    expect(publicTournamentLink('/jornadas', { torneo: '4' }))
      .toEqual({ path: '/jornadas', query: { torneo: '4' } })
    expect(publicTournamentLink('/equipos', {})).toEqual({ path: '/equipos', query: {} })
  })

  it('never carries the selection query on the live link', () => {
    expect(publicTournamentLink('/directo', { torneo: '4' }))
      .toEqual({ path: '/directo', query: {} })
  })

  it('appends the year only when two options share the same name', () => {
    const duplicates = [
      { id: 1, name: 'Copa del Patio', year: 2025 },
      { id: 2, name: 'Copa del Patio', year: 2026 },
      { id: 3, name: 'Liga Local', year: 2026 },
    ]
    expect(publicTournamentOptionLabel(duplicates[0]!, duplicates)).toBe('Copa del Patio (2025)')
    expect(publicTournamentOptionLabel(duplicates[1]!, duplicates)).toBe('Copa del Patio (2026)')
    expect(publicTournamentOptionLabel(duplicates[2]!, duplicates)).toBe('Liga Local')
    expect(publicTournamentOptionLabel({ id: 4, name: 'Copa del Patio', year: null }, duplicates))
      .toBe('Copa del Patio')
  })
})

describe('stored selection helpers', () => {
  function memoryStorage(): StorageLike & { values: Map<string, string> } {
    const values = new Map<string, string>()
    return {
      values,
      getItem: key => values.get(key) ?? null,
      setItem: (key, value) => { values.set(key, value) },
      removeItem: key => { values.delete(key) },
    }
  }

  it('reads, writes and clears the public tournament id key', () => {
    const storage = memoryStorage()
    writeStoredPublicTournamentId(storage, 4)
    expect(storage.values.get(PUBLIC_TOURNAMENT_STORAGE_KEY)).toBe('4')
    expect(readStoredPublicTournamentId(storage)).toBe(4)

    storage.values.set(PUBLIC_TOURNAMENT_STORAGE_KEY, 'draft')
    expect(readStoredPublicTournamentId(storage)).toBeNull()

    clearStoredPublicTournamentId(storage)
    expect(storage.values.has(PUBLIC_TOURNAMENT_STORAGE_KEY)).toBe(false)
    expect(readStoredPublicTournamentId(storage)).toBeNull()
  })

  it('ignores invalid writes and missing storage', () => {
    const storage = memoryStorage()
    writeStoredPublicTournamentId(storage, 0)
    writeStoredPublicTournamentId(storage, -2)
    expect(storage.values.size).toBe(0)
    expect(readStoredPublicTournamentId(null)).toBeNull()
    expect(() => writeStoredPublicTournamentId(undefined, 4)).not.toThrow()
    expect(() => clearStoredPublicTournamentId(null)).not.toThrow()
  })

  it('swallows read, write and clear errors from storage', () => {
    const throwing: StorageLike = {
      getItem: () => { throw new Error('blocked') },
      setItem: () => { throw new Error('blocked') },
      removeItem: () => { throw new Error('blocked') },
    }
    expect(readStoredPublicTournamentId(throwing)).toBeNull()
    expect(() => writeStoredPublicTournamentId(throwing, 4)).not.toThrow()
    expect(() => clearStoredPublicTournamentId(throwing)).not.toThrow()
  })
})
