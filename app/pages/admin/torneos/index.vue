<script setup lang="ts">
import type { TournamentDto } from '../../../../server/services/tournaments'
import AdminDialog from '../../../components/admin/AdminDialog.vue'
import AdminTournamentCard from '../../../components/admin/AdminTournamentCard.vue'
import AdminTournamentDeleteDialog from '../../../components/admin/AdminTournamentDeleteDialog.vue'
import AdminTournamentGrid from '../../../components/admin/AdminTournamentGrid.vue'
import AppButton from '../../../components/ui/AppButton.vue'
import AppIcon from '../../../components/ui/AppIcon.vue'
import RefreshButton from '../../../components/ui/RefreshButton.vue'
import SectionHeader from '../../../components/ui/SectionHeader.vue'
import { confirmDiscardTeamChanges, useTeamDraftGuard } from '../../../composables/useAdminTeams'
import { useAdminTournaments } from '../../../composables/useAdminTournaments'
import {
  buildTournamentCreate, buildTournamentDuplicate, defaultDuplicateName, describeTournamentIssues,
  type AdminTournamentListItem,
} from '../../../utils/admin-tournaments'

definePageMeta({ layout: false })
useHead({ title: 'Torneos · El Puig Champions League', meta: [{ name: 'robots', content: 'noindex' }] })

const {
  tournaments, defaultTournamentId, publicCurrentId, loading, loadError, saveError, saveAction, fieldErrors,
  saveState, saving, sessionExpired, load, save, setActive, clearSaveError,
} = useAdminTournaments()
const creating = ref(false)
const deleting = shallowRef<TournamentDto>()
const selection = shallowRef<AdminTournamentListItem | null>()
const listHeading = useTemplateRef<HTMLDivElement>('listHeading')
const disabled = computed(() => loading.value || saving.value || !!loadError.value)
const hasExplicitSelection = computed(() => tournaments.value?.some(edition => edition.isActive) ?? false)
const selectionTitle = computed(() => selection.value ? 'Marcar como activo' : 'Volver a selección automática')
const name = ref('')
const validation = ref<ReturnType<typeof describeTournamentIssues>>()
const nameId = useId()
const duplicate = shallowRef<AdminTournamentListItem>()
const duplicateName = ref('')
const duplicateDate = ref('')
const duplicateBaseline = ref({ name: '', date: '' })
const duplicateValidation = ref<ReturnType<typeof describeTournamentIssues>>()
const duplicateNameId = useId()
const duplicateDateId = useId()
const duplicateDirty = computed(() => !!duplicate.value
  && (duplicateName.value !== duplicateBaseline.value.name || duplicateDate.value !== duplicateBaseline.value.date))
const dirty = computed(() => (creating.value && name.value !== '') || duplicateDirty.value)
const nameError = computed(() => validation.value?.fields.name || fieldErrors.value.name)
const duplicateNameError = computed(() =>
  duplicateValidation.value?.fields.name || (saveAction.value === 'duplicate' ? fieldErrors.value.name : ''))
const duplicateDateError = computed(() =>
  duplicateValidation.value?.fields.date || (saveAction.value === 'duplicate' ? fieldErrors.value.date : ''))
const duplicateError = computed(() =>
  duplicateValidation.value?.message || (saveAction.value === 'duplicate' ? saveError.value : ''))
useTeamDraftGuard(() => dirty.value, () => saving.value, () => sessionExpired.value)

watch(name, () => {
  validation.value = undefined
  clearSaveError()
})
watch([duplicateName, duplicateDate], () => {
  duplicateValidation.value = undefined
  clearSaveError()
})

function closeCreate() {
  creating.value = false
  name.value = ''
  validation.value = undefined
  clearSaveError()
}

function cancelCreate() {
  if (!saving.value && (!dirty.value || confirmDiscardTeamChanges())) closeCreate()
}

function openDuplicate(edition: AdminTournamentListItem) {
  const initialName = defaultDuplicateName(edition.name)
  duplicate.value = edition
  duplicateBaseline.value = { name: initialName, date: '' }
  duplicateName.value = initialName
  duplicateDate.value = ''
  duplicateValidation.value = undefined
  clearSaveError()
}

function closeDuplicate() {
  duplicate.value = undefined
  duplicateName.value = ''
  duplicateDate.value = ''
  duplicateBaseline.value = { name: '', date: '' }
  duplicateValidation.value = undefined
  clearSaveError()
}

function cancelDuplicate() {
  if (saving.value) return
  if (duplicateDirty.value && !confirmDiscardTeamChanges()) return
  closeDuplicate()
}

function beforeLogout() {
  if (dirty.value && !confirmDiscardTeamChanges()) return false
  closeCreate()
  closeDuplicate()
  return true
}

function openDelete(edition: TournamentDto) {
  clearSaveError()
  deleting.value = edition
}

function closeDelete() {
  deleting.value = undefined
  clearSaveError()
}

function openSelection(edition: AdminTournamentListItem | null) {
  clearSaveError()
  selection.value = edition?.isActive ? null : edition
}

function closeSelection() {
  selection.value = undefined
  clearSaveError()
}

