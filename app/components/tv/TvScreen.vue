<script setup lang="ts">
import type { PublicTournamentDto } from '../../../server/services/tournaments'
import { useLivePolling } from '../../composables/useLivePolling'
import { useRevisionStandings } from '../../composables/useRevisionStandings'
import { formatGroupLabel } from '../../utils/public-tournament'
import { nextMatchPopup, selectTvView, tvQualificationNote } from '../../utils/tv-view'
import EmptyState from '../ui/EmptyState.vue'
import LoadingState from '../ui/LoadingState.vue'
import MatchCard from '../ui/MatchCard.vue'
import TvDisplayControls from './TvDisplayControls.vue'
import TvScoreboard from './TvScoreboard.vue'
import TvStandings from './TvStandings.vue'

const props = defineProps<{ tournament: PublicTournamentDto }>()
const { data: live, offline } = useLivePolling(props.tournament.id)
const { standings, offline: standingsOffline } = useRevisionStandings(props.tournament.id, live)
const localPreview = ref(false)
const manualGroup = ref<number | null>(null)
watch(() => live.value?.liveMatch?.id, () => { manualGroup.value = null })

const view = computed(() => live.value ? selectTvView(live.value) : null)
const split = computed(() => view.value === 'standings' || view.value === 'upcoming')
const popup = computed(() => live.value ? nextMatchPopup(live.value, localPreview.value) : undefined)
const panelMatches = computed(() => live.value?.upcomingMatches.filter(match => match.id !== popup.value?.id) ?? [])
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
  <div class="flex flex-1 flex-col">
    <p role="status" class="text-right text-xs text-muted lg:text-sm">
      <span v-if="offline || standingsOffline">Sin conexión · reintentando</span>
    </p>

    <template v-if="live">
      <div
        :class="split
          ? 'grid flex-1 gap-y-6 min-[900px]:grid-cols-[minmax(0,45fr)_minmax(0,55fr)] min-[900px]:grid-rows-[1fr_auto] min-[900px]:gap-y-0'
          : 'flex flex-1 flex-col'"
      >
        <TvScoreboard
          v-if="live.liveMatch"
          :match="live.liveMatch"
          :group="groupLabel(live.liveMatch.groupId)"
          :full="!split"
          :compact="!split && !!popup"
          :class="split
            ? 'self-start min-[900px]:col-start-1 min-[900px]:row-span-2 min-[900px]:pr-6 xl:pr-8'
            : 'md:my-auto'"
        />
        <div
          v-if="live.liveMatch && split"
          class="min-w-0 border-t border-border pt-6 min-[900px]:col-start-2 min-[900px]:row-start-1 min-[900px]:border-t-0 min-[900px]:border-l min-[900px]:pt-0 min-[900px]:pl-6 xl:pl-8"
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
          <section v-else class="space-y-4 lg:space-y-5">
            <h2 class="font-display text-4xl leading-none font-bold uppercase lg:text-5xl">Próximos partidos</h2>
            <MatchCard v-for="match in panelMatches" :key="match.id" :match="match" :group-name="groupLabel(match.groupId)" large />
            <EmptyState v-if="!live.upcomingMatches.length" message="No hay próximos partidos programados." />
          </section>
        </div>

        <section v-if="!live.liveMatch" class="mx-auto w-full max-w-4xl flex-1 space-y-5 py-3 md:py-5">
          <template v-if="live.upcomingMatches[0]">
            <h2 class="text-center font-display text-5xl leading-none font-bold uppercase sm:text-6xl">Próximo partido</h2>
            <MatchCard :match="live.upcomingMatches[0]" :group-name="groupLabel(live.upcomingMatches[0].groupId)" large />
          </template>
          <EmptyState v-else message="A la espera del siguiente partido" />
        </section>

        <aside
          v-if="popup"
          aria-label="Siguiente partido"
          class="mt-4 ml-auto w-full max-w-2xl rounded-panel border border-accent bg-surface p-3 shadow-xl"
          :class="{ 'min-[900px]:col-start-2 min-[900px]:row-start-2': split }"
        >
          <h2 class="mb-2 font-display text-2xl leading-none font-bold uppercase lg:text-3xl">Siguiente partido</h2>
          <MatchCard :match="popup" :group-name="groupLabel(popup.groupId)" />
        </aside>
      </div>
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
