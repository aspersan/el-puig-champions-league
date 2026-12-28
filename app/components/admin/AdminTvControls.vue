<script setup lang="ts">
import type { TvDisplayState } from '../../../server/validation/tv-display'
import AppButton from '../ui/AppButton.vue'

defineProps<{ display: TvDisplayState; disabled: boolean; championAvailable: boolean }>()
const emit = defineEmits<{ change: [change: Partial<TvDisplayState>] }>()
const titleId = useId()
const modes = [
  { value: 'full', label: 'Completa', icon: 'maximize' },
  { value: 'split', label: 'Dividida', icon: 'columns-2' },
] as const
const panels = [
  { value: 'standings', label: 'Clasificación', icon: 'list-ordered' },
  { value: 'upcoming', label: 'Próximos', icon: 'calendar-clock' },
] as const
</script>

<template>
  <section :aria-labelledby="titleId" class="rounded-panel border border-border bg-surface p-4 sm:p-6">
    <h2 :id="titleId" class="font-display text-3xl font-bold uppercase">Vista de TV</h2>
    <div class="mt-3 flex flex-wrap items-end gap-x-6 gap-y-4">
      <fieldset>
        <legend class="mb-2 text-sm font-semibold text-muted">Vista de TV</legend>
        <div class="flex flex-wrap gap-2">
          <AppButton
            v-for="mode in modes"
            :key="mode.value"
            :icon="mode.icon"
            :variant="display.mode === mode.value ? 'primary' : 'secondary'"
            :aria-pressed="display.mode === mode.value"
            :disabled="disabled"
            @click="emit('change', { mode: mode.value })"
          >{{ mode.label }}</AppButton>
          <AppButton
            v-if="championAvailable || display.mode === 'champion'"
            icon="trophy"
            aria-label="Mostrar el campeón"
            title="Mostrar el campeón"
            :variant="display.mode === 'champion' ? 'primary' : 'secondary'"
            :aria-pressed="display.mode === 'champion'"
            :disabled="disabled"
            @click="emit('change', { mode: 'champion' })"
          >Campeón</AppButton>
        </div>
      </fieldset>
      <fieldset>
        <legend class="mb-2 text-sm font-semibold text-muted">Panel</legend>
        <div class="flex flex-wrap gap-2">
          <AppButton
            v-for="panel in panels"
            :key="panel.value"
            :icon="panel.icon"
            :variant="display.panel === panel.value && display.mode !== 'champion' ? 'primary' : 'secondary'"
            :aria-pressed="display.panel === panel.value && display.mode !== 'champion'"
            :disabled="disabled"
            @click="emit('change', { panel: panel.value })"
          >{{ panel.label }}</AppButton>
        </div>
      </fieldset>
    </div>
  </section>
</template>
