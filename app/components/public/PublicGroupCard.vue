<script setup lang="ts">
import type { GroupDto } from '../../../server/services/groups'
import { formatGroupLabel, groupDisplayName } from '../../utils/public-tournament'
import TeamBadge from '../ui/TeamBadge.vue'

defineProps<{ group: GroupDto; fixtureCount?: number }>()
</script>

<template>
  <section
    :aria-labelledby="`grupo-${group.id}-titulo`"
    class="flex min-w-0 flex-col overflow-hidden rounded-panel border border-border bg-surface"
  >
    <header class="border-b border-border bg-card px-4 py-3 sm:px-5">
      <h2
        :id="`grupo-${group.id}-titulo`"
        :aria-label="formatGroupLabel(group.name)"
        class="font-display text-6xl leading-none font-bold wrap-anywhere text-accent uppercase"
      >
        {{ groupDisplayName(group.name) }}
      </h2>
    </header>
    <ul v-if="group.teams.length" class="divide-y divide-border/60 px-4 sm:px-5">
      <li v-for="team in group.teams" :key="team.id" class="flex items-center gap-3 py-2.5">
        <TeamBadge :name="team.name" :src="team.badgePath" :shirt-color="team.shirtColor" size="medium-large" decorative lazy />
        <span class="min-w-0 font-display text-xl leading-tight font-bold wrap-anywhere uppercase">{{ team.name }}</span>
      </li>
    </ul>
    <p v-else class="px-4 py-5 text-sm text-muted sm:px-5">Todavía no hay equipos en este grupo.</p>
    <p class="mt-auto border-t border-border px-4 py-3 text-xs font-semibold tracking-wider text-muted uppercase sm:px-5">
      {{ group.teams.length }} {{ group.teams.length === 1 ? 'equipo' : 'equipos' }}
      <template v-if="fixtureCount !== undefined">
        · {{ fixtureCount }} {{ fixtureCount === 1 ? 'partido' : 'partidos' }}
      </template>
    </p>
  </section>
</template>
