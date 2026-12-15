<script setup lang="ts">
import AppIcon from '../ui/AppIcon.vue'

const props = defineProps<{
  groupName?: string
  playerCount?: number
  stacked?: boolean
  wrap?: boolean
  groupId?: string
  countId?: string
}>()

const layoutClass = computed(() => {
  if (props.stacked) return 'flex-col gap-y-1'
  return props.wrap ? 'flex-wrap items-center gap-x-4 gap-y-1' : 'flex-nowrap items-center gap-x-4'
})
</script>

<template>
  <span class="flex min-w-0 text-xs font-semibold" :class="layoutClass">
    <span v-if="groupName" :id="groupId" class="inline-flex min-w-0 items-start gap-1.5 text-accent">
      <span title="Grupo" class="shrink-0" aria-hidden="true"><AppIcon name="layers" :size="14" /></span>
      <span class="min-w-0 truncate" :title="groupName"><span class="sr-only">Grupo: </span>{{ groupName }}</span>
    </span>
    <span v-if="playerCount !== undefined" class="flex min-w-0 items-center gap-1.5" :class="{ 'shrink-0': !stacked }">
      <span :id="countId" class="inline-flex shrink-0 items-center gap-1.5">
        <span title="Jugadores" class="shrink-0" aria-hidden="true"><AppIcon name="users" :size="14" /></span>
        <span class="shrink-0"><span class="sr-only">Jugadores: </span>{{ playerCount }}</span>
      </span>
      <slot />
    </span>
  </span>
</template>
