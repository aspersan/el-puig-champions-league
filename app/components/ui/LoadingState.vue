<script setup lang="ts">
withDefaults(defineProps<{ message?: string }>(), { message: 'Cargando…' })
</script>

<template>
  <div role="status" class="flex items-center gap-3 rounded-panel border border-border bg-card p-5 text-sm text-muted">
    <span aria-hidden="true" class="size-4 shrink-0 rounded-full border-2 border-border border-t-accent motion-safe:animate-spin" />
    <span>{{ message }}</span>
  </div>
</template>
