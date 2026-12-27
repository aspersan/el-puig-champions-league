import { computed, onMounted, onUnmounted, ref, shallowRef } from 'vue'
import type { PublicTournamentListDto } from '../../server/services/tournaments'
import { useApi } from './useApi'

export function useCurrentTournament() {
  const api = useApi()
  const list = shallowRef<PublicTournamentListDto>()
  const loading = ref(true)
  const failed = ref(false)
  const request = new AbortController()

  const tournaments = computed(() => list.value?.tournaments ?? [])
  const currentId = computed(() => list.value?.current ?? null)
  const tournament = computed(() => {
    const id = currentId.value
    return id === null ? undefined : tournaments.value.find(item => item.id === id)
  })

  async function loadTournament() {
    loading.value = true
    failed.value = false
    const result = await api<PublicTournamentListDto>('/api/tournaments', {
      signal: request.signal,
      timeout: 10000,
    })
    if (request.signal.aborted) return

    if (result.ok) {
      list.value = result.data
    } else {
      failed.value = true
    }
    loading.value = false
  }

  onMounted(loadTournament)
  onUnmounted(() => request.abort())

  return { tournament, tournaments, currentId, loading, failed, loadTournament }
}
