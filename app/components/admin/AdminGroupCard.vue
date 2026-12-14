<script setup lang="ts">
import type { GroupDto, GroupTeamDto } from '../../../server/services/groups'
import { groupIsTooSmall, teamInsertionIndex } from '../../utils/admin-groups'
import AppButton from '../ui/AppButton.vue'
import AppIcon from '../ui/AppIcon.vue'
import ShirtIcon from '../ui/ShirtIcon.vue'
import TeamBadge from '../ui/TeamBadge.vue'

const props = defineProps<{
  group?: GroupDto
  teams: GroupTeamDto[]
  lockedTeams: ReadonlySet<number>
  lockedGroup?: boolean
  disabled: boolean
  dragDisabled: boolean
  draggedTeamId?: number
  dropHighlighted: boolean
  dropSlot?: { team: GroupTeamDto; saving: boolean }
}>()
const emit = defineEmits<{
  rename: []
  delete: []
  teamDragStart: [event: DragEvent, team: GroupTeamDto, fromGroupId: number | null]
  teamDragEnd: []
  zoneDragOver: [event: DragEvent, toGroupId: number | null]
  zoneDragLeave: [event: DragEvent, toGroupId: number | null]
  zoneDrop: [event: DragEvent, toGroupId: number | null]
}>()
const titleId = useId()
const rows = computed(() => {
  const rows = props.teams.map(team => ({ key: team.id, team, placeholder: false }) as const)
  const slot = props.dropSlot
  if (!slot || props.teams.some(team => team.id === slot.team.id)) return rows

  const index = teamInsertionIndex(props.teams, slot.team)
  return [
    ...rows.slice(0, index),
    { key: 'drop-slot', team: slot.team, placeholder: true } as const,
    ...rows.slice(index),
  ]
})
</script>

<template>
  <section
    :aria-labelledby="titleId"
    class="min-w-0 space-y-3 rounded-panel border bg-surface p-4"
    :class="dropHighlighted ? 'border-accent ring-2 ring-accent' : 'border-border'"
    @dragenter="emit('zoneDragOver', $event, group?.id ?? null)"
    @dragover="emit('zoneDragOver', $event, group?.id ?? null)"
    @dragleave="emit('zoneDragLeave', $event, group?.id ?? null)"
    @drop="emit('zoneDrop', $event, group?.id ?? null)"
  >
    <div class="flex flex-wrap items-baseline justify-between gap-x-3">
      <h2 :id="titleId" class="min-w-0 font-display text-2xl font-bold wrap-anywhere">{{ group?.name ?? 'Equipos sin grupo' }}</h2>
      <p class="text-sm text-muted">{{ teams.length }} {{ teams.length === 1 ? 'equipo' : 'equipos' }}</p>
    </div>
    <p v-if="group && groupIsTooSmall(teams.length)" class="rounded-panel border border-danger/50 bg-danger/10 p-2 text-sm text-danger">
      Este grupo necesita al menos dos equipos para generar el calendario.
    </p>
    <p v-if="!group" class="text-sm text-muted">Todos los equipos deben tener grupo para generar el calendario.</p>
    <p v-if="!rows.length" class="flex min-h-16 items-center text-sm text-muted">{{ group ? 'Este grupo no tiene equipos.' : 'No hay equipos sin grupo.' }}</p>
    <ul v-else class="space-y-2">
      <template v-for="{ key, team, placeholder } in rows" :key="key">
        <li
          v-if="placeholder"
          class="pointer-events-none flex min-h-16 flex-wrap items-center gap-2 rounded-panel border border-dashed border-accent bg-card/40 p-2"
        >
          <div class="flex min-w-0 items-center gap-2 opacity-60">
            <ShirtIcon v-if="team.shirtColor" :color="team.shirtColor" class="w-5 shrink-0" />
            <span class="min-w-0 font-semibold wrap-anywhere">{{ team.name }}</span>
          </div>
          <span v-if="dropSlot?.saving" role="status" class="text-sm text-muted">Guardando…</span>
        </li>
        <li
          v-else
          :draggable="!dragDisabled && !lockedTeams.has(team.id)"
          class="flex flex-wrap items-center gap-2 rounded-panel border border-border bg-card p-2"
          :class="{
            'cursor-grab select-none': draggedTeamId !== team.id && !dragDisabled && !lockedTeams.has(team.id),
            'cursor-not-allowed': lockedTeams.has(team.id),
            'cursor-grabbing opacity-50': draggedTeamId === team.id,
          }"
          @dragstart="emit('teamDragStart', $event, team, group?.id ?? null)"
          @dragend="emit('teamDragEnd')"
        >
          <div class="pointer-events-none flex min-w-0 items-center gap-2">
            <TeamBadge :name="team.name" :src="team.badgePath" :shirt-color="team.shirtColor" decorative />
            <ShirtIcon v-if="team.shirtColor" :color="team.shirtColor" class="w-5 shrink-0" />
            <span class="min-w-0 font-semibold wrap-anywhere">{{ team.name }}</span>
          </div>
          <span v-if="lockedTeams.has(team.id)" class="text-xs text-muted">
            <AppIcon name="lock" /> Tiene partidos de grupo: no se puede mover
          </span>
        </li>
      </template>
    </ul>
    <template v-if="group">
      <div class="flex flex-wrap gap-2">
        <AppButton variant="secondary" icon="pencil" :disabled="disabled" @click="emit('rename')">Cambiar nombre</AppButton>
        <AppButton variant="danger" icon="trash" :disabled="disabled || lockedGroup" @click="emit('delete')">Eliminar grupo</AppButton>
      </div>
      <p v-if="lockedGroup" class="text-sm text-muted">No se puede eliminar el grupo porque tiene partidos asociados.</p>
    </template>
  </section>
</template>
