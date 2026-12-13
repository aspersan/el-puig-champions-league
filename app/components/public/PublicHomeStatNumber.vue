<script setup lang="ts">
const props = defineProps<{ value?: number; failed?: boolean }>()
const target = useTemplateRef<HTMLElement>('target')
const counting = ref(false)
let appeared = false

watch([() => props.value, target], ([value, element], _previous, onCleanup) => {
  if (value === undefined || !element || appeared) return
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window) ||
      typeof CSS.registerProperty !== 'function') {
    appeared = true
    return
  }

  const observer = new IntersectionObserver((entries) => {
    if (!entries.some(entry => entry.isIntersecting)) return
    observer.disconnect()
    if (appeared) return
    appeared = true
    counting.value = !matchMedia('(prefers-reduced-motion: reduce)').matches
  })
  observer.observe(element)
  onCleanup(() => observer.disconnect())
}, { flush: 'post' })
</script>

<template>
  <span ref="target" class="block font-display text-4xl leading-none font-bold tabular-nums sm:text-5xl">
    <template v-if="value !== undefined">
      <span class="sr-only">{{ value }}</span>
      <span aria-hidden="true" :class="{ 'home-counting': counting }">
        <span class="home-count-final">{{ value }}</span>
        <span
          v-if="counting"
          class="home-count-animation"
          :style="{ '--home-count-target': value }"
          @animationend="counting = false"
          @animationcancel="counting = false"
        />
      </span>
    </template>
    <template v-else>
      <span class="sr-only">{{ failed ? 'No disponible' : 'Cargando' }}</span>
      <span aria-hidden="true" class="inline-block">
        <span v-if="failed">—</span>
        <span v-else class="inline-block h-[.75em] w-7 rounded-sm bg-border align-baseline motion-safe:animate-pulse" />
      </span>
    </template>
  </span>
</template>

<style scoped>
@property --home-count {
  syntax: "<integer>";
  inherits: false;
  initial-value: 0;
}

.home-count-animation { display: none; }
@media (prefers-reduced-motion: no-preference) {
  .home-counting .home-count-final { display: none; }
  .home-count-animation {
    display: inline;
    animation: home-count-up 750ms ease-out both;
    counter-reset: home-stat var(--home-count);
  }
  .home-count-animation::after { content: counter(home-stat); }
}
@keyframes home-count-up {
  from { --home-count: 0; }
  to { --home-count: var(--home-count-target); }
}
</style>
