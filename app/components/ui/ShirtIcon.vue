<script setup lang="ts">
import { SHIRT_COLORS } from '../../../server/validation/shirt-colors'

const props = defineProps<{ color?: string | null; decorative?: boolean }>()
const shirt = computed(() => SHIRT_COLORS.find(option => option.hex === props.color?.trim().toUpperCase()))
const label = computed(() => shirt.value ? `Color de camiseta: ${shirt.value.name}` : 'Color de camiseta desconocido')
</script>

<template>
  <svg
    viewBox="0 0 24 24"
    class="block size-[1.25em] shrink-0 stroke-muted"
    :fill="shirt?.hex ?? 'none'"
    :stroke-width="shirt ? 1 : 1.5"
    stroke-linejoin="round"
    :role="decorative ? undefined : 'img'"
    :aria-label="decorative ? undefined : label"
    :aria-hidden="decorative || undefined"
    focusable="false"
  >
    <title v-if="!decorative">{{ label }}</title>
    <path d="M8 3 2 6.5 4.5 11 7 9.5V21h10V9.5l2.5 1.5L22 6.5 16 3a4.5 4.5 0 0 1-8 0Z" />
  </svg>
</template>
