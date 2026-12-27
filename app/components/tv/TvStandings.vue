<script setup lang="ts">
import type { MatchDto } from '../../../server/services/calendar'
import type { GroupStandingsDto } from '../../../server/services/tournament-standings'
import { orderTvGroups } from '../../utils/tv-view'
import EmptyState from '../ui/EmptyState.vue'
import LoadingState from '../ui/LoadingState.vue'
import TvGroupStandings from './TvGroupStandings.vue'

const props = defineProps<{
  groups: readonly GroupStandingsDto[] | undefined
  liveMatch: MatchDto
  provisional: boolean
  qualificationNote: string
}>()

const liveGroupId = computed(() => (
  props.liveMatch.stage === 'group' && props.liveMatch.groupId !== null ? props.liveMatch.groupId : null
))
const showProvisional = computed(() => props.provisional && liveGroupId.value !== null)
const orderedGroups = computed(() => orderTvGroups(props.groups ?? [], liveGroupId.value))
</script>

<template>
  <section class="flex min-w-0 flex-col gap-4 lg:gap-5 min-[900px]:min-h-0 min-[900px]:flex-1">
    <header class="flex shrink-0 flex-wrap items-center justify-between gap-2">
      <h2 class="font-display text-4xl leading-none font-bold uppercase lg:text-5xl">Clasificación</h2>
      <span v-if="showProvisional" class="rounded-full bg-success/10 px-2.5 py-1 text-xs font-semibold text-success uppercase lg:text-sm">
        En vivo / provisional
      </span>
    </header>

    <LoadingState v-if="!groups" message="Cargando la clasificación…" />
    <EmptyState v-else-if="!orderedGroups.length" message="No hay clasificación disponible." />
    <template v-else>
      <div class="tv-scroll relative touch-pan-y space-y-4 pr-2 lg:space-y-5 min-[900px]:min-h-0 min-[900px]:flex-1 min-[900px]:overflow-y-auto min-[900px]:overscroll-contain">
        <TvGroupStandings
          v-for="group in orderedGroups"
          :key="group.id"
          :group="group"
          :live-match="liveMatch"
          :is-live-group="group.id === liveGroupId"
        />
      </div>
      <div class="shrink-0 space-y-1 text-xs text-muted sm:text-sm lg:text-base">
        <p>{{ qualificationNote }}</p>
        <p v-if="showProvisional">El resultado en juego ya está incluido.</p>
      </div>
    </template>
  </section>
</template>
