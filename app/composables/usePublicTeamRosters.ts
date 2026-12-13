import { onScopeDispose, shallowReactive, watch, type Ref } from 'vue'
import type { PublicTeamDto, TeamSummaryDto, TeamPlayerDto } from '../../server/services/teams'
import { useApi } from './useApi'

export type PublicRosterState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; players: Pick<TeamPlayerDto, 'id' | 'name' | 'isCaptain'>[] }

const MAX_CONCURRENT_ROSTERS = 4

export function usePublicTeamRosters(
  tournamentId: Readonly<Ref<number | undefined>>,
  teams: Readonly<Ref<readonly Pick<TeamSummaryDto, 'id'>[] | undefined>>,
) {
  const api = useApi()
  const rosters = shallowReactive(new Map<number, PublicRosterState>())
  let batch = new AbortController()
  let queue: number[] = []
  let active = 0

  async function load(id: number, teamId: number, signal: AbortSignal) {
    try {
      const result = await api<PublicTeamDto>(`/api/tournaments/${id}/teams/${teamId}`, {
        signal,
        timeout: 10000,
        retry: 0,
      })
      if (signal.aborted) return

      if (!result.ok) {
        rosters.set(teamId, { status: 'error' })
        return
      }

      const players = result.data.players
        .map(({ id, name, isCaptain }) => ({ id, name, isCaptain }))
        .sort((a, b) => Number(b.isCaptain) - Number(a.isCaptain))
      rosters.set(teamId, { status: 'ready', players })
    } finally {
      active--
      drainQueue()
    }
  }

  function drainQueue() {
    const id = tournamentId.value
    if (id === undefined || batch.signal.aborted) return

    while (active < MAX_CONCURRENT_ROSTERS && queue.length) {
      const teamId = queue.shift()
      if (teamId === undefined) break
      active++
      void load(id, teamId, batch.signal)
    }
  }

  function retryRoster(teamId: number) {
    if (rosters.get(teamId)?.status !== 'error') return
    rosters.set(teamId, { status: 'loading' })
    queue.unshift(teamId)
    drainQueue()
  }

  watch([tournamentId, teams], ([id, currentTeams]) => {
    batch.abort()
    batch = new AbortController()
    rosters.clear()
    queue = id === undefined ? [] : currentTeams?.map(team => team.id) ?? []
    for (const teamId of queue) rosters.set(teamId, { status: 'loading' })
    drainQueue()
  }, { immediate: true })

  onScopeDispose(() => batch.abort())

  return { rosters, retryRoster }
}
