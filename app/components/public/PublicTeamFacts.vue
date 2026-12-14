<script setup lang="ts">
import AppIcon from '../ui/AppIcon.vue'

defineProps<{ groupName?: string; cycle?: string | null; playerCount?: number; compact?: boolean }>()
</script>

<template>
  <span class="flex min-w-0 gap-y-2 text-xs font-semibold" :class="compact ? 'gap-x-2' : 'gap-x-4'">
    <span v-if="groupName" class="inline-flex min-w-0 items-start gap-1.5 text-accent" :class="{ 'sm:max-w-[30%] sm:shrink-0': compact }">
      <span title="Grupo" class="shrink-0" aria-hidden="true"><AppIcon name="layers" :size="14" /></span>
      <span class="min-w-0 wrap-anywhere" :class="{ 'sm:truncate': compact }" :title="compact ? groupName : undefined"><span class="sr-only">Grupo: </span>{{ groupName }}</span>
    </span>
    <span v-if="cycle" class="inline-flex min-w-0 items-start gap-1.5">
      <span title="Ciclo" class="shrink-0" aria-hidden="true"><AppIcon name="graduation-cap" :size="14" /></span>
      <span class="min-w-0 wrap-anywhere" :class="{ 'sm:truncate': compact }" :title="compact ? cycle : undefined"><span class="sr-only">Ciclo: </span>{{ cycle }}</span>
    </span>
    <span v-if="playerCount !== undefined" class="inline-flex shrink-0 items-center gap-1.5">
      <span title="Jugadores" aria-hidden="true"><AppIcon name="users" :size="14" /></span>
      <span><span class="sr-only">Jugadores: </span>{{ playerCount }}</span>
    </span>
    <slot />
  </span>
</template>
