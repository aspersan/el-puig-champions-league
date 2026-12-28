<script setup lang="ts">
import type { CSSProperties } from 'vue'
import type { TvChampionResult } from '../../utils/tv-view'
import AppIcon from '../ui/AppIcon.vue'
import TeamBadge from '../ui/TeamBadge.vue'

defineProps<{ champion: TvChampionResult }>()
const titleId = useId()

type ConfettiColor = 'institute-accent' | 'accent' | 'primary' | 'success' | 'fg'

type ConfettiPiece = {
  left: number
  width: number
  height: number
  radius: '2px' | '9999px'
  delay: number
  duration: number
  drift: number
  spin: number
  color: ConfettiColor
  opacity: number
  rest: number
}

const confettiColors: Record<ConfettiColor, string> = {
  'institute-accent': 'var(--color-institute-accent)',
  accent: 'var(--color-accent)',
  primary: 'var(--color-primary)',
  success: 'var(--color-success)',
  fg: 'var(--color-fg)',
}

const confettiPiecesData: readonly ConfettiPiece[] = [
  { left: 4, width: 0.40, height: 0.70, radius: '2px', delay: -3, duration: 18, drift: 1.8, spin: 240, color: 'institute-accent', opacity: 0.40, rest: 10 },
  { left: 8, width: 0.34, height: 0.34, radius: '9999px', delay: -8, duration: 22, drift: -1.2, spin: -300, color: 'accent', opacity: 0.34, rest: 30 },
  { left: 12, width: 0.46, height: 0.76, radius: '2px', delay: -12, duration: 24, drift: 2.4, spin: 360, color: 'primary', opacity: 0.38, rest: 48 },
  { left: 16, width: 0.30, height: 0.30, radius: '9999px', delay: -1, duration: 16, drift: -1.8, spin: -220, color: 'success', opacity: 0.36, rest: 18 },
  { left: 20, width: 0.38, height: 0.62, radius: '2px', delay: -15, duration: 25, drift: 1.4, spin: 420, color: 'fg', opacity: 0.26, rest: 56 },
  { left: 24, width: 0.52, height: 0.52, radius: '9999px', delay: -6, duration: 20, drift: -2.2, spin: -340, color: 'institute-accent', opacity: 0.44, rest: 40 },
  { left: 28, width: 0.36, height: 0.68, radius: '2px', delay: -18, duration: 26, drift: -1.6, spin: 280, color: 'accent', opacity: 0.32, rest: 64 },
  { left: 32, width: 0.32, height: 0.32, radius: '9999px', delay: -10, duration: 21, drift: 2.0, spin: -260, color: 'primary', opacity: 0.34, rest: 14 },
  { left: 36, width: 0.44, height: 0.78, radius: '2px', delay: -4, duration: 17, drift: 1.2, spin: 320, color: 'success', opacity: 0.38, rest: 44 },
  { left: 40, width: 0.30, height: 0.30, radius: '9999px', delay: -13, duration: 23, drift: -1.4, spin: 200, color: 'fg', opacity: 0.24, rest: 24 },
  { left: 44, width: 0.48, height: 0.64, radius: '2px', delay: -20, duration: 26, drift: -2.0, spin: -440, color: 'institute-accent', opacity: 0.42, rest: 54 },
  { left: 48, width: 0.34, height: 0.34, radius: '9999px', delay: -2, duration: 15, drift: 2.6, spin: 300, color: 'accent', opacity: 0.34, rest: 8 },
  { left: 52, width: 0.40, height: 0.72, radius: '2px', delay: -7, duration: 19, drift: -2.6, spin: -380, color: 'primary', opacity: 0.36, rest: 36 },
  { left: 56, width: 0.56, height: 0.56, radius: '9999px', delay: -11, duration: 22, drift: 1.6, spin: 460, color: 'success', opacity: 0.40, rest: 60 },
  { left: 60, width: 0.32, height: 0.58, radius: '2px', delay: -16, duration: 24, drift: 2.2, spin: -240, color: 'fg', opacity: 0.26, rest: 18 },
  { left: 64, width: 0.42, height: 0.42, radius: '9999px', delay: -5, duration: 18, drift: -1.0, spin: 280, color: 'institute-accent', opacity: 0.44, rest: 46 },
  { left: 68, width: 0.38, height: 0.70, radius: '2px', delay: -19, duration: 25, drift: -2.4, spin: -460, color: 'accent', opacity: 0.32, rest: 66 },
  { left: 72, width: 0.30, height: 0.30, radius: '9999px', delay: -9, duration: 21, drift: 1.0, spin: 240, color: 'primary', opacity: 0.34, rest: 28 },
  { left: 76, width: 0.46, height: 0.66, radius: '2px', delay: -14, duration: 23, drift: 3.0, spin: 400, color: 'success', opacity: 0.38, rest: 52 },
  { left: 80, width: 0.36, height: 0.36, radius: '9999px', delay: -3, duration: 16, drift: -1.6, spin: -320, color: 'fg', opacity: 0.24, rest: 6 },
  { left: 84, width: 0.40, height: 0.74, radius: '2px', delay: -17, duration: 25, drift: 1.8, spin: 500, color: 'institute-accent', opacity: 0.42, rest: 42 },
  { left: 88, width: 0.32, height: 0.32, radius: '9999px', delay: -6, duration: 20, drift: -2.0, spin: -280, color: 'accent', opacity: 0.34, rest: 58 },
  { left: 91, width: 0.50, height: 0.68, radius: '2px', delay: -21, duration: 26, drift: -1.2, spin: 340, color: 'primary', opacity: 0.36, rest: 22 },
  { left: 94, width: 0.34, height: 0.34, radius: '9999px', delay: -12, duration: 22, drift: 2.4, spin: -400, color: 'success', opacity: 0.40, rest: 38 },
  { left: 97, width: 0.38, height: 0.62, radius: '2px', delay: -4, duration: 17, drift: -1.8, spin: 260, color: 'fg', opacity: 0.26, rest: 50 },
  { left: 10, width: 0.30, height: 0.30, radius: '9999px', delay: -19, duration: 24, drift: 1.4, spin: -360, color: 'institute-accent', opacity: 0.44, rest: 62 },
  { left: 62, width: 0.44, height: 0.44, radius: '9999px', delay: -22, duration: 26, drift: -2.2, spin: 440, color: 'accent', opacity: 0.32, rest: 26 },
  { left: 50, width: 0.36, height: 0.64, radius: '2px', delay: -8, duration: 20, drift: 1.6, spin: -300, color: 'primary', opacity: 0.34, rest: 56 },
]

