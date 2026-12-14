<script setup lang="ts">
import type { GroupTeamDto } from '../../../server/services/groups'
import { groupIsTooSmall } from '../../utils/admin-groups'
import ShirtIcon from '../ui/ShirtIcon.vue'
import TeamBadge from '../ui/TeamBadge.vue'

defineProps<{ groups: readonly { id: number; name: string; teams: readonly GroupTeamDto[] }[] }>()
</script>

<template>
  <div class="grid gap-3 sm:grid-cols-2">
    <section v-for="group in groups" :key="group.id" class="min-w-0 space-y-2 rounded-panel border border-border bg-card p-3">
      <h3 class="font-display text-xl font-bold wrap-anywhere">{{ group.name }}</h3>
      <p class="text-sm text-muted">{{ group.teams.length }} {{ group.teams.length === 1 ? 'equipo' : 'equipos' }}</p>
      <p v-if="groupIsTooSmall(group.teams.length)" class="rounded-panel border border-danger/50 bg-danger/10 p-2 text-sm text-danger">
        Este grupo necesita al menos dos equipos para generar el calendario.
      </p>
      <ul v-if="group.teams.length" class="space-y-2">
        <li v-for="team in group.teams" :key="team.id" class="flex min-w-0 items-center gap-2">
          <TeamBadge :name="team.name" :src="team.badgePath" :shirt-color="team.shirtColor" decorative />
          <ShirtIcon v-if="team.shirtColor" :color="team.shirtColor" class="w-5 shrink-0" />
          <span class="min-w-0 wrap-anywhere">{{ team.name }}</span>
        </li>
      </ul>
    </section>
  </div>
</template>
