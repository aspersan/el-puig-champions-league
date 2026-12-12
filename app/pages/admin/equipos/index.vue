<script setup lang="ts">
import AppButton from '../../../components/ui/AppButton.vue'
import EmptyState from '../../../components/ui/EmptyState.vue'
import ErrorState from '../../../components/ui/ErrorState.vue'
import LoadingState from '../../../components/ui/LoadingState.vue'
import SectionHeader from '../../../components/ui/SectionHeader.vue'
import { useAdminTeams } from '../../../composables/useAdminTeams'
import { defaultTeamTournament } from '../../../utils/admin-teams'
import { tournamentDate } from '../../../utils/public-tournament'

definePageMeta({ layout: false })
useHead({ title: 'Equipos · El Puig Champions League', meta: [{ name: 'robots', content: 'noindex' }] })

const { tournaments, loading, loadError, load, saveState } = useAdminTeams()
const selected = ref<number | ''>('')
const statusLabels = { draft: 'Borrador', in_progress: 'En curso', finished: 'Finalizado' }

watch(tournaments, (editions) => {
  if (!editions || editions.some(edition => edition.id === selected.value)) return
  selected.value = defaultTeamTournament(editions)?.id ?? ''
})

function openTournament() {
  if (selected.value !== '') return navigateTo(`/admin/equipos/${selected.value}`)
}
</script>

<template>
  <NuxtLayout name="admin" :save-state="saveState">
    <div class="space-y-5">
      <SectionHeader title="Equipos" subtitle="Selecciona el torneo que quieres gestionar." />
      <ErrorState v-if="loadError" :message="loadError" retryable @retry="load" />
      <LoadingState v-else-if="!tournaments" message="Cargando torneos…" />
      <EmptyState v-else-if="!tournaments.length" message="Todavía no hay torneos disponibles." />
      <form v-else class="max-w-xl space-y-4 rounded-panel border border-border bg-surface p-4 sm:p-6" @submit.prevent="openTournament">
        <div class="space-y-2">
          <label for="team-tournament" class="block text-sm font-semibold">Torneo</label>
          <select id="team-tournament" v-model="selected" class="min-h-11 w-full rounded-panel border border-border bg-bg px-3 py-2">
            <option value="" disabled>Selecciona un torneo</option>
            <option v-for="edition in tournaments" :key="edition.id" :value="edition.id">
              {{ [edition.name, tournamentDate(edition.date), statusLabels[edition.status]].filter(Boolean).join(' · ') }}
            </option>
          </select>
        </div>
        <AppButton type="submit" :disabled="loading || selected === ''">Ver equipos</AppButton>
      </form>
    </div>
  </NuxtLayout>
</template>