async function confirmSelection() {
  if (selection.value === undefined || disabled.value) return
  if (!await setActive(selection.value?.id ?? null)) return

  closeSelection()
  await nextTick()
  if (document.activeElement === document.body) listHeading.value?.focus()
}

async function remove(confirmName: string) {
  if (!deleting.value || disabled.value) return
  const deleted = await save({ action: 'delete', id: deleting.value.id, confirmName })
  if (!deleted || !('ok' in deleted)) return

  closeDelete()
  await nextTick()
  listHeading.value?.focus()
  await load()
}

async function create() {
  if (!creating.value || saving.value || loading.value || loadError.value) return
  const parsed = buildTournamentCreate(name.value)
  if (!parsed.success) {
    validation.value = describeTournamentIssues(parsed.error.issues)
    return
  }
  const edition = await save({ action: 'create', name: parsed.data.name })
  if (!edition || !('id' in edition)) return

  closeCreate()
  await navigateTo(`/admin/torneos/${edition.id}`)
}

async function duplicateTournament() {
  if (!duplicate.value || saving.value || loading.value || loadError.value) return
  const parsed = buildTournamentDuplicate(duplicateName.value, duplicateDate.value)
  if (!parsed.success) {
    duplicateValidation.value = describeTournamentIssues(parsed.error.issues)
    return
  }
  const edition = await save({ action: 'duplicate', id: duplicate.value.id, body: parsed.data })
  if (!edition || !('id' in edition)) return

  closeDuplicate()
  await navigateTo(`/admin/torneos/${edition.id}`)
}
</script>

