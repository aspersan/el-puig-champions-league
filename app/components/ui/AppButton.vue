<script setup lang="ts">
withDefaults(defineProps<{
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  type?: 'button' | 'submit' | 'reset'
  disabled?: boolean
}>(), {
  variant: 'primary',
  type: 'button',
})

const variantClasses = {
  primary: 'border-transparent bg-primary text-on-primary enabled:hover:bg-primary/85',
  secondary: 'border-border bg-card text-fg enabled:hover:border-accent',
  ghost: 'border-transparent text-accent enabled:hover:bg-card',
  danger: 'border-danger/50 bg-danger/10 text-danger enabled:hover:bg-danger/20',
}
</script>

<template>
  <button
    :type="type"
    :disabled="disabled"
    class="inline-flex min-h-11 items-center justify-center rounded-panel border px-4 py-2 text-sm font-semibold enabled:cursor-pointer disabled:opacity-50"
    :class="variantClasses[variant]"
  >
    <slot />
  </button>
</template>
