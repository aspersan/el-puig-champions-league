<script setup lang="ts">
import type { MatchDto } from '../../../server/services/calendar'
import type { PublicTournamentDto } from '../../../server/services/tournaments'
import { inicio } from '../../content/inicio'
import { homeTitleLines, tournamentDate } from '../../utils/public-tournament'
import PublicHomeLive from './PublicHomeLive.vue'
import PublicHomeMedia from './PublicHomeMedia.vue'

const props = defineProps<{
  tournament?: PublicTournamentDto
  liveMatch?: MatchDto | null
  group?: string
  liveStale: boolean
}>()
const imageSettled = ref(false)
const imageFailed = ref(false)
const title = computed(() => homeTitleLines(props.tournament?.name || inicio.fallbackTitle))
const edition = computed(() => (props.tournament?.editionLabel?.trim() || inicio.edition).replace(/\.$/, ''))
const date = computed(() => tournamentDate(props.tournament?.date ?? null))
const location = computed(() => props.tournament?.location?.trim())
const showPlace = computed(() => location.value?.toLocaleLowerCase('es-ES') !== inicio.place.toLocaleLowerCase('es-ES'))
</script>

<template>
  <section class="home-hero relative isolate">
    <img
      v-if="!imageFailed"
      :src="inicio.stadium"
      alt=""
      width="3000"
      height="1802"
      fetchpriority="high"
      class="absolute inset-0 -z-20 size-full object-cover object-[62%_50%] md:object-center"
      @load="imageSettled = true"
      @error="imageSettled = true; imageFailed = true"
    >
    <div aria-hidden="true" class="home-hero-shade absolute inset-0 -z-10" />
    <div class="mx-auto flex min-h-[33.125rem] w-full max-w-shell flex-col justify-center gap-8 px-gutter py-8 md:min-h-[39.375rem] md:flex-row md:items-center md:justify-between lg:gap-16 lg:px-gutter-wide md:py-12">
      <div class="w-full min-w-0 max-w-4xl space-y-5 md:space-y-6">
        <p class="inline-flex max-w-full items-center gap-2 rounded-full border border-accent/45 bg-surface/85 px-3 py-1.5 text-xs font-semibold tracking-wider text-accent wrap-anywhere">
          {{ inicio.pill }}
        </p>
        <div class="border-l-[0.3rem] border-hero-accent pl-3 sm:pl-5">
          <h1 class="font-display text-[clamp(2.65rem,7vw,7.25rem)] leading-[.88] font-bold tracking-tight text-fg wrap-anywhere uppercase">
            <template v-for="(line, index) in title" :key="index">
              <br v-if="index">{{ line }}
            </template>
          </h1>
          <p class="mt-4 text-base leading-relaxed font-semibold text-fg wrap-anywhere sm:text-lg">{{ edition }}. {{ inicio.tagline }}</p>
          <p class="text-sm leading-relaxed text-muted sm:text-base">{{ inicio.description }}</p>
          <p v-if="date || location" class="mt-2 flex flex-wrap gap-x-2 text-sm font-semibold text-fg wrap-anywhere">
            <time v-if="date" :datetime="tournament?.date ?? undefined">{{ date }}</time>
            <span v-if="date && location" aria-hidden="true">·</span>
            <span v-if="location" class="min-w-0">{{ location }}</span>
          </p>
        </div>
        <div class="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          <NuxtLink to="/jornadas" class="inline-flex min-h-12 items-center justify-center gap-2 rounded-panel border border-transparent bg-primary px-5 text-sm font-semibold text-on-primary hover:bg-primary/85">
            Ver jornadas <span aria-hidden="true">→</span>
          </NuxtLink>
          <NuxtLink
            to="/directo"
            class="inline-flex min-h-12 items-center justify-center gap-2 rounded-panel border bg-surface px-5 text-sm font-semibold hover:border-success"
            :class="liveMatch && !liveStale ? 'border-success text-success' : 'border-border text-fg'"
          >
            <span class="size-2 rounded-full bg-success" :class="{ 'live-pulse': liveMatch && !liveStale }" aria-hidden="true" />
            En directo
          </NuxtLink>
        </div>
        <PublicHomeLive v-if="liveMatch" :match="liveMatch" :group="group" :stale="liveStale" />
        <div class="space-y-1">
          <p class="text-xs font-semibold tracking-[.15em] text-accent">{{ inicio.institution }}</p>
          <p v-if="showPlace" class="text-sm text-muted">{{ inicio.place }}</p>
        </div>
      </div>
      <PublicHomeMedia :enabled="imageSettled" class="shrink-0" />
    </div>
  </section>
</template>

<style scoped>
.home-hero {
  background: radial-gradient(ellipse at 83% 18%, var(--color-card), var(--color-bg) 82%);
}
.home-hero-shade {
  background:
    linear-gradient(90deg, var(--color-bg), color-mix(in srgb, var(--color-bg) 85%, transparent) 55%, color-mix(in srgb, var(--color-bg) 45%, transparent)),
    linear-gradient(0deg, var(--color-bg), transparent 60%);
}
@media (width < 768px) {
  .home-hero-shade {
    background: linear-gradient(115deg, color-mix(in srgb, var(--color-bg) 97%, transparent), color-mix(in srgb, var(--color-bg) 76%, transparent)),
      linear-gradient(0deg, var(--color-bg), transparent 75%);
  }
}
</style>
