<script setup lang="ts">
import type { GroupDto, GroupTeamDto } from '../../../../../server/services/groups'
import type { DrawAssignmentInput } from '../../../../../server/validation/group'
import AdminDialog from '../../../../components/admin/AdminDialog.vue'
import AdminDrawPreview from '../../../../components/admin/AdminDrawPreview.vue'
import AdminGroupCard from '../../../../components/admin/AdminGroupCard.vue'
import AdminTournamentSwitcher from '../../../../components/admin/AdminTournamentSwitcher.vue'
import AppButton from '../../../../components/ui/AppButton.vue'
import AppIcon from '../../../../components/ui/AppIcon.vue'
import RefreshButton from '../../../../components/ui/RefreshButton.vue'
import EmptyState from '../../../../components/ui/EmptyState.vue'
import ErrorState from '../../../../components/ui/ErrorState.vue'
import LoadingState from '../../../../components/ui/LoadingState.vue'
import SectionHeader from '../../../../components/ui/SectionHeader.vue'
import { useAdminGroups } from '../../../../composables/useAdminGroups'
import { confirmDiscardTeamChanges, useTeamDraftGuard } from '../../../../composables/useAdminTeams'
import { buildGroupName, decideTeamDrop, describeGroupError, describeGroupIssues, resolveDrawPreview } from '../../../../utils/admin-groups'

definePageMeta({ layout: false, key: route => route.path })
useHead({ title: 'Grupos · El Puig Champions League', meta: [{ name: 'robots', content: 'noindex' }] })

type Dialog = { kind: 'name'; group?: GroupDto }
  | { kind: 'delete'; group: GroupDto }
  | { kind: 'draw' }

const teamDragType = 'application/x-el-puig-team'
const tournamentId = String(useRoute().params.tournamentId)
const {
  tournament, tournamentSummary, membership, locks, loading, previewing, missing, tournamentUnavailable, sessionExpired,
  saveState, saving, loadError, saveError, clearSaveError, load, preview, save,
} = useAdminGroups(tournamentId)
const dialog = shallowRef<Dialog>()
const name = ref('')
const validation = ref('')
const draggedTeam = shallowRef<{ team: GroupTeamDto; fromGroupId: number | null }>()
const dropTarget = ref<number | null>()
const pendingDrop = shallowRef<{ team: GroupTeamDto; groupId: number | null }>()
const assignments = shallowRef<DrawAssignmentInput[]>()
const draw = computed(() => membership.value && assignments.value
  ? resolveDrawPreview(membership.value, assignments.value)
  : null,
)
const busy = computed(() => saving.value || previewing.value)
const disabled = computed(() => busy.value || loading.value || missing.value)
const dragDisabled = computed(() => disabled.value || !!dialog.value)
const drawBlocked = computed(() => {
  if (!membership.value?.groups.length) return describeGroupError({ error: 'no_groups' }, 'preview')
  if (!membership.value.unassignedTeams.length && !membership.value.groups.some(group => group.teams.length)) {
    return describeGroupError({ error: 'no_teams' }, 'preview')
  }
  if (locks.value.hasGroupMatches) return describeGroupError({ error: 'matches_exist' }, 'preview')
  return ''
})
const dirty = computed(() => {
  const current = dialog.value
  if (current?.kind === 'name') return name.value !== (current.group?.name ?? '')
  return current?.kind === 'draw' && !!assignments.value
})
useTeamDraftGuard(() => dirty.value, () => busy.value, () => sessionExpired.value)

watch(name, () => {
  validation.value = ''
  clearSaveError()
})
watch(dragDisabled, (value) => {
  if (value) endDrag()
})

function dropSlotFor(groupId: number | null) {
  if (pendingDrop.value?.groupId === groupId) return { team: pendingDrop.value.team, saving: true }
  if (dropTarget.value === groupId && draggedTeam.value && !dragDisabled.value) {
    return { team: draggedTeam.value.team, saving: false }
  }
}

