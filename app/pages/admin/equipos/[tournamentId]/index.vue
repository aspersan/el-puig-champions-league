<script setup lang="ts">
import AdminDialog from '../../../../components/admin/AdminDialog.vue'
import AdminRosterEditor from '../../../../components/admin/AdminRosterEditor.vue'
import AdminTeamForm from '../../../../components/admin/AdminTeamForm.vue'
import AdminTournamentSwitcher from '../../../../components/admin/AdminTournamentSwitcher.vue'
import AppButton from '../../../../components/ui/AppButton.vue'
import AppIcon from '../../../../components/ui/AppIcon.vue'
import EmptyState from '../../../../components/ui/EmptyState.vue'
import ErrorState from '../../../../components/ui/ErrorState.vue'
import LoadingState from '../../../../components/ui/LoadingState.vue'
import RefreshButton from '../../../../components/ui/RefreshButton.vue'
import SectionHeader from '../../../../components/ui/SectionHeader.vue'
import ShirtIcon from '../../../../components/ui/ShirtIcon.vue'
import TeamBadge from '../../../../components/ui/TeamBadge.vue'
import { confirmDiscardTeamChanges, useAdminTeams, useTeamDraftGuard } from '../../../../composables/useAdminTeams'
import {
  buildRosterPayload, buildTeamCreate, describeTeamIssues, filterTeams, teamForm, withInitialRoster,
  type RosterRow, type TeamValidationErrors,
} from '../../../../utils/admin-teams'

definePageMeta({ layout: false, key: route => route.path })
useHead({ title: 'Equipos · El Puig Champions League', meta: [{ name: 'robots', content: 'noindex' }] })

const tournamentId = String(useRoute().params.tournamentId)
const {
  teams, tournament, tournamentSummary, loading, loadError, saveState, saving, saveError,
  fieldErrors, rosterErrors, missing, tournamentUnavailable, sessionExpired, load, save, clearSaveErrors,
} = useAdminTeams(tournamentId)
const query = ref('')
const filtered = computed(() => filterTeams(teams.value ?? [], query.value))
const creating = ref(false)
const form = ref(teamForm())
const roster = ref<RosterRow[]>([])
const rosterOpen = ref(false)
const rosterId = useId()
const validation = ref<TeamValidationErrors>()
const dirty = computed(() => creating.value && (roster.value.length > 0 || Object.values(form.value).some(value => value !== '')))
useTeamDraftGuard(() => dirty.value, () => saving.value, () => sessionExpired.value)

watch([form, roster], () => {
  validation.value = undefined
  clearSaveErrors()
})

function openCreate() {
  form.value = teamForm()
  roster.value = []
  rosterOpen.value = false
  creating.value = true
}

function cancelCreate() {
  if (!dirty.value || confirmDiscardTeamChanges()) creating.value = false
}

async function create() {
  if (saving.value || loading.value || missing.value) return
  const parsed = buildTeamCreate(form.value)
  const initialRoster = buildRosterPayload(roster.value)
  if (!parsed.success || !initialRoster.success) {
    validation.value = describeTeamIssues([
      ...(parsed.success ? [] : parsed.error.issues),
      ...(initialRoster.success ? [] : initialRoster.issues),
    ])
    if (!initialRoster.success) rosterOpen.value = true
    return
  }
  const result = await save({ method: 'POST', body: withInitialRoster(parsed.data, initialRoster.data) })
  if (rosterErrors.value) rosterOpen.value = true
  if (!result || !('id' in result)) return
  creating.value = false
  await navigateTo(`/admin/equipos/${tournamentId}/${result.id}`)
}
</script>

