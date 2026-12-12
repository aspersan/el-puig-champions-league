<script setup lang="ts">
import AppButton from '../../../../components/ui/AppButton.vue'
import ErrorState from '../../../../components/ui/ErrorState.vue'
import LoadingState from '../../../../components/ui/LoadingState.vue'
import SectionHeader from '../../../../components/ui/SectionHeader.vue'
import TeamBadge from '../../../../components/ui/TeamBadge.vue'
import { useAdminTeams } from '../../../../composables/useAdminTeams'
import { isTeamRouteId } from '../../../../utils/admin-teams'

definePageMeta({ layout: false, key: route => route.path })
useHead({ title: 'Ficha de equipo · El Puig Champions League', meta: [{ name: 'robots', content: 'noindex' }] })

const route = useRoute()
const tournamentId = String(route.params.tournamentId)
const teamId = String(route.params.teamId)
const listPath = isTeamRouteId(tournamentId) ? `/admin/equipos/${tournamentId}` : '/admin/equipos'
const {
  team, tournament, tournamentSummary, loading, loadError, saveState, missing, load,
} = useAdminTeams(tournamentId, teamId)
</script>

<template>
  <NuxtLayout name="admin" :save-state="saveState" :tournament-summary="tournamentSummary">
    <div class="space-y-5">
      <NuxtLink :to="listPath" class="inline-flex min-h-11 items-center text-sm font-semibold text-accent">← Volver a equipos</NuxtLink>
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div class="flex min-w-0 items-center gap-3 wrap-anywhere">
          <TeamBadge v-if="team" :name="team.name" :src="team.badgePath" size="large" decorative />
          <SectionHeader :title="team?.name ?? 'Ficha de equipo'" :subtitle="tournament?.name" />
        </div>
        <AppButton v-if="team" variant="secondary" :disabled="loading" @click="load">
          {{ loading ? 'Actualizando…' : 'Actualizar' }}
        </AppButton>
      </div>
      <ErrorState v-if="loadError" :message="loadError" :retryable="!missing" @retry="load" />
      <LoadingState v-else-if="!team" message="Cargando equipo…" />
    </div>
  </NuxtLayout>
</template>
