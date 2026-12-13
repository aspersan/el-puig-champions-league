<script setup lang="ts">
import PublicHomeStatNumber from './PublicHomeStatNumber.vue'

const props = defineProps<{
  groups?: number
  teams?: number
  players?: number
  champion?: string | null
  groupsFailed: boolean
  teamsFailed: boolean
}>()
const stats = computed(() => [
  { id: 'groups', label: 'Grupos', value: props.groups, failed: props.groupsFailed, path: 'M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z' },
  { id: 'teams', label: 'Equipos', value: props.teams, failed: props.teamsFailed, path: 'M12 2 3.5 5v6c0 5 3.5 8.5 8.5 11 5-2.5 8.5-6 8.5-11V5L12 2Z' },
  { id: 'players', label: 'Jugadores', value: props.players, failed: props.teamsFailed, path: 'M16 21v-2a3 3 0 0 0-3-3H7a3 3 0 0 0-3 3v2m16 0v-2a3 3 0 0 0-2-2.8M10 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm8-7a4 4 0 0 1 0 7' },
  { id: 'champion', label: 'Campeón', value: props.champion ? 1 : undefined, failed: false, path: 'M8 3h8v6a4 4 0 0 1-8 0V3Zm0 2H4v2a4 4 0 0 0 4 4m8-6h4v2a4 4 0 0 1-4 4m-4 2v5m-4 3h8m-7 0 1-3h4l1 3' },
])
</script>

<template>
  <section aria-label="El torneo en cifras">
    <dl
      class="grid overflow-hidden rounded-xl border border-border bg-linear-to-b from-card to-surface"
      :class="champion ? 'grid-cols-4' : 'grid-cols-3'"
    >
      <div
        v-for="stat in stats"
        v-show="stat.id !== 'champion' || champion"
        :key="stat.id"
        class="flex min-w-0 flex-col items-center gap-1 px-1 py-4 text-center sm:px-4 sm:py-6"
        :class="{ 'border-l border-border': stat.id !== 'groups' }"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" class="size-5 text-accent sm:size-7">
          <path :d="stat.path" />
        </svg>
        <dt class="order-last text-[.625rem] font-semibold tracking-wide text-accent uppercase sm:text-xs">{{ stat.label }}</dt>
        <dd class="min-w-0 max-w-full">
          <PublicHomeStatNumber :value="stat.value" :failed="stat.failed" />
          <span v-if="stat.id === 'champion' && champion" class="block text-xs text-muted wrap-anywhere">{{ champion }}</span>
        </dd>
      </div>
    </dl>
  </section>
</template>
