<script setup lang="ts">
import type { MatchDto } from '../../../server/services/calendar'
import { matchSideName } from '../../utils/match-display'
import LiveBadge from '../ui/LiveBadge.vue'
import TeamBadge from '../ui/TeamBadge.vue'

const props = defineProps<{ match: MatchDto; group?: string; stale: boolean }>()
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
  <NuxtLink
    to="/directo"
    class="mt-5 block w-full max-w-xl rounded-panel border border-accent/35 bg-surface/90 p-3 hover:border-accent sm:p-4"
  >
    <span class="flex flex-wrap items-center justify-between gap-2">
      <span class="font-semibold text-xs tracking-wider text-accent wrap-anywhere uppercase">{{ context || 'Partido en directo' }}</span>
      <LiveBadge :pulse="!stale" />
    </span>
    <span class="mt-2 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
      <span
        v-for="({ team, name }, index) in sides"
        :key="index"
        class="row-start-1 flex min-w-0 items-center gap-2"
        :class="index === 0 ? 'col-start-1' : 'col-start-3 flex-row-reverse text-right'"
      >
        <TeamBadge v-if="team" :name="name" :src="team.badgePath" :shirt-color="team.shirtColor" size="small" decorative />
        <span class="min-w-0 font-display text-base leading-tight font-bold wrap-anywhere uppercase sm:text-lg">{{ name }}</span>
      </span>
      <span class="col-start-2 row-start-1 font-display text-3xl leading-none font-bold whitespace-nowrap tabular-nums sm:text-4xl">
        <span class="sr-only">Resultado: </span>{{ match.homeGoals }} <span class="text-accent">:</span> {{ match.awayGoals }}
      </span>
    </span>
    <span class="sr-only">Ver marcador en directo</span>
  </NuxtLink>
</template>