function open(next: Dialog) {
  validation.value = ''
  clearSaveError()
  assignments.value = undefined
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

function startDrag(event: DragEvent, team: GroupTeamDto, fromGroupId: number | null) {
  if (!event.dataTransfer || dragDisabled.value || locks.value.teams.has(team.id)) {
    event.preventDefault()
    return
  }

  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData(teamDragType, String(team.id))
  draggedTeam.value = { team, fromGroupId }
}

function endDrag() {
  draggedTeam.value = undefined
  dropTarget.value = undefined
}

function dragOver(event: DragEvent, toGroupId: number | null) {
  const drag = draggedTeam.value
  if (!drag || !event.dataTransfer?.types.includes(teamDragType)) return

  const outcome = decideTeamDrop({
    fromGroupId: drag.fromGroupId, toGroupId, locked: locks.value.teams.has(drag.team.id), busy: dragDisabled.value,
  })
  if (outcome.kind === 'blocked' || outcome.kind === 'noop') {
    event.dataTransfer.dropEffect = 'none'
    dropTarget.value = undefined
    return
  }

  event.preventDefault()
  event.dataTransfer.dropEffect = 'move'
  dropTarget.value = toGroupId
}

function dragLeave(event: DragEvent, groupId: number | null) {
  if (dropTarget.value !== groupId) return
  const zone = event.currentTarget
  if (zone instanceof HTMLElement) {
    if (event.relatedTarget instanceof Node && zone.contains(event.relatedTarget)) return
    // Some dragleave events omit relatedTarget even when crossing descendants.
    if (event.relatedTarget === null && zone.contains(document.elementFromPoint(event.clientX, event.clientY))) return
  }
  dropTarget.value = undefined
}

async function dropTeam(event: DragEvent, toGroupId: number | null) {
  const drag = draggedTeam.value
  endDrag()
  if (!drag || event.dataTransfer?.getData(teamDragType) !== String(drag.team.id)) return

  event.preventDefault()
  const outcome = decideTeamDrop({
    fromGroupId: drag.fromGroupId, toGroupId, locked: locks.value.teams.has(drag.team.id), busy: dragDisabled.value,
  })
  if (outcome.kind === 'blocked' || outcome.kind === 'noop') return

  pendingDrop.value = { team: drag.team, groupId: toGroupId }
  try {
    await afterSave(await save({
      action: 'assign',
      teamId: drag.team.id,
      body: { groupId: outcome.kind === 'assign' ? outcome.groupId : null },
    }))
  } finally {
    pendingDrop.value = undefined
  }
}

const dragEvents = {
  teamDragStart: startDrag,
  teamDragEnd: endDrag,
  zoneDragOver: dragOver,
  zoneDragLeave: dragLeave,
  zoneDrop: dropTeam,
}

async function redraw() {
  if (disabled.value || drawBlocked.value || dialog.value?.kind !== 'draw') return
  const next = await preview()
  if (next) assignments.value = next
}

async function openDraw() {
  if (disabled.value || drawBlocked.value) return
  open({ kind: 'draw' })
  await redraw()
}

async function applyDraw() {
  if (disabled.value || drawBlocked.value || !draw.value || !assignments.value) return
  await afterSave(await save({ action: 'apply', body: { assignments: assignments.value } }))
}
</script>

<template>
  <NuxtLayout name="admin" :save-state="saveState" :tournament-summary="tournamentSummary">
    <div class="space-y-5">
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div class="min-w-0 space-y-2">
          <SectionHeader title="Grupos" />
          <AdminTournamentSwitcher
            section="grupos" :tournament-id="tournamentId" :name="tournament?.name"
            :unavailable="tournamentUnavailable" :disabled="busy" @session-expired="sessionExpired = true"
          />
        </div>
        <div v-if="membership && !tournamentUnavailable" class="flex flex-wrap gap-2">
          <RefreshButton :loading="loading" :disabled="busy || missing" @click="load" />
          <AppButton icon="plus" :disabled="disabled" @click="open({ kind: 'name' })">Crear grupo</AppButton>
          <AppButton variant="secondary" icon="shuffle" :disabled="disabled || !!drawBlocked" @click="openDraw">Vista previa del sorteo</AppButton>
          <NuxtLink :to="`/admin/calendario/${tournamentId}`" class="inline-flex min-h-11 items-center gap-2 px-2 text-sm font-semibold text-accent">Ver calendario <AppIcon name="arrow-right" /></NuxtLink>
        </div>
      </div>
      <ErrorState v-if="loadError && !tournamentUnavailable" :message="loadError" :retryable="!membership && !missing" @retry="load" />
      <LoadingState v-else-if="!membership && !tournamentUnavailable" message="Cargando grupos…" />
      <template v-if="membership && !tournamentUnavailable">
        <p class="text-sm text-muted">Arrastra un equipo a otro grupo para cambiarlo.</p>
        <p v-if="!dialog && saveError" role="alert" class="text-sm text-danger">{{ saveError }}</p>
        <p v-if="drawBlocked" class="text-sm text-muted">{{ drawBlocked }}</p>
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
              :drag-disabled="dragDisabled"
              :dragged-team-id="draggedTeam?.team.id"
              :drop-highlighted="dropTarget === group.id"
              :drop-slot="dropSlotFor(group.id)"
              @rename="open({ kind: 'name', group })"
              @delete="open({ kind: 'delete', group })"
              v-on="dragEvents"
            />
          </div>
          <AdminGroupCard
            :class="{ 'lg:col-span-2': !membership.groups.length }"
            :teams="membership.unassignedTeams"
            :locked-teams="locks.teams"
            :disabled="disabled"
            :drag-disabled="dragDisabled"
            :dragged-team-id="draggedTeam?.team.id"
            :drop-highlighted="dropTarget === null"
            :drop-slot="dropSlotFor(null)"
            v-on="dragEvents"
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
          <AppButton variant="secondary" icon="x" :disabled="busy" @click="cancel">Cancelar</AppButton>
          <AppButton type="submit" :icon="dialog.group ? 'save' : 'plus'" :disabled="disabled || !dirty">{{ saving ? 'Guardando…' : dialog.group ? 'Guardar nombre' : 'Crear grupo' }}</AppButton>
        </div>
      </form>
    </AdminDialog>

    <AdminDialog v-else-if="dialog?.kind === 'delete'" title="Eliminar grupo" :busy="busy" @cancel="cancel">
      <div class="space-y-4">
        <p class="wrap-anywhere">¿Eliminar <strong>{{ dialog.group.name }}</strong>? Sus equipos seguirán inscritos y quedarán sin grupo.</p>
        <p v-if="saveError" role="alert" class="text-sm text-danger">{{ saveError }}</p>
        <div class="flex flex-wrap justify-end gap-2">
          <AppButton variant="secondary" icon="x" :disabled="busy" @click="cancel">Cancelar</AppButton>
          <AppButton variant="danger" icon="trash" :disabled="disabled || locks.groups.has(dialog.group.id)" @click="deleteGroup">Eliminar grupo</AppButton>
        </div>
      </div>
    </AdminDialog>

    <AdminDialog v-else-if="dialog?.kind === 'draw'" title="Vista previa del sorteo" :busy="busy" @cancel="cancel">
      <div class="space-y-4">
        <LoadingState v-if="previewing" message="Generando la vista previa…" />
        <template v-if="draw">
          <AdminDrawPreview :groups="draw" />
          <p>Se sustituirán todas las asignaciones actuales.</p>
        </template>
        <p v-else-if="assignments" role="alert" class="text-sm text-danger">No se pudo mostrar el reparto. Cierra la vista previa y actualiza los grupos.</p>
        <p v-if="saveError" role="alert" class="text-sm text-danger">{{ saveError }}</p>
        <div class="flex flex-wrap justify-end gap-2">
          <AppButton variant="secondary" icon="x" :disabled="busy" @click="cancel">Cancelar</AppButton>
          <AppButton variant="secondary" icon="shuffle" :disabled="disabled || !!drawBlocked" @click="redraw">Volver a sortear</AppButton>
          <AppButton icon="check" :disabled="disabled || !!drawBlocked || !draw" @click="applyDraw">{{ saving ? 'Guardando…' : 'Aplicar sorteo' }}</AppButton>
        </div>
      </div>
    </AdminDialog>
  </NuxtLayout>
</template>