<template>
  <NuxtLayout name="admin" :save-state="saveState" :tournament-summary="tournamentSummary">
    <div class="space-y-5">
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div class="min-w-0 space-y-2">
          <SectionHeader title="Equipos" />
          <AdminTournamentSwitcher
            section="equipos" :tournament-id="tournamentId" :name="tournament?.name"
            :unavailable="tournamentUnavailable" :disabled="saving" @session-expired="sessionExpired = true"
          />
        </div>
        <div v-if="teams" class="flex flex-wrap gap-2">
          <RefreshButton :loading="loading" :disabled="saving" @click="load" />
          <AppButton variant="secondary" icon="file-up" :disabled="loading || saving || missing" @click="navigateTo(`/admin/equipos/${tournamentId}/importar`)">
            Importar CSV
          </AppButton>
          <AppButton icon="plus" :disabled="loading || saving || missing" @click="openCreate">Nuevo equipo</AppButton>
        </div>
      </div>
      <ErrorState v-if="loadError && !tournamentUnavailable" :message="loadError" :retryable="!missing" @retry="load" />
      <LoadingState v-else-if="!teams && !tournamentUnavailable" message="Cargando equipos…" />
      <EmptyState v-if="teams && !teams.length" message="Todavía no hay equipos en este torneo." />
      <template v-if="teams?.length">
        <div class="max-w-sm space-y-1">
          <label for="team-search" class="block text-sm font-semibold">Buscar por nombre</label>
          <input id="team-search" v-model="query" type="search" class="min-h-11 w-full rounded-panel border border-border bg-bg px-3 py-2">
        </div>
        <EmptyState v-if="!filtered.length" message="No hay equipos que coincidan con la búsqueda." />
        <ul v-else class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4" aria-label="Equipos inscritos">
          <li v-for="item in filtered" :key="item.id" class="min-w-0">
            <NuxtLink
              :to="`/admin/equipos/${tournamentId}/${item.id}`"
              :aria-label="`Gestionar ${item.name}`"
              class="group flex h-full flex-col gap-4 rounded-panel border border-border bg-linear-to-b from-card to-surface p-4 hover:border-accent focus-visible:border-accent"
            >
              <span class="flex items-start gap-3">
                <TeamBadge :name="item.name" :src="item.badgePath" :shirt-color="item.shirtColor" decorative />
                <span class="min-w-0">
                  <span class="block font-display text-2xl leading-tight font-bold wrap-anywhere">{{ item.name }}</span>
                  <span v-if="item.shirtColor || item.cycle" class="mt-1 flex items-start gap-1.5 text-sm leading-[1.25em] text-muted">
                    <ShirtIcon v-if="item.shirtColor" :color="item.shirtColor" />
                    <span v-if="item.cycle" class="min-w-0 wrap-anywhere">{{ item.cycle }}</span>
                  </span>
                </span>
              </span>
              <span class="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs">
                <span class="inline-flex items-center gap-1.5 text-muted">
                  <AppIcon name="users" :size="16" />
                  {{ item.playerCount }} {{ item.playerCount === 1 ? 'jugador' : 'jugadores' }}
                </span>
                <span class="inline-flex items-center gap-1.5 font-semibold text-accent group-hover:text-fg">
                  Gestionar <AppIcon name="arrow-right" :size="16" />
                </span>
              </span>
            </NuxtLink>
          </li>
        </ul>
      </template>
    </div>
    <AdminDialog v-if="creating" title="Nuevo equipo" :busy="saving" @cancel="cancelCreate">
      <form novalidate class="space-y-5" @submit.prevent="create">
        <AdminTeamForm v-model="form" :errors="validation?.fields ?? fieldErrors" :disabled="saving" />
        <div class="space-y-3">
          <AppButton variant="secondary" :aria-expanded="rosterOpen" :aria-controls="rosterId" @click="rosterOpen = !rosterOpen">
            Plantilla inicial (opcional)
          </AppButton>
          <div v-show="rosterOpen" :id="rosterId">
            <AdminRosterEditor v-model="roster" :errors="validation?.roster ?? rosterErrors" :disabled="saving" />
          </div>
        </div>
        <p v-if="validation?.message || saveError" role="alert" class="text-sm text-danger">{{ validation?.message || saveError }}</p>
        <div class="flex flex-wrap justify-end gap-2">
          <AppButton variant="secondary" icon="x" :disabled="saving" @click="cancelCreate">Cancelar</AppButton>
          <AppButton type="submit" icon="plus" :disabled="saving || missing">{{ saving ? 'Guardando…' : 'Crear equipo' }}</AppButton>
        </div>
      </form>
    </AdminDialog>
  </NuxtLayout>
</template>
