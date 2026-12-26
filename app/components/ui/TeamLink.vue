<script setup lang="ts">
import { NuxtLink } from '#components'
import type { RouteLocationRaw } from 'vue-router'

type TeamLinkNameClass = string | Record<string, boolean> | Array<string | Record<string, boolean>>

defineProps<{
  name: string
  to?: RouteLocationRaw | null
  nameClass?: TeamLinkNameClass
}>()
</script>

<template>
  <component
    :is="to ? NuxtLink : 'span'"
    :to="to ?? undefined"
    :aria-label="to ? name : undefined"
    class="rounded-panel outline-offset-2"
    :class="{ 'group/team-link': to }"
  >
    <slot />
    <span
      class="min-w-0"
      :class="[
        nameClass,
        to ? 'group-hover/team-link:text-accent group-hover/team-link:underline group-hover/team-link:decoration-2 group-hover/team-link:underline-offset-2 motion-safe:transition-colors' : undefined,
      ]"
    >{{ name }}</span>
  </component>
</template>
