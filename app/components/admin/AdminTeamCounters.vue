<script setup lang="ts">
import type { MatchTeamDto } from '../../../server/services/calendar'
import type { MatchCounter, MatchSide, MatchCounterAdjustment } from '../../../server/services/match-live'
import AppButton from '../ui/AppButton.vue'
import AppIcon from '../ui/AppIcon.vue'
import TeamBadge from '../ui/TeamBadge.vue'

const props = defineProps<{
  side: MatchSide
  team: MatchTeamDto | null
  name: string
  goals: number
  fouls: number
  disabled: boolean
  readOnly?: boolean
}>()
const emit = defineEmits<{ adjust: [adjustment: MatchCounterAdjustment] }>()
const titleId = useId()
const counters = [
  { key: 'goals', singular: 'gol', label: 'Goles' },
  { key: 'fouls', singular: 'falta', label: 'Faltas' },
] as const

function adjust(counter: MatchCounter, delta: MatchCounterAdjustment['delta']) {
  if (props.readOnly || props.disabled || (delta === -1 && props[counter] === 0)) return

  emit('adjust', { counter, side: props.side, delta })
}
</script>

<template>
  <article :aria-labelledby="titleId" class="rounded-panel border border-border bg-card p-4 sm:p-6">
    <header class="flex items-center gap-3">
      <TeamBadge v-if="team" :name="name" :src="team.badgePath" :shirt-color="team.shirtColor" size="large" decorative />
      <div class="min-w-0">
        <p class="text-xs font-semibold tracking-widest text-accent">{{ side === 'home' ? 'LOCAL' : 'VISITANTE' }}</p>
        <h2 :id="titleId" class="font-display text-3xl leading-tight font-bold wrap-anywhere uppercase">{{ name }}</h2>
      </div>
    </header>

    <div
      v-for="counter in counters"
      :key="counter.key"
      class="mt-4 flex flex-wrap items-center justify-between gap-2"
      :class="{ 'border-t border-border pt-3': counter.key === 'fouls' }"
    >
      <span class="text-xs font-semibold tracking-widest text-muted uppercase" :class="{ 'sr-only': counter.key === 'goals' }">
        {{ counter.label }}
      </span>
      <div class="flex items-center justify-center gap-3" :class="{ 'w-full sm:gap-6': counter.key === 'goals' }">
        <AppButton
          v-if="!readOnly"
          variant="secondary"
          icon-only
          class="action-raised"
          :disabled="disabled || props[counter.key] === 0"
          :aria-label="`Quitar ${counter.singular} a ${name}`"
          :class="counter.key === 'goals' ? 'size-14 sm:size-16' : 'size-11'"
          @click="adjust(counter.key, -1)"
        ><AppIcon name="minus" :size="counter.key === 'goals' ? 28 : 20" /></AppButton>
        <span
          class="text-center font-display leading-none font-bold tabular-nums"
          :class="counter.key === 'goals' ? 'min-w-[2ch] text-7xl sm:text-8xl' : 'min-w-[2ch] text-3xl'"
        ><span class="sr-only">{{ counter.label }}: </span>{{ props[counter.key] }}</span>
        <AppButton
          v-if="!readOnly"
          icon-only
          class="action-raised"
          :disabled="disabled"
          :aria-label="`Añadir ${counter.singular} a ${name}`"
          :class="counter.key === 'goals' ? 'size-14 sm:size-16' : 'size-11'"
          @click="adjust(counter.key, 1)"
        ><AppIcon name="plus" :size="counter.key === 'goals' ? 28 : 20" /></AppButton>
      </div>
    </div>
  </article>
</template>
