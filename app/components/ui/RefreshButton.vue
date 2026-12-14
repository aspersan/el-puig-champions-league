<script setup lang="ts">
import AppButton from './AppButton.vue'
import AppIcon from './AppIcon.vue'

withDefaults(defineProps<{ loading?: boolean; disabled?: boolean; label?: string }>(), { label: 'Actualizar' })
</script>

<template>
  <AppButton
    variant="secondary" icon-only :disabled="loading || disabled"
    :aria-label="label" :title="label" :aria-busy="loading || undefined"
  >
    <AppIcon name="refresh" :size="20" :class="{ 'motion-safe:animate-spin': loading }" />
  </AppButton>
</template>
