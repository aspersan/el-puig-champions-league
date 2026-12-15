<script setup lang="ts">
import type { TeamSummaryDto } from '../../../server/services/teams'
import ShirtIcon from '../ui/ShirtIcon.vue'
import TeamBadge from '../ui/TeamBadge.vue'

defineProps<{
  team: Pick<TeamSummaryDto, 'name' | 'badgePath' | 'shirtColor' | 'cycle'>
  nameId: string
  shirtId?: string
  heading?: boolean
  largeCrest?: boolean
}>()
</script>

<template>
  <component :is="heading ? 'header' : 'span'" class="flex min-w-0 items-start gap-3">
    <TeamBadge :name="team.name" :src="team.badgePath" :shirt-color="team.shirtColor" :size="largeCrest ? 'extra-large' : 'medium'" decorative lazy />
    <component :is="heading ? 'div' : 'span'" class="flex min-w-0 flex-1 flex-col items-start gap-1">
      <component
        :is="heading ? 'h2' : 'span'"
        :id="nameId"
        :title="team.name"
        class="line-clamp-2 max-w-full font-display text-2xl leading-none font-bold wrap-anywhere uppercase"
      >
        {{ team.name }}
      </component>
      <span :id="shirtId" class="flex min-w-0 items-start gap-1.5 text-sm leading-[1.25em] text-muted">
        <ShirtIcon :color="team.shirtColor" />
        <span v-if="team.cycle" class="min-w-0 wrap-anywhere"><span class="sr-only">Ciclo: </span>{{ team.cycle }}</span>
      </span>
    </component>
  </component>
</template>
