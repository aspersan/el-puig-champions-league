<script setup lang="ts">
import PublicRosterCard from '../components/public/PublicRosterCard.vue'
import PublicSearchField from '../components/public/PublicSearchField.vue'
import EmptyState from '../components/ui/EmptyState.vue'
import ErrorState from '../components/ui/ErrorState.vue'
import LoadingState from '../components/ui/LoadingState.vue'
import SectionHeader from '../components/ui/SectionHeader.vue'
import { usePublicDirectory } from '../composables/usePublicDirectory'
import { usePublicTeamRosters } from '../composables/usePublicTeamRosters'
import { filterPublicTeams, groupNamesById } from '../utils/public-tournament'
import { parseTeamHash } from '../utils/team-links'

definePageMeta({ layout: false })
useHead({ title: 'Jugadores · El Puig Champions League' })
const { tournament, tournamentId, data, related, loading, failed, retry } = usePublicDirectory('teams')
const teams = computed(() => data.value?.teams)
const groupNames = computed(() => groupNamesById(related.value?.groups))
const { rosters, retryRoster } = usePublicTeamRosters(tournamentId, teams)
const query = ref('')
const playerNames = computed(() => {
  const names = new Map<number, string>()
  for (const team of teams.value ?? []) {
    const roster = rosters.get(team.id)
    if (roster?.status === 'ready') names.set(team.id, roster.players.map(player => player.name).join(' '))
  }
  return names
})
const filtered = computed(() => filterPublicTeams(teams.value ?? [], query.value, {
  groups: related.value?.groups,
  playerNames: playerNames.value,
}))
const rostersLoading = computed(() => teams.value?.some(team => rosters.get(team.id)?.status === 'loading') ?? false)
const route = useRoute()
const highlightedTeamId = ref<number>()
let highlightTimer: ReturnType<typeof setTimeout> | undefined

watch([() => route.hash, teams], ([hash, currentTeams]) => {
  clearTimeout(highlightTimer)
  highlightedTeamId.value = undefined
  const teamId = parseTeamHash(hash)
  const team = teamId === null ? undefined : currentTeams?.find(team => team.id === teamId)
  if (!team) return

  const target = document.getElementById(`equipo-${team.id}`)
  if (!target) return

  target.focus({ preventScroll: true })
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  target.scrollIntoView({ behavior: reducedMotion ? 'instant' : 'smooth' })
  highlightedTeamId.value = team.id
  highlightTimer = setTimeout(() => { highlightedTeamId.value = undefined }, 1600)
}, { flush: 'post' })

onUnmounted(() => clearTimeout(highlightTimer))
</script>

<template>
  <NuxtLayout name="public" :year="tournament?.year ?? undefined" sticky-header>
    <div class="space-y-6">
      <SectionHeader eyebrow="Los protagonistas" title="Jugadores" subtitle="Plantillas oficiales · El capitán aparece en primer lugar." />
      <LoadingState v-if="loading" message="Cargando los equipos…" />
      <ErrorState v-else-if="failed" message="No se han podido cargar los equipos." retryable @retry="retry" />
      <EmptyState v-else-if="!tournament" message="No hay ningún torneo publicado." />
      <EmptyState v-else-if="!teams?.length" message="Todavía no hay equipos publicados." />
      <template v-else>
        <PublicSearchField v-model="query" label="Buscar por equipo, grupo, ciclo o jugador" class="max-w-sm" />
        <LoadingState v-if="!filtered.length && rostersLoading" message="Cargando los equipos…" />
        <EmptyState v-else-if="!filtered.length" message="No hay equipos ni jugadores que coincidan con la búsqueda." />
        <div v-else class="grid items-stretch gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <PublicRosterCard
            v-for="team in filtered"
            :key="team.id"
            :team="team"
            :group-name="team.groupId === null ? undefined : groupNames.get(team.groupId)"
            :roster="rosters.get(team.id)"
            :highlighted="highlightedTeamId === team.id"
            @retry="retryRoster(team.id)"
          />
        </div>
      </template>
    </div>
  </NuxtLayout>
</template>
