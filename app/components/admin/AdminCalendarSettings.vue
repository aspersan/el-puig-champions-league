<script setup lang="ts">
import type { TimingErrors, TimingForm } from '../../utils/admin-calendar'
import AppButton from '../ui/AppButton.vue'

const model = defineModel<TimingForm>({ required: true })
defineProps<{ errors: TimingErrors; error: string; disabled: boolean; saving: boolean; dirty: boolean }>()
const emit = defineEmits<{ save: []; discard: [] }>()
const id = useId()
const fields = [
  { key: 'date', label: 'Fecha del torneo', type: 'date' },
  { key: 'startTime', label: 'Hora de inicio', type: 'time' },
  { key: 'durationGroupMin', label: 'Duración de partido (minutos)', type: 'number', min: 1, max: 240 },
  { key: 'breakBetweenMin', label: 'Pausa entre partidos (minutos)', type: 'number', min: 0, max: 120 },
] as const

function update(field: keyof TimingForm, event: Event) {
  if (event.target instanceof HTMLInputElement) model.value = { ...model.value, [field]: event.target.value }
}
</script>

<template>
  <form class="space-y-4 rounded-panel border border-border bg-surface p-4 sm:p-5" novalidate @submit.prevent="emit('save')">
    <h2 class="font-display text-2xl font-bold">Horario base</h2>
    <p class="text-sm text-muted">Las horas se muestran en la zona horaria de Madrid. Guardar el horario base no cambia los partidos existentes: después podrás recalcular sus horas.</p>
    <fieldset :disabled="disabled" class="grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <legend class="sr-only">Configuración del horario base</legend>
      <div v-for="field in fields" :key="field.key" class="min-w-0 space-y-1">
        <label :for="`${id}-${field.key}`" class="block text-sm font-semibold">{{ field.label }}</label>
        <input
          :id="`${id}-${field.key}`" :type="field.type" :value="model[field.key]"
          :min="'min' in field ? field.min : undefined" :max="'max' in field ? field.max : undefined"
          :aria-invalid="!!errors[field.key]" :aria-describedby="errors[field.key] ? `${id}-${field.key}-error` : undefined"
          class="min-h-11 w-full min-w-0 rounded-panel border border-border bg-bg px-3 py-2 aria-invalid:border-danger"
          @input="update(field.key, $event)"
        >
        <p v-if="errors[field.key]" :id="`${id}-${field.key}-error`" class="text-sm text-danger">{{ errors[field.key] }}</p>
      </div>
    </fieldset>
    <p v-if="error" role="alert" class="text-sm text-danger">{{ error }}</p>
    <div class="flex flex-wrap gap-2">
      <AppButton type="submit" icon="save" :disabled="disabled || !dirty">{{ saving ? 'Guardando…' : 'Guardar horario base' }}</AppButton>
      <AppButton v-if="dirty" variant="secondary" icon="x" :disabled="disabled" @click="emit('discard')">Descartar cambios</AppButton>
    </div>
  </form>
</template>
