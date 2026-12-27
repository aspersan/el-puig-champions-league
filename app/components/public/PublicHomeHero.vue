<script setup lang="ts">
import type { MatchDto } from '../../../server/services/calendar'
import type { PublicTournamentDto } from '../../../server/services/tournaments'
import { inicio } from '../../content/inicio'
import { homeTitleLines, tournamentDate } from '../../utils/public-tournament'
import {
  publicTournamentLink,
  type PublicTournamentOption,
  type PublicTournamentQuery,
} from '../../utils/public-tournament-selection'
import AppIcon from '../ui/AppIcon.vue'
import PublicHomeLive from './PublicHomeLive.vue'
import PublicHomeMedia from './PublicHomeMedia.vue'
import PublicTournamentSelector from './PublicTournamentSelector.vue'

const props = withDefaults(defineProps<{
  tournament?: PublicTournamentDto
  liveMatch?: MatchDto | null
  group?: string
  liveStale: boolean
  tournaments?: readonly PublicTournamentOption[]
  selectedTournamentId?: number | null
  selectionQuery?: PublicTournamentQuery
}>(), {
  tournaments: () => [],
  selectionQuery: () => ({}),
})
const emit = defineEmits<{ selectTournament: [id: number] }>()
const showSelector = computed(() =>
  props.tournaments.length > 1 && props.selectedTournamentId !== undefined && props.selectedTournamentId !== null,
)
const imageSettled = ref(false)
const imageFailed = ref(false)
const title = computed(() => homeTitleLines(props.tournament?.name || inicio.fallbackTitle))
const edition = computed(() => props.tournament?.editionLabel?.trim().replace(/\.$/, ''))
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
      class="home-hero-image absolute inset-0 -z-10 size-full object-cover"
      @load="imageSettled = true"
      @error="imageSettled = true; imageFailed = true"
    >
    <div class="home-hero-content mx-auto flex w-full max-w-shell flex-col justify-center gap-8 px-gutter py-8 md:flex-row md:items-center md:justify-between md:py-12 lg:gap-16 lg:px-gutter-wide">
      <div class="home-hero-copy relative isolate w-full min-w-0 max-w-4xl space-y-5 md:space-y-6">
        <p class="inline-flex max-w-full items-center gap-2 rounded-full border border-accent/45 bg-surface/85 px-3 py-1.5 text-xs font-semibold tracking-wider text-accent wrap-anywhere">
          {{ inicio.pill }}
        </p>
        <div class="border-l-[0.3rem] border-institute-accent pl-3 sm:pl-5">
          <h1 class="font-display text-[clamp(2.65rem,7vw,7.25rem)] leading-[.88] font-bold tracking-tight text-fg wrap-anywhere uppercase">
            <template v-for="(line, index) in title" :key="index">
              <br v-if="index">{{ line }}
            </template>
          </h1>
          <p class="mt-4 text-base leading-relaxed font-semibold text-fg wrap-anywhere sm:text-lg">{{ edition ? `${edition}. ${inicio.tagline}` : inicio.tagline }}</p>
          <p class="text-sm leading-relaxed text-muted sm:text-base">{{ inicio.description }}</p>
          <p v-if="date || location" class="mt-2 flex flex-wrap gap-x-2 text-sm font-semibold text-fg wrap-anywhere">
            <time v-if="date" :datetime="tournament?.date ?? undefined">{{ date }}</time>
            <span v-if="date && location" aria-hidden="true">·</span>
            <span v-if="location" class="min-w-0">{{ location }}</span>
          </p>
        </div>
        <div class="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
          <PublicTournamentSelector
            v-if="showSelector"
            :tournaments="props.tournaments"
            :model-value="props.selectedTournamentId ?? 0"
            class="w-full min-w-0 sm:w-auto sm:max-w-xs"
            @update:model-value="emit('selectTournament', $event)"
          />
          <NuxtLink :to="publicTournamentLink('/jornadas', props.selectionQuery)" class="action-surface inline-flex min-h-12 items-center justify-center gap-2 rounded-panel border border-transparent bg-primary px-5 text-sm font-semibold text-on-primary hover:bg-primary/85">
            Ver jornadas <AppIcon name="arrow-right" :size="18" />
          </NuxtLink>
          <NuxtLink
            to="/directo"
            class="action-surface inline-flex min-h-12 items-center justify-center gap-2 rounded-panel border bg-surface px-5 text-sm font-semibold hover:border-success"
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
  overflow: clip;
  background: radial-gradient(ellipse at 83% 18%, var(--color-card), transparent 78%), var(--color-bg);
  background-size: 100% 80%, auto;
  background-repeat: no-repeat;
}
.home-hero-image {
  object-position: 64% 55%;
  mask-image: linear-gradient(to bottom, black 62%, rgb(0 0 0 / 70%) 79%, transparent 100%);
}
.home-hero::before {
  content: '';
  position: absolute;
  z-index: -1;
  inset: 0;
  pointer-events: none;
  background: linear-gradient(110deg, color-mix(in srgb, var(--color-bg) 80%, transparent),
    color-mix(in srgb, var(--color-bg) 73%, transparent));
}
.home-hero-content {
  min-height: 33.125rem;
}
.home-hero-copy {
  text-shadow: 0 1px 5px var(--color-bg), 0 2px 14px var(--color-bg);
}
@media (width >= 768px) {
  .home-hero-content {
    min-height: clamp(39.375rem, 42vw, 61rem);
  }
  .home-hero-image {
    object-position: center 61%;
  }
}
@media (width >= 1024px) {
  .home-hero::before {
    background: linear-gradient(90deg, color-mix(in srgb, var(--color-bg) 82%, transparent),
      color-mix(in srgb, var(--color-bg) 75%, transparent) 55%,
      color-mix(in srgb, var(--color-bg) 72%, transparent) 70%,
      color-mix(in srgb, var(--color-bg) 16%, transparent));
  }
}
</style>
