<script setup lang="ts">
import type { MatchDto } from '../../../server/services/calendar'
import { matchSideName } from '../../utils/match-display'
import LiveBadge from '../ui/LiveBadge.vue'
import TeamBadge from '../ui/TeamBadge.vue'

const props = defineProps<{ match: MatchDto; group?: string; full: boolean }>()

const teams = computed(() => [
  { side: 'Local', team: props.match.homeTeam, name: matchSideName(props.match.homeTeam, props.match.homeLabel) },
  { side: 'Visitante', team: props.match.awayTeam, name: matchSideName(props.match.awayTeam, props.match.awayLabel) },
])
</script>

<template>
  <section aria-label="Marcador en directo" class="mx-auto w-full space-y-5" :class="{ 'max-w-4xl': full }">
    <header class="flex flex-wrap items-start justify-between gap-3">
      <div class="space-y-1">
        <p v-if="match.roundNumber !== null" class="text-sm font-semibold tracking-widest text-accent uppercase">
          Jornada {{ match.roundNumber }}
        </p>
        <p v-if="group" class="text-sm font-semibold text-muted uppercase">{{ group }}</p>
      </div>
      <LiveBadge />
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
          :class="{ 'xl:size-32': full }"
          decorative
        />
        <span class="font-display text-2xl leading-tight font-bold wrap-anywhere uppercase sm:text-[2rem]" :class="{ 'text-muted': !team }">
          {{ name }}
        </span>
      </div>
    </div>

    <div class="text-center">
      <p
        class="font-display leading-none font-bold tabular-nums"
        :class="full ? 'text-[clamp(4rem,15vw,12rem)]' : 'text-[clamp(4rem,11vw,9.375rem)]'"
      >
        <span class="sr-only">Resultado: </span>{{ match.homeGoals }} <span class="text-accent">:</span> {{ match.awayGoals }}
      </p>
      <p class="mt-1 text-sm font-semibold tracking-widest text-muted uppercase">Goles</p>
    </div>

    <div class="grid grid-cols-3 items-center gap-2 rounded-panel border border-border bg-card p-3 text-center">
      <p class="font-display text-4xl leading-none font-bold tabular-nums">
        <span class="sr-only">Faltas del local: </span>{{ match.homeFouls }}
      </p>
      <span aria-hidden="true" class="text-xs font-semibold tracking-widest text-muted uppercase sm:text-sm">Faltas</span>
      <p class="font-display text-4xl leading-none font-bold tabular-nums">
        <span class="sr-only">Faltas del visitante: </span>{{ match.awayFouls }}
      </p>
    </div>
  </section>
</template>
