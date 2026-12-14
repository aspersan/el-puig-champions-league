<script setup lang="ts">
defineProps<{
  groups: readonly { id: number; label: string }[]
  selected: number | null
}>()
const emit = defineEmits<{ 'update:selected': [id: number] }>()
</script>

<template>
  <div role="group" aria-label="Grupos" class="flex gap-2 overflow-x-auto p-1.5">
    <button
      v-for="group in groups"
      :key="group.id"
      type="button"
      :aria-pressed="selected === group.id"
      class="min-h-11 shrink-0 cursor-pointer rounded-panel border px-3 text-sm font-semibold"
      :class="selected === group.id ? 'border-primary bg-primary text-on-primary' : 'border-border bg-surface text-fg hover:border-accent'"
      @click="emit('update:selected', group.id)"
    >
      {{ group.label }}
    </button>
  </div>
</template>
