<script setup lang="ts">
import { SHIRT_COLORS } from '../../../server/validation/shirt-colors'
import type { TeamFieldErrors, TeamForm } from '../../utils/admin-teams'

const model = defineModel<TeamForm>({ required: true })
defineProps<{ errors: TeamFieldErrors; disabled: boolean }>()
const id = useId()
const fields = [
  { key: 'name', label: 'Nombre del equipo', type: 'text', required: true },
  { key: 'shirtColor', label: 'Color de camiseta' },
  { key: 'cycle', label: 'Ciclo formativo', type: 'text' },
  { key: 'captainEmail', label: 'Correo del capitán', type: 'email' },
] as const
const controlClass = 'min-h-11 w-full rounded-panel border border-border bg-bg px-3 py-2 text-fg focus:border-accent aria-invalid:border-danger'

function update(field: keyof TeamForm, event: Event) {
  const control = event.target
  if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement) {
    model.value = { ...model.value, [field]: control.value }
  }
}
</script>

<template>
  <fieldset :disabled="disabled" class="grid min-w-0 gap-x-3 gap-y-2.5 sm:grid-cols-2">
    <legend class="sr-only">Datos del equipo</legend>
    <div v-for="field in fields" :key="field.key" class="min-w-0 space-y-1">
      <label :for="`${id}-${field.key}`" class="block text-sm font-semibold">{{ field.label }}</label>
      <select
        v-if="field.key === 'shirtColor'"
        :id="`${id}-${field.key}`"
        :value="model.shirtColor"
        :class="controlClass"
        :aria-invalid="!!errors.shirtColor"
        :aria-describedby="errors.shirtColor ? `${id}-shirtColor-error` : undefined"
        @change="update('shirtColor', $event)"
      >
        <option value="">Sin especificar</option>
        <option v-for="color in SHIRT_COLORS" :key="color.hex" :value="color.hex">{{ color.name }}</option>
      </select>
      <input
        v-else
        :id="`${id}-${field.key}`"
        :value="model[field.key]"
        :type="field.type"
        :required="'required' in field"
        :class="controlClass"
        :aria-invalid="!!errors[field.key]"
        :aria-describedby="errors[field.key] ? `${id}-${field.key}-error` : undefined"
        @input="update(field.key, $event)"
      >
      <p v-if="errors[field.key]" :id="`${id}-${field.key}-error`" class="text-sm text-danger">
        {{ errors[field.key] }}
      </p>
    </div>
  </fieldset>
</template>
