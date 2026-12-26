<script setup lang="ts">
import PublicHomeHero from '../components/public/PublicHomeHero.vue'
import PublicTournamentStats from '../components/public/PublicTournamentStats.vue'
import EmptyState from '../components/ui/EmptyState.vue'
import ErrorState from '../components/ui/ErrorState.vue'
import { usePublicTournament } from '../composables/usePublicTournament'
import { usePublicHome } from '../composables/usePublicHome'
import { formatGroupLabel, homeChampion, homePlayerCount } from '../utils/public-tournament'

definePageMeta({ layout: false })
useHead({ title: 'El Puig Champions League' })

const { tournament, tournaments, selectedId, select, loading, failed, loadTournament, usePublicTournamentQuery } = usePublicTournament()
const selectionQuery = usePublicTournamentQuery()
const { teams, groups, matches, live, liveFailed, disconnected } = usePublicHome(() => tournament.value?.id)
const liveStale = computed(() => liveFailed.value || disconnected.value)
const liveGroup = computed(() => {
  const id = live.value?.liveMatch?.groupId
  const group = groups.data.value?.groups.find(item => item.id === id)
  return group && formatGroupLabel(group.name)
})
const champion = computed(() => homeChampion(matches.data.value?.matches, tournament.value?.championName ?? null))
const players = computed(() => homePlayerCount(teams.data.value?.teams))
const partialFailure = computed(() => teams.failed.value || groups.failed.value || matches.failed.value)
const missingStats = computed(() => (teams.failed.value && !teams.data.value) || (groups.failed.value && !groups.data.value))

function refreshStats() {
  void teams.refresh()
  void groups.refresh()
  void matches.refresh()
}
</script>

<template>
  <NuxtLayout name="public" :year="tournament?.year ?? undefined" full-bleed>
    <PublicHomeHero
      :tournament="tournament"
      :tournaments="tournaments"
      :selected-tournament-id="selectedId"
      :selection-query="selectionQuery"
      :live-match="live?.liveMatch"
      :group="liveGroup"
      :live-stale="liveStale"
      @select-tournament="select"
    />
    <div class="mx-auto max-w-shell space-y-4 px-gutter pt-4 pb-8 lg:px-gutter-wide lg:pb-12">
      <p v-if="(tournament && (liveStale || partialFailure)) || disconnected" role="status" class="text-sm text-muted">
        Sin conexión · reintentando
      </p>
      <template v-if="tournament">
        <PublicTournamentStats
          :key="tournament.id"
          :teams="teams.data.value?.teams.length"
          :players="players"
          :groups="groups.data.value?.groups.length"
          :champion="champion"
          :teams-failed="teams.failed.value"
          :groups-failed="groups.failed.value"
        />
        <ErrorState v-if="missingStats" message="No se han podido cargar las cifras del torneo." retryable @retry="refreshStats" />
        <EmptyState v-else-if="teams.data.value?.teams.length === 0" message="No hay equipos publicados todavía." />
      </template>
      <div v-else-if="loading" role="status" class="space-y-3 rounded-panel border border-border bg-card p-4 text-sm text-muted">
        <span>Cargando el torneo…</span>
        <div aria-hidden="true" class="h-2 w-32 rounded bg-border motion-safe:animate-pulse" />
      </div>
      <ErrorState v-else-if="failed" message="No se ha podido cargar el torneo." retryable @retry="loadTournament" />
      <EmptyState v-else message="No hay ningún torneo publicado." />
    </div>
  </NuxtLayout>
</template>
