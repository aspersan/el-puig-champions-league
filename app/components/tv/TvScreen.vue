<script setup lang="ts">
import type { PublicTournamentDto } from '../../../server/services/tournaments'
import { useLivePolling } from '../../composables/useLivePolling'
import { useTvStandings } from '../../composables/useTvStandings'
import { nextMatchPopup, selectTvView, tvGroupLabel, tvQualificationNote } from '../../utils/tv-view'
import EmptyState from '../ui/EmptyState.vue'
import LoadingState from '../ui/LoadingState.vue'
import MatchCard from '../ui/MatchCard.vue'
import TvDisplayControls from './TvDisplayControls.vue'
import TvScoreboard from './TvScoreboard.vue'
import TvStandings from './TvStandings.vue'

const props = defineProps<{ tournament: PublicTournamentDto }>()
const { data: live, offline } = useLivePolling(props.tournament.id)
const { standings, offline: standingsOffline } = useTvStandings(props.tournament.id, live)
const localPreview = ref(false)
const manualGroup = ref<number | null>(null)
watch(() => live.value?.liveMatch?.id, () => { manualGroup.value = null })

const view = computed(() => live.value ? selectTvView(live.value) : null)
const split = computed(() => view.value === 'standings' || view.value === 'upcoming')
const popup = computed(() => live.value ? nextMatchPopup(live.value, localPreview.value) : undefined)
const groups = computed(() => standings.value?.data.groups)
const qualificationNote = computed(() => tvQualificationNote(props.tournament))
const provisional = computed(() => {
  const liveMatch = live.value?.liveMatch
  return !!liveMatch && standings.value?.provisionalMatchId === liveMatch.id
})

function groupLabel(groupId: number | null): string | undefined {
  const group = groups.value?.find(item => item.id === groupId)
  return group ? tvGroupLabel(group.name) : undefined
}
</script>

<template>
  <div class="relative">
    <p role="status" class="mb-2 min-h-5 text-right text-xs text-muted">
      <span v-if="offline || standingsOffline">Sin conexión · reintentando</span>
    </p>

    <template v-if="live">
      <div
        v-if="live.liveMatch"
        :class="split ? 'grid gap-8 min-[900px]:grid-cols-[minmax(0,45fr)_minmax(0,55fr)] min-[900px]:gap-0' : ''"
      >
        <div :class="{ 'min-[900px]:pr-6 xl:pr-8': split }">
          <TvScoreboard :match="live.liveMatch" :group="groupLabel(live.liveMatch.groupId)" :full="!split" />
        </div>
        <div
          v-if="split"
          class="min-w-0 border-t border-border pt-6 min-[900px]:border-t-0 min-[900px]:border-l min-[900px]:pt-0 min-[900px]:pl-6 xl:pl-8"
        >
          <TvStandings
            v-if="view === 'standings'"
            :groups="groups"
            :live-match="live.liveMatch"
            :provisional="provisional"
            :qualification-note="qualificationNote"
            :manual-group="manualGroup"
            @update:manual-group="manualGroup = $event"
          />
          <section v-else class="space-y-4">
            <h2 class="font-display text-4xl leading-none font-bold uppercase">Próximos partidos</h2>
            <MatchCard v-for="match in live.upcomingMatches" :key="match.id" :match="match" :group-name="groupLabel(match.groupId)" />
            <EmptyState v-if="!live.upcomingMatches.length" message="No hay próximos partidos programados." />
          </section>
        </div>
      </div>

      <section v-else class="mx-auto max-w-3xl space-y-5 py-5">
        <template v-if="live.upcomingMatches[0]">
          <h2 class="text-center font-display text-5xl leading-none font-bold uppercase sm:text-6xl">Próximo partido</h2>
          <MatchCard :match="live.upcomingMatches[0]" :group-name="groupLabel(live.upcomingMatches[0].groupId)" />
        </template>
        <EmptyState v-else message="A la espera del siguiente partido" />
      </section>

      <aside
        v-if="popup"
        aria-label="Siguiente partido"
        class="pointer-events-none absolute inset-x-0 top-7 z-20 ml-auto w-full max-w-sm rounded-panel border border-accent bg-surface p-3 shadow-xl sm:max-w-md"
      >
        <h2 class="mb-2 font-display text-2xl leading-none font-bold uppercase">Siguiente partido</h2>
        <MatchCard :match="popup" :group-name="groupLabel(popup.groupId)" />
      </aside>
      <TvDisplayControls
        :tournament-id="tournament.id"
        :revision="live.revision"
        :display="live.display"
        @preview="localPreview = $event"
      />
    </template>
    <LoadingState v-else message="Cargando el directo…" />
  </div>
</template>
