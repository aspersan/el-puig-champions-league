<script setup lang="ts">
import { initialsForTeam } from '../../utils/team-badge'

const props = withDefaults(defineProps<{
  name: string
  src?: string | null
  size?: 'small' | 'medium' | 'large'
  decorative?: boolean
}>(), { size: 'medium' })

const failedSrc = ref<string>()
watch(() => props.src, () => { failedSrc.value = undefined })

const sizeClasses = {
  small: 'size-7 text-xs',
  medium: 'size-11 text-lg',
  large: 'size-16 text-2xl',
}
</script>

<template>
  <span
    class="inline-flex shrink-0 items-center justify-center rounded-full bg-surface font-display font-bold text-fg"
    :class="sizeClasses[size]"
    :role="decorative ? undefined : 'img'"
    :aria-label="decorative ? undefined : `Escudo de ${name}`"
    :aria-hidden="decorative || undefined"
  >
    <img
      v-if="src && failedSrc !== src"
      :key="src"
      :src="src"
      alt=""
      class="size-full object-contain"
      @error="failedSrc = src ?? undefined"
    >
    <span v-else aria-hidden="true">{{ initialsForTeam(name) }}</span>
  </span>
</template>
