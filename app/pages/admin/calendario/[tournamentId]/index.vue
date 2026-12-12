<script setup lang="ts">
import AdminCalendarSettings from '../../../../components/admin/AdminCalendarSettings.vue'
import AdminDialog from '../../../../components/admin/AdminDialog.vue'
import AppButton from '../../../../components/ui/AppButton.vue'
import EmptyState from '../../../../components/ui/EmptyState.vue'
import ErrorState from '../../../../components/ui/ErrorState.vue'
import LoadingState from '../../../../components/ui/LoadingState.vue'
import SectionHeader from '../../../../components/ui/SectionHeader.vue'
import ShirtIcon from '../../../../components/ui/ShirtIcon.vue'
import TeamBadge from '../../../../components/ui/TeamBadge.vue'
import { useAdminCalendar } from '../../../../composables/useAdminCalendar'
import { confirmDiscardTeamChanges, useTeamDraftGuard } from '../../../../composables/useAdminTeams'
import {
  buildTimingPatch, calendarFixtureLocks, calendarGenerationBlocks, calendarRounds, describeCalendarError,
  describeTimingIssues, kickoffLabel, timingForm, timingReady,
} from '../../../../utils/admin-calendar'
import { matchSideName } from '../../../../utils/match-display'
import { formatGroupLabel } from '../../../../utils/public-tournament'

definePageMeta({ layout: false, key: route => route.path })
useHead({ title: 'Calendario · El Puig Champions League', meta: [{ name: 'robots', content: 'noindex' }] })

type Dialog = { kind: 'generate' | 'delete' }
const tournamentId = String(useRoute().params.tournamentId)
const {
  tournament, tournamentSummary, membership, matches, loading, missing, sessionExpired, loadError, saveError,
  timingErrors, saveState, saving, savingAction, clearSaveError, load, save,
} = useAdminCalendar(tournamentId)
const disabled = computed(() => saving.value || loading.value || missing.value)
const dialog = shallowRef<Dialog>()
const settings = ref(timingForm())
const savedSettings = shallowRef(timingForm())
const settingsValidation = ref<ReturnType<typeof describeTimingIssues>>()
const statusLabels = { scheduled: 'Programado', live: 'En directo', finished: 'Finalizado' }
const destructiveCopy = {
  generate: {
    title: 'Regenerar calendario',
    description: 'Se sustituirán todos los partidos de grupo y se perderán los cambios manuales de hora, orden y equipos.',
    variant: 'danger',
  },
  delete: {
    title: 'Eliminar calendario de grupos',
    description: 'Se eliminarán los partidos de grupo. Los grupos, sus equipos y las eliminatorias se conservarán.',
    variant: 'danger',
  },
} as const

const settingsDirty = computed(() => {
  const saved = savedSettings.value
  const draft = settings.value
  return draft.date !== saved.date || draft.startTime !== saved.startTime
    || draft.durationGroupMin !== saved.durationGroupMin || draft.breakBetweenMin !== saved.breakBetweenMin
})
useTeamDraftGuard(() => settingsDirty.value, () => saving.value, () => sessionExpired.value)

const rounds = computed(() => calendarRounds(matches.value ?? []))
const locks = computed(() => calendarFixtureLocks(matches.value ?? []))
const generationBlocks = computed(() => membership.value ? calendarGenerationBlocks(membership.value, locks.value) : [])
const groupNames = computed(() => new Map(membership.value?.groups.map(group => [group.id, formatGroupLabel(group.name)])))
const canGenerate = computed(() => !disabled.value && !settingsDirty.value && !generationBlocks.value.length)

function resetSettings() {
  const form = timingForm(tournament.value)
  savedSettings.value = form
  settings.value = { ...form }
}

watch(tournament, () => {
  if (!settingsDirty.value) resetSettings()
})
watch(settings, () => {
  settingsValidation.value = undefined
  if (savingAction.value === 'settings') clearSaveError()
})

