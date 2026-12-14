<script setup lang="ts">
import type { TeamSummaryDto } from '../../../server/services/teams'
import type { PublicRosterState } from '../../composables/usePublicTeamRosters'
import ErrorState from '../ui/ErrorState.vue'
import LoadingState from '../ui/LoadingState.vue'
import PublicTeamFacts from './PublicTeamFacts.vue'
import PublicTeamHeader from './PublicTeamHeader.vue'

const props = defineProps<{
  team: TeamSummaryDto
  groupName?: string
  roster?: PublicRosterState
  highlighted: boolean
}>()
const emit = defineEmits<{ retry: [] }>()
const count = computed(() => props.roster?.status === 'ready' ? props.roster.players.length : props.team.playerCount)
const loading = computed(() => !props.roster || props.roster.status === 'loading')
</script>

<template>
  <section
    :id="`equipo-${team.id}`"
    :aria-labelledby="`equipo-titulo-${team.id}`"
    tabindex="-1"
    class="public-team-surface flex min-w-0 scroll-mt-24 flex-col overflow-hidden rounded-panel border border-t-4"
    :class="highlighted ? 'border-accent' : 'border-border border-t-primary motion-safe:transition-colors'"
  >
    <PublicTeamHeader :team="team" :name-id="`equipo-titulo-${team.id}`" heading class="border-b border-border px-4 py-4" />
    <div class="px-4 py-2">
      <div :style="loading ? { minHeight: `${count * 2.25}rem` } : undefined">
        <LoadingState v-if="!roster || roster.status === 'loading'" message="Cargando la plantilla…" />
        <ErrorState v-else-if="roster.status === 'error'" message="No se ha podido cargar esta plantilla." retryable @retry="emit('retry')" />
        <p v-else-if="!roster.players.length" class="px-1 py-2 text-sm text-muted">Este equipo todavía no tiene jugadores.</p>
        <ul v-else class="divide-y divide-border/60">
          <li
            v-for="player in roster.players"
            :key="player.id"
            class="flex min-h-9 items-center gap-2 py-1.5 text-sm"
          >
            <span class="min-w-0 flex-1 wrap-anywhere" :class="{ 'font-semibold': player.isCaptain }">{{ player.name }}</span>
            <span v-if="player.isCaptain" class="shrink-0 rounded-full bg-accent/10 px-2 py-0.5 text-xs font-semibold text-accent uppercase">
              Capitán
            </span>
          </li>
        </ul>
      </div>
    </div>
    <footer class="mt-auto border-t border-border px-4 py-3">
      <PublicTeamFacts
        :group-name="groupName"
        :cycle="team.cycle"
        :player-count="count"
        class="flex-wrap items-center text-accent sm:flex-nowrap"
        compact
      />
    </footer>
  </section>
</template>
