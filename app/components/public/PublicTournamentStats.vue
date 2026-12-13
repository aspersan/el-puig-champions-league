<script setup lang="ts">
import type { AppIconName } from '../../utils/app-icons'
import AppIcon from '../ui/AppIcon.vue'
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
  { id: 'groups', label: 'Grupos', value: props.groups, failed: props.groupsFailed, icon: 'grid' },
  { id: 'teams', label: 'Equipos', value: props.teams, failed: props.teamsFailed, icon: 'shield' },
  { id: 'players', label: 'Jugadores', value: props.players, failed: props.teamsFailed, icon: 'users' },
  { id: 'champion', label: 'Campeón', value: props.champion ? 1 : undefined, failed: false, icon: 'trophy' },
] satisfies { id: string; label: string; value?: number; failed: boolean; icon: AppIconName }[])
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
        <AppIcon :name="stat.icon" class="size-5 text-accent sm:size-7" />
        <dt class="order-last text-[.625rem] font-semibold tracking-wide text-accent uppercase sm:text-xs">{{ stat.label }}</dt>
        <dd class="min-w-0 max-w-full">
          <PublicHomeStatNumber :value="stat.value" :failed="stat.failed" />
          <span v-if="stat.id === 'champion' && champion" class="block text-xs text-muted wrap-anywhere">{{ champion }}</span>
        </dd>
      </div>
    </dl>
  </section>
</template>
