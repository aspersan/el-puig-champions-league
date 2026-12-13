<script setup lang="ts">
import type { MatchDto } from '../../../server/services/calendar'
import type { PublicTournamentDto } from '../../../server/services/tournaments'
import { estimatedMatchTime, matchSideName } from '../../utils/match-display'
import { tournamentDate } from '../../utils/public-tournament'
import LiveBadge from '../ui/LiveBadge.vue'
import TeamBadge from '../ui/TeamBadge.vue'

const props = defineProps<{ match: MatchDto; tournament: PublicTournamentDto; champion: string | null }>()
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
          <TeamBadge
            v-if="team"
            :name="team.name"
            :src="team.badgePath"
            :shirt-color="team.shirtColor"
            size="large"
            class="sm:size-24 sm:text-4xl lg:size-32"
            decorative
          />
          <p
            class="font-display text-2xl leading-tight font-bold wrap-anywhere uppercase sm:text-4xl"
            :class="{ 'text-muted': !team }"
          >
            {{ matchSideName(team, label) }}
          </p>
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
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" class="mx-auto mb-2 size-8 text-success">
          <path stroke-linecap="round" stroke-linejoin="round" d="M8 3h8v6a4 4 0 0 1-8 0V3Zm0 2H4v2a4 4 0 0 0 4 4m8-6h4v2a4 4 0 0 1-4 4m-4 2v5m-4 3h8m-7 0 1-3h4l1 3" />
        </svg>
        <p class="text-sm font-semibold tracking-widest text-success uppercase">Campeón</p>
        <p class="font-display text-4xl leading-tight font-bold wrap-anywhere uppercase">{{ champion }}</p>
      </div>
    </div>
    <footer class="border-t border-border bg-bg/35 px-4 py-4 font-display text-2xl font-bold wrap-anywhere uppercase sm:text-3xl">
      {{ tournament.name }}
    </footer>
  </section>
</template>
