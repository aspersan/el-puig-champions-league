<script setup lang="ts">
import type { LocalKickoff } from '../../utils/admin-calendar'
import AppButton from '../ui/AppButton.vue'

const model = defineModel<LocalKickoff>({ required: true })
defineProps<{ error: string; disabled: boolean; saving: boolean; dirty: boolean }>()
const emit = defineEmits<{ save: []; cancel: [] }>()
const id = useId()
const fields = [
  { key: 'date', label: 'Fecha del partido', type: 'date' },
  { key: 'time', label: 'Hora del partido', type: 'time' },
] as const

function update(field: keyof LocalKickoff, event: Event) {
  if (event.target instanceof HTMLInputElement) model.value = { ...model.value, [field]: event.target.value }
}
</script>

<template>
  <form class="space-y-4" novalidate @submit.prevent="emit('save')">
    <p class="text-sm text-muted">Cambia solo la fecha y hora de este partido, en la zona horaria de Madrid.</p>
    <fieldset :disabled="disabled" class="grid min-w-0 gap-4 sm:grid-cols-2">
      <legend class="sr-only">Hora del partido</legend>
      <div v-for="field in fields" :key="field.key" class="min-w-0 space-y-1">
        <label :for="`${id}-${field.key}`" class="block text-sm font-semibold">{{ field.label }}</label>
        <input
          :id="`${id}-${field.key}`" :type="field.type" :value="model[field.key]"
          :aria-invalid="!!error" :aria-describedby="error ? `${id}-error` : undefined"
          class="min-h-11 w-full min-w-0 rounded-panel border border-border bg-bg px-3 py-2 aria-invalid:border-danger"
          @input="update(field.key, $event)"
        >
      </div>
    </fieldset>
    <AppButton v-if="model.date || model.time" variant="danger" icon="trash" :disabled="disabled" @click="model = { date: '', time: '' }">
      Quitar hora
    </AppButton>
    <p v-if="error" :id="`${id}-error`" role="alert" class="text-sm text-danger">{{ error }}</p>
    <div class="flex flex-wrap justify-end gap-2">
      <AppButton variant="secondary" icon="x" :disabled="saving" @click="emit('cancel')">Cancelar</AppButton>
      <AppButton type="submit" icon="save" :disabled="disabled || !dirty">{{ saving ? 'Guardando…' : 'Guardar hora' }}</AppButton>
    </div>
  </form>
</template>
