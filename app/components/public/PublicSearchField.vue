<script setup lang="ts">
import AppIcon from '../ui/AppIcon.vue'

const model = defineModel<string>({ required: true })
defineProps<{ label: string }>()
const id = useId()
</script>

<template>
  <div class="min-w-0 space-y-1">
    <label :for="id" class="block text-sm font-semibold">{{ label }}</label>
    <div class="relative">
      <AppIcon
        name="search"
        :size="16"
        class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted"
      />
      <input
        :id="id"
        v-model="model"
        type="search"
        class="min-h-11 w-full rounded-panel border border-border bg-bg px-3 py-2 pl-10 text-fg focus:border-accent"
      >
    </div>
  </div>
</template>
