<script setup lang="ts">
import type { TournamentDto } from '../../../../../server/services/tournaments'
import AdminDialog from '../../../../components/admin/AdminDialog.vue'
import AdminTournamentDeleteDialog from '../../../../components/admin/AdminTournamentDeleteDialog.vue'
import AdminTournamentForm from '../../../../components/admin/AdminTournamentForm.vue'
import AppButton from '../../../../components/ui/AppButton.vue'
import AppIcon from '../../../../components/ui/AppIcon.vue'
import ErrorState from '../../../../components/ui/ErrorState.vue'
import LoadingState from '../../../../components/ui/LoadingState.vue'
import RefreshButton from '../../../../components/ui/RefreshButton.vue'
import SectionHeader from '../../../../components/ui/SectionHeader.vue'
import { confirmDiscardTeamChanges, useTeamDraftGuard } from '../../../../composables/useAdminTeams'
import { useAdminTournaments } from '../../../../composables/useAdminTournaments'
import {
  buildTournamentPatch, describeTournamentIssues, knockoutSettingsLockedMessage, tournamentCloseBlock,
  tournamentForm, tournamentFormChanged, tournamentResult, tournamentStatusLabels,
} from '../../../../utils/admin-tournaments'
import { tournamentDate } from '../../../../utils/public-tournament'

definePageMeta({ layout: false, key: route => route.path })
useHead({ title: 'Configuración del torneo · El Puig Champions League', meta: [{ name: 'robots', content: 'noindex' }] })

const tournamentId = String(useRoute().params.tournamentId)
const {
  tournament, matches, loading, missing, sessionExpired, loadError, saveError, saveAction, fieldErrors,
  saveState, saving, clearSaveError, load, save,
} = useAdminTournaments(tournamentId)

const form = ref<ReturnType<typeof tournamentForm>>()
const baseline = shallowRef<TournamentDto>()
const validation = ref<ReturnType<typeof describeTournamentIssues>>()
const dialog = ref<'delete' | 'finish' | 'reopen'>()
const dirty = computed(() => !!form.value && !!baseline.value && tournamentFormChanged(form.value, baseline.value))
const disabled = computed(() => !tournament.value || loading.value || saving.value || !!loadError.value)
const knockoutLocked = computed(() => matches.value?.some(match => match.stage !== 'group') ?? false)
const closeBlock = computed(() => matches.value ? tournamentCloseBlock(matches.value) : 'Carga los partidos del torneo.')
const result = computed(() => tournament.value && matches.value && tournamentResult(tournament.value, matches.value))
const tournamentSummary = computed(() => tournament.value
  ? [tournament.value.name, tournamentDate(tournament.value.date)].filter(Boolean).join(' · ')
  : undefined,
)
useTeamDraftGuard(() => dirty.value, () => saving.value, () => sessionExpired.value)

function resetForm(edition: TournamentDto) {
  baseline.value = edition
  form.value = tournamentForm(edition)
}

watch(tournament, (edition) => {
  if (edition && !dirty.value) resetForm(edition)
})
watch(form, () => {
  validation.value = undefined
  if (saveAction.value === 'settings') clearSaveError()
})

function discard() {
  if (tournament.value && confirmDiscardTeamChanges()) resetForm(tournament.value)
}

function beforeLogout() {
  if (!dirty.value) return true
  if (!confirmDiscardTeamChanges()) return false
  if (tournament.value) resetForm(tournament.value)
  return true
}

async function saveSettings() {
  if (disabled.value || !form.value || !baseline.value || !dirty.value) return
  const parsed = buildTournamentPatch(form.value, baseline.value)
  if (!parsed.success) {
    validation.value = describeTournamentIssues(parsed.error.issues)
    return
  }
  if (!parsed.data) {
    if (tournament.value) resetForm(tournament.value)
    return
  }
  const edition = await save({ action: 'settings', body: parsed.data })
  if (!edition || !('id' in edition)) return

  resetForm(edition)
  await load()
}

function openDialog(kind: NonNullable<typeof dialog.value>) {
  clearSaveError()
  dialog.value = kind
}

function cancelDialog() {
  if (saving.value) return
  dialog.value = undefined
  clearSaveError()
}

async function remove(confirmName: string) {
  if (!tournament.value || disabled.value || dialog.value !== 'delete') return
  const deleted = await save({ action: 'delete', id: tournament.value.id, confirmName })
  if (!deleted || !('ok' in deleted)) return

  if (tournament.value) resetForm(tournament.value)
  cancelDialog()
  await navigateTo('/admin/torneos')
}

async function finish() {
  if (disabled.value || dirty.value || closeBlock.value || tournament.value?.status !== 'in_progress' || dialog.value !== 'finish') return
  const edition = await save({ action: 'finish' })
  if (!edition || !('id' in edition)) return

  cancelDialog()
  await load()
}

async function reopen() {
  if (disabled.value || tournament.value?.status !== 'finished' || dialog.value !== 'reopen') return
  const edition = await save({ action: 'reopen' })
  if (!edition || !('id' in edition)) return

  cancelDialog()
  await load()
}
</script>

