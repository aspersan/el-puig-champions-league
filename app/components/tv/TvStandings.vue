<script setup lang="ts">
import type { MatchDto } from '../../../server/services/calendar'
import type { GroupStandingsDto } from '../../../server/services/tournament-standings'
import { selectTvGroup, tvGroupLabel } from '../../utils/tv-view'
import EmptyState from '../ui/EmptyState.vue'
import GroupTabs from '../ui/GroupTabs.vue'
import LoadingState from '../ui/LoadingState.vue'
import TeamBadge from '../ui/TeamBadge.vue'

const props = defineProps<{
  groups: readonly GroupStandingsDto[] | undefined
  liveMatch: MatchDto
  provisional: boolean
  qualificationNote: string
  manualGroup: number | null
}>()
const emit = defineEmits<{ 'update:manualGroup': [id: number] }>()

const tabs = computed(() => props.groups?.map(group => ({ id: group.id, label: tvGroupLabel(group.name) })) ?? [])
const selected = computed(() => selectTvGroup(tabs.value, props.manualGroup, props.liveMatch.groupId))
const group = computed(() => props.groups?.find(item => item.id === selected.value))
const isLiveGroup = computed(() => group.value !== undefined && group.value.id === props.liveMatch.groupId)

function isLiveTeam(id: number) {
  return id === props.liveMatch.homeTeam?.id || id === props.liveMatch.awayTeam?.id
}

const columns = [
  { field: 'points', label: 'PTS', title: 'Puntos' },
  { field: 'played', label: 'PJ', title: 'Partidos jugados' },
  { field: 'goalsFor', label: 'GF', title: 'Goles a favor' },
  { field: 'goalsAgainst', label: 'GC', title: 'Goles en contra' },
  { field: 'goalDifference', label: 'DG', title: 'Diferencia de goles' },
] as const
</script>

<template>
  <section class="min-w-0 space-y-4">
    <header class="flex flex-wrap items-center justify-between gap-2">
      <h2 class="font-display text-4xl leading-none font-bold uppercase">Clasificación</h2>
      <span v-if="provisional" class="rounded-full bg-success/10 px-2.5 py-1 text-xs font-semibold text-success uppercase">
        En vivo / provisional
      </span>
    </header>

    <LoadingState v-if="!groups" message="Cargando la clasificación…" />
    <EmptyState v-else-if="!group" message="No hay clasificación disponible." />
    <template v-else>
      <GroupTabs :groups="tabs" :selected="selected" @update:selected="emit('update:manualGroup', $event)" />
      <div class="flex flex-wrap items-center gap-2 uppercase">
        <h3 class="font-display text-2xl leading-none font-bold">{{ tvGroupLabel(group.name) }}</h3>
        <span v-if="isLiveGroup" class="text-xs font-semibold text-accent">Partido actual</span>
      </div>
      <EmptyState v-if="!group.rows.length" message="No hay equipos en este grupo." />
      <div v-else class="overflow-x-auto rounded-panel border border-border">
        <table class="w-full border-separate border-spacing-0 text-sm tabular-nums">
          <caption class="sr-only">Clasificación: {{ tvGroupLabel(group.name) }}</caption>
          <thead class="bg-surface text-xs font-semibold text-muted">
            <tr>
              <th scope="col" class="w-8 py-3" aria-label="Posición">#</th>
              <th scope="col" class="px-1 text-left">Equipo</th>
              <th v-for="column in columns" :key="column.field" scope="col" class="px-1 py-3 sm:px-2">
                <abbr :title="column.title" class="no-underline">{{ column.label }}</abbr>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="row in group.rows"
              :key="row.team.id"
              class="[&>*]:border-t [&>*]:border-t-border"
              :class="isLiveTeam(row.team.id) ? 'bg-qualified' : 'bg-card'"
            >
              <td class="border-l-4 text-center" :class="isLiveTeam(row.team.id) ? 'border-l-accent' : 'border-l-transparent'">{{ row.position }}</td>
              <th scope="row" class="px-1 py-2 text-left">
                <span class="flex items-center gap-1 sm:gap-2">
                  <TeamBadge :name="row.team.name" :src="row.team.badgePath" size="small" decorative />
                  <span class="font-display text-base leading-tight font-bold wrap-anywhere uppercase">{{ row.team.name }}</span>
                </span>
              </th>
              <td
                v-for="column in columns"
                :key="column.field"
                class="px-1 py-2 text-center sm:px-2"
                :class="{ 'font-semibold text-accent': column.field === 'points' }"
              >
                {{ row[column.field] }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="space-y-1 text-xs text-muted sm:text-sm">
        <p>{{ qualificationNote }}</p>
        <p v-if="provisional">El resultado en juego ya está incluido.</p>
      </div>
    </template>
  </section>
</template>
