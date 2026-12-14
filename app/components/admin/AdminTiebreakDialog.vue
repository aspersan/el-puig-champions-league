<script setup lang="ts">
import type { StandingsRowDto } from '../../../server/services/tournament-standings'
import { tiebreakBracketWarning } from '../../utils/admin-tiebreak'
import AppButton from '../ui/AppButton.vue'
import ShirtIcon from '../ui/ShirtIcon.vue'
import TeamBadge from '../ui/TeamBadge.vue'
import AdminDialog from './AdminDialog.vue'

const selected = defineModel<number | null>({ required: true })
defineProps<{
  groupName: string
  options: readonly StandingsRowDto[]
  hasBracket: boolean
  error: string
  settingsPath?: string
  continuing: boolean
  busy: boolean
}>()
const emit = defineEmits<{ confirm: []; cancel: [] }>()
const name = useId()
</script>

<template>
  <AdminDialog title="Desempate manual" :busy="busy" @cancel="emit('cancel')">
    <form class="space-y-4" @submit.prevent="emit('confirm')">
      <p class="font-semibold wrap-anywhere">{{ groupName }}</p>
      <p v-if="continuing" role="status" class="text-sm text-accent">Se guardó la decisión. Aún hay equipos empatados en el corte.</p>
      <p v-if="hasBracket" class="text-sm text-muted">{{ tiebreakBracketWarning }}</p>
      <fieldset :disabled="busy" class="min-w-0 space-y-2">
        <legend class="mb-2 text-sm">Elige qué equipo queda primero entre los empatados.</legend>
        <label
          v-for="row in options" :key="row.team.id"
          class="flex min-h-11 min-w-0 items-center gap-2 rounded-panel border border-border bg-card p-3"
        >
          <input v-model="selected" type="radio" :name="name" :value="row.team.id" class="size-4 shrink-0 accent-primary">
          <TeamBadge :name="row.team.name" :src="row.team.badgePath" :shirt-color="row.team.shirtColor" size="small" decorative />
          <ShirtIcon v-if="row.team.shirtColor" :color="row.team.shirtColor" class="w-5 shrink-0" />
          <span class="min-w-0">
            <span class="block font-semibold wrap-anywhere">{{ row.team.name }}</span>
            <span class="block text-xs text-muted">{{ row.position }}.º · {{ row.points }} PTS · {{ row.goalDifference }} DG · {{ row.goalsFor }} GF</span>
          </span>
        </label>
      </fieldset>
      <p v-if="error" role="alert" class="text-sm text-danger">
        {{ error }}
        <NuxtLink v-if="settingsPath" :to="settingsPath" class="font-semibold text-accent underline">Ver configuración del torneo</NuxtLink>
      </p>
      <div class="flex flex-wrap justify-end gap-2">
        <AppButton variant="secondary" icon="x" :disabled="busy" @click="emit('cancel')">Cancelar</AppButton>
        <AppButton type="submit" icon="check" :disabled="busy || selected === null">{{ busy ? 'Guardando…' : 'Confirmar decisión' }}</AppButton>
      </div>
    </form>
  </AdminDialog>
</template>
