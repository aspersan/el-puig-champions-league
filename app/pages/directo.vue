<script setup lang="ts">
import TvScreen from '../components/tv/TvScreen.vue'
import EmptyState from '../components/ui/EmptyState.vue'
import ErrorState from '../components/ui/ErrorState.vue'
import LoadingState from '../components/ui/LoadingState.vue'
import { useApi } from '../composables/useApi'
import type { PublicTournamentDto } from '../../server/services/tournaments'

definePageMeta({ layout: false })
useHead({ title: 'En directo · El Puig Champions League' })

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
</script>

<template>
  <NuxtLayout name="tv" :title="tournament?.name" :date="tournament?.date">
    <TvScreen v-if="tournament" :key="tournament.id" :tournament="tournament" />
    <LoadingState v-else-if="loading" message="Cargando el torneo…" />
    <ErrorState v-else-if="failed" message="No se ha podido cargar el torneo." retryable @retry="loadTournament" />
    <EmptyState v-else message="No hay ningún torneo publicado." />
  </NuxtLayout>
</template>
