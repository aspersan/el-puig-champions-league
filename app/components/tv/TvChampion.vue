<script setup lang="ts">
import type { TvChampionResult } from '../../utils/tv-view'
import AppIcon from '../ui/AppIcon.vue'
import TeamBadge from '../ui/TeamBadge.vue'

defineProps<{ champion: TvChampionResult }>()
const titleId = useId()
</script>

<template>
  <section
    :aria-labelledby="titleId"
    class="relative flex min-h-0 w-full flex-1 flex-col items-center justify-center gap-6 px-2 py-6 text-center min-[900px]:overflow-hidden min-[900px]:px-6 min-[900px]:py-4 lg:gap-8 lg:[@media(max-height:52rem)]:gap-3"
  >
    <div aria-hidden="true" class="pointer-events-none absolute inset-0 overflow-hidden">
      <div
        class="champion-aura absolute top-[40%] left-1/2 h-[clamp(18rem,70vmin,50rem)] w-[clamp(18rem,70vmin,50rem)] -translate-x-1/2 -translate-y-1/2 rounded-full"
      />
      <div class="champion-particles absolute inset-0">
        <span v-for="particle in 6" :key="particle" class="champion-particle" />
      </div>
    </div>

    <div class="relative z-10 flex min-w-0 max-w-6xl flex-col items-center">
      <AppIcon
        name="trophy"
        class="size-[clamp(2.25rem,5vmin,3.75rem)] text-success lg:[@media(max-height:52rem)]:size-9"
      />
      <h2
        :id="titleId"
        class="mt-1 font-display text-[clamp(1.75rem,4vmin,3rem)] leading-none font-bold tracking-[0.24em] text-success uppercase lg:[@media(max-height:52rem)]:text-3xl"
      >
        CAMPEÓN
      </h2>

      <div class="relative mt-3 flex min-w-0 items-center justify-center sm:mt-4 lg:[@media(max-height:52rem)]:mt-2">
        <span
          aria-hidden="true"
          class="champion-glow pointer-events-none absolute top-1/2 left-1/2 size-[clamp(8rem,29vmin,19rem)] -translate-x-1/2 -translate-y-1/2 rounded-full lg:[@media(max-height:52rem)]:size-[clamp(6rem,22vmin,10rem)]"
        />
        <TeamBadge
          :name="champion.champion.name"
          :src="champion.champion.badgePath"
          :shirt-color="champion.champion.shirtColor"
          size="large"
          decorative
          class="champion-crest relative z-10 size-[clamp(7.5rem,24vmin,16rem)] text-[clamp(2.25rem,7vmin,5rem)] lg:[@media(max-height:52rem)]:size-[clamp(5.5rem,19vmin,8rem)]"
        />
      </div>

      <p
        class="mt-3 max-w-full min-w-0 font-display text-[clamp(2.25rem,8vmin,6.5rem)] leading-[0.95] font-bold wrap-anywhere uppercase sm:mt-4 lg:[@media(max-height:52rem)]:mt-2 lg:[@media(max-height:52rem)]:text-[clamp(2rem,6.5vmin,4.5rem)]"
      >
        {{ champion.champion.name }}
      </p>
    </div>

    <div
      class="relative z-10 flex min-w-0 max-w-full items-center justify-center gap-3 rounded-panel border border-border bg-surface/75 px-4 py-3 shadow-action sm:gap-4 sm:px-6 sm:py-4 lg:px-8 lg:[@media(max-height:52rem)]:gap-3 lg:[@media(max-height:52rem)]:px-5 lg:[@media(max-height:52rem)]:py-2"
    >
      <TeamBadge
        :name="champion.runnerUp.name"
        :src="champion.runnerUp.badgePath"
        :shirt-color="champion.runnerUp.shirtColor"
        size="large"
        decorative
        class="size-[clamp(2.25rem,5.5vmin,4rem)] text-[clamp(0.85rem,2vmin,1.5rem)] lg:[@media(max-height:52rem)]:size-12 lg:[@media(max-height:52rem)]:text-lg"
      />
      <div class="min-w-0 text-left">
        <p class="text-[clamp(0.65rem,1.5vmin,0.95rem)] leading-tight font-semibold tracking-[0.22em] text-muted uppercase lg:[@media(max-height:52rem)]:text-xs">
          SUBCAMPEÓN
        </p>
        <p class="font-display text-[clamp(1.25rem,3.2vmin,2.5rem)] leading-tight font-bold wrap-anywhere uppercase lg:[@media(max-height:52rem)]:text-2xl">
          {{ champion.runnerUp.name }}
        </p>
      </div>
    </div>
  </section>
</template>

<style scoped>
.champion-aura {
  background: radial-gradient(
    circle,
    color-mix(in srgb, var(--color-primary) 30%, transparent) 0%,
    color-mix(in srgb, var(--color-accent) 12%, transparent) 38%,
    transparent 70%
  );
  filter: blur(8px);
  opacity: .65;
}

.champion-glow {
  background: radial-gradient(
    circle,
    color-mix(in srgb, var(--color-accent) 55%, transparent) 0%,
    color-mix(in srgb, var(--color-primary) 30%, transparent) 42%,
    transparent 72%
  );
  filter: blur(24px);
  opacity: .7;
}

.champion-crest {
  filter: drop-shadow(0 0 1.25rem color-mix(in srgb, var(--color-accent) 26%, transparent));
}

.champion-particle {
  position: absolute;
  width: clamp(.25rem, .55vmin, .45rem);
  height: clamp(.25rem, .55vmin, .45rem);
  border-radius: 9999px;
  background-color: var(--color-accent);
  opacity: .22;
}

.champion-particle:nth-child(1) { top: 16%; left: 8%; }
.champion-particle:nth-child(2) { top: 64%; left: 16%; background-color: var(--color-success); }
.champion-particle:nth-child(3) { top: 26%; left: 86%; background-color: var(--color-primary); }
.champion-particle:nth-child(4) { top: 74%; left: 80%; background-color: var(--color-success); }
.champion-particle:nth-child(5) { top: 10%; left: 68%; }
.champion-particle:nth-child(6) { top: 84%; left: 34%; background-color: var(--color-primary); }

@media (prefers-reduced-motion: no-preference) {
  .champion-aura {
    animation: champion-breathe 9s ease-in-out infinite alternate;
  }

  .champion-glow {
    animation: champion-glow-pulse 5.5s ease-in-out infinite alternate;
  }

  .champion-particle {
    animation: champion-fall 18s linear infinite;
  }

  .champion-particle:nth-child(1) { animation-duration: 19s; animation-delay: -3s; }
  .champion-particle:nth-child(2) { animation-duration: 23s; animation-delay: -11s; }
  .champion-particle:nth-child(3) { animation-duration: 16s; animation-delay: -6s; }
  .champion-particle:nth-child(4) { animation-duration: 21s; animation-delay: -15s; }
  .champion-particle:nth-child(5) { animation-duration: 25s; animation-delay: -8s; }
  .champion-particle:nth-child(6) { animation-duration: 17s; animation-delay: -1s; }
}

@keyframes champion-breathe {
  from { opacity: .45; scale: .96; }
  to { opacity: .8; scale: 1.05; }
}

@keyframes champion-glow-pulse {
  from { opacity: .5; scale: .94; }
  to { opacity: .9; scale: 1.07; }
}

@keyframes champion-fall {
  0% { transform: translateY(-12vh); opacity: 0; }
  12% { opacity: .55; }
  80% { opacity: .35; }
  100% { transform: translateY(105vh); opacity: 0; }
}
</style>