const confettiPieces = confettiPiecesData.map((piece, index) => {
  const style: CSSProperties = {
    '--piece-left': `${piece.left}%`,
    '--piece-width': `${piece.width}rem`,
    '--piece-height': `${piece.height}rem`,
    '--piece-radius': piece.radius,
    '--piece-delay': `${piece.delay}s`,
    '--piece-duration': `${piece.duration}s`,
    '--piece-drift': `${piece.drift}rem`,
    '--piece-spin': `${piece.spin}deg`,
    '--piece-color': confettiColors[piece.color],
    '--piece-opacity': String(piece.opacity),
    '--piece-rest': `${piece.rest}vh`,
  }
  return { key: index, style }
})
</script>

<template>
  <section
    :aria-labelledby="titleId"
    class="relative flex min-h-0 w-full min-w-0 flex-1 items-center justify-center overflow-x-clip px-4 py-8 text-center min-[900px]:overflow-hidden min-[900px]:px-6 min-[900px]:py-4"
  >
    <div aria-hidden="true" class="pointer-events-none absolute inset-0 overflow-hidden">
      <div class="champion-rays" />
      <div class="champion-halo" />
      <div class="champion-confetti absolute inset-0">
        <span
          v-for="piece in confettiPieces"
          :key="piece.key"
          class="champion-confetti-piece"
          :style="piece.style"
        />
      </div>
    </div>

    <div class="champion-hero relative z-10 flex w-full min-w-0 max-w-6xl flex-col items-center">
      <AppIcon
        name="trophy"
        class="champion-trophy size-[clamp(3rem,6vmin,4.5rem)] text-success lg:[@media(max-height:52rem)]:size-[clamp(2.25rem,5vmin,3.25rem)]"
      />
      <h2
        :id="titleId"
        class="mt-1 font-display text-[clamp(2rem,4.5vmin,3.5rem)] leading-none font-bold tracking-[0.24em] text-success uppercase lg:[@media(max-height:52rem)]:mt-0.5 lg:[@media(max-height:52rem)]:text-[clamp(1.5rem,3.6vmin,2.25rem)]"
      >
        CAMPEÓN
      </h2>

      <div class="relative mt-4 flex min-w-0 items-center justify-center sm:mt-5 lg:[@media(max-height:52rem)]:mt-3">
        <TeamBadge
          :name="champion.champion.name"
          :src="champion.champion.badgePath"
          :shirt-color="champion.champion.shirtColor"
          size="large"
          decorative
          class="champion-crest relative z-10 size-[clamp(9rem,30vmin,20rem)] text-[clamp(2.75rem,8vmin,5.5rem)] lg:[@media(max-height:52rem)]:size-[clamp(7.5rem,26vmin,14rem)] lg:[@media(max-height:52rem)]:text-[clamp(2.25rem,7vmin,4.5rem)]"
        />
      </div>

      <p
        class="mt-4 max-w-full min-w-0 font-display text-[clamp(2.75rem,9.5vmin,7.5rem)] leading-[0.95] font-bold wrap-anywhere uppercase sm:mt-5 lg:[@media(max-height:52rem)]:mt-3 lg:[@media(max-height:52rem)]:text-[clamp(2.25rem,8vmin,5rem)]"
      >
        {{ champion.champion.name }}
      </p>
    </div>
  </section>
