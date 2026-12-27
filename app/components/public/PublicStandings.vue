<script setup lang="ts">
import type { PublicTournamentDto } from '../../../server/services/tournaments'
import type { TeamLinkBuilder } from '../../utils/team-links'
import { useLivePolling } from '../../composables/useLivePolling'
import { usePublicTeamLink } from '../../composables/usePublicTeamLink'
import { useRevisionMatches } from '../../composables/useRevisionMatches'
import { useRevisionStandings } from '../../composables/useRevisionStandings'
import { derivePodium } from '../../utils/podium'
import { formatGroupLabel, standingsSubtitle } from '../../utils/public-tournament'
import EmptyState from '../ui/EmptyState.vue'
import LiveBadge from '../ui/LiveBadge.vue'
import LoadingState from '../ui/LoadingState.vue'
import SectionHeader from '../ui/SectionHeader.vue'
import StandingsTable from '../ui/StandingsTable.vue'
import PublicPodium from './PublicPodium.vue'

const props = defineProps<{ tournament: PublicTournamentDto }>()
const { data: live, offline } = useLivePolling(props.tournament.id, 12000)
const { standings, offline: standingsOffline } = useRevisionStandings(props.tournament.id, live)
const { matches, offline: matchesOffline } = useRevisionMatches(props.tournament.id, () => live.value?.revision)
const teamLink = usePublicTeamLink()
const teamLinkBuilder: TeamLinkBuilder = team => teamLink(team.id)
const groups = computed(() => standings.value?.data.groups)
const podium = computed(() => derivePodium({
  tournament: props.tournament,
  matches: matches.value,
  groups: groups.value,
}))
const liveGroupId = computed(() => live.value?.liveMatch?.stage === 'group' ? live.value.liveMatch.groupId : null)
const provisional = computed(() => !!live.value?.liveMatch && standings.value?.provisionalMatchId === live.value.liveMatch.id)
const subtitle = computed(() => standingsSubtitle(
  props.tournament,
  provisional.value ? groups.value?.find(group => group.id === liveGroupId.value)?.name : undefined,
))
</script>

<template>
  <div class="public-standings space-y-6">
    <SectionHeader eyebrow="La competición" title="Clasificación" :subtitle="subtitle" />
    <PublicPodium v-if="podium" :podium="podium" :team-link="teamLinkBuilder" />

    <div class="flex flex-wrap items-center justify-between gap-3">
      <LiveBadge v-if="provisional">En directo · provisional</LiveBadge>
      <p class="ml-auto text-sm text-muted">PJ jugados · PG ganados · PE empatados · PP perdidos · GF / GC goles · F faltas</p>
    </div>
    <p v-if="offline || matchesOffline || standingsOffline" role="status" class="text-sm text-muted">Sin conexión · reintentando</p>

    <LoadingState v-if="!groups" message="Cargando la clasificación…" />
    <EmptyState v-else-if="!groups.length" message="No hay clasificación disponible." />
    <div v-else class="grid gap-5 min-[900px]:grid-cols-2">
      <section
        v-for="group in groups"
        :key="group.id"
        :aria-labelledby="`grupo-${group.id}-title`"
        class="min-w-0 space-y-3 rounded-panel border border-border bg-surface p-3 sm:p-4"
      >
        <header class="flex flex-wrap items-center justify-between gap-2">
          <h2 :id="`grupo-${group.id}-title`" class="font-display text-3xl leading-none font-bold uppercase">{{ formatGroupLabel(group.name) }}</h2>
          <LiveBadge v-if="group.id === liveGroupId" />
        </header>
        <StandingsTable :rows="group.rows" :caption="`Clasificación: ${formatGroupLabel(group.name)}`" :team-link="teamLinkBuilder" />
      </section>
    </div>
  </div>
</template>
