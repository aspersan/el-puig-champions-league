<script setup lang="ts">
import type { StandingsTeamDto } from '../../../server/services/tournament-standings'
import { knockoutMatchTitle, pairingOptionDisabled, type PairingDraft, type PairingSide } from '../../utils/admin-knockout'
import AppButton from '../ui/AppButton.vue'

const model = defineModel<PairingDraft[]>({ required: true })
defineProps<{
  stage: 'quarterfinal' | 'semifinal'
  teams: readonly StandingsTeamDto[]
  disabled: boolean
  saving: boolean
  dirty: boolean
  valid: boolean
}>()
const emit = defineEmits<{ save: []; discard: [] }>()
const id = useId()
const sides = [
  { field: 'homeTeamId', label: 'Local' },
  { field: 'awayTeamId', label: 'Visitante' },
] as const

function update(matchId: number, side: PairingSide, event: Event) {
  if (!(event.target instanceof HTMLSelectElement)) return
  const teamId = event.target.value === '' ? null : Number(event.target.value)
  model.value = model.value.map(row => row.matchId === matchId ? { ...row, [side]: teamId } : row)
}
</script>

<template>
  <form class="space-y-4" @submit.prevent="emit('save')">
    <h3 class="font-display text-xl font-bold">Cruces manuales</h3>
    <p class="text-sm text-muted">Introduce el resultado del sorteo presencial. Selecciona dos equipos distintos por partido y usa cada equipo una sola vez.</p>
    <fieldset
      v-for="(row, index) in model" :key="row.matchId" :disabled="disabled"
      class="grid min-w-0 gap-3 rounded-panel border border-border bg-card px-3 pb-3 sm:grid-cols-2 sm:px-4"
    >
      <legend class="px-1 text-sm font-semibold">{{ knockoutMatchTitle(stage, index + 1) }}</legend>
      <div v-for="{ field, label } in sides" :key="field" class="min-w-0 space-y-1">
        <label :for="`${id}-${row.matchId}-${field}`" class="block text-sm font-semibold">
          {{ label }}<span class="sr-only"> · {{ knockoutMatchTitle(stage, index + 1) }}</span>
        </label>
        <select
          :id="`${id}-${row.matchId}-${field}`" :value="row[field] ?? ''"
          class="min-h-11 w-full min-w-0 rounded-panel border border-border bg-bg px-3 py-2"
          @change="update(row.matchId, field, $event)"
        >
          <option value="">Selecciona un equipo</option>
          <option
            v-for="team in teams" :key="team.id" :value="team.id"
            :disabled="pairingOptionDisabled(model, row.matchId, field, team.id)"
          >{{ team.name }}</option>
        </select>
      </div>
    </fieldset>
    <div class="flex flex-wrap gap-2">
      <AppButton type="submit" icon="save" :disabled="disabled || !valid || !dirty">{{ saving ? 'Guardando…' : 'Guardar cruces' }}</AppButton>
      <AppButton v-if="dirty" variant="secondary" icon="x" :disabled="saving" @click="emit('discard')">Descartar cambios</AppButton>
    </div>
  </form>
</template>
