<script setup lang="ts">
import AppButton from '../ui/AppButton.vue'
import { MAX_TEAM_PLAYERS, setRosterCaptain, type RosterErrors, type RosterRow } from '../../utils/admin-teams'

const rows = defineModel<RosterRow[]>({ required: true })
const props = defineProps<{ errors?: RosterErrors; disabled: boolean }>()
const id = useId()
const hasCaptain = computed(() => rows.value[0]?.isCaptain ?? false)
const atLimit = computed(() => rows.value.length >= MAX_TEAM_PLAYERS)

function rowError(row: RosterRow, index: number) {
  return row.isCaptain ? props.errors?.captain : props.errors?.players[index - Number(hasCaptain.value)]
}

function removeLabel(row: RosterRow, index: number) {
  return row.isCaptain ? 'Quitar capitán' : `Quitar jugador ${index + 1 - Number(hasCaptain.value)}`
}

function addPlayer() {
  if (!atLimit.value) rows.value = [...rows.value, { key: Symbol(), name: '', isCaptain: false }]
}

function renamePlayer(key: symbol, event: Event) {
  const input = event.target
  if (input instanceof HTMLInputElement) {
    rows.value = rows.value.map(row => row.key === key ? { ...row, name: input.value } : row)
  }
}

function removePlayer(key: symbol) {
  rows.value = rows.value.filter(row => row.key !== key)
}
</script>

<template>
  <fieldset :disabled="disabled" class="min-w-0 space-y-2">
    <legend class="sr-only">Jugadores de la plantilla</legend>
    <div class="flex flex-wrap items-center justify-between gap-2">
      <p class="text-sm text-muted">Usa el nombre de pila o un pseudónimo. El capitán es opcional.</p>
      <p role="status" class="text-sm font-semibold tabular-nums">{{ rows.length }}/{{ MAX_TEAM_PLAYERS }} jugadores</p>
    </div>
    <p v-if="!rows.length" class="text-sm text-muted">Esta plantilla no tiene jugadores.</p>
    <ol v-else class="space-y-1.5">
      <li v-for="(row, index) in rows" :key="row.key" class="flex flex-col gap-2 rounded-panel border border-border px-3 py-2 sm:flex-row sm:items-start">
        <div class="min-w-0 flex-1 space-y-1">
          <label :for="`${id}-${index}`" class="block text-sm font-semibold">
            {{ row.isCaptain ? 'Capitán' : `Jugador ${index + 1 - Number(hasCaptain)}` }}
          </label>
          <input
            :id="`${id}-${index}`"
            :value="row.name"
            required
            class="min-h-11 w-full rounded-panel border border-border bg-bg px-3 py-2 focus:border-accent aria-invalid:border-danger"
            :aria-invalid="!!rowError(row, index)"
            :aria-describedby="rowError(row, index) ? `${id}-${index}-error` : undefined"
            @input="renamePlayer(row.key, $event)"
          >
          <p v-if="rowError(row, index)" :id="`${id}-${index}-error`" class="text-sm text-danger">{{ rowError(row, index) }}</p>
        </div>
        <div class="flex flex-wrap gap-1.5 sm:pt-6">
          <AppButton
            v-if="!row.isCaptain"
            variant="secondary"
            icon="star"
            icon-only
            title="Hacer capitán"
            aria-label="Hacer capitán"
            @click="rows = setRosterCaptain(rows, row.key)"
          />
          <AppButton
            variant="danger"
            icon="trash"
            icon-only
            :title="removeLabel(row, index)"
            :aria-label="removeLabel(row, index)"
            @click="removePlayer(row.key)"
          />
        </div>
      </li>
    </ol>
    <p v-if="errors?.limit" role="alert" class="text-sm text-danger">{{ errors.limit }}</p>
    <AppButton variant="secondary" icon="plus" :disabled="disabled || atLimit" @click="addPlayer">Añadir jugador</AppButton>
  </fieldset>
</template>
