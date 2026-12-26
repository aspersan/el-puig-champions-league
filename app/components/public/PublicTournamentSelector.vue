<script setup lang="ts">
import { publicTournamentOptionLabel, type PublicTournamentOption } from '../../utils/public-tournament-selection'

const props = defineProps<{
  tournaments: readonly PublicTournamentOption[]
  modelValue: number
}>()
const emit = defineEmits<{ 'update:modelValue': [id: number] }>()
const id = useId()

function updateSelection(event: Event) {
  const select = event.target as HTMLSelectElement
  const selected = Number(select.value)
  if (Number.isSafeInteger(selected) && selected > 0) emit('update:modelValue', selected)
}
</script>

<template>
  <div class="flex min-w-0 flex-col gap-1">
    <label :for="id" class="text-sm font-semibold">Torneo</label>
    <select
      :id="id"
      :value="props.modelValue"
      class="min-h-12 w-full min-w-0 cursor-pointer rounded-panel border border-border bg-bg px-3 py-2 text-sm font-semibold text-fg [color-scheme:dark] focus:border-accent"
      @change="updateSelection"
    >
      <option v-for="tournament in props.tournaments" :key="tournament.id" :value="tournament.id">
        {{ publicTournamentOptionLabel(tournament, props.tournaments) }}
      </option>
    </select>
  </div>
</template>
