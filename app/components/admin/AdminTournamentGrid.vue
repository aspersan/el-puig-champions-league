<script setup lang="ts">
import type { AdminTournamentListItem } from '../../utils/admin-tournaments'
import EmptyState from '../ui/EmptyState.vue'
import ErrorState from '../ui/ErrorState.vue'

defineProps<{
  tournaments?: readonly AdminTournamentListItem[]
  error?: string
  emptyMessage: string
}>()
const emit = defineEmits<{ retry: [] }>()
const gridClasses = 'grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3'
</script>

<template>
  <ErrorState v-if="error" :message="error" retryable @retry="emit('retry')" />
  <div v-else-if="!tournaments" role="status" class="space-y-2">
    <span class="sr-only">Cargando torneos…</span>
    <div :class="gridClasses" aria-hidden="true">
      <div v-for="card in 3" :key="card" class="space-y-4 rounded-panel border border-border bg-card p-5 motion-safe:animate-pulse">
        <div class="h-6 w-3/4 rounded-sm bg-border" />
        <div class="h-5 w-1/2 rounded-full bg-border/60" />
        <div class="h-4 w-2/3 rounded-sm bg-border/60" />
      </div>
    </div>
  </div>
  <EmptyState v-else-if="!tournaments.length" :message="emptyMessage" />
  <ul v-if="tournaments?.length" :class="gridClasses" aria-label="Ediciones del torneo">
    <li v-for="edition in tournaments" :key="edition.id" class="min-w-0">
      <slot :edition="edition" />
    </li>
  </ul>
</template>
