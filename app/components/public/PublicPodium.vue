<script setup lang="ts">
import type { Podium, PodiumRank } from '../../utils/podium'
import type { TeamLinkBuilder } from '../../utils/team-links'
import TeamBadge from '../ui/TeamBadge.vue'
import TeamLink from '../ui/TeamLink.vue'

defineProps<{
  podium: Podium
  teamLink?: TeamLinkBuilder
}>()

const rankLabels: Record<PodiumRank, string> = {
  1: '1.º',
  2: '2.º',
  3: '3.º',
  4: '4.º',
}

const badgeSizes = {
  1: 'extra-large',
  2: 'large',
  3: 'medium',
  4: 'medium',
} as const

const itemClasses: Record<PodiumRank, string> = {
  1: 'gap-4 border-accent/60 bg-linear-to-b from-card to-surface p-4 sm:p-6',
  2: 'gap-3 border-border bg-card p-3 sm:p-4',
  3: 'gap-2 border-border bg-surface p-3',
  4: 'gap-2 border-border bg-surface p-3',
}

const rankClasses: Record<PodiumRank, string> = {
  1: 'text-2xl sm:text-3xl',
  2: 'text-xl sm:text-2xl',
  3: 'text-base',
  4: 'text-base',
}

const nameClasses: Record<PodiumRank, string> = {
  1: 'text-2xl leading-tight sm:text-4xl lg:text-5xl',
  2: 'text-xl leading-tight sm:text-3xl',
  3: 'text-base leading-tight sm:text-lg',
  4: 'text-base leading-tight sm:text-lg',
}
</script>

<template>
  <section aria-labelledby="public-podium-title" class="space-y-3">
    <h2 id="public-podium-title" class="font-display text-3xl leading-none font-bold uppercase">Podio</h2>
    <ol class="grid list-none grid-cols-1 gap-3 p-0 min-[900px]:grid-cols-2">
      <li
        v-for="entry in podium.entries"
        :key="entry.rank"
        class="flex min-w-0 items-center rounded-panel border"
        :class="itemClasses[entry.rank]"
      >
        <span
          class="w-10 shrink-0 font-display font-bold text-accent tabular-nums"
          :class="rankClasses[entry.rank]"
        >{{ rankLabels[entry.rank] }}</span>
        <TeamLink
          :to="teamLink?.(entry.team)"
          :name="entry.team.name"
          class="flex min-h-11 min-w-0 flex-1 items-center gap-3"
          :name-class="['min-w-0 font-display font-bold wrap-anywhere uppercase', nameClasses[entry.rank]]"
        >
          <TeamBadge
            :name="entry.team.name"
            :src="entry.team.badgePath"
            :shirt-color="entry.team.shirtColor"
            :size="badgeSizes[entry.rank]"
            decorative
          />
        </TeamLink>
      </li>
    </ol>
    <p v-if="!podium.thirdPlaceDecidedByMatch" class="text-xs text-muted sm:text-sm">
      3.º y 4.º: perdedores de las semifinales, ordenados por su resultado en la semifinal y la fase de grupos.
    </p>
  </section>
</template>
