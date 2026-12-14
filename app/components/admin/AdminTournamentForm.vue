<script setup lang="ts">
import { tiebreakerLabels, type TournamentForm } from '../../utils/admin-tournaments'
import AppButton from '../ui/AppButton.vue'

const model = defineModel<TournamentForm>({ required: true })
defineProps<{
  errors: Partial<Record<keyof TournamentForm, string>>
  error: string
  tiebreakers: (keyof typeof tiebreakerLabels)[]
  knockoutLocked: boolean
  disabled: boolean
  saving: boolean
  dirty: boolean
}>()
const emit = defineEmits<{ save: []; discard: [] }>()
const id = useId()

const sections = [
  {
    title: 'Datos del torneo',
    fields: [
      { key: 'name', label: 'Nombre del torneo', type: 'text', maxlength: 100, required: true },
      { key: 'year', label: 'Año', type: 'number', min: 1900, max: 2200 },
      { key: 'location', label: 'Lugar', type: 'text', maxlength: 100 },
    ],
  },
  {
    title: 'Horario y duraciones',
    description: 'Las horas se muestran en la zona horaria de Madrid. Guardar la configuración no recalcula los partidos existentes.',
    fields: [
      { key: 'date', label: 'Fecha del torneo', type: 'date' },
      { key: 'startTime', label: 'Hora de inicio', type: 'time' },
      { key: 'durationGroupMin', label: 'Duración de la fase de grupos (minutos)', type: 'number', min: 1, max: 240 },
      { key: 'durationQuarterfinalMin', label: 'Duración de cuartos de final (minutos)', type: 'number', min: 1, max: 240 },
      { key: 'durationSemifinalMin', label: 'Duración de semifinales (minutos)', type: 'number', min: 1, max: 240 },
      { key: 'durationThirdPlaceMin', label: 'Duración del tercer puesto (minutos)', type: 'number', min: 1, max: 240 },
      { key: 'durationFinalMin', label: 'Duración de la final (minutos)', type: 'number', min: 1, max: 240 },
      { key: 'breakBetweenMin', label: 'Pausa entre partidos (minutos)', type: 'number', min: 0, max: 120, required: true },
    ],
  },
  {
    title: 'Puntuación',
    fields: [
      { key: 'pointsWin', label: 'Puntos por victoria', type: 'number', min: 0, max: 20, required: true },
      { key: 'pointsDraw', label: 'Puntos por empate', type: 'number', min: 0, max: 20, required: true },
      { key: 'pointsLoss', label: 'Puntos por derrota', type: 'number', min: 0, max: 20, required: true },
    ],
  },
] as const

function update(field: keyof Omit<TournamentForm, 'knockoutStart' | 'thirdPlaceMatch'>, event: Event) {
  if (event.target instanceof HTMLInputElement) model.value = { ...model.value, [field]: event.target.value }
}

function updateKnockoutStart(event: Event) {
  if (!(event.target instanceof HTMLSelectElement)) return
  const value = event.target.value
  if (value === 'quarterfinal' || value === 'semifinal') model.value = { ...model.value, knockoutStart: value }
}

function updateThirdPlace(event: Event) {
  if (event.target instanceof HTMLInputElement) model.value = { ...model.value, thirdPlaceMatch: event.target.checked }
}
</script>

