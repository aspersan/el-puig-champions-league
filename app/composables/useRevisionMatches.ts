import { readonly, shallowReadonly, shallowRef, ref, watch } from 'vue'
import type { MatchDto } from '../../server/services/calendar'
import { useApi } from './useApi'

const RETRY_DELAY = 6000

export function useRevisionMatches(tournamentId: number, liveRevision: () => number | undefined) {
  const api = useApi()
  const matches = shallowRef<MatchDto[]>()
  const offline = ref(false)

  watch(liveRevision, (revision, _previous, onCleanup) => {
    if (revision === undefined) return

    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    onCleanup(() => {
      controller.abort()
      clearTimeout(timer)
    })

    async function load() {
      const result = await api<{ matches: MatchDto[] }>(`/api/tournaments/${tournamentId}/matches`, {
        signal: controller.signal,
        retry: 0,
        timeout: 10000,
      })
      if (controller.signal.aborted) return

      offline.value = !result.ok
      if (result.ok) {
        matches.value = result.data.matches
      } else {
        timer = setTimeout(load, RETRY_DELAY)
      }
    }

    void load()
  }, { immediate: true })

  return { matches: shallowReadonly(matches), offline: readonly(offline) }
}
