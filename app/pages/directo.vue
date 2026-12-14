<script setup lang="ts">
import TvScreen from '../components/tv/TvScreen.vue'
import EmptyState from '../components/ui/EmptyState.vue'
import ErrorState from '../components/ui/ErrorState.vue'
import LoadingState from '../components/ui/LoadingState.vue'
import { useCurrentTournament } from '../composables/useCurrentTournament'

definePageMeta({ layout: false })
useHead({ title: 'En directo · El Puig Champions League' })

const { tournament, loading, failed, loadTournament } = useCurrentTournament()
</script>

<template>
  <NuxtLayout name="tv" :title="tournament?.name" :date="tournament?.date">
    <TvScreen v-if="tournament" :key="tournament.id" :tournament="tournament" />
    <LoadingState v-else-if="loading" message="Cargando el torneo…" />
    <ErrorState v-else-if="failed" message="No se ha podido cargar el torneo." retryable @retry="loadTournament" />
    <EmptyState v-else message="No hay ningún torneo publicado." />
  </NuxtLayout>
</template>
