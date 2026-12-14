<script setup lang="ts">
import AppButton from '../components/ui/AppButton.vue'
import EmptyState from '../components/ui/EmptyState.vue'
import ErrorState from '../components/ui/ErrorState.vue'
import GroupTabs from '../components/ui/GroupTabs.vue'
import LiveBadge from '../components/ui/LiveBadge.vue'
import LoadingState from '../components/ui/LoadingState.vue'
import MatchCard from '../components/ui/MatchCard.vue'
import SectionHeader from '../components/ui/SectionHeader.vue'
import StandingsTable from '../components/ui/StandingsTable.vue'
import TeamBadge from '../components/ui/TeamBadge.vue'
import type { MatchDto, MatchTeamDto } from '../../server/services/calendar'
import type { StandingsRowDto } from '../../server/services/tournament-standings'

definePageMeta({ layout: false })
useHead({ title: 'Biblioteca de componentes · El Puig Champions League' })

const layouts = [
  { name: 'public', label: 'Pública' },
  { name: 'tv', label: 'TV' },
  { name: 'admin', label: 'Administración' },
] as const
const layout = ref<(typeof layouts)[number]['name']>('public')
const layoutProps = computed(() => {
  if (layout.value === 'public') return { year: 2026 }
  if (layout.value === 'tv') return { date: '2026-12-18' }
  return {}
})

const badge = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><path d="M7 6h34v16c0 11-8 17-17 21C15 39 7 33 7 22Z" fill="none" stroke="white" stroke-width="3"/><path fill="white" d="m24 13 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1Z"/></svg>',
)}`
const home: MatchTeamDto = { id: 1, name: 'Pineda FC', shirtColor: null, badgePath: badge }
const away: MatchTeamDto = { id: 2, name: 'Atlético de Santa Coloma', shirtColor: null, badgePath: null }
const live: MatchDto = {
  id: 1, tournamentId: 1, stage: 'group', groupId: 1, roundNumber: 2, matchOrder: 1,
  homeTeam: home, awayTeam: away, homeLabel: null, awayLabel: null,
  scheduledAt: '2026-12-18T08:20:00.000Z',
  status: 'live', homeGoals: 2, awayGoals: 1, homeFouls: 0, awayFouls: 1,
}
const matches: { match: MatchDto; groupName?: string }[] = [
  { match: live, groupName: 'Grupo A' },
  { match: { ...live, id: 2, status: 'finished' }, groupName: 'Grupo B' },
  { match: { ...live, id: 3, status: 'scheduled' }, groupName: 'Grupo C' },
  { match: {
    ...live, id: 4, stage: 'semifinal', status: 'scheduled', scheduledAt: null,
    homeTeam: null, awayTeam: null, homeLabel: '1.º Grupo A', awayLabel: '1.º Grupo B',
  } },
]

const rows: StandingsRowDto[] = [
  { position: 1, team: home, played: 1, won: 1, drawn: 0, lost: 0, goalsFor: 2,
    goalsAgainst: 1, goalDifference: 1, points: 3, fouls: 0, qualifies: true, unresolvedTie: false },
  { position: 2, team: away, played: 1, won: 0, drawn: 0, lost: 1, goalsFor: 1,
    goalsAgainst: 2, goalDifference: -1, points: 0, fouls: 1, qualifies: false, unresolvedTie: false },
]
const groups = [
  { id: 1, label: 'Grupo A' },
  { id: 2, label: 'Grupo B' },
  { id: 3, label: 'Grupo C' },
  { id: 4, label: 'Grupo D' },
]
const selected = ref(1)
const groupLabel = computed(() => groups.find(group => group.id === selected.value)?.label)
const action = ref('')
const actions = [
  { variant: 'primary', label: 'Primario' },
  { variant: 'secondary', label: 'Secundario' },
  { variant: 'ghost', label: 'Discreto' },
] as const
</script>

<template>
  <NuxtLayout :name="layout" v-bind="layoutProps">
    <div class="space-y-10">
      <SectionHeader
        eyebrow="Base de interfaz"
        title="Biblioteca de componentes"
        subtitle="Vista de desarrollo con datos ficticios. Elige un diseño para revisar su cabecera y pie."
      />
      <div role="group" aria-label="Diseño de página" class="flex flex-wrap gap-2">
        <AppButton
          v-for="option in layouts"
          :key="option.name"
          :variant="layout === option.name ? 'primary' : 'secondary'"
          :aria-pressed="layout === option.name"
          @click="layout = option.name"
        >
          {{ option.label }}
        </AppButton>
      </div>

      <section class="space-y-4">
        <SectionHeader heading="h2" title="Botones e insignias" />
        <div class="flex flex-wrap items-center gap-3">
          <AppButton v-for="button in actions" :key="button.variant" :variant="button.variant" @click="action = `Botón activado: ${button.label}`">
            {{ button.label }}
          </AppButton>
          <AppButton disabled>Desactivado</AppButton>
          <LiveBadge />
        </div>
        <p role="status" class="min-h-5 text-sm text-muted">{{ action }}</p>
        <div class="flex flex-wrap items-center gap-4 text-sm text-muted">
          <TeamBadge :name="home.name" :src="home.badgePath" size="large" />
          <span>Con escudo</span>
          <TeamBadge :name="away.name" />
          <span>Sin escudo</span>
        </div>
      </section>

      <section class="space-y-4">
        <SectionHeader heading="h2" title="Partidos" subtitle="En directo, finalizado, próximo y cruce sin equipos asignados." />
        <div class="grid gap-4 min-[900px]:grid-cols-2">
          <MatchCard v-for="example in matches" :key="example.match.id" v-bind="example" />
        </div>
      </section>

      <section class="space-y-4">
        <SectionHeader heading="h2" title="Clasificación" subtitle="Grupos seleccionables y puesto de clasificación resaltado." />
        <GroupTabs v-model:selected="selected" :groups="groups" />
        <StandingsTable :rows="selected === 1 ? rows : []" :caption="`Clasificación: ${groupLabel}`" />
      </section>

      <section class="space-y-4">
        <SectionHeader heading="h2" title="Estados" />
        <div class="grid items-start gap-4 min-[900px]:grid-cols-2">
          <EmptyState message="Las eliminatorias se publicarán cuando termine la fase de grupos." />
          <LoadingState message="Cargando la clasificación…" />
          <ErrorState retryable @retry="action = 'Reintento solicitado'" />
          <ErrorState message="No se ha podido abrir el partido." />
        </div>
        <p role="status" class="text-sm text-muted">Sin conexión · reintentando</p>
        <p v-if="action === 'Reintento solicitado'" role="status" class="text-sm text-muted">{{ action }}</p>
      </section>
    </div>
  </NuxtLayout>
</template>
