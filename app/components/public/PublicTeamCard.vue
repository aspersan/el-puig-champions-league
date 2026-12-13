<script setup lang="ts">
import type { TeamSummaryDto } from '../../../server/services/teams'
import PublicTeamFacts from './PublicTeamFacts.vue'
import PublicTeamHeader from './PublicTeamHeader.vue'

defineProps<{ team: TeamSummaryDto; groupName?: string; list: boolean; playerNames?: string }>()
</script>

<template>
  <NuxtLink
    :to="{ path: '/jugadores', hash: `#equipo-${team.id}` }"
    :aria-labelledby="`equipo-enlace-${team.id} equipo-accion-${team.id}`"
    :aria-describedby="`equipo-camiseta-${team.id} equipo-datos-${team.id}`"
    class="public-team-surface flex h-full min-w-0 flex-col gap-3 rounded-panel border border-border px-4 hover:border-accent motion-safe:transition-colors"
    :class="list ? 'py-2.5 xl:flex-row xl:items-center xl:gap-5' : 'py-4'"
  >
    <PublicTeamHeader
      :team="team"
      :name-id="`equipo-enlace-${team.id}`"
      :shirt-id="`equipo-camiseta-${team.id}`"
      :large-crest="!list"
      :class="{ 'xl:w-72 xl:shrink-0': list }"
    />
    <PublicTeamFacts
      :id="`equipo-datos-${team.id}`"
      :group-name="groupName"
      :cycle="team.cycle"
      :player-count="team.playerCount"
      class="text-muted"
      :class="list ? 'flex-wrap xl:flex-1 xl:flex-nowrap xl:items-center' : 'mt-auto flex-col border-t border-border/70 pt-3'"
    >
      <span v-if="list && playerNames" class="hidden min-w-0 flex-1 truncate xl:block" :title="playerNames">{{ playerNames }}</span>
    </PublicTeamFacts>
    <span :id="`equipo-accion-${team.id}`" class="sr-only">Ver plantilla</span>
  </NuxtLink>
</template>
