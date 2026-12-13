import { setImmediate } from 'node:timers/promises'
import { effectScope, ref } from 'vue'
import { expect, it, vi } from 'vitest'
import { usePublicTeamRosters } from '../../app/composables/usePublicTeamRosters'

it('queues at most four requests, exposes only public player fields and retries only the failed card', async () => {
  const scope = effectScope()
  const tournamentId = ref(7)
  const teams = ref(Array.from({ length: 6 }, (_, index) => ({ id: index + 1 })))
  const pending = new Map<string, {
    signal: AbortSignal
    resolve: (value: unknown) => void
    reject: (error: Error) => void
  }>()
  const fetch = vi.fn((path: string, { signal }: { signal: AbortSignal }) => (
    new Promise((resolve, reject) => {
      pending.set(path, { signal, resolve, reject })
    })
  ))
  vi.stubGlobal('$fetch', fetch)

  function request(teamId: number) {
    const response = pending.get(`/api/tournaments/7/teams/${teamId}`)
    if (!response) throw new Error(`Missing request for team ${teamId}`)
    return response
  }

  try {
    const state = scope.run(() => usePublicTeamRosters(tournamentId, teams))
    if (!state) throw new Error('Roster loading did not start')
    expect(fetch).toHaveBeenCalledTimes(4)
    expect(state.rosters.get(6)).toEqual({ status: 'loading' })

    request(1).reject(new Error('Offline'))
    request(2).resolve({
      captainEmail: 'synthetic@example.test',
      players: [
        { id: 21, name: 'Eco', isCaptain: false, sortOrder: 0 },
        { id: 20, name: 'Prisma', isCaptain: true, sortOrder: 1 },
        { id: 22, name: 'Azul', isCaptain: false, sortOrder: 2 },
      ],
    })
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(6))
    expect(state.rosters.get(1)).toEqual({ status: 'error' })
    expect(state.rosters.get(2)).toEqual({
      status: 'ready',
      players: [
        { id: 20, name: 'Prisma', isCaptain: true },
        { id: 21, name: 'Eco', isCaptain: false },
        { id: 22, name: 'Azul', isCaptain: false },
      ],
    })

    state.retryRoster(1)
    state.retryRoster(1)
    expect(state.rosters.get(1)).toEqual({ status: 'loading' })
    expect(fetch).toHaveBeenCalledTimes(6)
    request(3).resolve({ players: [] })
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(7))
    expect(fetch).toHaveBeenLastCalledWith('/api/tournaments/7/teams/1', expect.objectContaining({ retry: 0 }))

    scope.stop()
    expect(request(1).signal.aborted).toBe(true)
    request(1).resolve({ players: [] })
    await setImmediate()
    expect(state.rosters.get(1)).toEqual({ status: 'loading' })
  } finally {
    scope.stop()
    vi.unstubAllGlobals()
  }
})