</template>

<style scoped>
.champion-rays {
  position: absolute;
  inset: 0;
  width: clamp(18rem, 64vmin, 44rem);
  height: clamp(18rem, 64vmin, 44rem);
  margin: auto;
  border-radius: 9999px;
  background: repeating-conic-gradient(
    from 0deg,
    transparent 0deg 14deg,
    color-mix(in srgb, var(--color-institute-accent) 36%, transparent) 23deg 30deg,
    transparent 39deg 50deg
  );
  -webkit-mask-image: radial-gradient(circle, black 0%, rgb(0 0 0 / 70%) 38%, transparent 74%);
  mask-image: radial-gradient(circle, black 0%, rgb(0 0 0 / 70%) 38%, transparent 74%);
  opacity: .55;
}

.champion-halo {
  position: absolute;
  inset: 0;
  width: clamp(12rem, 42vmin, 30rem);
  height: clamp(12rem, 42vmin, 30rem);
  margin: auto;
  border-radius: 9999px;
  background: radial-gradient(
    circle,
    color-mix(in srgb, var(--color-institute-accent) 46%, transparent) 0%,
    color-mix(in srgb, var(--color-institute-accent) 20%, transparent) 42%,
    transparent 72%
  );
  filter: blur(28px);
  opacity: .5;
}

.champion-hero {
  transform-origin: center;
}

.champion-trophy {
  transform-origin: center;
  filter: drop-shadow(0 0 .85rem color-mix(in srgb, var(--color-institute-accent) 34%, transparent));
}

.champion-crest {
  filter:
    drop-shadow(0 0 1.4rem color-mix(in srgb, var(--color-accent) 20%, transparent))
    drop-shadow(0 0 2.5rem color-mix(in srgb, var(--color-institute-accent) 18%, transparent));
}

.champion-confetti-piece {
  position: absolute;
  top: 0;
  left: var(--piece-left);
  width: var(--piece-width);
  height: var(--piece-height);
  border-radius: var(--piece-radius);
  background-color: var(--piece-color);
  opacity: var(--piece-opacity);
  transform: translate3d(0, var(--piece-rest), 0) rotate(var(--piece-spin));
}

@media (prefers-reduced-motion: no-preference) {
  .champion-hero {
    animation: champion-hero-enter .8s cubic-bezier(.22, .61, .36, 1) both;
  }

  .champion-rays {
    animation: champion-rays-spin 78s linear infinite;
  }

  .champion-halo {
    animation: champion-halo-pulse 7s ease-in-out infinite alternate;
  }

  .champion-trophy {
    animation: champion-trophy-shimmer 4.8s ease-in-out infinite alternate;
  }

  .champion-confetti-piece {
    animation: champion-confetti-fall var(--piece-duration) linear var(--piece-delay) infinite;
    will-change: transform, opacity;
  }
}

@keyframes champion-hero-enter {
  from { opacity: 0; transform: scale(.94); }
  to { opacity: 1; transform: scale(1); }
}

@keyframes champion-rays-spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

@keyframes champion-halo-pulse {
  from { opacity: .36; transform: scale(.95); }
  to { opacity: .66; transform: scale(1.06); }
}

@keyframes champion-trophy-shimmer {
  from { opacity: .82; transform: scale(.985); }
  to { opacity: 1; transform: scale(1.025); }
}

@keyframes champion-confetti-fall {
  0% { transform: translate3d(0, -8vh, 0) rotate(0deg); opacity: 0; }
  8% { opacity: var(--piece-opacity); }
  85% { opacity: var(--piece-opacity); }
  100% { transform: translate3d(var(--piece-drift), 110vh, 0) rotate(var(--piece-spin)); opacity: 0; }
}
</style>
