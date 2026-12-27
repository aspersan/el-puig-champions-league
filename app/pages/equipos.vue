<script setup lang="ts">
import PublicSearchField from '../components/public/PublicSearchField.vue'
import PublicTeamCard from '../components/public/PublicTeamCard.vue'
import AppIcon from '../components/ui/AppIcon.vue'
import EmptyState from '../components/ui/EmptyState.vue'
import ErrorState from '../components/ui/ErrorState.vue'
import LoadingState from '../components/ui/LoadingState.vue'
import SectionHeader from '../components/ui/SectionHeader.vue'
import { usePublicDirectory } from '../composables/usePublicDirectory'
import { usePublicTeamRosters } from '../composables/usePublicTeamRosters'
import { filterPublicTeams, groupNamesById } from '../utils/public-tournament'

definePageMeta({ layout: false })
useHead({ title: 'Equipos · El Puig Champions League' })
const { tournament, tournamentId, data, related, loading, failed, retry } = usePublicDirectory('teams')
const groupNames = computed(() => groupNamesById(related.value?.groups))
const query = ref('')
const filtered = computed(() => filterPublicTeams(data.value?.teams ?? [], query.value, { groups: related.value?.groups }))
const subtitle = computed(() => {
  const count = data.value?.teams.length
  if (!count) return 'Conoce a los equipos de esta edición.'
  return count === 1 ? 'Conoce al equipo de esta edición.' : `Conoce a los ${count} equipos de esta edición.`
})

const viewOptions = { grid: 'Cuadrícula', list: 'Lista' } as const
type TeamView = keyof typeof viewOptions
const view = ref<TeamView>('grid')
const storageKey = 'public-teams-view'
const wide = ref(false)
const teamsForRosters = computed(() => view.value === 'list' && wide.value ? data.value?.teams : undefined)
const { rosters } = usePublicTeamRosters(tournamentId, teamsForRosters)
let wideViewport: MediaQueryList | undefined

function updateWideViewport() {
  wide.value = wideViewport?.matches ?? false
}

onMounted(() => {
  // Match Tailwind's xl breakpoint for the inline names column.
  wideViewport = window.matchMedia('(min-width: 80rem)')
  wideViewport.addEventListener('change', updateWideViewport)
  updateWideViewport()
  try {
    const saved = window.localStorage.getItem(storageKey)
    if (saved === 'grid' || saved === 'list') view.value = saved
  } catch {
    // The view still works when storage is disabled.
  }
})

onUnmounted(() => wideViewport?.removeEventListener('change', updateWideViewport))

function playerNames(teamId: number) {
  const roster = rosters.get(teamId)
  return roster?.status === 'ready' ? roster.players.map(player => player.name).join(' · ') : undefined
}

function selectView(nextView: TeamView) {
  view.value = nextView
  try {
    window.localStorage.setItem(storageKey, nextView)
  } catch {
    // The view still works when storage is disabled.
  }
}
</script>

<template>
  <NuxtLayout name="public" :year="tournament?.year ?? undefined">
    <div class="space-y-6">
      <div class="flex flex-wrap items-end justify-between gap-4">
        <SectionHeader eyebrow="Los protagonistas" title="Equipos" :subtitle="subtitle" />
        <div v-if="data?.teams.length" role="group" aria-label="Vista de equipos" class="inline-flex gap-1 rounded-panel border border-border bg-surface p-1">
          <button
            v-for="(label, option) in viewOptions"
            :key="option"
            type="button"
            :aria-pressed="view === option"
            class="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-panel px-3 text-sm font-semibold"
            :class="view === option ? 'bg-primary text-on-primary' : 'text-fg hover:bg-card'"
            @click="selectView(option)"
          >
            <AppIcon :name="option" :size="16" />
            {{ label }}
          </button>
        </div>
      </div>
      <PublicSearchField v-if="data?.teams.length" v-model="query" label="Buscar por equipo, grupo o ciclo" class="max-w-sm" />
      <LoadingState v-if="loading" message="Cargando los equipos…" />
      <ErrorState v-else-if="failed" message="No se han podido cargar los equipos." retryable @retry="retry" />
      <EmptyState v-else-if="!tournament" message="No hay ningún torneo publicado." />
      <EmptyState v-else-if="!data?.teams.length" message="Todavía no hay equipos publicados." />
      <EmptyState v-else-if="!filtered.length" message="No hay equipos que coincidan con la búsqueda." />
      <ul v-else class="grid items-stretch" :class="view === 'grid' ? 'gap-4 sm:grid-cols-2 xl:grid-cols-4' : 'gap-2.5'">
        <li v-for="team in filtered" :key="team.id" class="min-w-0">
          <PublicTeamCard
            :team="team"
            :group-name="team.groupId === null ? undefined : groupNames.get(team.groupId)"
            :list="view === 'list'"
            :player-names="playerNames(team.id)"
          />
        </li>
      </ul>
    </div>
  </NuxtLayout>
</template>
