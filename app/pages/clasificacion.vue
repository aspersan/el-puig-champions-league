<script setup lang="ts">
import PublicStandings from '../components/public/PublicStandings.vue'
import EmptyState from '../components/ui/EmptyState.vue'
import ErrorState from '../components/ui/ErrorState.vue'
import LoadingState from '../components/ui/LoadingState.vue'
import SectionHeader from '../components/ui/SectionHeader.vue'
import { useCurrentTournament } from '../composables/useCurrentTournament'

definePageMeta({ layout: false })
useHead({ title: 'Clasificación · El Puig Champions League' })
const { tournament, loading, failed, loadTournament } = useCurrentTournament()
</script>

<template>
  <NuxtLayout name="public" :year="tournament?.year ?? undefined">
    <PublicStandings v-if="tournament" :key="tournament.id" :tournament="tournament" />
    <div v-else class="space-y-5">
      <SectionHeader eyebrow="La competición" title="Clasificación" />
      <LoadingState v-if="loading" message="Cargando el torneo…" />
      <ErrorState v-else-if="failed" message="No se ha podido cargar el torneo." retryable @retry="loadTournament" />
      <EmptyState v-else message="No hay ningún torneo publicado." />
    </div>
  </NuxtLayout>
</template>
