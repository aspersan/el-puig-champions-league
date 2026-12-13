<script setup lang="ts">
import type { TeamSummaryDto } from '../../../server/services/teams'
import ShirtIcon from '../ui/ShirtIcon.vue'
import TeamBadge from '../ui/TeamBadge.vue'

defineProps<{
  team: Pick<TeamSummaryDto, 'name' | 'badgePath' | 'shirtColor'>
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
      <ShirtIcon :id="shirtId" :color="team.shirtColor" class="text-lg" />
    </component>
  </component>
</template>
