<script setup lang="ts">
withDefaults(defineProps<{
  eyebrow?: string
  title: string
  subtitle?: string
  heading?: 'h1' | 'h2' | 'h3'
}>(), { heading: 'h1' })
</script>

<template>
  <header class="space-y-2">
    <p v-if="eyebrow" class="text-xs font-semibold tracking-widest text-accent uppercase">{{ eyebrow }}</p>
    <component :is="heading" class="font-display text-5xl leading-none font-bold uppercase sm:text-6xl">
      {{ title }}
    </component>
    <p v-if="subtitle" class="text-sm text-muted sm:text-base">{{ subtitle }}</p>
  </header>
</template>
