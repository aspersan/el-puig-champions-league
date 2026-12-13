<script setup lang="ts">
import AppIcon from './AppIcon.vue'
import type { AppIconName } from '../../utils/app-icons'

withDefaults(defineProps<{
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  type?: 'button' | 'submit' | 'reset'
  disabled?: boolean
  icon?: AppIconName
  iconOnly?: boolean
}>(), {
  variant: 'primary',
  type: 'button',
})

const variantClasses = {
  primary: 'border-transparent bg-primary text-on-primary enabled:hover:bg-primary/85',
  secondary: 'border-border bg-card text-fg enabled:hover:border-accent',
  ghost: 'border-transparent text-accent enabled:hover:bg-card',
  danger: 'action-danger border-danger/50 bg-danger/10 text-danger',
}
</script>

<template>
  <button
    :type="type"
    :disabled="disabled"
    class="inline-flex min-h-11 items-center justify-center gap-2 rounded-panel border text-sm font-semibold enabled:cursor-pointer disabled:opacity-50"
    :class="[variantClasses[variant], iconOnly ? 'min-w-11 shrink-0' : 'px-4 py-2']"
  >
    <AppIcon v-if="icon" :name="icon" :size="iconOnly ? 20 : 16" />
    <slot />
  </button>
</template>
