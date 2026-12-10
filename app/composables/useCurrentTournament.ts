import { onMounted, onUnmounted, ref, shallowRef } from 'vue'
import type { PublicTournamentDto } from '../../server/services/tournaments'
import { useApi } from './useApi'

export function useCurrentTournament() {
  const api = useApi()
  const tournament = shallowRef<PublicTournamentDto>()
  const loading = ref(true)
  const failed = ref(false)
  const request = new AbortController()

  async function loadTournament() {
    loading.value = true
    failed.value = false
    const result = await api<{ current: number | null; tournaments: PublicTournamentDto[] }>('/api/tournaments', {
      signal: request.signal,
      timeout: 10000,
    })
    if (request.signal.aborted) return

    if (result.ok) {
      const { current, tournaments } = result.data
      tournament.value = tournaments.find(item => item.id === current)
    } else {
      failed.value = true
    }
    loading.value = false
  }

  onMounted(loadTournament)
  onUnmounted(() => request.abort())

  return { tournament, loading, failed, loadTournament }
}
