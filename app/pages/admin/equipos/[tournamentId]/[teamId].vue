<script setup lang="ts">
import type { TeamDto } from '../../../../../server/services/teams'
import AdminDialog from '../../../../components/admin/AdminDialog.vue'
import AdminRosterEditor from '../../../../components/admin/AdminRosterEditor.vue'
import AdminTeamCrest from '../../../../components/admin/AdminTeamCrest.vue'
import AdminTeamForm from '../../../../components/admin/AdminTeamForm.vue'
import AppButton from '../../../../components/ui/AppButton.vue'
import AppIcon from '../../../../components/ui/AppIcon.vue'
import RefreshButton from '../../../../components/ui/RefreshButton.vue'
import ErrorState from '../../../../components/ui/ErrorState.vue'
import LoadingState from '../../../../components/ui/LoadingState.vue'
import SectionHeader from '../../../../components/ui/SectionHeader.vue'
import TeamBadge from '../../../../components/ui/TeamBadge.vue'
import { useAdminTeams, useTeamDraftGuard } from '../../../../composables/useAdminTeams'
import {
  buildRosterPayload, buildTeamCreate, buildTeamPatch, describeTeamIssues, isTeamRouteId, rosterChanged,
  rosterDraft, teamForm, type RosterRow, type TeamValidationErrors,
} from '../../../../utils/admin-teams'

definePageMeta({ layout: false, key: route => route.path })
useHead({ title: 'Ficha de equipo · El Puig Champions League', meta: [{ name: 'robots', content: 'noindex' }] })

const route = useRoute()
const tournamentId = String(route.params.tournamentId)
const teamId = String(route.params.teamId)
const listPath = isTeamRouteId(tournamentId) ? `/admin/equipos/${tournamentId}` : '/admin/equipos'
const {
  team, tournament, tournamentSummary, loading, loadError, saveState, saving, saveError, saveMethod, fieldErrors, rosterErrors,
  crestError, crestNotice, crestAction, uploadCrest, removeCrest,
  missing, sessionExpired, load, save, clearSaveErrors,
} = useAdminTeams(tournamentId, teamId)
const original = shallowRef<TeamDto>()
const form = ref(teamForm())
const validation = ref<TeamValidationErrors>()
const rosterValidation = ref<TeamValidationErrors>()
const savedRoster = shallowRef<TeamDto['players']>([])
const roster = ref<RosterRow[]>([])
const deleting = ref(false)
const removingCrest = ref(false)
const dirty = computed(() => {
  const baseline = teamForm(original.value)
  return Object.entries(baseline).some(([field, value]) => form.value[field as keyof typeof baseline] !== value)
})
const canSave = computed(() => !!team.value && !missing.value && !loading.value && !saving.value)
const canCrest = computed(() => !!team.value && !missing.value && !loading.value && !saving.value)
const rosterDirty = computed(() => rosterChanged(roster.value, savedRoster.value))
useTeamDraftGuard(() => dirty.value || rosterDirty.value, () => saving.value, () => sessionExpired.value)

function resetForm(snapshot: TeamDto) {
  original.value = snapshot
  form.value = teamForm(snapshot)
}

function resetRoster(snapshot: TeamDto) {
  savedRoster.value = snapshot.players
  roster.value = rosterDraft(snapshot.players)
}

watch(team, (snapshot) => {
  if (!snapshot) return
  if (!dirty.value) resetForm(snapshot)
  if (!rosterDirty.value) resetRoster(snapshot)
})

watch(form, () => {
  validation.value = undefined
  if (saveMethod.value === 'PATCH') clearSaveErrors()
})

watch(roster, () => {
  rosterValidation.value = undefined
  if (saveMethod.value === 'PUT') clearSaveErrors()
})

async function update() {
  if (!canSave.value || !original.value || !dirty.value) return
  const parsed = buildTeamCreate(form.value)
  if (!parsed.success) {
    validation.value = describeTeamIssues(parsed.error.issues)
    return
  }
  const patch = buildTeamPatch(parsed.data, original.value)
  if (!Object.keys(patch).length) {
    if (team.value) resetForm(team.value)
    return
  }
  const result = await save({ method: 'PATCH', body: patch })
  if (result && 'id' in result) resetForm(result)
}

async function updateRoster() {
  if (!canSave.value || !rosterDirty.value) return
  const parsed = buildRosterPayload(roster.value)
  if (!parsed.success) {
    rosterValidation.value = describeTeamIssues(parsed.issues)
    return
  }
  const result = await save({ method: 'PUT', body: parsed.data })
  if (result && 'id' in result) resetRoster(result)
}

function openRemoveCrest() {
  if (!canCrest.value) return
  removingCrest.value = true
}

function closeRemoveCrest() {
  if (saving.value) return
  removingCrest.value = false
}

async function confirmRemoveCrest() {
  if (!canCrest.value) return
  await removeCrest()
  removingCrest.value = false
}

function openDelete() {
  deleting.value = true
}

function closeDelete() {
  deleting.value = false
  if (saveMethod.value === 'DELETE') clearSaveErrors()
}

