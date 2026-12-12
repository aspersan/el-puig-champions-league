<script setup lang="ts">
import type { TournamentDto } from '../../../server/services/tournaments'
import { defaultTeamTournament } from '../../utils/admin-teams'
import { tournamentDate } from '../../utils/public-tournament'
import AppButton from '../ui/AppButton.vue'
import EmptyState from '../ui/EmptyState.vue'
import ErrorState from '../ui/ErrorState.vue'
import LoadingState from '../ui/LoadingState.vue'

const props = defineProps<{
  tournaments?: TournamentDto[]
  loading: boolean
  error: string
  action: string
}>()
const emit = defineEmits<{ select: [id: number]; retry: [] }>()
const selected = ref<number | ''>('')
const id = useId()
const statusLabels = { draft: 'Borrador', in_progress: 'En curso', finished: 'Finalizado' }

watch(() => props.tournaments, (editions) => {
  if (!editions || editions.some(edition => edition.id === selected.value)) return
  selected.value = defaultTeamTournament(editions)?.id ?? ''
}, { immediate: true })

function openTournament() {
  if (selected.value !== '') emit('select', selected.value)
}
</script>

<template>
  <ErrorState v-if="error" :message="error" retryable @retry="emit('retry')" />
  <LoadingState v-else-if="!tournaments" message="Cargando torneos…" />
  <EmptyState v-else-if="!tournaments.length" message="Todavía no hay torneos disponibles." />
  <form v-else class="max-w-xl space-y-4 rounded-panel border border-border bg-surface p-4 sm:p-6" @submit.prevent="openTournament">
    <div class="space-y-2">
      <label :for="id" class="block text-sm font-semibold">Torneo</label>
      <select :id="id" v-model="selected" class="min-h-11 w-full rounded-panel border border-border bg-bg px-3 py-2">
        <option value="" disabled>Selecciona un torneo</option>
        <option v-for="edition in tournaments" :key="edition.id" :value="edition.id">
          {{ [edition.name, tournamentDate(edition.date), statusLabels[edition.status]].filter(Boolean).join(' · ') }}
        </option>
      </select>
    </div>
    <AppButton type="submit" :disabled="loading || selected === ''">{{ action }}</AppButton>
  </form>
</template>
