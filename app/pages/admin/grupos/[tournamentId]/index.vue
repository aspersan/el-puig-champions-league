<script setup lang="ts">
import type { GroupDto } from '../../../../../server/services/groups'
import AdminDialog from '../../../../components/admin/AdminDialog.vue'
import AdminGroupCard from '../../../../components/admin/AdminGroupCard.vue'
import AppButton from '../../../../components/ui/AppButton.vue'
import EmptyState from '../../../../components/ui/EmptyState.vue'
import ErrorState from '../../../../components/ui/ErrorState.vue'
import LoadingState from '../../../../components/ui/LoadingState.vue'
import SectionHeader from '../../../../components/ui/SectionHeader.vue'
import { useAdminGroups } from '../../../../composables/useAdminGroups'
import { confirmDiscardTeamChanges, useTeamDraftGuard } from '../../../../composables/useAdminTeams'
import { buildGroupName, describeGroupIssues } from '../../../../utils/admin-groups'

definePageMeta({ layout: false, key: route => route.path })
useHead({ title: 'Grupos · El Puig Champions League', meta: [{ name: 'robots', content: 'noindex' }] })

type Dialog = { kind: 'name'; group?: GroupDto }
  | { kind: 'delete'; group: GroupDto }

const tournamentId = String(useRoute().params.tournamentId)
const {
  tournament, tournamentSummary, membership, locks, loading, missing, sessionExpired,
  saveState, saving, loadError, saveError, clearSaveError, load, save,
} = useAdminGroups(tournamentId)
const dialog = shallowRef<Dialog>()
const name = ref('')
const validation = ref('')
const busy = saving
const disabled = computed(() => busy.value || loading.value || missing.value)
const dirty = computed(() => dialog.value?.kind === 'name' && name.value !== (dialog.value.group?.name ?? ''))
useTeamDraftGuard(() => dirty.value, () => busy.value, () => sessionExpired.value)

watch(name, () => {
  validation.value = ''
  clearSaveError()
})

function open(next: Dialog) {
  validation.value = ''
  clearSaveError()
  if (next.kind === 'name') name.value = next.group?.name ?? ''
  dialog.value = next
}

function cancel() {
  if (!busy.value && (!dirty.value || confirmDiscardTeamChanges())) {
    dialog.value = undefined
    clearSaveError()
  }
}

async function afterSave(saved: boolean) {
  if (!saved) return
  dialog.value = undefined
  await load()
}

async function saveName() {
  if (disabled.value || dialog.value?.kind !== 'name') return
  const parsed = buildGroupName(name.value)
  if (!parsed.success) {
    validation.value = describeGroupIssues(parsed.error.issues)
    return
  }
  const group = dialog.value.group
  await afterSave(await save(group
    ? { action: 'rename', groupId: group.id, body: parsed.data }
    : { action: 'create', body: parsed.data }))
}

async function deleteGroup() {
  if (disabled.value || dialog.value?.kind !== 'delete' || locks.value.groups.has(dialog.value.group.id)) return
  await afterSave(await save({ action: 'delete', groupId: dialog.value.group.id }))
}
</script>

<template>
  <NuxtLayout name="admin" :save-state="saveState" :tournament-summary="tournamentSummary">
    <div class="space-y-5">
      <NuxtLink to="/admin/grupos" class="inline-flex min-h-11 items-center text-sm font-semibold text-accent">← Cambiar torneo</NuxtLink>
      <div class="flex flex-wrap items-end justify-between gap-4">
        <SectionHeader title="Grupos" :subtitle="tournament?.name" />
        <div v-if="membership" class="flex flex-wrap gap-2">
          <AppButton variant="secondary" :disabled="busy || loading || missing" @click="load">
            {{ loading ? 'Actualizando…' : 'Actualizar' }}
          </AppButton>
          <AppButton :disabled="disabled" @click="open({ kind: 'name' })">Crear grupo</AppButton>
        </div>
      </div>
      <ErrorState v-if="loadError" :message="loadError" :retryable="!membership && !missing" @retry="load" />
      <LoadingState v-else-if="!membership" message="Cargando grupos…" />
      <template v-if="membership">
        <EmptyState v-if="!membership.groups.length" message="Todavía no hay grupos." />
        <div class="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <div v-if="membership.groups.length" class="grid min-w-0 gap-4 xl:grid-cols-2">
            <AdminGroupCard
              v-for="group in membership.groups"
              :key="group.id"
              :group="group"
              :teams="group.teams"
              :locked-teams="locks.teams"
              :locked-group="locks.groups.has(group.id)"
              :disabled="disabled"
              @rename="open({ kind: 'name', group })"
              @delete="open({ kind: 'delete', group })"
            />
          </div>
          <AdminGroupCard
            :class="{ 'lg:col-span-2': !membership.groups.length }"
            :teams="membership.unassignedTeams"
            :locked-teams="locks.teams"
            :disabled="disabled"
          />
        </div>
      </template>
    </div>

    <AdminDialog v-if="dialog?.kind === 'name'" :title="dialog.group ? 'Cambiar nombre' : 'Crear grupo'" :busy="busy" @cancel="cancel">
      <form class="space-y-4" novalidate @submit.prevent="saveName">
        <div class="space-y-1">
          <label for="admin-group-name" class="block text-sm font-semibold">Nombre del grupo</label>
          <input
            id="admin-group-name"
            v-model="name"
            required
            :disabled="disabled"
            :aria-invalid="!!(validation || saveError)"
            :aria-describedby="validation || saveError ? 'admin-group-name-error' : undefined"
            class="min-h-11 w-full rounded-panel border border-border bg-bg px-3 py-2 aria-invalid:border-danger"
          >
          <p v-if="validation || saveError" id="admin-group-name-error" role="alert" class="text-sm text-danger">{{ validation || saveError }}</p>
        </div>
        <div class="flex flex-wrap justify-end gap-2">
          <AppButton variant="secondary" :disabled="busy" @click="cancel">Cancelar</AppButton>
          <AppButton type="submit" :disabled="disabled || !dirty">{{ saving ? 'Guardando…' : dialog.group ? 'Guardar nombre' : 'Crear grupo' }}</AppButton>
        </div>
      </form>
    </AdminDialog>

    <AdminDialog v-else-if="dialog?.kind === 'delete'" title="Eliminar grupo" :busy="busy" @cancel="cancel">
      <div class="space-y-4">
        <p class="wrap-anywhere">¿Eliminar <strong>{{ dialog.group.name }}</strong>? Sus equipos seguirán inscritos y quedarán sin grupo.</p>
        <p v-if="saveError" role="alert" class="text-sm text-danger">{{ saveError }}</p>
        <div class="flex flex-wrap justify-end gap-2">
          <AppButton variant="secondary" :disabled="busy" @click="cancel">Cancelar</AppButton>
          <AppButton variant="danger" :disabled="disabled || locks.groups.has(dialog.group.id)" @click="deleteGroup">Eliminar grupo</AppButton>
        </div>
      </div>
    </AdminDialog>
  </NuxtLayout>
</template>
