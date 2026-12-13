<script setup lang="ts">
import { appIcons, type AppIconName } from '../../utils/app-icons'

withDefaults(defineProps<{ name: AppIconName; size?: number | string; label?: string }>(), { size: '1em' })
</script>

<template>
  <svg
    viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
    stroke-linecap="round" stroke-linejoin="round" focusable="false"
    :width="size" :height="size" :role="label ? 'img' : undefined"
    :aria-label="label" :aria-hidden="label ? undefined : 'true'"
    class="inline-block shrink-0"
  >
    <path v-for="path in appIcons[name]" :key="path" :d="path" />
  </svg>
</template>
