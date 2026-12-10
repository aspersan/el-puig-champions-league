<script setup lang="ts">
withDefaults(defineProps<{ message?: string }>(), { message: 'Todavía no hay datos disponibles.' })
</script>

<template>
  <div class="rounded-panel border border-border bg-card p-5 text-sm text-muted">
    <p>{{ message }}</p>
    <slot />
  </div>
</template>
