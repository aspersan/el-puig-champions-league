<script setup lang="ts">
import type { GroupDto, GroupTeamDto } from '../../../server/services/groups'
import { groupIsTooSmall } from '../../utils/admin-groups'
import AppButton from '../ui/AppButton.vue'
import ShirtIcon from '../ui/ShirtIcon.vue'
import TeamBadge from '../ui/TeamBadge.vue'

defineProps<{
  group?: GroupDto
  teams: GroupTeamDto[]
  lockedTeams: ReadonlySet<number>
  lockedGroup?: boolean
  disabled: boolean
}>()
const emit = defineEmits<{
  rename: []
  delete: []
}>()
const titleId = useId()
</script>

<template>
  <section :aria-labelledby="titleId" class="min-w-0 space-y-3 rounded-panel border border-border bg-surface p-4">
    <div class="flex flex-wrap items-baseline justify-between gap-x-3">
      <h2 :id="titleId" class="min-w-0 font-display text-2xl font-bold wrap-anywhere">{{ group?.name ?? 'Equipos sin grupo' }}</h2>
      <p class="text-sm text-muted">{{ teams.length }} {{ teams.length === 1 ? 'equipo' : 'equipos' }}</p>
    </div>
    <p v-if="group && groupIsTooSmall(teams.length)" class="rounded-panel border border-danger/50 bg-danger/10 p-2 text-sm text-danger">
      Este grupo necesita al menos dos equipos para generar el calendario.
    </p>
    <p v-if="!group" class="text-sm text-muted">Todos los equipos deben tener grupo para generar el calendario.</p>
    <p v-if="!teams.length" class="text-sm text-muted">{{ group ? 'Este grupo no tiene equipos.' : 'No hay equipos sin grupo.' }}</p>
    <ul v-else class="space-y-2">
      <li v-for="team in teams" :key="team.id" class="flex flex-wrap items-center gap-2 rounded-panel border border-border bg-card p-2">
        <div class="flex min-w-0 items-center gap-2">
          <TeamBadge :name="team.name" :src="team.badgePath" decorative />
          <ShirtIcon v-if="team.shirtColor" :color="team.shirtColor" class="w-5 shrink-0" />
          <span class="min-w-0 font-semibold wrap-anywhere">{{ team.name }}</span>
        </div>
        <span v-if="lockedTeams.has(team.id)" class="text-xs text-muted">
          <span aria-hidden="true">🔒</span> Tiene partidos de grupo: no se puede mover
        </span>
      </li>
    </ul>
    <template v-if="group">
      <div class="flex flex-wrap gap-2">
        <AppButton variant="secondary" :disabled="disabled" @click="emit('rename')">Cambiar nombre</AppButton>
        <AppButton variant="danger" :disabled="disabled || lockedGroup" @click="emit('delete')">Eliminar grupo</AppButton>
      </div>
      <p v-if="lockedGroup" class="text-sm text-muted">No se puede eliminar el grupo porque tiene partidos asociados.</p>
    </template>
  </section>
</template>
