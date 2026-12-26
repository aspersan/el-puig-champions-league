<script setup lang="ts">
import type { MatchDto } from '../../../server/services/calendar'
import { usePublicTeamLink } from '../../composables/usePublicTeamLink'
import { matchSideName } from '../../utils/match-display'
import LiveBadge from '../ui/LiveBadge.vue'
import TeamBadge from '../ui/TeamBadge.vue'
import TeamLink from '../ui/TeamLink.vue'

const props = defineProps<{ match: MatchDto; group?: string; stale: boolean }>()
const teamLink = usePublicTeamLink()
const phaseNames = { quarterfinal: 'Cuartos de final', semifinal: 'Semifinal', third_place: 'Tercer puesto', final: 'Final' }
const context = computed(() => props.match.stage === 'group'
  ? [props.match.roundNumber ? `Jornada ${props.match.roundNumber}` : null, props.group].filter(Boolean).join(' · ')
  : phaseNames[props.match.stage])
const sides = computed(() => [
  { team: props.match.homeTeam, name: matchSideName(props.match.homeTeam, props.match.homeLabel) },
  { team: props.match.awayTeam, name: matchSideName(props.match.awayTeam, props.match.awayLabel) },
])
</script>

<template>
  <article class="relative mt-5 w-full max-w-xl rounded-panel border border-accent/35 bg-surface/90 p-3 hover:border-accent sm:p-4">
    <NuxtLink
      to="/directo"
      aria-label="Ver marcador en directo"
      class="flex flex-wrap items-center justify-between gap-2 rounded-panel outline-offset-2 after:absolute after:inset-0 after:rounded-panel"
    >
      <span class="font-semibold text-xs tracking-wider text-accent wrap-anywhere uppercase">{{ context || 'Partido en directo' }}</span>
      <LiveBadge :pulse="!stale" />
    </NuxtLink>
    <div class="mt-2 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
      <TeamLink
        v-for="({ team, name }, index) in sides"
        :key="index"
        :to="team ? teamLink(team.id) : undefined"
        :name="name"
        class="relative z-10 row-start-1 flex min-w-0 items-center gap-2"
        :class="index === 0 ? 'col-start-1' : 'col-start-3 flex-row-reverse text-right'"
        :name-class="['min-w-0 font-display text-base leading-tight font-bold wrap-anywhere uppercase sm:text-lg', { 'text-muted': !team }]"
      >
        <TeamBadge v-if="team" :name="name" :src="team.badgePath" :shirt-color="team.shirtColor" size="small" decorative />
      </TeamLink>
      <span class="col-start-2 row-start-1 font-display text-3xl leading-none font-bold whitespace-nowrap tabular-nums sm:text-4xl">
        <span class="sr-only">Resultado: </span>{{ match.homeGoals }} <span class="text-accent">:</span> {{ match.awayGoals }}
      </span>
    </div>
  </article>
</template>
