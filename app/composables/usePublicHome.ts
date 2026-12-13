import { onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import type { MatchDto } from '../../server/services/calendar'
import type { GroupListDto } from '../../server/services/groups'
import type { TeamSummaryDto } from '../../server/services/teams'
import { useApi } from './useApi'
import { useLivePolling } from './useLivePolling'

function useHomeResource<T>(tournamentId: () => number | undefined, endpoint: string, interval: number) {
  const api = useApi()
  const data = shallowRef<T>()
  const failed = ref(false)
  let refresh: (() => Promise<void>) | undefined

  watch(tournamentId, (id, _previous, onCleanup) => {
    data.value = undefined
    failed.value = false
    if (id === undefined) return

    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    let pending = false

    async function load() {
      if (pending || document.hidden) return
      pending = true
      clearTimeout(timer)
      const result = await api<T>(`/api/tournaments/${id}/${endpoint}`, {
        signal: controller.signal, retry: 0, timeout: 10000,
      })
      if (controller.signal.aborted) return
      pending = false
      failed.value = !result.ok
      if (result.ok) data.value = result.data
      if (!document.hidden) timer = setTimeout(load, result.ok ? interval : 6000)
    }

    function onVisibilityChange() {
      if (document.hidden) clearTimeout(timer)
      else void load()
    }

    refresh = load
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('online', load)
    onCleanup(() => {
      controller.abort()
      clearTimeout(timer)
      refresh = undefined
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('online', load)
    })
    void load()
  })

  return { data, failed, refresh: () => refresh?.() }
}

export function usePublicHome(tournamentId: () => number | undefined) {
  const teams = useHomeResource<{ teams: TeamSummaryDto[] }>(tournamentId, 'teams', 15000)
  const groups = useHomeResource<GroupListDto>(tournamentId, 'groups', 15000)
  const matches = useHomeResource<{ matches: MatchDto[] }>(tournamentId, 'matches', 45000)
  const { data: live, offline: liveFailed } = useLivePolling(tournamentId, 12000)
  const disconnected = ref(false)

  function updateConnection() {
    disconnected.value = !navigator.onLine
  }

  watch(() => live.value?.liveMatch?.stage, (stage, previous) => {
    if (previous === 'final' && stage !== 'final' && live.value) void matches.refresh()
  })

  onMounted(() => {
    updateConnection()
    window.addEventListener('online', updateConnection)
    window.addEventListener('offline', updateConnection)
  })
  onUnmounted(() => {
    window.removeEventListener('online', updateConnection)
    window.removeEventListener('offline', updateConnection)
  })

  return { teams, groups, matches, live, liveFailed, disconnected }
}
