<script setup lang="ts">
import type { PublicTournamentDto } from '../../../server/services/tournaments'
import { useLivePolling } from '../../composables/useLivePolling'
import { useRevisionMatches } from '../../composables/useRevisionMatches'
import { useRevisionStandings } from '../../composables/useRevisionStandings'
import { formatGroupLabel } from '../../utils/public-tournament'
import {
  deriveTvChampion,
  selectTvUpcomingMatches,
  selectTvView,
  tvQualificationNote,
} from '../../utils/tv-view'
import EmptyState from '../ui/EmptyState.vue'
import LoadingState from '../ui/LoadingState.vue'
import MatchCard from '../ui/MatchCard.vue'
import TvChampion from './TvChampion.vue'
import TvDisplayControls from './TvDisplayControls.vue'
import TvNextMatch from './TvNextMatch.vue'
import TvScoreboard from './TvScoreboard.vue'
import TvStandings from './TvStandings.vue'

const props = defineProps<{ tournament: PublicTournamentDto }>()
const { data: live, offline } = useLivePolling(props.tournament.id)
const { matches, offline: matchesOffline } = useRevisionMatches(props.tournament.id, () => live.value?.revision)
const { standings, offline: standingsOffline } = useRevisionStandings(props.tournament.id, live)

const champion = computed(() => deriveTvChampion(matches.value))
const view = computed(() => live.value ? selectTvView(live.value, champion.value) : null)
const split = computed(() => view.value === 'standings' || view.value === 'upcoming')
const upcomingMatches = computed(() => selectTvUpcomingMatches(matches.value, live.value?.liveMatch?.id))
const groups = computed(() => standings.value?.data.groups)
const qualificationNote = computed(() => tvQualificationNote(props.tournament))
const provisional = computed(() => {
  const liveMatch = live.value?.liveMatch
  return !!liveMatch && standings.value?.provisionalMatchId === liveMatch.id
})

function groupLabel(groupId: number | null): string | undefined {
  const group = groups.value?.find(item => item.id === groupId)
  return group ? formatGroupLabel(group.name) : undefined
}
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <p role="status" class="text-right text-xs text-muted lg:text-sm">
      <span v-if="offline || matchesOffline || standingsOffline">Sin conexión · reintentando</span>
    </p>

    <template v-if="live">
      <TvDisplayControls
        :tournament-id="tournament.id"
        :revision="live.revision"
        :display="live.display"
        :champion-available="champion !== null"
      />
      <TvChampion
        v-if="view === 'champion' && champion"
        :champion="champion"
      />
      <div
        v-else
        :class="split
          ? 'grid min-h-0 flex-1 gap-y-6 min-[900px]:grid-cols-[minmax(0,45fr)_minmax(0,55fr)] min-[900px]:grid-rows-[minmax(0,1fr)_auto] min-[900px]:gap-y-0 min-[900px]:overflow-hidden'
          : 'flex min-h-0 flex-1 flex-col min-[900px]:overflow-y-auto'"
      >
        <TvScoreboard
          v-if="live.liveMatch"
          :match="live.liveMatch"
          :group="groupLabel(live.liveMatch.groupId)"
          :full="!split"
          :class="split
            ? 'self-start min-[900px]:col-start-1 min-[900px]:row-span-2 min-[900px]:pr-6 xl:pr-8'
            : 'md:my-auto'"
        />
        <div
          v-if="live.liveMatch && split"
          class="flex min-h-0 min-w-0 flex-col border-t border-border pt-6 min-[900px]:col-start-2 min-[900px]:row-start-1 min-[900px]:overflow-hidden min-[900px]:border-t-0 min-[900px]:border-l min-[900px]:pt-0 min-[900px]:pl-6 xl:pl-8"
        >
          <TvStandings
            v-if="view === 'standings'"
            :groups="groups"
            :live-match="live.liveMatch"
            :provisional="provisional"
            :qualification-note="qualificationNote"
          />
          <section v-else class="flex min-h-0 flex-1 flex-col gap-4 lg:gap-5">
            <h2 class="shrink-0 font-display text-4xl leading-none font-bold uppercase lg:text-5xl">Próximos partidos</h2>
            <div class="tv-scroll min-h-0 max-h-[50dvh] space-y-4 touch-pan-y overflow-y-auto overscroll-contain pr-2 lg:space-y-5 min-[900px]:max-h-none">
              <MatchCard
                v-for="match in upcomingMatches"
                :key="match.id"
                :match="match"
                :group-name="groupLabel(match.groupId)"
                class="pointer-events-none"
                large
              />
              <EmptyState v-if="!upcomingMatches.length" message="No hay próximos partidos programados." />
            </div>
          </section>
        </div>

        <TvNextMatch
          v-if="!live.liveMatch && live.upcomingMatches[0]"
          :key="live.upcomingMatches[0].id"
          :match="live.upcomingMatches[0]"
          :group="groupLabel(live.upcomingMatches[0].groupId)"
        />
        <section v-else-if="!live.liveMatch" class="mx-auto w-full max-w-4xl flex-1 space-y-5 py-3 md:py-5">
          <EmptyState message="A la espera del siguiente partido" />
        </section>
      </div>
    </template>
    <LoadingState v-else message="Cargando el directo…" />
  </div>
</template>