<template>
  <NuxtLayout name="admin" :save-state="saveState" :tournament-summary="tournamentSummary" :before-logout="beforeLogout">
    <div class="space-y-5">
      <NuxtLink to="/admin/torneos" class="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-accent"><AppIcon name="arrow-left" /> Volver a torneos</NuxtLink>
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div class="min-w-0 wrap-anywhere">
          <SectionHeader title="Configuración del torneo" :subtitle="tournament?.name" />
        </div>
        <RefreshButton v-if="tournament" :loading="loading" :disabled="saving" @click="load" />
      </div>
      <ErrorState v-if="loadError" :message="loadError" :retryable="!missing && !tournament" @retry="load" />
      <LoadingState v-else-if="!tournament" message="Cargando el torneo…" />

      <template v-if="tournament && form">
        <section class="space-y-3 rounded-panel border border-border bg-surface p-4 sm:p-5" aria-labelledby="tournament-status">
          <h2 id="tournament-status" class="font-display text-2xl font-bold">Estado: {{ tournamentStatusLabels[tournament.status] }}</h2>
          <p v-if="tournament.status === 'draft'" class="text-sm text-muted">El borrador solo es visible en administración. Publica el torneo desde Calendario.</p>
          <p v-else-if="tournament.status === 'finished'" class="text-sm text-muted">La edición sigue visible en la web pública y se puede corregir.</p>
          <dl v-if="result?.champion || result?.runnerUp" class="flex flex-wrap gap-x-6 gap-y-2 text-sm">
            <div v-if="result.champion" class="min-w-0"><dt class="text-muted">Campeón</dt><dd class="font-semibold wrap-anywhere">{{ result.champion }}</dd></div>
            <div v-if="result.runnerUp" class="min-w-0"><dt class="text-muted">Subcampeón</dt><dd class="font-semibold wrap-anywhere">{{ result.runnerUp }}</dd></div>
          </dl>
          <nav class="flex flex-wrap gap-x-4" aria-label="Gestionar esta edición">
            <NuxtLink
              v-for="{ path, label } in [
                { path: 'equipos', label: 'Equipos' }, { path: 'grupos', label: 'Grupos' },
                { path: 'calendario', label: 'Calendario' }, { path: 'eliminatorias', label: 'Eliminatorias' },
              ]"
              :key="path" :to="`/admin/${path}/${tournament.id}`"
              class="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-accent"
            >{{ label }} <AppIcon name="arrow-right" /></NuxtLink>
          </nav>
          <template v-if="tournament.status === 'in_progress'">
            <p v-if="closeBlock" class="text-sm text-muted">{{ closeBlock }}</p>
            <p v-else-if="dirty" class="text-sm text-muted">Guarda o descarta los cambios antes de finalizar el torneo.</p>
            <AppButton
              variant="secondary" icon="flag" :disabled="disabled || !!closeBlock || dirty"
              aria-haspopup="dialog" @click="openDialog('finish')"
            >Finalizar torneo</AppButton>
          </template>
          <template v-else-if="tournament.status === 'finished'">
            <AppButton
              variant="secondary" icon="rotate-ccw" :disabled="disabled"
              aria-haspopup="dialog" @click="openDialog('reopen')"
            >Reabrir torneo</AppButton>
          </template>
        </section>

        <AdminTournamentForm
          v-model="form" :errors="validation?.fields ?? (saveAction === 'settings' ? fieldErrors : {})"
          :error="validation?.message || (saveAction === 'settings' ? saveError : '')"
          :tiebreakers="tournament.tiebreakers" :knockout-locked="knockoutLocked"
          :disabled="disabled" :saving="saving && saveAction === 'settings'" :dirty="dirty"
          @save="saveSettings" @discard="discard"
        >
          <template #knockout-lock>{{ knockoutSettingsLockedMessage }} Para cambiarla, primero hay que eliminar el cuadro.</template>
        </AdminTournamentForm>

        <section class="border-t border-border pt-5">
          <AppButton variant="danger" icon="trash" :disabled="disabled" aria-haspopup="dialog" @click="openDialog('delete')">Eliminar torneo</AppButton>
        </section>
      </template>
    </div>
    <AdminTournamentDeleteDialog
      v-if="tournament && dialog === 'delete'" :name="tournament.name" :busy="saving" :disabled="disabled"
      :error="saveAction === 'delete' ? saveError : ''"
      @cancel="cancelDialog" @confirm="remove" @edit="clearSaveError"
    />
    <AdminDialog v-else-if="dialog === 'finish'" title="Finalizar torneo" :busy="saving" @cancel="cancelDialog">
      <div class="space-y-4">
        <p>¿Finalizar el torneo? La edición seguirá visible en la web pública y se podrá corregir.</p>
        <p v-if="saveAction === 'finish' && saveError" role="alert" class="text-sm text-danger">{{ saveError }}</p>
        <div class="flex flex-wrap justify-end gap-2">
          <AppButton variant="secondary" icon="x" :disabled="saving" @click="cancelDialog">Cancelar</AppButton>
          <AppButton icon="flag" :disabled="disabled || !!closeBlock || dirty" @click="finish">{{ saving ? 'Guardando…' : 'Finalizar torneo' }}</AppButton>
        </div>
      </div>
    </AdminDialog>
    <AdminDialog v-else-if="dialog === 'reopen'" title="Reabrir torneo" :busy="saving" @cancel="cancelDialog">
      <div class="space-y-4">
        <p>¿Reabrir el torneo? Volverá a estar «En curso» y podrás finalizarlo de nuevo.</p>
        <p v-if="saveAction === 'reopen' && saveError" role="alert" class="text-sm text-danger">{{ saveError }}</p>
        <div class="flex flex-wrap justify-end gap-2">
          <AppButton variant="secondary" icon="x" :disabled="saving" @click="cancelDialog">Cancelar</AppButton>
          <AppButton variant="secondary" icon="rotate-ccw" :disabled="disabled" @click="reopen">{{ saving ? 'Guardando…' : 'Reabrir torneo' }}</AppButton>
        </div>
      </div>
    </AdminDialog>
  </NuxtLayout>
</template>
