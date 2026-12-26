<script setup lang="ts">
import type { MatchStage } from '../../../server/services/calendar'
import type { PublicTournamentDto } from '../../../server/services/tournaments'
import type { TeamLinkBuilder } from '../../utils/team-links'
import { useLivePolling } from '../../composables/useLivePolling'
import { usePublicTeamLink } from '../../composables/usePublicTeamLink'
import { useRevisionMatches } from '../../composables/useRevisionMatches'
import { useRevisionStandings } from '../../composables/useRevisionStandings'
import { formatGroupLabel, groupSchedule, tournamentChampion, tournamentDate } from '../../utils/public-tournament'
import AppButton from '../ui/AppButton.vue'
import EmptyState from '../ui/EmptyState.vue'
import LoadingState from '../ui/LoadingState.vue'
import MatchCard from '../ui/MatchCard.vue'
import SectionHeader from '../ui/SectionHeader.vue'
import TournamentFinal from './TournamentFinal.vue'

const props = defineProps<{ tournament: PublicTournamentDto }>()
const { data: live, offline } = useLivePolling(props.tournament.id, 12000)
const { matches, offline: matchesOffline } = useRevisionMatches(props.tournament.id, () => live.value?.revision)
const { standings, offline: standingsOffline } = useRevisionStandings(props.tournament.id, live)
const teamLink = usePublicTeamLink()
const teamLinkBuilder: TeamLinkBuilder = team => teamLink(team.id)

const selectedStage = ref<MatchStage>('group')
const selectedRound = ref<number | null>()
const schedule = computed(() => groupSchedule(matches.value ?? []))
const selectedPhase = computed(() => schedule.value.phases.find(item => item.stage === selectedStage.value))
const activeStage = computed(() => selectedPhase.value?.stage ?? 'group')
const round = computed(() => {
  const { byRound, rounds } = schedule.value
  if (selectedRound.value !== undefined && byRound.has(selectedRound.value)) return selectedRound.value

  const match = live.value?.liveMatch
  if (match?.stage === 'group' && byRound.has(match.roundNumber)) return match.roundNumber
  return rounds[0]
})
const roundMatches = computed(() => round.value === undefined ? [] : schedule.value.byRound.get(round.value) ?? [])
const final = computed(() => schedule.value.phases.find(item => item.stage === 'final')?.matches[0])
const champion = computed(() => tournamentChampion(final.value, props.tournament.championName))
const date = computed(() => tournamentDate(props.tournament.date))

function groupLabel(groupId: number | null): string | undefined {
  const group = standings.value?.data.groups.find(item => item.id === groupId)
  return group ? formatGroupLabel(group.name) : undefined
}
</script>

<template>
  <div class="space-y-6">
    <div class="space-y-2">
      <SectionHeader eyebrow="El calendario" title="Jornadas" :subtitle="date ? `Fútbol sala · ${date}` : 'Fútbol sala'" />
      <p class="text-xs text-muted sm:text-sm">Los horarios son orientativos y pueden variar.</p>
    </div>
    <p v-if="offline || matchesOffline || standingsOffline" role="status" class="text-sm text-muted">Sin conexión · reintentando</p>
    <LoadingState v-if="!matches" message="Cargando las jornadas…" />

    <template v-else>
      <div class="flex min-w-0 flex-col gap-2 lg:flex-row lg:items-start lg:justify-between">
        <div role="group" aria-label="Fases" class="flex gap-2 overflow-x-auto py-1.5">
          <AppButton
            v-for="item in schedule.phases"
            :key="item.stage"
            class="shrink-0 focus-visible:-outline-offset-2"
            :variant="activeStage === item.stage ? 'primary' : 'secondary'"
            :aria-pressed="activeStage === item.stage"
            @click="selectedStage = item.stage"
          >{{ item.label }}</AppButton>
        </div>
        <div v-if="activeStage === 'group' && schedule.rounds.length" role="group" aria-label="Jornadas" class="flex gap-2 overflow-x-auto py-1.5">
          <AppButton
            v-for="number in schedule.rounds"
            :key="number ?? 'unassigned'"
            class="shrink-0 focus-visible:-outline-offset-2"
            :variant="round === number ? 'primary' : 'secondary'"
            :aria-pressed="round === number"
            @click="selectedRound = number"
          >{{ number === null ? 'Sin jornada' : `Jornada ${number}` }}</AppButton>
        </div>
      </div>

      <template v-if="activeStage === 'group'">
        <div v-if="roundMatches.length" class="grid gap-4 min-[900px]:grid-cols-2">
          <MatchCard v-for="match in roundMatches" :key="match.id" :match="match" :group-name="groupLabel(match.groupId)" :team-link="teamLinkBuilder" />
        </div>
        <EmptyState v-else message="No hay partidos de grupo programados." />
      </template>
      <TournamentFinal v-else-if="activeStage === 'final' && final" :match="final" :tournament="tournament" :champion="champion" :team-link="teamLinkBuilder" />
      <div v-else-if="selectedPhase" class="space-y-4">
        <section v-for="(match, index) in selectedPhase.matches" :key="match.id" class="space-y-2">
          <MatchCard :match="match" large :team-link="teamLinkBuilder" />
          <p v-if="activeStage === 'semifinal' && (match.homeLabel || match.awayLabel)" class="text-sm font-semibold text-muted">
            <span class="uppercase">Semifinal {{ index + 1 }}</span>
            · <span class="uppercase">{{ match.homeLabel }}</span>
            <template v-if="match.homeLabel && match.awayLabel"> vs. </template>
            <span class="uppercase">{{ match.awayLabel }}</span>
          </p>
        </section>
      </div>

      <EmptyState v-if="schedule.phases.length === 1" message="Las eliminatorias se publicarán cuando termine la fase de grupos" />
      <p v-if="!final && champion" class="font-display text-3xl font-bold uppercase">
        <span class="text-success">Campeón</span> · {{ champion }}
      </p>
    </template>
  </div>
</template>