<template>
  <form class="space-y-5" novalidate @submit.prevent="emit('save')">
    <fieldset
      v-for="section in sections" :key="section.title" :disabled="disabled"
      class="min-w-0 space-y-3 rounded-panel border border-border bg-surface p-4 sm:p-5"
    >
      <legend class="px-1 font-display text-2xl font-bold">{{ section.title }}</legend>
      <p v-if="'description' in section" class="text-sm text-muted">{{ section.description }}</p>
      <div class="grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <div v-for="field in section.fields" :key="field.key" class="min-w-0 space-y-1">
          <label :for="`${id}-${field.key}`" class="block text-sm font-semibold">{{ field.label }}</label>
          <input
            :id="`${id}-${field.key}`" :type="field.type" :value="model[field.key]"
            :min="'min' in field ? field.min : undefined" :max="'max' in field ? field.max : undefined"
            :maxlength="'maxlength' in field ? field.maxlength : undefined" :required="'required' in field"
            :aria-invalid="!!errors[field.key]" :aria-describedby="errors[field.key] ? `${id}-${field.key}-error` : undefined"
            class="min-h-11 w-full min-w-0 rounded-panel border border-border bg-bg px-3 py-2 aria-invalid:border-danger"
            @input="update(field.key, $event)"
          >
          <p v-if="errors[field.key]" :id="`${id}-${field.key}-error`" class="text-sm text-danger">{{ errors[field.key] }}</p>
        </div>
      </div>
    </fieldset>
    <section class="space-y-2 rounded-panel border border-border bg-surface p-4 sm:p-5" :aria-labelledby="`${id}-tiebreakers`">
      <h2 :id="`${id}-tiebreakers`" class="font-display text-2xl font-bold">Criterios de desempate</h2>
      <ol class="list-decimal space-y-1 pl-5 text-sm text-muted">
        <li v-for="criterion in tiebreakers" :key="criterion">{{ tiebreakerLabels[criterion] }}</li>
      </ol>
    </section>
    <fieldset
      :disabled="disabled || knockoutLocked" :aria-describedby="knockoutLocked ? `${id}-knockout-lock` : undefined"
      class="min-w-0 space-y-3 rounded-panel border border-border bg-surface p-4 sm:p-5"
    >
      <legend class="px-1 font-display text-2xl font-bold">Eliminatorias</legend>
      <p v-if="knockoutLocked" :id="`${id}-knockout-lock`" class="text-sm text-muted"><slot name="knockout-lock" /></p>
      <div class="grid min-w-0 gap-4 sm:grid-cols-2">
        <div class="min-w-0 space-y-1">
          <label :for="`${id}-knockoutStart`" class="block text-sm font-semibold">Primera ronda eliminatoria</label>
          <select
            :id="`${id}-knockoutStart`" :value="model.knockoutStart"
            :aria-invalid="!!errors.knockoutStart" :aria-describedby="errors.knockoutStart ? `${id}-knockoutStart-error` : undefined"
            class="min-h-11 w-full min-w-0 rounded-panel border border-border bg-bg px-3 py-2 aria-invalid:border-danger"
            @change="updateKnockoutStart"
          >
            <option value="semifinal">Semifinales</option>
            <option value="quarterfinal">Cuartos de final</option>
          </select>
          <p v-if="errors.knockoutStart" :id="`${id}-knockoutStart-error`" class="text-sm text-danger">{{ errors.knockoutStart }}</p>
        </div>
        <div class="min-w-0 space-y-1">
          <label :for="`${id}-qualifiersPerGroup`" class="block text-sm font-semibold">Clasificados por grupo</label>
          <input
            :id="`${id}-qualifiersPerGroup`" type="number" min="1" max="16" :value="model.qualifiersPerGroup" required
            :aria-invalid="!!errors.qualifiersPerGroup" :aria-describedby="errors.qualifiersPerGroup ? `${id}-qualifiersPerGroup-error` : undefined"
            class="min-h-11 w-full min-w-0 rounded-panel border border-border bg-bg px-3 py-2 aria-invalid:border-danger"
            @input="update('qualifiersPerGroup', $event)"
          >
          <p v-if="errors.qualifiersPerGroup" :id="`${id}-qualifiersPerGroup-error`" class="text-sm text-danger">{{ errors.qualifiersPerGroup }}</p>
        </div>
      </div>
      <label class="inline-flex min-h-11 items-center gap-2 text-sm font-semibold">
        <input
          type="checkbox" :checked="model.thirdPlaceMatch"
          :aria-invalid="!!errors.thirdPlaceMatch" :aria-describedby="errors.thirdPlaceMatch ? `${id}-thirdPlaceMatch-error` : undefined"
          class="size-4 accent-primary" @change="updateThirdPlace"
        >
        Jugar partido por el tercer puesto
      </label>
      <p v-if="errors.thirdPlaceMatch" :id="`${id}-thirdPlaceMatch-error`" class="text-sm text-danger">{{ errors.thirdPlaceMatch }}</p>
    </fieldset>
    <p v-if="error" role="alert" class="text-sm text-danger">{{ error }}</p>
    <div class="flex flex-wrap gap-2">
      <AppButton type="submit" icon="save" :disabled="disabled || !dirty">{{ saving ? 'Guardando…' : 'Guardar configuración' }}</AppButton>
      <AppButton v-if="dirty" variant="secondary" icon="x" :disabled="saving" @click="emit('discard')">Descartar cambios</AppButton>
    </div>
  </form>
</template>
