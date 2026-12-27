import type { PublicTournamentDto } from '../../server/services/tournaments'

export const PUBLIC_TOURNAMENT_STORAGE_KEY = 'public-tournament-id'

export type PublicTournamentSelectionSource = 'query' | 'stored' | 'current' | 'none'

export interface PublicTournamentSelection<T extends Pick<PublicTournamentDto, 'id'> = PublicTournamentDto> {
  tournament: T | null
  source: PublicTournamentSelectionSource
}

export interface PublicTournamentQuery {
  torneo?: string
}

export interface PublicTournamentLink {
  path: string
  query: Record<string, string>
}

export type PublicTournamentOption = Pick<PublicTournamentDto, 'id' | 'name' | 'year'>

export interface PublicTournamentChoice {
  storedId: number | null
  query: PublicTournamentQuery
}

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export function parsePublicTournamentId(value: unknown): number | null {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) return null
  const id = Number(value)
  return Number.isSafeInteger(id) ? id : null
}

function candidateId(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value > 0 ? value : null
  }
  return parsePublicTournamentId(value)
}

function currentSelection<T extends Pick<PublicTournamentDto, 'id'>>(
  list: { current: number | null; tournaments: readonly T[] },
): PublicTournamentSelection<T> {
  const current = list.current === null
    ? undefined
    : list.tournaments.find(item => item.id === list.current)
  return current
    ? { tournament: current, source: 'current' }
    : { tournament: null, source: 'none' }
}

export function resolvePublicTournamentSelection<T extends Pick<PublicTournamentDto, 'id'>>(
  list: { current: number | null; tournaments: readonly T[] },
  candidates: { requestedId?: unknown; storedId?: unknown } = {},
): PublicTournamentSelection<T> {
  const requestedId = candidateId(candidates.requestedId)
  if (requestedId !== null) {
    const requested = list.tournaments.find(item => item.id === requestedId)
    if (requested) return { tournament: requested, source: 'query' }
    return currentSelection(list)
  }

  const storedId = candidateId(candidates.storedId)
  if (storedId !== null) {
    const stored = list.tournaments.find(item => item.id === storedId)
    if (stored) return { tournament: stored, source: 'stored' }
  }

  return currentSelection(list)
}

export function publicTournamentQuery(id: number | null | undefined): PublicTournamentQuery {
  return typeof id === 'number' && Number.isSafeInteger(id) && id > 0
    ? { torneo: String(id) }
    : {}
}

export function planPublicTournamentSelection(
  selectedId: number,
  currentId: number | null | undefined,
): PublicTournamentChoice {
  if (currentId !== null && currentId !== undefined && selectedId === currentId) {
    return { storedId: null, query: {} }
  }
  return { storedId: selectedId, query: publicTournamentQuery(selectedId) }
}

export function publicTournamentLink(path: string, selection: PublicTournamentQuery): PublicTournamentLink {
  const query: Record<string, string> = {}
  if (path !== '/directo' && selection.torneo !== undefined) query.torneo = selection.torneo
  return { path, query }
}

export function publicTournamentOptionLabel(
  tournament: PublicTournamentOption,
  tournaments: readonly Pick<PublicTournamentDto, 'id' | 'name'>[],
): string {
  const duplicateName = tournaments.some(
    other => other.id !== tournament.id && other.name === tournament.name,
  )
  if (!duplicateName || tournament.year === null) return tournament.name
  return `${tournament.name} (${tournament.year})`
}

export function readStoredPublicTournamentId(storage: StorageLike | null | undefined): number | null {
  if (!storage) return null
  try {
    return parsePublicTournamentId(storage.getItem(PUBLIC_TOURNAMENT_STORAGE_KEY))
  } catch {
    return null
  }
}

export function writeStoredPublicTournamentId(
  storage: StorageLike | null | undefined,
  id: number,
): void {
  if (!storage || !Number.isSafeInteger(id) || id <= 0) return
  try {
    storage.setItem(PUBLIC_TOURNAMENT_STORAGE_KEY, String(id))
  } catch {
    // Storage can be unavailable or full; the selection still works in memory.
  }
}

export function clearStoredPublicTournamentId(storage: StorageLike | null | undefined): void {
  if (!storage) return
  try {
    storage.removeItem(PUBLIC_TOURNAMENT_STORAGE_KEY)
  } catch {
    // Storage can be unavailable; ignoring it keeps the page usable.
  }
}
