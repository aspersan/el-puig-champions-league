<script setup lang="ts">
import type { MatchDto } from '../../../server/services/calendar'
import { matchSideName } from '../../utils/match-display'
import LiveBadge from '../ui/LiveBadge.vue'
import TeamBadge from '../ui/TeamBadge.vue'

const props = defineProps<{ match: MatchDto; group?: string; full: boolean }>()

const homeName = computed(() => matchSideName(props.match.homeTeam, props.match.homeLabel))
const awayName = computed(() => matchSideName(props.match.awayTeam, props.match.awayLabel))
</script>

<template>
  <section
    aria-label="Marcador en directo"
    class="mx-auto w-full space-y-4 md:space-y-5"
    :class="{ 'max-w-5xl shrink-0 lg:space-y-6 lg:[@media(max-height:52rem)]:space-y-3': full }"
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

    <div class="grid grid-cols-[minmax(0,1fr)_4rem_minmax(0,1fr)] items-center gap-x-2 gap-y-3 text-center">
      <div class="col-start-1 row-start-1 flex min-w-0 flex-col items-center gap-3">
        <span class="sr-only">Local:</span>
        <TeamBadge
          v-if="match.homeTeam"
          :name="homeName"
          :src="match.homeTeam.badgePath"
          :shirt-color="match.homeTeam.shirtColor"
          size="large"
          class="sm:size-24 sm:text-4xl lg:size-26"
          :class="{ 'xl:size-36 lg:[@media(max-height:52rem)]:size-24': full }"
          decorative
        />
        <span
          class="font-display text-2xl leading-tight font-bold wrap-anywhere uppercase sm:text-[2rem]"
          :class="{ 'text-muted': !match.homeTeam, 'lg:text-[2.75rem] lg:[@media(max-height:52rem)]:text-[2.25rem]': full }"
        >
          {{ homeName }}
        </span>
      </div>

      <div class="col-start-3 row-start-1 flex min-w-0 flex-col items-center gap-3">
        <span class="sr-only">Visitante:</span>
        <TeamBadge
          v-if="match.awayTeam"
          :name="awayName"
          :src="match.awayTeam.badgePath"
          :shirt-color="match.awayTeam.shirtColor"
          size="large"
          class="sm:size-24 sm:text-4xl lg:size-26"
          :class="{ 'xl:size-36 lg:[@media(max-height:52rem)]:size-24': full }"
          decorative
        />
        <span
          class="font-display text-2xl leading-tight font-bold wrap-anywhere uppercase sm:text-[2rem]"
          :class="{ 'text-muted': !match.awayTeam, 'lg:text-[2.75rem] lg:[@media(max-height:52rem)]:text-[2.25rem]': full }"
        >
          {{ awayName }}
        </span>
      </div>

      <p
        class="col-start-1 row-start-2 font-display text-[4rem] leading-none font-bold tabular-nums sm:text-[6rem]"
        :class="{
          'lg:text-[13rem] lg:[@media(max-height:52rem)]:text-[10rem]': full,
          'lg:text-[9.375rem]': !full,
        }"
      >
        <span class="sr-only">Resultado: goles del local: </span>{{ match.homeGoals }}
      </p>
      <p
        aria-hidden="true"
        class="col-start-2 row-start-2 font-display text-[4rem] leading-none font-bold text-accent sm:text-[6rem]"
        :class="{
          'lg:text-[13rem] lg:[@media(max-height:52rem)]:text-[10rem]': full,
          'lg:text-[9.375rem]': !full,
        }"
      >:</p>
      <p
        class="col-start-3 row-start-2 font-display text-[4rem] leading-none font-bold tabular-nums sm:text-[6rem]"
        :class="{
          'lg:text-[13rem] lg:[@media(max-height:52rem)]:text-[10rem]': full,
          'lg:text-[9.375rem]': !full,
        }"
      >
        <span class="sr-only">Goles del visitante: </span>{{ match.awayGoals }}
      </p>
    </div>

    <p class="text-center text-sm font-semibold tracking-widest text-muted uppercase lg:text-base">Goles</p>

    <div class="grid grid-cols-[minmax(0,1fr)_4rem_minmax(0,1fr)] items-center gap-2 rounded-panel border border-border bg-card p-3 text-center lg:p-4">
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
