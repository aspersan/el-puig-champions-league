<script lang="ts">
import { reactive } from 'vue'

const failedSources = reactive(new Set<string>())
</script>

<script setup lang="ts">
import { initialsForTeam, teamCrestColors, teamCrestSource } from '../../utils/team-badge'

const props = withDefaults(defineProps<{
  name: string
  src?: string | null
  shirtColor?: string | null
  size?: 'small' | 'medium' | 'medium-large' | 'large' | 'extra-large'
  decorative?: boolean
  lazy?: boolean
}>(), { size: 'medium' })

const source = computed(() => teamCrestSource(props.name, props.src))
const colors = computed(() => teamCrestColors(props.shirtColor))

function markMissing(event: Event) {
  if (!(event.target instanceof HTMLImageElement)) return
  const url = event.target.getAttribute('src')
  if (url) failedSources.add(url)
}

const sizeClasses = {
  small: 'size-7 text-xs',
  medium: 'size-11 text-lg',
  'medium-large': 'size-13 text-xl',
  large: 'size-16 text-2xl',
  'extra-large': 'size-18 text-2xl',
}
</script>

<template>
  <span
    class="relative inline-flex shrink-0 items-center justify-center font-display font-bold leading-none"
    :class="sizeClasses[size]"
    :role="decorative ? undefined : 'img'"
    :aria-label="decorative ? undefined : `Escudo de ${name}`"
    :aria-hidden="decorative || undefined"
  >
    <img
      v-if="source && !failedSources.has(source)"
      :key="source"
      :src="source"
      alt=""
      :loading="lazy ? 'lazy' : undefined"
      decoding="async"
      class="size-full object-contain"
      @error="markMissing"
    >
    <span v-else class="crest-fallback" :style="colors" aria-hidden="true">
      <svg viewBox="0 0 48 48" fill="none" focusable="false">
        <path class="crest-shield" d="M24 2 44 8v14c0 11-7 19-20 24C11 41 4 33 4 22V8L24 2Z" />
        <path class="crest-rim" d="M24 6 40 11v11c0 9-5 15-16 20C13 37 8 31 8 22V11l16-5Z" />
      </svg>
      <span class="relative">{{ initialsForTeam(name) || '–' }}</span>
    </span>
  </span>
</template>

<style scoped>
.crest-fallback {
  display: grid;
  width: 100%;
  height: 100%;
  place-items: center;
  padding-bottom: 5%;
  color: var(--crest-ink, var(--color-fg));
}
.crest-fallback svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.crest-shield {
  fill: var(--crest-color, var(--color-card));
  stroke: var(--color-border);
  stroke-width: 1.5;
}
.crest-rim {
  stroke: var(--crest-ink, var(--color-fg));
  stroke-opacity: .23;
}
</style>
