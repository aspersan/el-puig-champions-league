import { onMounted, onUnmounted, readonly, ref, shallowRef, toValue, watch, type MaybeRefOrGetter } from 'vue'
import type { LiveStateDto } from '../../server/services/match-live'
import { useApi } from './useApi'

type LiveResponse = LiveStateDto | { changed: false }

const POLL_INTERVAL = 3000
const MAX_RETRY_INTERVAL = 30000
const REQUEST_TIMEOUT = 10000

export function useLivePolling(tournamentId: MaybeRefOrGetter<number | undefined>, interval = POLL_INTERVAL) {
  const api = useApi()
  const data = shallowRef<LiveStateDto | null>(null)
  const offline = ref(false)
  let active = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let request: AbortController | undefined
  let delay = interval

  function canPoll() {
    return active && !document.hidden
  }

  function clearTimer() {
    clearTimeout(timer)
    timer = undefined
  }

  async function poll() {
    timer = undefined
    const id = toValue(tournamentId)
    if (id === undefined || !canPoll() || request) return

    const controller = new AbortController()
    request = controller
    const revision = data.value?.revision
    const result = await api<LiveResponse>(`/api/tournaments/${id}/live`, {
      query: revision === undefined ? undefined : { since: revision },
      signal: controller.signal,
      retry: 0,
      timeout: REQUEST_TIMEOUT,
    })
    if (request !== controller) return
    request = undefined

    if (!canPoll()) return
    if (controller.signal.aborted) {
      void poll()
      return
    }

    offline.value = !result.ok
    if (result.ok) {
      delay = interval
      if ('revision' in result.data) data.value = result.data
    } else {
      delay = Math.min(delay * 2, MAX_RETRY_INTERVAL)
    }

    timer = setTimeout(poll, delay)
  }

  watch(() => toValue(tournamentId), () => {
    clearTimer()
    request?.abort()
    request = undefined
    data.value = null
    offline.value = false
    delay = interval
    void poll()
  })

  function onVisibilityChange() {
    if (document.hidden) {
      clearTimer()
      request?.abort()
    } else if (timer === undefined) {
      void poll()
    }
  }

  onMounted(() => {
    active = true
    document.addEventListener('visibilitychange', onVisibilityChange)
    void poll()
  })

  onUnmounted(() => {
    active = false
    clearTimer()
    request?.abort()
    document.removeEventListener('visibilitychange', onVisibilityChange)
  })

  return { data: readonly(data), offline: readonly(offline) }
}
