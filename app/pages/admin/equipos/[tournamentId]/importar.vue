<script setup lang="ts">
import AdminDialog from '../../../../components/admin/AdminDialog.vue'
import AdminTeamImportPreview from '../../../../components/admin/AdminTeamImportPreview.vue'
import AppButton from '../../../../components/ui/AppButton.vue'
import AppIcon from '../../../../components/ui/AppIcon.vue'
import RefreshButton from '../../../../components/ui/RefreshButton.vue'
import EmptyState from '../../../../components/ui/EmptyState.vue'
import ErrorState from '../../../../components/ui/ErrorState.vue'
import LoadingState from '../../../../components/ui/LoadingState.vue'
import SectionHeader from '../../../../components/ui/SectionHeader.vue'
import { useAdminTeamImport } from '../../../../composables/useAdminTeamImport'
import { confirmDiscardTeamChanges, useTeamDraftGuard } from '../../../../composables/useAdminTeams'
import { isTeamRouteId } from '../../../../utils/admin-teams'

definePageMeta({ layout: false, key: route => route.path })
useHead({ title: 'Importar CSV · El Puig Champions League', meta: [{ name: 'robots', content: 'noindex' }] })

const tournamentId = String(useRoute().params.tournamentId)
const listPath = isTeamRouteId(tournamentId) ? `/admin/equipos/${tournamentId}` : '/admin/equipos'
const {
  saveState, saving, tournament, tournamentError, tournamentMissing, loadTournament, sessionExpired,
  selection, firstWordOnly, state, completed, busy, canApply, refresh, selectFile, changeOption, apply, clearSelection,
} = useAdminTeamImport(tournamentId)
const confirming = ref(false)
useTeamDraftGuard(() => !!selection.value, () => saving.value, () => sessionExpired.value)

function chooseFile(event: Event) {
  if (!(event.target instanceof HTMLInputElement)) return
  const file = event.target.files?.[0]
  event.target.value = ''
  if (file) void selectFile(file)
}

function toggleFirstWord(event: Event) {
  if (event.target instanceof HTMLInputElement) void changeOption(event.target.checked)
}

function beforeLogout() {
  if (selection.value && !confirmDiscardTeamChanges()) return false
  clearSelection()
  confirming.value = false
  return true
}

async function confirmApply() {
  if (!confirming.value || !canApply.value) return
  await apply()
  confirming.value = false
}
</script>

<template>
  <NuxtLayout name="admin" :save-state="saveState" :tournament-summary="tournament?.name" :before-logout="beforeLogout">
    <div class="min-w-0 space-y-5">
      <NuxtLink v-if="!completed" :to="listPath" class="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-accent"><AppIcon name="arrow-left" /> Volver a equipos</NuxtLink>
      <SectionHeader title="Importar CSV" :subtitle="tournament?.name" class="wrap-anywhere" />
      <ErrorState v-if="tournamentError" :message="tournamentError" :retryable="!tournamentMissing" @retry="loadTournament" />
      <LoadingState v-else-if="!tournament" message="Cargando torneo…" />
      <template v-else>
        <section v-if="completed" class="space-y-2 rounded-panel border border-success/50 bg-surface p-4 sm:p-6" role="status">
          <h2 class="font-display text-3xl font-bold text-success">Importación completada</h2>
          <p>Equipos importados: {{ completed.importedTeamCount }} · Jugadores importados: {{ completed.importedPlayerCount }}</p>
          <NuxtLink :to="listPath" class="inline-flex min-h-11 items-center text-sm font-semibold text-accent">Volver a equipos</NuxtLink>
        </section>
        <section class="min-w-0 space-y-4 rounded-panel border border-border bg-surface p-4 sm:p-6">
          <div class="min-w-0 space-y-2">
            <label for="team-import-file" class="block font-semibold">Archivo CSV</label>
            <p id="team-import-help" class="text-sm text-muted">Selecciona el CSV de Google Forms en UTF-8. Máximo 256 KiB y 100 equipos por importación.</p>
            <input
              id="team-import-file"
              type="file"
              accept=".csv,text/csv"
              aria-describedby="team-import-help"
              :disabled="saving"
              class="block min-h-11 w-full min-w-0 max-w-lg rounded-panel border border-border bg-card px-2 py-1 text-sm file:mr-2 file:min-h-8 file:rounded-panel file:border-0 file:bg-primary file:px-2 file:text-sm file:font-semibold file:text-on-primary"
              @change="chooseFile"
            >
            <p v-if="selection" class="text-sm text-muted wrap-anywhere">Archivo seleccionado: {{ selection.name }}</p>
          </div>
          <label class="flex min-h-11 items-center gap-2 font-semibold">
            <input type="checkbox" class="size-4 shrink-0 accent-primary" :checked="firstWordOnly" :disabled="saving" @change="toggleFirstWord">
            Solo el primer nombre
          </label>
          <RefreshButton :loading="busy" :disabled="!selection || saving" @click="refresh()" />
        </section>
        <LoadingState v-if="busy" :message="state.status === 'reading' ? 'Leyendo el archivo…' : 'Preparando la vista previa…'" />
        <ErrorState v-if="state.error" :message="state.error" />
        <p v-if="state.report && state.status === 'error'" class="text-sm text-muted">Se muestra la última vista previa. Pulsa Actualizar para volver a habilitar la importación si no hay errores.</p>
        <AdminTeamImportPreview v-if="state.report" :report="state.report" />
        <EmptyState v-else-if="!selection && !completed" message="Selecciona un archivo CSV para ver la vista previa." />
        <AppButton icon="file-up" :disabled="!canApply" @click="confirming = true">Importar</AppButton>
      </template>
    </div>
    <AdminDialog v-if="confirming && tournament && state.report" title="Confirmar importación" :busy="saving" @cancel="confirming = false">
      <div class="space-y-5 wrap-anywhere">
        <p>¿Importar el lote en <strong>{{ tournament.name }}</strong>?</p>
        <p>Equipos: {{ state.report.counts.teams }} · Jugadores: {{ state.report.counts.players }}</p>
        <div class="flex flex-wrap justify-end gap-2">
          <AppButton variant="secondary" icon="x" :disabled="saving" @click="confirming = false">Cancelar</AppButton>
          <AppButton icon="file-up" :disabled="!canApply" @click="confirmApply">{{ saving ? 'Importando…' : 'Confirmar importación' }}</AppButton>
        </div>
      </div>
    </AdminDialog>
  </NuxtLayout>
</template>
