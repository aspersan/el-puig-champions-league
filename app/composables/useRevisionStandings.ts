import { readonly, ref, shallowReadonly, shallowRef, watch, type DeepReadonly, type Ref } from 'vue'
import type { LiveStateDto } from '../../server/services/match-live'
import type { TournamentStandingsDto } from '../../server/services/tournament-standings'
import { includesLiveGroupResult } from '../utils/tv-view'
import { useApi } from './useApi'

const RETRY_DELAY = 6000

export function useRevisionStandings(tournamentId: number, live: Readonly<Ref<DeepReadonly<LiveStateDto> | null>>) {
  const api = useApi()
  const standings = shallowRef<{ data: TournamentStandingsDto; provisionalMatchId: number | null } | null>(null)
  const offline = ref(false)
  let newerStandings: { data: TournamentStandingsDto; provisional: boolean } | undefined

  watch(() => live.value?.revision, (revision, _previous, onCleanup) => {
    if (revision === undefined || !live.value) return

    const requestedRevision = revision
    const match = live.value.liveMatch
    const provisionalMatchId = match && includesLiveGroupResult(match) ? match.id : null
    const provisional = provisionalMatchId !== null
    if (newerStandings?.data.revision === revision && newerStandings.provisional === provisional) {
      standings.value = { data: newerStandings.data, provisionalMatchId }
      newerStandings = undefined
      offline.value = false
      return
    }

    newerStandings = undefined
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    onCleanup(() => {
      controller.abort()
      clearTimeout(timer)
    })

    async function load() {
      const result = await api<TournamentStandingsDto>(`/api/tournaments/${tournamentId}/standings`, {
        query: { provisional },
        signal: controller.signal,
        retry: 0,
        timeout: 10000,
      })
      if (controller.signal.aborted) return

      if (!result.ok || result.data.revision < requestedRevision) {
        offline.value = true
        timer = setTimeout(load, RETRY_DELAY)
        return
      }

      offline.value = false
      if (result.data.revision === requestedRevision) {
        standings.value = { data: result.data, provisionalMatchId }
      } else {
        // The API advanced between requests. Wait for the corresponding live snapshot.
        newerStandings = { data: result.data, provisional }
      }
    }

    void load()
  }, { immediate: true })

  return { standings: shallowReadonly(standings), offline: readonly(offline) }
}
