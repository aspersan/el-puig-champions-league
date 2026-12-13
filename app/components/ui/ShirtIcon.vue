<script setup lang="ts">
import { SHIRT_COLORS } from '../../../server/validation/shirt-colors'

const props = defineProps<{ color: string; decorative?: boolean }>()
const name = computed(() => SHIRT_COLORS.find(option => option.hex === props.color)?.name)
</script>

<template>
  <svg
    viewBox="0 0 24 24"
    class="block size-[1.25em] shrink-0 stroke-muted"
    :fill="color"
    stroke-width="1"
    stroke-linejoin="round"
    :role="decorative ? undefined : 'img'"
    :aria-label="decorative ? undefined : `Color de camiseta: ${name ?? 'sin nombre'}`"
    :aria-hidden="decorative || undefined"
    focusable="false"
  >
    <path d="M8 3 2 6.5 4.5 11 7 9.5V21h10V9.5l2.5 1.5L22 6.5 16 3a4.5 4.5 0 0 1-8 0Z" />
  </svg>
</template>
