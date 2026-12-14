import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRenderer, type App } from 'vue'
import { useLivePolling } from '../../app/composables/useLivePolling'
import type { LiveStateDto } from '../../server/services/match-live'

class PageVisibility extends EventTarget {
  hidden = false

  setHidden(hidden: boolean) {
    this.hidden = hidden
    this.dispatchEvent(new Event('visibilitychange'))
  }
}

const renderer = createRenderer<object, object>({
  createElement: () => ({}),
  createText: () => ({}),
  createComment: () => ({}),
  insert: () => {},
  remove: () => {},
  setText: () => {},
  setElementText: () => {},
  parentNode: () => null,
  nextSibling: () => null,
  patchProp: () => {},
})

function snapshot(revision: number): LiveStateDto {
  return {
    revision, liveMatch: null, upcomingMatches: [],
    display: { mode: 'full', panel: 'standings', showNextMatchPopup: false },
  }
}

const fetch = vi.fn<(url: string, options: { signal: AbortSignal; query?: { since: number } }) => Promise<unknown>>()
let visibility: PageVisibility
let app: App<object> | undefined

function mountPolling() {
  let state: ReturnType<typeof useLivePolling> | undefined
  app = renderer.createApp({
    setup() {
      state = useLivePolling(7)
      return () => null
    },
  })
  app.mount({})
  if (!state) throw new Error('Polling did not mount')
  return state
}

function unmount() {
  app?.unmount()
  app = undefined
}

beforeEach(() => {
  vi.useFakeTimers()
  fetch.mockReset()
  visibility = new PageVisibility()
  vi.stubGlobal('document', visibility)
  vi.stubGlobal('$fetch', fetch)
})

afterEach(() => {
  unmount()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('useLivePolling', () => {
  it('polls immediately, sends revision zero, and replaces data only for full responses', async () => {
    fetch.mockResolvedValueOnce(snapshot(0))
      .mockResolvedValueOnce({ changed: false })
      .mockResolvedValueOnce(snapshot(5))
      .mockResolvedValue({ changed: false })
    const { data, offline } = mountPolling()

    expect(fetch).toHaveBeenCalledWith('/api/tournaments/7/live', expect.objectContaining({ query: undefined, retry: 0 }))
    await vi.advanceTimersByTimeAsync(2999)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(data.value).toEqual(snapshot(0))
    await vi.advanceTimersByTimeAsync(1)
    expect(fetch.mock.calls[1]?.[1].query).toEqual({ since: 0 })
    expect(data.value).toEqual(snapshot(0))
    await vi.advanceTimersByTimeAsync(3000)
    expect(data.value).toEqual(snapshot(5))
    await vi.advanceTimersByTimeAsync(3000)
    expect(fetch.mock.calls[3]?.[1].query).toEqual({ since: 5 })
    expect(offline.value).toBe(false)
  })

  it('keeps the snapshot through failures, caps retry delays, and resets on an unchanged success', async () => {
    fetch.mockResolvedValueOnce(snapshot(3))
    for (const statusCode of [400, 404, 500, null, null]) {
      fetch.mockRejectedValueOnce({ statusCode })
    }
    fetch.mockResolvedValue({ changed: false })
    const { data, offline } = mountPolling()

    await vi.advanceTimersByTimeAsync(3000)
    for (const [index, delay] of [6000, 12000, 24000, 30000, 30000].entries()) {
      expect(data.value).toEqual(snapshot(3))
      expect(offline.value).toBe(true)
      expect(fetch.mock.lastCall?.[1].query).toEqual({ since: 3 })
      await vi.advanceTimersByTimeAsync(delay - 1)
      expect(fetch).toHaveBeenCalledTimes(index + 2)
      await vi.advanceTimersByTimeAsync(1)
      expect(fetch).toHaveBeenCalledTimes(index + 3)
    }
    expect(offline.value).toBe(false)
    expect(data.value).toEqual(snapshot(3))
    await vi.advanceTimersByTimeAsync(2999)
    expect(fetch).toHaveBeenCalledTimes(7)
    await vi.advanceTimersByTimeAsync(1)
    expect(fetch).toHaveBeenCalledTimes(8)
  })

  it('does not poll while hidden, then resumes immediately with the last revision', async () => {
    visibility.setHidden(true)
    fetch.mockResolvedValueOnce(snapshot(2)).mockResolvedValue({ changed: false })
    mountPolling()

    await vi.advanceTimersByTimeAsync(9000)
    expect(fetch).not.toHaveBeenCalled()
    visibility.setHidden(false)
    expect(fetch).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(100)
    visibility.setHidden(true)
    await vi.advanceTimersByTimeAsync(9000)
    expect(fetch).toHaveBeenCalledTimes(1)
    visibility.setHidden(false)
    expect(fetch.mock.calls[1]?.[1].query).toEqual({ since: 2 })
  })

  it('allows one request at a time and ignores a response aborted on hide', async () => {
    const pending = Promise.withResolvers<LiveStateDto>()
    fetch.mockReturnValueOnce(pending.promise).mockResolvedValue(snapshot(2))
    const { data, offline } = mountPolling()

    await vi.advanceTimersByTimeAsync(9000)
    expect(fetch).toHaveBeenCalledTimes(1)
    visibility.setHidden(true)
    expect(fetch.mock.calls[0]?.[1].signal.aborted).toBe(true)
    visibility.setHidden(false)
    expect(fetch).toHaveBeenCalledTimes(1)
    pending.resolve(snapshot(99))
    await vi.advanceTimersByTimeAsync(0)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(fetch.mock.calls[1]?.[1].query).toBeUndefined()
    expect(data.value).toEqual(snapshot(2))
    expect(offline.value).toBe(false)
  })

  it('aborts pending work and removes the visibility listener on unmount', async () => {
    const pending = Promise.withResolvers<LiveStateDto>()
    fetch.mockReturnValue(pending.promise)
    const { data } = mountPolling()

    unmount()
    expect(fetch.mock.calls[0]?.[1].signal.aborted).toBe(true)
    visibility.setHidden(true)
    visibility.setHidden(false)
    pending.resolve(snapshot(99))
    await vi.advanceTimersByTimeAsync(30000)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(data.value).toBeNull()
  })

  it('clears a scheduled poll on unmount', async () => {
    fetch.mockResolvedValue(snapshot(0))
    mountPolling()
    await vi.advanceTimersByTimeAsync(100)
    expect(vi.getTimerCount()).toBe(1)

    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })
})
