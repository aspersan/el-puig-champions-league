import { effectScope, ref } from 'vue'
import { expect, it, vi } from 'vitest'
import { useRevisionMatches } from '../../app/composables/useRevisionMatches'

it('fetches on revisions, retains the last list and retries a failed revision', async () => {
  vi.useFakeTimers()
  const scope = effectScope()
  const revision = ref<number>()
  const fetch = vi.fn()
    .mockResolvedValueOnce({ matches: [{ id: 1 }] })
    .mockRejectedValueOnce(new Error('Offline'))
    .mockResolvedValueOnce({ matches: [{ id: 2 }] })
  vi.stubGlobal('$fetch', fetch)

  try {
    const state = scope.run(() => useRevisionMatches(7, () => revision.value))
    if (!state) throw new Error('Match polling did not start')
    expect(fetch).not.toHaveBeenCalled()

    revision.value = 0
    await vi.advanceTimersByTimeAsync(0)
    expect(state.matches.value).toEqual([{ id: 1 }])
    expect(fetch).toHaveBeenLastCalledWith('/api/tournaments/7/matches', expect.objectContaining({ retry: 0 }))

    revision.value = 0
    await vi.advanceTimersByTimeAsync(6000)
    expect(fetch).toHaveBeenCalledTimes(1)

    revision.value = 1
    await vi.advanceTimersByTimeAsync(5999)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(state.offline.value).toBe(true)
    expect(state.matches.value).toEqual([{ id: 1 }])

    await vi.advanceTimersByTimeAsync(1)
    expect(state.offline.value).toBe(false)
    expect(state.matches.value).toEqual([{ id: 2 }])
  } finally {
    scope.stop()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
})
