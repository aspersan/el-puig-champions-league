<script setup lang="ts">
import type { PublicTournamentDto } from '../../../server/services/tournaments'
import { useLivePolling } from '../../composables/useLivePolling'
import { useRevisionStandings } from '../../composables/useRevisionStandings'
import { formatGroupLabel, standingsSubtitle } from '../../utils/public-tournament'
import EmptyState from '../ui/EmptyState.vue'
import LiveBadge from '../ui/LiveBadge.vue'
import LoadingState from '../ui/LoadingState.vue'
import SectionHeader from '../ui/SectionHeader.vue'
import StandingsTable from '../ui/StandingsTable.vue'

const props = defineProps<{ tournament: PublicTournamentDto }>()
const { data: live, offline } = useLivePolling(props.tournament.id, 12000)
const { standings, offline: standingsOffline } = useRevisionStandings(props.tournament.id, live)
const groups = computed(() => standings.value?.data.groups)
const liveGroupId = computed(() => live.value?.liveMatch?.stage === 'group' ? live.value.liveMatch.groupId : null)
const provisional = computed(() => !!live.value?.liveMatch && standings.value?.provisionalMatchId === live.value.liveMatch.id)
const subtitle = computed(() => standingsSubtitle(
  props.tournament,
  provisional.value ? groups.value?.find(group => group.id === liveGroupId.value)?.name : undefined,
))
</script>

<template>
  <div class="space-y-6">
    <div class="flex min-w-0 flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
      <SectionHeader eyebrow="La competición" title="Clasificación" :subtitle="subtitle" />
      <nav v-if="groups?.length" aria-label="Ir a un grupo" class="flex gap-2 overflow-x-auto py-1.5">
        <a
          v-for="group in groups"
          :key="group.id"
          :href="`#grupo-${group.id}`"
          class="flex min-h-11 shrink-0 items-center rounded-panel border border-border bg-surface px-3 text-sm font-semibold hover:border-accent focus-visible:-outline-offset-2"
        >
          {{ formatGroupLabel(group.name) }}
        </a>
      </nav>
    </div>

    <div class="flex flex-wrap items-center justify-between gap-3">
      <LiveBadge v-if="provisional">En directo · provisional</LiveBadge>
      <p class="ml-auto text-sm text-muted">PJ jugados · PG ganados · PE empatados · PP perdidos · GF / GC goles · F faltas</p>
    </div>
    <p v-if="offline || standingsOffline" role="status" class="text-sm text-muted">Sin conexión · reintentando</p>

    <LoadingState v-if="!groups" message="Cargando la clasificación…" />
    <EmptyState v-else-if="!groups.length" message="No hay clasificación disponible." />
    <div v-else class="grid gap-5 min-[900px]:grid-cols-2">
      <section
        v-for="group in groups"
        :id="`grupo-${group.id}`"
        :key="group.id"
        class="min-w-0 scroll-mt-4 space-y-3 rounded-panel border border-border bg-surface p-3 sm:p-4"
      >
        <header class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="font-display text-3xl leading-none font-bold uppercase">{{ formatGroupLabel(group.name) }}</h2>
          <LiveBadge v-if="group.id === liveGroupId" />
        </header>
        <StandingsTable :rows="group.rows" :caption="`Clasificación: ${formatGroupLabel(group.name)}`" />
      </section>
    </div>
  </div>
</template>
