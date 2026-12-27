<script setup lang="ts">
import type { MatchDto } from '../../../server/services/calendar'
import type { TeamLinkBuilder } from '../../utils/team-links'
import { estimatedMatchTime, matchSideName } from '../../utils/match-display'
import LiveBadge from './LiveBadge.vue'
import TeamBadge from './TeamBadge.vue'
import TeamLink from './TeamLink.vue'

const props = withDefaults(defineProps<{
  match: MatchDto
  groupName?: string
  timeZone?: string
  large?: boolean
  teamLink?: TeamLinkBuilder
}>(), { timeZone: 'Europe/Madrid' })

const homeName = computed(() => matchSideName(props.match.homeTeam, props.match.homeLabel))
const awayName = computed(() => matchSideName(props.match.awayTeam, props.match.awayLabel))
const homeLink = computed(() => props.match.homeTeam ? props.teamLink?.(props.match.homeTeam) : undefined)
const awayLink = computed(() => props.match.awayTeam ? props.teamLink?.(props.match.awayTeam) : undefined)
const scheduled = computed(() => props.match.status === 'scheduled')
const time = computed(() => scheduled.value
  ? estimatedMatchTime(props.match.scheduledAt, props.timeZone)
  : null)
</script>

<template>
  <article class="rounded-panel border-l-[0.25rem] border-primary bg-card p-3 sm:p-4" :class="{ 'lg:p-5': large }">
    <div class="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 sm:gap-4">
      <TeamLink
        :to="homeLink"
        :name="homeName"
        class="flex min-w-0 flex-col items-center gap-2 max-sm:self-start sm:flex-row"
        :name-class="['min-w-0 text-center font-display text-xl leading-tight font-bold wrap-anywhere uppercase sm:text-left', { 'text-muted': !match.homeTeam, 'lg:text-2xl': large }]"
      >
        <TeamBadge v-if="match.homeTeam" :name="homeName" :src="match.homeTeam.badgePath" :shirt-color="match.homeTeam.shirtColor" :class="{ 'lg:size-14 lg:text-2xl': large }" decorative />
      </TeamLink>
      <p class="font-display text-3xl leading-none font-bold whitespace-nowrap tabular-nums sm:text-4xl" :class="{ 'lg:text-5xl': large }">
        <span v-if="!scheduled" class="sr-only">Resultado: </span>
        <span :aria-hidden="scheduled || undefined">
          {{ scheduled ? '—' : match.homeGoals }} <span class="text-accent">:</span> {{ scheduled ? '—' : match.awayGoals }}
        </span>
      </p>
      <TeamLink
        :to="awayLink"
        :name="awayName"
        class="flex min-w-0 flex-col items-center gap-2 max-sm:self-start sm:flex-row-reverse"
        :name-class="['min-w-0 text-center font-display text-xl leading-tight font-bold wrap-anywhere uppercase sm:text-right', { 'text-muted': !match.awayTeam, 'lg:text-2xl': large }]"
      >
        <TeamBadge v-if="match.awayTeam" :name="awayName" :src="match.awayTeam.badgePath" :shirt-color="match.awayTeam.shirtColor" :class="{ 'lg:size-14 lg:text-2xl': large }" decorative />
      </TeamLink>
    </div>
    <div class="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted" :class="{ 'lg:pt-4 lg:text-base': large }">
      <div class="flex flex-wrap items-center gap-1">
        <span v-if="groupName" class="font-semibold uppercase">{{ groupName }}</span>
        <span v-if="groupName && time" aria-hidden="true">·</span>
        <span v-if="time"><time :datetime="match.scheduledAt ?? undefined">{{ time }}</time></span>
      </div>
      <LiveBadge v-if="match.status === 'live'" />
      <span v-else class="font-semibold uppercase">{{ scheduled ? 'Próximamente' : 'Finalizado' }}</span>
    </div>
  </article>
</template>
