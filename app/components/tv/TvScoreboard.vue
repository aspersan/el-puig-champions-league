<script setup lang="ts">
import type { MatchDto } from '../../../server/services/calendar'
import { matchSideName } from '../../utils/match-display'
import LiveBadge from '../ui/LiveBadge.vue'
import TeamBadge from '../ui/TeamBadge.vue'

const props = defineProps<{ match: MatchDto; group?: string; full: boolean; compact?: boolean }>()

const teams = computed(() => [
  { side: 'Local', team: props.match.homeTeam, name: matchSideName(props.match.homeTeam, props.match.homeLabel) },
  { side: 'Visitante', team: props.match.awayTeam, name: matchSideName(props.match.awayTeam, props.match.awayLabel) },
])
</script>

<template>
  <section
    aria-label="Marcador en directo"
    class="mx-auto w-full space-y-4 md:space-y-5"
    :class="{ 'max-w-5xl': full, 'lg:space-y-6': full && !compact, 'lg:space-y-4': compact }"
  >
    <header class="flex flex-wrap items-start justify-between gap-3">
      <div class="space-y-1">
        <p v-if="match.roundNumber !== null" class="text-sm font-semibold tracking-widest text-accent uppercase lg:text-lg">
          Jornada {{ match.roundNumber }}
        </p>
        <p v-if="group" class="text-sm font-semibold text-muted uppercase lg:text-base">{{ group }}</p>
      </div>
      <LiveBadge class="lg:text-sm" />
    </header>

    <div class="grid grid-cols-2 gap-3 text-center sm:gap-6">
      <div v-for="{ side, team, name } in teams" :key="side" class="flex min-w-0 flex-col items-center gap-3">
        <span class="sr-only">{{ side }}:</span>
        <TeamBadge
          v-if="team"
          :name="name"
          :src="team.badgePath"
          size="large"
          class="sm:size-24 sm:text-4xl lg:size-26"
          :class="{ 'xl:size-36': full && !compact, 'xl:size-28': compact }"
          decorative
        />
        <span
          class="font-display text-2xl leading-tight font-bold wrap-anywhere uppercase sm:text-[2rem]"
          :class="{ 'text-muted': !team, 'lg:text-[2.75rem]': full }"
        >
          {{ name }}
        </span>
      </div>
    </div>

    <div class="text-center">
      <p
        class="font-display text-[4rem] leading-none font-bold tabular-nums sm:text-[6rem]"
        :class="{
          'lg:text-[13rem]': full && !compact,
          'lg:text-[11rem]': compact,
          'lg:text-[9.375rem]': !full,
        }"
      >
        <span class="sr-only">Resultado: </span>{{ match.homeGoals }} <span class="text-accent">:</span> {{ match.awayGoals }}
      </p>
      <p class="mt-1 text-sm font-semibold tracking-widest text-muted uppercase lg:text-base">Goles</p>
    </div>

    <div class="grid grid-cols-3 items-center gap-2 rounded-panel border border-border bg-card p-3 text-center lg:p-4">
      <p class="font-display text-4xl leading-none font-bold tabular-nums lg:text-5xl">
        <span class="sr-only">Faltas del local: </span>{{ match.homeFouls }}
      </p>
      <span aria-hidden="true" class="text-xs font-semibold tracking-widest text-muted uppercase sm:text-sm lg:text-base">Faltas</span>
      <p class="font-display text-4xl leading-none font-bold tabular-nums lg:text-5xl">
        <span class="sr-only">Faltas del visitante: </span>{{ match.awayFouls }}
      </p>
    </div>
  </section>
</template>