function discardSettings() {
  if (confirmDiscardTeamChanges()) resetSettings()
}

function beforeLogout() {
  if (!settingsDirty.value) return true
  if (!confirmDiscardTeamChanges()) return false
  resetSettings()
  dialog.value = undefined
  return true
}

function open(next: Dialog) {
  clearSaveError()
  dialog.value = next
}

function cancel() {
  if (saving.value) return
  dialog.value = undefined
  clearSaveError()
}

async function afterSave(saved: boolean) {
  if (!saved) return
  dialog.value = undefined
  await load()
}

async function saveSettings() {
  if (disabled.value || !tournament.value || !settingsDirty.value) return
  const parsed = buildTimingPatch(settings.value, tournament.value)
  if (!parsed.success) {
    settingsValidation.value = describeTimingIssues(parsed.error.issues)
    return
  }
  if (!Object.keys(parsed.data).length) {
    resetSettings()
    return
  }
  const saved = await save({ action: 'settings', body: parsed.data })
  if (saved) resetSettings()
  await afterSave(saved)
}

async function generate() {
  if (!canGenerate.value) return
  if (rounds.value.length && dialog.value?.kind !== 'generate') {
    open({ kind: 'generate' })
    return
  }
  await afterSave(await save({ action: 'generate' }))
}

async function confirmAction() {
  if (disabled.value) return
  switch (dialog.value?.kind) {
    case 'generate': return generate()
    case 'delete':
      if (rounds.value.length && !locks.value.groupMatchesStarted) await afterSave(await save({ action: 'delete' }))
      break
  }
}
</script>

