<script setup lang="ts">
import AppIcon from '../ui/AppIcon.vue'
import type { MatchDto } from '../../../server/services/calendar'
import type { PublicTournamentDto } from '../../../server/services/tournaments'
import type { TeamLinkBuilder } from '../../utils/team-links'
import { estimatedMatchTime, matchSideName } from '../../utils/match-display'
import { tournamentDate } from '../../utils/public-tournament'
import LiveBadge from '../ui/LiveBadge.vue'
import TeamBadge from '../ui/TeamBadge.vue'
import TeamLink from '../ui/TeamLink.vue'

const props = defineProps<{
  match: MatchDto
  tournament: PublicTournamentDto
  champion: string | null
  teamLink?: TeamLinkBuilder
}>()
const scheduled = computed(() => props.match.status === 'scheduled')
const time = computed(() => props.match.status !== 'finished'
  ? estimatedMatchTime(props.match.scheduledAt, 'Europe/Madrid')
  : null)
const date = computed(() => tournamentDate(props.tournament.date))

const sides = computed(() => [
  { side: 'Local', team: props.match.homeTeam, label: props.match.homeLabel },
  { side: 'Visitante', team: props.match.awayTeam, label: props.match.awayLabel },
])
</script>

<template>
  <section class="overflow-hidden rounded-panel border border-border bg-linear-to-b from-card to-surface text-center">
    <div class="space-y-5 px-4 py-8 sm:space-y-8 sm:px-8 sm:py-12">
      <header class="space-y-2">
        <h2 class="font-display text-6xl leading-none font-bold uppercase sm:text-8xl">Final</h2>
        <p v-if="date || time || tournament.location" class="text-sm font-semibold text-accent">
          <span v-if="date">{{ date }}</span>
          <span v-if="time"><template v-if="date"> · </template><time :datetime="match.scheduledAt ?? undefined">{{ time }}</time></span>
          <span v-if="tournament.location"><template v-if="date || time"> · </template>{{ tournament.location }}</span>
        </p>
      </header>

      <div class="mx-auto grid max-w-5xl grid-cols-2 items-start gap-4 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:items-center md:gap-8">
        <div
          v-for="({ side, team, label }, index) in sides"
          :key="side"
          class="flex min-w-0 flex-col items-center gap-3"
          :class="index === 0 ? 'md:order-1' : 'md:order-3'"
        >
          <span class="sr-only">{{ side }}:</span>
          <TeamLink
            :to="team ? teamLink?.(team) : undefined"
            :name="matchSideName(team, label)"
            class="flex min-w-0 flex-col items-center gap-3"
            :name-class="['font-display text-2xl leading-tight font-bold wrap-anywhere uppercase sm:text-4xl', { 'text-muted': !team }]"
          >
            <TeamBadge
              v-if="team"
              :name="team.name"
              :src="team.badgePath"
              :shirt-color="team.shirtColor"
              size="large"
              class="sm:size-24 sm:text-4xl lg:size-32"
              decorative
            />
          </TeamLink>
        </div>
        <div class="col-span-2 space-y-3 md:order-2 md:col-span-1">
          <p class="font-display text-6xl leading-none font-bold whitespace-nowrap tabular-nums sm:text-8xl lg:text-9xl">
            <span v-if="!scheduled" class="sr-only">Resultado: </span>
            <span :aria-hidden="scheduled || undefined">
              {{ scheduled ? '—' : match.homeGoals }} <span class="text-accent">:</span> {{ scheduled ? '—' : match.awayGoals }}
            </span>
          </p>
          <LiveBadge v-if="match.status === 'live'" />
          <p v-else class="text-sm font-semibold text-muted uppercase">{{ scheduled ? 'Próximamente' : 'Finalizado' }}</p>
        </div>
      </div>

      <div v-if="champion" class="mx-auto max-w-xl rounded-panel border border-success/40 bg-success/10 p-4">
        <AppIcon name="trophy" class="mx-auto mb-2 block size-8 text-success" />
        <p class="text-sm font-semibold tracking-widest text-success uppercase">Campeón</p>
        <p class="font-display text-4xl leading-tight font-bold wrap-anywhere uppercase">{{ champion }}</p>
      </div>
    </div>
    <footer class="border-t border-border bg-bg/35 px-4 py-4 font-display text-2xl font-bold wrap-anywhere uppercase sm:text-3xl">
      {{ tournament.name }}
    </footer>
  </section>
</template>
