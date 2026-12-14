import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, shallowRef, type EffectScope } from 'vue'
import { useRevisionStandings } from '../../app/composables/useRevisionStandings'
import type { MatchDto } from '../../server/services/calendar'
import type { LiveStateDto } from '../../server/services/match-live'
import type { TournamentStandingsDto } from '../../server/services/tournament-standings'

const fetch = vi.fn<(url: string, options: { signal: AbortSignal; query: { provisional: boolean } }) => Promise<unknown>>()
const groupMatch: MatchDto = {
  id: 1, tournamentId: 7, stage: 'group', groupId: 2, roundNumber: 1, matchOrder: 1,
  homeTeam: null, awayTeam: null, homeLabel: null, awayLabel: null, scheduledAt: null,
  status: 'live', homeGoals: 2, awayGoals: 1, homeFouls: 0, awayFouls: 0,
}
const live = shallowRef<LiveStateDto | null>(null)
let scope: EffectScope

function liveSnapshot(revision: number, liveMatch: MatchDto | null = null): LiveStateDto {
  return {
    revision, liveMatch, upcomingMatches: [],
    display: { mode: 'split', panel: 'standings', showNextMatchPopup: false },
  }
}

function table(revision: number): TournamentStandingsDto {
  return { revision, groups: [] }
}

function start() {
  const result = scope.run(() => useRevisionStandings(7, live))
  if (!result) throw new Error('Standings scope is not active')
  return result
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('$fetch', fetch.mockReset())
  live.value = null
  scope = effectScope()
})

afterEach(() => {
  scope.stop()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('useRevisionStandings', () => {
  it('waits for live data, then loads each revision only once', async () => {
    fetch.mockResolvedValueOnce(table(0)).mockResolvedValueOnce(table(1))
    const { standings } = start()
    expect(fetch).not.toHaveBeenCalled()

    live.value = liveSnapshot(0, groupMatch)
    await vi.advanceTimersByTimeAsync(0)
    expect(fetch).toHaveBeenLastCalledWith('/api/tournaments/7/standings', expect.objectContaining({ query: { provisional: true } }))
    expect(standings.value).toEqual({ data: table(0), provisionalMatchId: 1 })

    live.value = { ...liveSnapshot(0, groupMatch), display: { mode: 'full', panel: 'upcoming', showNextMatchPopup: false } }
    await vi.advanceTimersByTimeAsync(0)
    expect(fetch).toHaveBeenCalledTimes(1)

    live.value = liveSnapshot(1, { ...groupMatch, stage: 'final', groupId: null })
    await vi.advanceTimersByTimeAsync(0)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(fetch.mock.lastCall?.[1].query).toEqual({ provisional: false })
    expect(standings.value).toEqual({ data: table(1), provisionalMatchId: null })
  })

  it('keeps the last good standings through a failed request and recovers on retry', async () => {
    live.value = liveSnapshot(1)
    fetch.mockResolvedValueOnce(table(1)).mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce(table(2))
    const { standings, offline } = start()
    await vi.advanceTimersByTimeAsync(0)

    live.value = liveSnapshot(2, groupMatch)
    await vi.advanceTimersByTimeAsync(5999)
    expect(offline.value).toBe(true)
    expect(standings.value).toEqual({ data: table(1), provisionalMatchId: null })
    expect(fetch).toHaveBeenCalledTimes(2)

    await vi.advanceTimersByTimeAsync(1)
    expect(offline.value).toBe(false)
    expect(standings.value).toEqual({ data: table(2), provisionalMatchId: 1 })
    await vi.advanceTimersByTimeAsync(6000)
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  it('waits for the matching live revision if the standings API has advanced first', async () => {
    live.value = liveSnapshot(1)
    fetch.mockResolvedValueOnce(table(2))
    const { standings } = start()
    await vi.advanceTimersByTimeAsync(0)
    expect(standings.value).toBeNull()

    live.value = liveSnapshot(2)
    await vi.advanceTimersByTimeAsync(0)
    expect(standings.value?.data).toEqual(table(2))
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('does not reuse a newer response requested with a different provisional flag', async () => {
    live.value = liveSnapshot(1, groupMatch)
    fetch.mockResolvedValueOnce(table(2)).mockResolvedValueOnce(table(2))
    const { standings } = start()
    await vi.advanceTimersByTimeAsync(0)

    live.value = liveSnapshot(2)
    await vi.advanceTimersByTimeAsync(0)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(standings.value).toEqual({ data: table(2), provisionalMatchId: null })
  })

  it('ignores a stale response and cancels outstanding requests when the scope stops', async () => {
    const first = Promise.withResolvers<TournamentStandingsDto>()
    const second = Promise.withResolvers<TournamentStandingsDto>()
    fetch.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    live.value = liveSnapshot(1)
    const { standings } = start()

    live.value = liveSnapshot(2)
    await vi.advanceTimersByTimeAsync(0)
    expect(fetch.mock.calls[0]?.[1].signal.aborted).toBe(true)
    first.resolve(table(1))
    await vi.advanceTimersByTimeAsync(0)
    expect(standings.value).toBeNull()

    scope.stop()
    expect(fetch.mock.calls[1]?.[1].signal.aborted).toBe(true)
    second.resolve(table(2))
    await vi.advanceTimersByTimeAsync(6000)
    expect(standings.value).toBeNull()
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
