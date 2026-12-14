<script setup lang="ts">
import type { MatchDto } from '../../../server/services/calendar'
import type { GroupStandingsDto } from '../../../server/services/tournament-standings'
import { formatGroupLabel } from '../../utils/public-tournament'
import { selectTvGroup, tvStandingsChange } from '../../utils/tv-view'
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

const tabs = computed(() => props.groups?.map(group => ({ id: group.id, label: formatGroupLabel(group.name) })) ?? [])
const selected = computed(() => selectTvGroup(tabs.value, props.manualGroup, props.liveMatch.groupId))
const group = computed(() => props.groups?.find(item => item.id === selected.value))
const isLiveGroup = computed(() => group.value !== undefined && group.value.id === props.liveMatch.groupId)
const promoted = shallowRef<ReadonlySet<number>>()
const reordered = ref(false)
let highlightTimer: ReturnType<typeof setTimeout> | undefined

watch(group, (current, previous) => {
  const change = tvStandingsChange(previous, current)
  reordered.value = change?.reordered ?? false
  if (!change && current?.id === previous?.id) return

  clearTimeout(highlightTimer)
  promoted.value = change?.promoted
  if (promoted.value?.size) {
    highlightTimer = setTimeout(() => { promoted.value = undefined }, 1400)
  }
})
onBeforeUnmount(() => clearTimeout(highlightTimer))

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
  <section class="min-w-0 space-y-4 lg:space-y-5">
    <header class="flex flex-wrap items-center justify-between gap-2">
      <h2 class="font-display text-4xl leading-none font-bold uppercase lg:text-5xl">Clasificación</h2>
      <span v-if="provisional" class="rounded-full bg-success/10 px-2.5 py-1 text-xs font-semibold text-success uppercase lg:text-sm">
        En vivo / provisional
      </span>
    </header>

    <LoadingState v-if="!groups" message="Cargando la clasificación…" />
    <EmptyState v-else-if="!group" message="No hay clasificación disponible." />
    <template v-else>
      <GroupTabs
        :groups="tabs"
        :selected="selected"
        class="lg:[&_button]:min-h-12 lg:[&_button]:px-4 lg:[&_button]:text-base"
        @update:selected="emit('update:manualGroup', $event)"
      />
      <div class="flex flex-wrap items-center gap-2 uppercase">
        <h3 class="font-display text-2xl leading-none font-bold lg:text-3xl">{{ formatGroupLabel(group.name) }}</h3>
        <span v-if="isLiveGroup" class="text-xs font-semibold text-accent lg:text-sm">Partido actual</span>
      </div>
      <EmptyState v-if="!group.rows.length" message="No hay equipos en este grupo." />
      <div v-else class="overflow-x-auto rounded-panel border border-border">
        <table class="w-full border-separate border-spacing-0 text-sm tabular-nums">
          <caption class="sr-only">Clasificación: {{ formatGroupLabel(group.name) }}</caption>
          <thead class="bg-surface text-xs font-semibold text-muted lg:text-base">
            <tr>
              <th scope="col" class="w-8 py-3 lg:w-12" aria-label="Posición">#</th>
              <th scope="col" class="px-1 text-left lg:px-3">Equipo</th>
              <th v-for="column in columns" :key="column.field" scope="col" class="px-1 py-3 sm:px-2 lg:px-3">
                <abbr :title="column.title" class="no-underline">{{ column.label }}</abbr>
              </th>
            </tr>
          </thead>
          <TransitionGroup
            :key="group.id"
            tag="tbody"
            :move-class="reordered ? 'standings-move' : 'standings-static'"
            class="lg:text-xl"
          >
            <tr
              v-for="row in group.rows"
              :key="row.team.id"
              class="[&>*]:border-t [&>*]:border-t-border lg:h-16"
              :class="[
                isLiveTeam(row.team.id) ? 'bg-qualified' : 'bg-card',
                { 'standings-promoted': promoted?.has(row.team.id) },
              ]"
            >
              <td class="border-l-[0.25rem] text-center" :class="isLiveTeam(row.team.id) ? 'border-l-accent' : 'border-l-transparent'">{{ row.position }}</td>
              <th scope="row" class="px-1 py-2 text-left lg:px-3">
                <span class="flex items-center gap-1 sm:gap-2">
                  <TeamBadge :name="row.team.name" :src="row.team.badgePath" :shirt-color="row.team.shirtColor" size="small" class="lg:size-9 lg:text-base" decorative />
                  <span class="font-display text-base leading-tight font-bold wrap-anywhere uppercase lg:text-2xl">{{ row.team.name }}</span>
                </span>
              </th>
              <td
                v-for="column in columns"
                :key="column.field"
                class="px-1 py-2 text-center sm:px-2 lg:px-3"
                :class="{ 'font-semibold text-accent': column.field === 'points' }"
              >
                {{ row[column.field] }}
              </td>
            </tr>
          </TransitionGroup>
        </table>
      </div>
      <div class="space-y-1 text-xs text-muted sm:text-sm lg:text-base">
        <p>{{ qualificationNote }}</p>
        <p v-if="provisional">El resultado en juego ya está incluido.</p>
      </div>
    </template>
  </section>
</template>

<style scoped>
@media (prefers-reduced-motion: no-preference) {
  .standings-move {
    transition: transform 280ms ease-out;
  }
}

.standings-promoted {
  background-color: color-mix(in srgb, var(--color-success) 17%, var(--color-card));
}
</style>
