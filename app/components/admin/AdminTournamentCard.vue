<script setup lang="ts">
import { NuxtLink } from '#components'
import {
  tournamentSelectionBadge, tournamentStatusLabels, type AdminTournamentListItem,
} from '../../utils/admin-tournaments'
import { tournamentDate } from '../../utils/public-tournament'
import AppIcon from '../ui/AppIcon.vue'

const props = defineProps<{
  edition: AdminTournamentListItem
  defaultTournamentId: number | null
  publicCurrentId?: number | null
  to?: string
  viewing?: boolean
}>()
const detailsId = useId()
const badge = computed(() => tournamentSelectionBadge(props.edition, props.defaultTournamentId))
const date = computed(() => tournamentDate(props.edition.date))

const gradients = {
  draft: 'from-surface via-card to-bg',
  in_progress: 'from-success/15 via-card to-surface',
  finished: 'from-primary/30 via-card to-surface',
}
const statusStyles = {
  draft: 'border-border text-fg',
  in_progress: 'border-success/45 text-success',
  finished: 'border-accent/45 text-accent',
}
</script>

<template>
  <article
    class="flex h-full min-w-0 flex-col rounded-panel border bg-linear-to-br shadow-action motion-safe:transition motion-safe:hover:-translate-y-0.5"
    :class="[gradients[edition.status], edition.isActive || viewing
      ? 'border-institute-accent'
      : 'border-border focus-within:border-accent']"
  >
    <component
      :is="to ? NuxtLink : 'div'" :to="to"
      :aria-label="to ? `Abrir ${edition.name}` : undefined"
      :aria-describedby="to ? detailsId : undefined"
      class="flex flex-1 flex-col gap-3 rounded-panel p-4 sm:p-5"
      :class="{ 'hover:bg-fg/5': to }"
    >
      <div class="flex items-start gap-3">
        <span class="grid size-10 shrink-0 place-items-center rounded-panel border border-accent/35 bg-bg/60 text-accent">
          <AppIcon name="trophy" :size="20" />
        </span>
        <h3 class="min-w-0 self-center font-display text-2xl leading-tight font-bold wrap-anywhere">{{ edition.name }}</h3>
      </div>
      <div :id="detailsId" class="flex flex-1 flex-col gap-3">
        <div class="flex flex-wrap gap-1.5 text-xs font-semibold">
          <span class="rounded-full border bg-bg/85 px-2.5 py-1" :class="statusStyles[edition.status]">
            {{ tournamentStatusLabels[edition.status] }}
          </span>
          <span
            v-if="badge"
            class="inline-flex items-center gap-1 rounded-full border bg-bg/85 px-2.5 py-1"
            :class="edition.isActive ? 'border-institute-accent/55 text-institute-accent' : 'border-border text-fg'"
          >
            <AppIcon v-if="edition.isActive" name="star" />
            {{ badge }}
          </span>
          <span v-if="edition.id === publicCurrentId" class="rounded-full border border-accent/35 bg-bg/85 px-2.5 py-1 text-accent">
            Actual en la web pública
          </span>
          <span v-if="viewing" class="rounded-full border border-institute-accent/55 bg-bg/85 px-2.5 py-1 text-institute-accent">En vista</span>
        </div>
        <p v-if="edition.editionLabel || edition.location" class="text-sm text-muted wrap-anywhere">
          {{ [edition.editionLabel, edition.location].filter(Boolean).join(' · ') }}
        </p>
        <div class="mt-auto flex flex-wrap gap-x-4 gap-y-2 border-t border-border pt-3 text-xs text-muted">
          <span class="inline-flex items-center gap-1.5">
            <AppIcon name="calendar" />
            <time v-if="date && edition.date" :datetime="edition.date">{{ date }}</time>
            <span v-else>Sin fecha</span>
          </span>
          <span class="inline-flex items-center gap-1.5">
            <AppIcon name="users" />
            {{ edition.teamCount }} {{ edition.teamCount === 1 ? 'equipo' : 'equipos' }}
          </span>
          <span class="inline-flex items-center gap-1.5">
            <AppIcon name="grid" />
            {{ edition.groupCount }} {{ edition.groupCount === 1 ? 'grupo' : 'grupos' }}
          </span>
        </div>
      </div>
    </component>
    <div v-if="$slots.actions" class="flex flex-wrap justify-end gap-2 border-t border-border px-4 py-3 sm:px-5">
      <slot name="actions" />
    </div>
  </article>
</template>