async function remove() {
  if (!canSave.value) return
  const result = await save({ method: 'DELETE' })
  if (!result || !('ok' in result)) return

  if (team.value) {
    resetForm(team.value)
    resetRoster(team.value)
  }
  closeDelete()
  await navigateTo(listPath)
}
</script>

<template>
  <NuxtLayout name="admin" :save-state="saveState" :tournament-summary="tournamentSummary">
    <div class="space-y-3">
      <NuxtLink :to="listPath" class="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-accent"><AppIcon name="arrow-left" /> Volver a equipos</NuxtLink>
      <div class="flex flex-wrap items-end justify-between gap-3">
        <div class="flex min-w-0 items-center gap-3 wrap-anywhere">
          <TeamBadge v-if="team" :name="team.name" :src="team.badgePath" :shirt-color="team.shirtColor" size="large" decorative />
          <SectionHeader :title="team?.name ?? 'Ficha de equipo'" :subtitle="tournament?.name" />
        </div>
        <RefreshButton v-if="team" :loading="loading" :disabled="saving" @click="load" />
      </div>
      <ErrorState v-if="loadError" :message="loadError" :retryable="!missing" @retry="load" />
      <LoadingState v-else-if="!team" message="Cargando equipo…" />
      <template v-if="team">
        <AdminTeamCrest
          :name="team.name"
          :badge-path="team.badgePath"
          :shirt-color="team.shirtColor"
          :busy="crestAction"
          :disabled="!canCrest"
          :error="crestError"
          :notice="crestNotice"
          @upload="uploadCrest"
          @remove="openRemoveCrest"
        />
        <div class="space-y-2.5 rounded-panel border border-border bg-surface p-3 sm:p-4">
          <h2 class="font-display text-xl font-bold">Datos del equipo</h2>
          <form novalidate class="space-y-3" @submit.prevent="update">
            <AdminTeamForm v-model="form" :errors="validation?.fields ?? (saveMethod === 'PATCH' ? fieldErrors : {})" :disabled="!canSave" />
            <p v-if="validation?.message || (saveMethod === 'PATCH' && saveError)" role="alert" class="text-sm text-danger">
              {{ validation?.message || saveError }}
            </p>
            <AppButton type="submit" icon="save" :disabled="!canSave || !dirty">{{ saving && saveMethod === 'PATCH' ? 'Guardando…' : 'Guardar datos' }}</AppButton>
          </form>
        </div>
        <div class="space-y-2.5 rounded-panel border border-border bg-surface p-3 sm:p-4">
          <h2 class="font-display text-xl font-bold">Plantilla</h2>
          <form novalidate class="space-y-2.5" @submit.prevent="updateRoster">
            <AdminRosterEditor
              v-model="roster"
              :errors="rosterValidation?.roster ?? (saveMethod === 'PUT' ? rosterErrors : undefined)"
              :disabled="!canSave"
            />
            <p v-if="rosterValidation?.message || (saveMethod === 'PUT' && saveError)" role="alert" class="text-sm text-danger">
              {{ rosterValidation?.message || saveError }}
            </p>
            <AppButton type="submit" icon="save" :disabled="!canSave || !rosterDirty">
              {{ saving && saveMethod === 'PUT' ? 'Guardando…' : 'Guardar plantilla' }}
            </AppButton>
          </form>
        </div>
        <AppButton variant="danger" icon="trash" :disabled="!canSave" @click="openDelete">Eliminar equipo</AppButton>
      </template>
    </div>
    <AdminDialog v-if="removingCrest && team" title="Quitar escudo" :busy="saving" @cancel="closeRemoveCrest">
      <div class="space-y-5">
        <p>¿Quitar el escudo propio de <strong class="wrap-anywhere">{{ team.name }}</strong>? Se perderá el escudo actual y se usará el escudo automático o las iniciales.</p>
        <div class="flex flex-wrap justify-end gap-2">
          <AppButton variant="secondary" icon="x" :disabled="saving" @click="closeRemoveCrest">Cancelar</AppButton>
          <AppButton variant="danger" icon="trash" :disabled="!canCrest" @click="confirmRemoveCrest">
            {{ saving && crestAction === 'remove' ? 'Quitando…' : 'Quitar escudo' }}
          </AppButton>
        </div>
      </div>
    </AdminDialog>
    <AdminDialog v-if="deleting && team" title="Eliminar equipo" :busy="saving" @cancel="closeDelete">
      <div class="space-y-5">
        <p>¿Eliminar <strong class="wrap-anywhere">{{ team.name }}</strong>? También se eliminará permanentemente toda su plantilla.</p>
        <p v-if="saveMethod === 'DELETE' && saveError" role="alert" class="text-sm text-danger">{{ saveError }}</p>
        <div class="flex flex-wrap justify-end gap-2">
          <AppButton variant="secondary" icon="x" :disabled="saving" @click="closeDelete">Cancelar</AppButton>
          <AppButton variant="danger" icon="trash" :disabled="!canSave" @click="remove">{{ saving ? 'Eliminando…' : 'Eliminar equipo' }}</AppButton>
        </div>
      </div>
    </AdminDialog>
  </NuxtLayout>
</template>
