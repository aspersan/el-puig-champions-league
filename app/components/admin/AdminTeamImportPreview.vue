<script setup lang="ts">
import type { TeamImportPreview } from '../../../shared/team-import'
import { describeImportLocation } from '../../utils/admin-team-import'
import EmptyState from '../ui/EmptyState.vue'

const props = defineProps<{ report: TeamImportPreview }>()
const summary = computed(() => [
  { label: 'Equipos', count: props.report.counts.teams },
  { label: 'Jugadores', count: props.report.counts.players },
  { label: 'Errores', count: props.report.counts.errors },
  { label: 'Avisos', count: props.report.counts.warnings },
  { label: 'Cambios', count: props.report.counts.changes },
])
const issueLists = computed(() => [
  { title: 'Errores', items: props.report.errors, empty: 'No hay errores.', color: 'text-danger' },
  { title: 'Avisos', items: props.report.warnings, empty: 'No hay avisos.', color: 'text-accent' },
])
</script>

<template>
  <section class="min-w-0 space-y-4 rounded-panel border border-border bg-surface p-4 wrap-anywhere sm:p-6">
    <h2 class="font-display text-3xl font-bold">Vista previa</h2>
    <dl class="grid grid-cols-2 gap-2 sm:grid-cols-5">
      <div v-for="item in summary" :key="item.label" class="rounded-panel border border-border bg-card px-3 py-2">
        <dt class="text-sm text-muted">{{ item.label }}</dt>
        <dd class="text-xl font-semibold tabular-nums">{{ item.count }}</dd>
      </div>
    </dl>
    <EmptyState v-if="!report.counts.teams && !report.counts.errors" message="No hay equipos para importar." />
    <div class="grid gap-3 lg:grid-cols-2">
      <section v-for="list in issueLists" :key="list.title" class="min-w-0 space-y-2 rounded-panel border border-border bg-card p-3">
        <h3 class="font-semibold" :class="list.color">{{ list.title }}</h3>
        <p v-if="!list.items.length" class="text-sm text-muted">{{ list.empty }}</p>
        <ul v-else class="space-y-2 text-sm">
          <li v-for="(issue, index) in list.items" :key="index">
            <p v-if="describeImportLocation(issue)" class="font-semibold">{{ describeImportLocation(issue) }}</p>
            <p class="text-muted">{{ issue.message }}</p>
          </li>
        </ul>
      </section>
    </div>
    <section v-if="report.changes.length" class="space-y-2">
      <h3 class="font-semibold">Cambios de nombre: Antes → Después</h3>
      <ul class="space-y-2">
        <li v-for="(change, index) in report.changes" :key="index" class="space-y-1 rounded-panel border border-border bg-card p-3 text-sm">
          <p class="font-semibold">{{ describeImportLocation(change) }}</p>
          <p><span class="text-muted">Antes:</span> <span class="whitespace-pre-wrap">{{ change.before || '«vacío»' }}</span></p>
          <p><span class="text-muted">Después:</span> <span class="whitespace-pre-wrap">{{ change.after || '«vacío»' }}</span></p>
        </li>
      </ul>
    </section>
    <section v-if="report.teams.length" class="space-y-2">
      <h3 class="font-semibold">Detalles por equipo</h3>
      <details v-for="team in report.teams" :key="team.row" class="rounded-panel border border-border bg-card p-3 text-sm">
        <summary class="cursor-pointer font-semibold">{{ team.teamName }} · Fila {{ team.row }}</summary>
        <p class="mt-2 text-muted">Jugadores: {{ team.playerCount }} · {{ team.hasCaptain ? 'Con capitán' : 'Sin capitán' }}</p>
      </details>
    </section>
  </section>
</template>
