<script setup lang="ts">
import type { TournamentDto } from '../../../../server/services/tournaments'
import AdminDialog from '../../../components/admin/AdminDialog.vue'
import AdminTournamentDeleteDialog from '../../../components/admin/AdminTournamentDeleteDialog.vue'
import AppButton from '../../../components/ui/AppButton.vue'
import AppIcon from '../../../components/ui/AppIcon.vue'
import EmptyState from '../../../components/ui/EmptyState.vue'
import ErrorState from '../../../components/ui/ErrorState.vue'
import LoadingState from '../../../components/ui/LoadingState.vue'
import RefreshButton from '../../../components/ui/RefreshButton.vue'
import SectionHeader from '../../../components/ui/SectionHeader.vue'
import { confirmDiscardTeamChanges, useTeamDraftGuard } from '../../../composables/useAdminTeams'
import { useAdminTournaments } from '../../../composables/useAdminTournaments'
import { buildTournamentCreate, describeTournamentIssues, tournamentStatusLabels } from '../../../utils/admin-tournaments'
import { tournamentDate } from '../../../utils/public-tournament'

definePageMeta({ layout: false })
useHead({ title: 'Torneos · El Puig Champions League', meta: [{ name: 'robots', content: 'noindex' }] })

const {
  tournaments, loading, loadError, saveError, saveAction, fieldErrors, saveState, saving, sessionExpired,
  load, save, clearSaveError,
} = useAdminTournaments()
const creating = ref(false)
const deleting = shallowRef<TournamentDto>()
const listHeading = useTemplateRef<HTMLDivElement>('listHeading')
const disabled = computed(() => loading.value || saving.value || !!loadError.value)
const name = ref('')
const validation = ref<ReturnType<typeof describeTournamentIssues>>()
const nameId = useId()
const dirty = computed(() => creating.value && name.value !== '')
const nameError = computed(() => validation.value?.fields.name || fieldErrors.value.name)
useTeamDraftGuard(() => dirty.value, () => saving.value, () => sessionExpired.value)

watch(name, () => {
  validation.value = undefined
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

function beforeLogout() {
  if (dirty.value && !confirmDiscardTeamChanges()) return false
  closeCreate()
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
</script>

<template>
  <NuxtLayout name="admin" :save-state="saveState" :before-logout="beforeLogout">
    <div class="space-y-5">
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div ref="listHeading" tabindex="-1">
          <SectionHeader title="Torneos" subtitle="Crea y configura las ediciones del torneo." />
        </div>
        <div v-if="tournaments" class="flex flex-wrap gap-2">
          <RefreshButton :loading="loading" :disabled="saving" @click="load" />
          <AppButton icon="plus" :disabled="disabled" aria-haspopup="dialog" @click="creating = true">Nuevo torneo</AppButton>
        </div>
      </div>
      <ErrorState v-if="loadError" :message="loadError" :retryable="!tournaments" @retry="load" />
      <LoadingState v-else-if="!tournaments" message="Cargando torneos…" />
      <EmptyState v-else-if="!tournaments.length" message="Todavía no hay torneos. Crea uno para empezar." />
      <ul v-if="tournaments?.length" class="space-y-2" aria-label="Ediciones del torneo">
        <li
          v-for="edition in tournaments" :key="edition.id"
          class="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-panel border border-border bg-card p-4"
        >
          <div class="min-w-0 space-y-1">
            <p class="text-lg font-semibold wrap-anywhere">{{ edition.name }}</p>
            <p class="text-sm text-muted">
              {{ tournamentStatusLabels[edition.status] }}<template v-if="edition.date"> · {{ tournamentDate(edition.date) }}</template>
            </p>
          </div>
          <div class="ml-auto flex shrink-0 gap-2">
            <NuxtLink
              :to="`/admin/torneos/${edition.id}`" :aria-label="`Configurar ${edition.name}`" title="Configurar torneo"
              class="action-surface inline-flex size-11 items-center justify-center rounded-panel border border-border bg-surface text-accent hover:border-accent"
            ><AppIcon name="settings" :size="20" /></NuxtLink>
            <AppButton
              variant="danger" icon="trash" icon-only :disabled="disabled" aria-haspopup="dialog"
              :aria-label="`Eliminar ${edition.name}`" title="Eliminar torneo" @click="openDelete(edition)"
            />
          </div>
        </li>
      </ul>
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
          <AppButton variant="secondary" :disabled="saving" @click="cancelCreate">Cancelar</AppButton>
          <AppButton type="submit" :disabled="saving">{{ saving ? 'Creando…' : 'Crear torneo' }}</AppButton>
        </div>
      </form>
    </AdminDialog>
    <AdminTournamentDeleteDialog
      v-else-if="deleting" :name="deleting.name" :busy="saving" :disabled="disabled"
      :error="saveAction === 'delete' ? saveError : ''"
      @cancel="closeDelete" @confirm="remove" @edit="clearSaveError"
    />
  </NuxtLayout>
</template>
