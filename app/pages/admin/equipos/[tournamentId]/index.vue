<script setup lang="ts">
import AppButton from '../../../../components/ui/AppButton.vue'
import EmptyState from '../../../../components/ui/EmptyState.vue'
import ErrorState from '../../../../components/ui/ErrorState.vue'
import LoadingState from '../../../../components/ui/LoadingState.vue'
import SectionHeader from '../../../../components/ui/SectionHeader.vue'
import ShirtIcon from '../../../../components/ui/ShirtIcon.vue'
import TeamBadge from '../../../../components/ui/TeamBadge.vue'
import { useAdminTeams } from '../../../../composables/useAdminTeams'
import { filterTeams } from '../../../../utils/admin-teams'

definePageMeta({ layout: false, key: route => route.path })
useHead({ title: 'Equipos · El Puig Champions League', meta: [{ name: 'robots', content: 'noindex' }] })

const tournamentId = String(useRoute().params.tournamentId)
const {
  teams, tournament, tournamentSummary, loading, loadError, saveState, missing, load,
} = useAdminTeams(tournamentId)
const query = ref('')
const filtered = computed(() => filterTeams(teams.value ?? [], query.value))
</script>

<template>
  <NuxtLayout name="admin" :save-state="saveState" :tournament-summary="tournamentSummary">
    <div class="space-y-5">
      <NuxtLink to="/admin/equipos" class="inline-flex min-h-11 items-center text-sm font-semibold text-accent">← Cambiar torneo</NuxtLink>
      <div class="flex flex-wrap items-end justify-between gap-4">
        <SectionHeader title="Equipos" :subtitle="tournament?.name" />
        <div v-if="teams" class="flex flex-wrap gap-2">
          <AppButton variant="secondary" :disabled="loading" @click="load">
            {{ loading ? 'Actualizando…' : 'Actualizar' }}
          </AppButton>

        </div>
      </div>
      <ErrorState v-if="loadError" :message="loadError" :retryable="!missing" @retry="load" />
      <LoadingState v-else-if="!teams" message="Cargando equipos…" />
      <EmptyState v-if="teams && !teams.length" message="Todavía no hay equipos en este torneo." />
      <template v-if="teams?.length">
        <div class="max-w-sm space-y-1">
          <label for="team-search" class="block text-sm font-semibold">Buscar por nombre</label>
          <input id="team-search" v-model="query" type="search" class="min-h-11 w-full rounded-panel border border-border bg-bg px-3 py-2">
        </div>
        <EmptyState v-if="!filtered.length" message="No hay equipos que coincidan con la búsqueda." />
        <ul v-else class="space-y-2">
          <li v-for="item in filtered" :key="item.id">
            <NuxtLink
              :to="`/admin/equipos/${tournamentId}/${item.id}`"
              class="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1 rounded-panel border border-border bg-card p-3 hover:border-accent sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:p-4"
            >
              <TeamBadge :name="item.name" :src="item.badgePath" decorative />
              <span class="min-w-0">
                <span class="block font-display text-2xl font-bold wrap-anywhere">{{ item.name }}</span>
                <span class="grid min-h-[1.25em] grid-cols-[1.25em_minmax(0,1fr)] items-start gap-x-1.5 text-sm leading-[1.25em] text-muted wrap-anywhere">
                  <ShirtIcon v-if="item.shirtColor" :color="item.shirtColor" />
                  <span v-if="item.cycle" class="col-start-2 row-start-1">{{ item.cycle }}</span>
                </span>
              </span>
              <span class="col-start-2 text-sm text-muted sm:col-start-3">
                {{ item.playerCount }} {{ item.playerCount === 1 ? 'jugador' : 'jugadores' }}
              </span>
            </NuxtLink>
          </li>
        </ul>
      </template>
    </div>
  </NuxtLayout>
</template>
