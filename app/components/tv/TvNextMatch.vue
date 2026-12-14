<script setup lang="ts">
import type { MatchDto } from '../../../server/services/calendar'
import { estimatedMatchTime, matchSideName, matchStageLabels } from '../../utils/match-display'
import TeamBadge from '../ui/TeamBadge.vue'

const props = defineProps<{ match: MatchDto; group?: string }>()
const time = computed(() => estimatedMatchTime(props.match.scheduledAt, 'Europe/Madrid'))
const home = computed(() => matchSideName(props.match.homeTeam, props.match.homeLabel))
const away = computed(() => matchSideName(props.match.awayTeam, props.match.awayLabel))
</script>

<template>
  <section class="next-match mx-auto w-full max-w-5xl shrink-0 rounded-panel border border-border border-t-4 border-t-primary bg-bg/80 px-3 py-5 text-center sm:px-8 sm:py-7 md:my-auto">
    <h2 class="font-display text-4xl leading-none font-bold uppercase sm:text-6xl">Próximo partido</h2>
    <p class="mt-2 text-sm font-semibold wrap-anywhere text-accent uppercase sm:text-xl">
      {{ group ?? matchStageLabels[match.stage] }}
    </p>

    <div class="my-5 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-2 sm:my-7 sm:gap-6">
      <TeamBadge
        v-if="match.homeTeam" :name="home" :src="match.homeTeam.badgePath" :shirt-color="match.homeTeam.shirtColor"
        class="col-start-1 row-start-1 size-[clamp(4.5rem,19vmin,11rem)] justify-self-center text-3xl sm:text-6xl" decorative
      />
      <p class="col-start-1 row-start-2 font-display text-2xl leading-tight font-bold wrap-anywhere uppercase sm:text-4xl lg:text-5xl" :class="{ 'text-muted': !match.homeTeam }">
        {{ home }}
      </p>
      <p class="col-start-2 row-start-1 self-center font-display text-4xl leading-none font-bold text-accent sm:text-7xl">
        <span class="sr-only">contra</span><span aria-hidden="true">VS</span>
      </p>
      <TeamBadge
        v-if="match.awayTeam" :name="away" :src="match.awayTeam.badgePath" :shirt-color="match.awayTeam.shirtColor"
        class="col-start-3 row-start-1 size-[clamp(4.5rem,19vmin,11rem)] justify-self-center text-3xl sm:text-6xl" decorative
      />
      <p class="col-start-3 row-start-2 font-display text-2xl leading-tight font-bold wrap-anywhere uppercase sm:text-4xl lg:text-5xl" :class="{ 'text-muted': !match.awayTeam }">
        {{ away }}
      </p>
    </div>

    <p v-if="time" class="inline-block rounded-panel border border-border bg-surface px-4 py-1">
      <span class="sr-only">Hora de inicio:</span>
      <time :datetime="match.scheduledAt ?? undefined" class="font-display text-4xl leading-none font-bold tabular-nums sm:text-6xl">{{ time }}</time>
    </p>
  </section>
</template>

<style scoped>
@media (prefers-reduced-motion: no-preference) {
  .next-match {
    animation: next-match-enter 360ms ease-out;
  }
}

@keyframes next-match-enter {
  from { transform: translateY(8px); }
  to { transform: translateY(0); }
}
</style>
