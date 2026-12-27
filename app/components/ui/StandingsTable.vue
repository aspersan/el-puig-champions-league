<script setup lang="ts">
import type { StandingsRowDto } from '../../../server/services/tournament-standings'
import type { TeamLinkBuilder } from '../../utils/team-links'
import TeamBadge from './TeamBadge.vue'
import TeamLink from './TeamLink.vue'

defineProps<{
  rows: readonly StandingsRowDto[]
  caption?: string
  teamLink?: TeamLinkBuilder
}>()

const columns = [
  { field: 'played', label: 'PJ', title: 'Partidos jugados', compact: true },
  { field: 'won', label: 'PG', title: 'Partidos ganados', compact: false },
  { field: 'drawn', label: 'PE', title: 'Partidos empatados', compact: false },
  { field: 'lost', label: 'PP', title: 'Partidos perdidos', compact: false },
  { field: 'goalsFor', label: 'GF', title: 'Goles a favor', compact: false },
  { field: 'goalsAgainst', label: 'GC', title: 'Goles en contra', compact: false },
  { field: 'fouls', label: 'F', title: 'Faltas', compact: false },
  { field: 'goalDifference', label: 'DG', title: 'Diferencia de goles', compact: true },
  { field: 'points', label: 'PTS', title: 'Puntos', compact: true },
] as const
</script>

<template>
  <div
    role="region"
    :aria-label="caption ?? 'Clasificación'"
    tabindex="0"
    class="rounded-panel border border-border sm:overflow-x-auto"
  >
    <table class="w-full table-fixed border-separate border-spacing-0 text-sm tabular-nums sm:table-auto">
      <caption class="sr-only">{{ caption ?? 'Clasificación' }}</caption>
      <thead class="bg-surface text-xs font-semibold text-muted">
        <tr>
          <th scope="col" class="sticky left-0 z-10 w-10 min-w-10 border-l-4 border-transparent bg-surface py-3" aria-label="Posición">#</th>
          <th scope="col" class="sticky left-10 z-10 border-r border-border bg-surface px-2 text-left sm:min-w-32">Equipo</th>
          <th
            v-for="column in columns"
            :key="column.field"
            scope="col"
            class="w-12 px-2 py-3 sm:w-auto"
            :class="{ 'hidden sm:table-cell': !column.compact }"
          >
            <abbr :title="column.title" class="no-underline">{{ column.label }}</abbr>
          </th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="row in rows"
          :key="row.team.id"
          class="[&>*]:border-t [&>*]:border-t-border"
          :class="row.qualifies ? 'bg-qualified [--row-bg:var(--color-qualified)]' : 'bg-card [--row-bg:var(--color-card)]'"
        >
          <td class="sticky left-0 z-10 w-10 min-w-10 border-l-4 bg-(--row-bg) text-center" :class="row.qualifies ? 'border-l-accent' : 'border-l-transparent'">
            {{ row.position }}
          </td>
          <th scope="row" class="sticky left-10 z-10 border-r border-r-border bg-(--row-bg) px-2 py-2 text-left">
            <span class="flex items-center gap-2">
              <TeamLink
                :to="teamLink?.(row.team)"
                :name="row.team.name"
                class="flex min-w-0 items-center gap-2"
                name-class="min-w-0 line-clamp-3 font-display text-base leading-tight font-bold wrap-anywhere uppercase sm:line-clamp-none"
              >
                <TeamBadge :name="row.team.name" :src="row.team.badgePath" :shirt-color="row.team.shirtColor" size="small" decorative />
              </TeamLink>
              <span v-if="row.qualifies" class="sr-only"> (puesto de clasificación)</span>
            </span>
          </th>
          <td
            v-for="column in columns"
            :key="column.field"
            class="px-2 py-2 text-center"
            :class="{
              'hidden sm:table-cell': !column.compact,
              'font-semibold text-accent': column.field === 'points',
            }"
          >
            {{ row[column.field] }}
          </td>
        </tr>
      </tbody>
    </table>
    <p v-if="!rows.length" class="bg-card px-4 py-5 text-sm text-muted">No hay clasificación disponible.</p>
  </div>
</template>