<template>
  <NuxtLayout name="admin" :save-state="saveState" :before-logout="beforeLogout">
    <div class="space-y-5">
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div ref="listHeading" tabindex="-1">
          <SectionHeader title="Torneos" subtitle="Configura las ediciones y elige cuál se abre por defecto." />
        </div>
        <div v-if="tournaments" class="flex flex-wrap gap-2">
          <RefreshButton :loading="loading" :disabled="saving" @click="load" />
          <AppButton icon="plus" :disabled="disabled" aria-haspopup="dialog" @click="creating = true">Nuevo torneo</AppButton>
        </div>
      </div>
      <div v-if="hasExplicitSelection" class="flex flex-wrap items-center justify-between gap-2 rounded-panel border border-border bg-surface px-4 py-3">
        <p class="text-sm text-muted">Hay una edición marcada como activa.</p>
        <AppButton variant="secondary" icon="refresh" :disabled="disabled" aria-haspopup="dialog" @click="openSelection(null)">
          Volver a selección automática
        </AppButton>
      </div>
      <AdminTournamentGrid
        :tournaments="tournaments" :error="loadError"
        empty-message="Todavía no hay torneos. Crea uno para empezar." @retry="load"
      >
        <template #default="{ edition }">
          <AdminTournamentCard
            :edition="edition" :default-tournament-id="defaultTournamentId" :public-current-id="publicCurrentId"
          >
            <template #actions>
              <AppButton
                variant="secondary" icon-only :disabled="disabled" :aria-pressed="edition.isActive"
                :aria-label="`Torneo activo: ${edition.name}`" aria-haspopup="dialog"
                :title="edition.isActive ? 'Volver a selección automática' : 'Marcar como activo'"
                @click="openSelection(edition)"
              ><AppIcon name="star" :size="20" :class="{ 'fill-institute-accent text-institute-accent': edition.isActive }" /></AppButton>
              <AppButton
                variant="secondary" icon="copy" icon-only :disabled="disabled" aria-haspopup="dialog"
                :aria-label="`Duplicar ${edition.name}`" title="Duplicar torneo"
                @click="openDuplicate(edition)"
              />
              <NuxtLink
                :to="`/admin/torneos/${edition.id}`" :aria-label="`Configurar ${edition.name}`" title="Configurar torneo"
                class="action-surface inline-flex size-11 items-center justify-center rounded-panel border border-border bg-surface text-accent hover:border-accent"
              ><AppIcon name="settings" :size="20" /></NuxtLink>
              <AppButton
                variant="danger" icon="trash" icon-only :disabled="disabled" aria-haspopup="dialog"
                :aria-label="`Eliminar ${edition.name}`" title="Eliminar torneo" @click="openDelete(edition)"
              />
            </template>
          </AdminTournamentCard>
        </template>
      </AdminTournamentGrid>
    </div>
    <AdminDialog v-if="creating" title="Nuevo torneo" :busy="saving" @cancel="cancelCreate">
      <form class="space-y-4" novalidate @submit.prevent="create">
        <p>La edición se creará en borrador. Puedes completar la configuración después.</p>
        <div class="space-y-1">
          <label :for="nameId" class="block text-sm font-semibold">Nombre del torneo</label>
          <input
            :id="nameId" v-model="name" type="text" required maxlength="100" :disabled="saving"
            :aria-invalid="!!nameError" :aria-describedby="nameError ? `${nameId}-error` : undefined"
            class="min-h-11 w-full min-w-0 rounded-panel border border-border bg-bg px-3 py-2 aria-invalid:border-danger"
          >
          <p v-if="nameError" :id="`${nameId}-error`" class="text-sm text-danger">{{ nameError }}</p>
        </div>
        <p v-if="validation?.message || saveError" role="alert" class="text-sm text-danger">{{ validation?.message || saveError }}</p>
        <div class="flex flex-wrap justify-end gap-2">
          <AppButton variant="secondary" icon="x" :disabled="saving" @click="cancelCreate">Cancelar</AppButton>
          <AppButton type="submit" icon="plus" :disabled="saving">{{ saving ? 'Creando…' : 'Crear torneo' }}</AppButton>
        </div>
      </form>
    </AdminDialog>
    <AdminDialog v-else-if="duplicate" title="Duplicar torneo" :busy="saving" @cancel="cancelDuplicate">
      <form class="space-y-4" novalidate @submit.prevent="duplicateTournament">
        <div class="space-y-2">
          <p class="wrap-anywhere">Se creará una nueva edición en borrador a partir de «{{ duplicate.name }}».</p>
          <p>Se copiarán la puntuación, los desempates, los grupos vacíos, la configuración de eliminatorias, las duraciones, el horario base y el lugar.</p>
          <p>No se copiarán equipos, jugadores, partidos, resultados, campeones, notas, imagen, noticia ni el estado de la pantalla de TV.</p>
          <p class="text-sm text-muted">La nueva edición no cambiará el torneo marcado como activo.</p>
        </div>
        <div class="space-y-1">
          <label :for="duplicateNameId" class="block text-sm font-semibold">Nombre de la nueva edición</label>
          <input
            :id="duplicateNameId" v-model="duplicateName" type="text" required maxlength="100" :disabled="saving"
            :aria-invalid="!!duplicateNameError" :aria-describedby="duplicateNameError ? `${duplicateNameId}-error` : undefined"
            class="min-h-11 w-full min-w-0 rounded-panel border border-border bg-bg px-3 py-2 aria-invalid:border-danger"
          >
          <p v-if="duplicateNameError" :id="`${duplicateNameId}-error`" class="text-sm text-danger">{{ duplicateNameError }}</p>
        </div>
        <div class="space-y-1">
          <label :for="duplicateDateId" class="block text-sm font-semibold">Fecha de la nueva edición (opcional)</label>
          <input
            :id="duplicateDateId" v-model="duplicateDate" type="date" :disabled="saving"
            :aria-invalid="!!duplicateDateError"
            :aria-describedby="duplicateDateError ? `${duplicateDateId}-help ${duplicateDateId}-error` : `${duplicateDateId}-help`"
            class="min-h-11 w-full min-w-0 rounded-panel border border-border bg-bg px-3 py-2 aria-invalid:border-danger"
          >
          <p :id="`${duplicateDateId}-help`" class="text-sm text-muted">No se copia la fecha del torneo original. Si indicas una fecha, el año de la edición se tomará de ella. Puedes dejarla vacía y completarla después.</p>
          <p v-if="duplicateDateError" :id="`${duplicateDateId}-error`" class="text-sm text-danger">{{ duplicateDateError }}</p>
        </div>
        <p v-if="duplicateError" role="alert" class="text-sm text-danger">{{ duplicateError }}</p>
        <div class="flex flex-wrap justify-end gap-2">
          <AppButton variant="secondary" icon="x" :disabled="saving" @click="cancelDuplicate">Cancelar</AppButton>
          <AppButton type="submit" icon="copy" :disabled="saving">{{ saving ? 'Duplicando…' : 'Duplicar torneo' }}</AppButton>
        </div>
      </form>
    </AdminDialog>
    <AdminTournamentDeleteDialog
      v-else-if="deleting" :name="deleting.name" :busy="saving" :disabled="disabled"
      :error="saveAction === 'delete' ? saveError : ''"
      @cancel="closeDelete" @confirm="remove" @edit="clearSaveError"
    />
    <AdminDialog v-else-if="selection !== undefined" :title="selectionTitle" :busy="saving || loading" @cancel="closeSelection">
      <div class="space-y-4">
        <p v-if="selection" class="wrap-anywhere">
          <strong>{{ selection.name }}</strong> será el torneo predeterminado.
          <template v-if="selection.status === 'draft'">El borrador seguirá siendo privado. La web pública mostrará otra edición publicada si existe.</template>
          <template v-else>La web pública mostrará esta edición.</template>
        </p>
        <p v-else>La edición creada más recientemente será la predeterminada. La web pública solo mostrará ediciones publicadas.</p>
        <p v-if="saveAction === 'setActive' && saveError" role="alert" class="text-sm text-danger">{{ saveError }}</p>
        <div class="flex flex-wrap justify-end gap-2">
          <AppButton variant="secondary" icon="x" :disabled="saving || loading" @click="closeSelection">Cancelar</AppButton>
          <AppButton icon="check" :disabled="disabled" @click="confirmSelection">{{ selectionTitle }}</AppButton>
        </div>
      </div>
    </AdminDialog>
  </NuxtLayout>
</template>
