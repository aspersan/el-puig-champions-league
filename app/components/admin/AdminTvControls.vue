<script setup lang="ts">
import type { TvDisplayState } from '../../../server/validation/tv-display'
import AppButton from '../ui/AppButton.vue'

defineProps<{ display: TvDisplayState; disabled: boolean }>()
const emit = defineEmits<{ change: [change: Partial<TvDisplayState>] }>()
const titleId = useId()
const modes = [{ value: 'full', label: 'Completa' }, { value: 'split', label: 'Dividida' }] as const
const panels = [{ value: 'standings', label: 'Clasificación' }, { value: 'upcoming', label: 'Próximos' }] as const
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
            :variant="display.mode === mode.value ? 'primary' : 'secondary'"
            :aria-pressed="display.mode === mode.value"
            :disabled="disabled"
            @click="emit('change', { mode: mode.value })"
          >{{ mode.label }}</AppButton>
        </div>
      </fieldset>
      <fieldset>
        <legend class="mb-2 text-sm font-semibold text-muted">Panel</legend>
        <div class="flex flex-wrap gap-2">
          <AppButton
            v-for="panel in panels"
            :key="panel.value"
            :variant="display.panel === panel.value ? 'primary' : 'secondary'"
            :aria-pressed="display.panel === panel.value"
            :disabled="disabled"
            @click="emit('change', { panel: panel.value })"
          >{{ panel.label }}</AppButton>
        </div>
      </fieldset>
      <AppButton
        variant="secondary"
        role="switch"
        :aria-checked="display.showNextMatchPopup"
        :disabled="disabled"
        class="gap-2"
        @click="emit('change', { showNextMatchPopup: !display.showNextMatchPopup })"
      >
        <span
          aria-hidden="true"
          class="relative h-5 w-9 shrink-0 rounded-full border border-border"
          :class="display.showNextMatchPopup ? 'bg-primary' : 'bg-bg'"
        >
          <span
            class="absolute top-0.5 left-0.5 size-3.5 rounded-full bg-fg"
            :class="{ 'translate-x-4': display.showNextMatchPopup }"
          />
        </span>
        Mostrar aviso de siguiente partido
      </AppButton>
    </div>
  </section>
</template>
