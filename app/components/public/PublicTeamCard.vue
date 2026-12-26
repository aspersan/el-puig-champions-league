<script setup lang="ts">
import type { TeamSummaryDto } from '../../../server/services/teams'
import { usePublicTeamLink } from '../../composables/usePublicTeamLink'
import PublicTeamFacts from './PublicTeamFacts.vue'
import PublicTeamHeader from './PublicTeamHeader.vue'

defineProps<{ team: TeamSummaryDto; groupName?: string; list: boolean; playerNames?: string }>()
const teamLink = usePublicTeamLink()
</script>

<template>
  <NuxtLink
    :to="teamLink(team.id)"
    :aria-labelledby="`equipo-enlace-${team.id} equipo-accion-${team.id}`"
    :aria-describedby="`equipo-camiseta-${team.id} equipo-grupo-${team.id} equipo-jugadores-${team.id}`"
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
      :group-name="groupName"
      :group-id="`equipo-grupo-${team.id}`"
      :count-id="`equipo-jugadores-${team.id}`"
      :player-count="team.playerCount"
      :stacked="list"
      class="text-muted"
      :class="list ? 'xl:flex-1' : 'mt-auto border-t border-border/70 pt-3'"
    >
      <span v-if="list && playerNames" class="hidden min-w-0 flex-1 truncate xl:block" :title="playerNames">{{ playerNames }}</span>
    </PublicTeamFacts>
    <span :id="`equipo-accion-${team.id}`" class="sr-only">Ver plantilla</span>
  </NuxtLink>
</template>