<template>
  <NuxtLayout name="admin" :save-state="saveState" :tournament-summary="tournamentSummary" :before-logout="beforeLogout">
    <div class="space-y-5">
      <NuxtLink to="/admin/calendario" class="inline-flex min-h-11 items-center text-sm font-semibold text-accent">← Cambiar torneo</NuxtLink>
      <div class="flex flex-wrap items-end justify-between gap-4">
        <SectionHeader title="Calendario" :subtitle="tournament?.name" />
        <div v-if="matches" class="flex flex-wrap gap-2">
          <AppButton variant="secondary" :disabled="saving || loading || missing" @click="load">
            {{ loading ? 'Actualizando…' : 'Actualizar' }}
          </AppButton>
          <NuxtLink :to="`/admin/grupos/${tournamentId}`" class="inline-flex min-h-11 items-center px-2 text-sm font-semibold text-accent">Ver grupos →</NuxtLink>
        </div>
      </div>
      <ErrorState v-if="loadError" :message="loadError" :retryable="!matches && !missing" @retry="load" />
      <LoadingState v-else-if="!matches" message="Cargando el calendario…" />
      <template v-if="tournament && matches">
        <AdminCalendarSettings
          v-model="settings"
          :errors="settingsValidation?.fields ?? timingErrors"
          :error="settingsValidation?.message || (savingAction === 'settings' ? saveError : '')"
          :saving="saving && savingAction === 'settings'" :disabled="disabled" :dirty="settingsDirty"
          @save="saveSettings" @discard="discardSettings"
        />
        <section class="space-y-3 rounded-panel border border-border bg-surface p-4 sm:p-5" aria-labelledby="calendar-actions">
          <h2 id="calendar-actions" class="font-display text-2xl font-bold">Fase de grupos</h2>
          <ul v-if="generationBlocks.length" class="list-disc space-y-1 pl-5 text-sm text-muted">
            <li v-for="error in generationBlocks" :key="error">{{ describeCalendarError({ error }, 'generate') }}</li>
          </ul>
          <p v-if="!timingReady(tournament)" class="text-sm text-muted">Completa la fecha, la hora de inicio y la duración para que los partidos se generen con hora.</p>
          <p v-if="settingsDirty" class="text-sm text-muted">Guarda o descarta los cambios del horario base antes de generar.</p>
          <div class="flex flex-wrap gap-2">
            <AppButton :variant="rounds.length ? 'secondary' : 'primary'" :disabled="!canGenerate" @click="generate">
              {{ saving && savingAction === 'generate' ? 'Generando…' : rounds.length ? 'Regenerar calendario' : 'Generar calendario' }}
            </AppButton>
            <AppButton v-if="rounds.length" variant="danger" :disabled="disabled || locks.groupMatchesStarted" @click="open({ kind: 'delete' })">
              Eliminar calendario de grupos
            </AppButton>
          </div>
          <p v-if="locks.groupMatchesStarted" class="text-sm text-muted">{{ describeCalendarError({ error: 'matches_started' }, 'delete') }}</p>
          <p v-if="!dialog && savingAction !== 'settings' && saveError" role="alert" class="text-sm text-danger">{{ saveError }}</p>
        </section>
        <EmptyState v-if="!rounds.length" message="Todavía no se ha generado el calendario." />
        <section v-for="round in rounds" :key="round.number ?? 'unassigned'" class="space-y-2">
          <h2 class="font-display text-2xl font-bold">{{ round.number === null ? 'Sin jornada' : `Jornada ${round.number}` }}</h2>
          <ol class="space-y-2">
            <li
              v-for="match in round.matches" :key="match.id"
              class="grid min-w-0 items-center gap-3 rounded-panel border border-border bg-card p-3 lg:grid-cols-[minmax(0,10rem)_minmax(0,1fr)_auto]"
            >
              <div class="min-w-0 space-y-1 text-sm">
                <p class="font-semibold wrap-anywhere">Partido {{ match.matchOrder }}<template v-if="match.groupId !== null && groupNames.has(match.groupId)"> · {{ groupNames.get(match.groupId) }}</template></p>
                <time v-if="match.scheduledAt" :datetime="match.scheduledAt" class="block text-accent">{{ kickoffLabel(match.scheduledAt, tournament.date) }}</time>
                <p v-else class="text-muted">Sin hora</p>
              </div>
              <div class="grid min-w-0 gap-2 sm:grid-cols-2">
                <div
                  v-for="{ team, label, side } in [
                    { team: match.homeTeam, label: match.homeLabel, side: 'home' },
                    { team: match.awayTeam, label: match.awayLabel, side: 'away' },
                  ]"
                  :key="side" class="flex min-w-0 items-center gap-2"
                >
                  <TeamBadge v-if="team" :name="team.name" :src="team.badgePath" size="small" decorative />
                  <ShirtIcon v-if="team?.shirtColor" :color="team.shirtColor" class="w-5 shrink-0" />
                  <span class="min-w-0 font-semibold wrap-anywhere">{{ matchSideName(team, label) }}</span>
                </div>
              </div>
              <p class="text-sm font-semibold" :class="match.status === 'live' ? 'text-success' : 'text-muted'">{{ statusLabels[match.status] }}</p>
            </li>
          </ol>
        </section>
      </template>
    </div>
    <AdminDialog v-if="dialog" :title="destructiveCopy[dialog.kind].title" :busy="saving" @cancel="cancel">
      <div class="space-y-4">
        <p>{{ destructiveCopy[dialog.kind].description }}</p>
        <p v-if="saveError" role="alert" class="text-sm text-danger">{{ saveError }}</p>
        <div class="flex flex-wrap justify-end gap-2">
          <AppButton variant="secondary" :disabled="saving" @click="cancel">Cancelar</AppButton>
          <AppButton :variant="destructiveCopy[dialog.kind].variant" :disabled="disabled" @click="confirmAction">
            {{ saving ? 'Guardando…' : destructiveCopy[dialog.kind].title }}
          </AppButton>
        </div>
      </div>
    </AdminDialog>
  </NuxtLayout>
</template>
