<script setup lang="ts">
import type { MatchDto } from '../../../../../server/services/calendar'
import AdminCalendarSettings from '../../../../components/admin/AdminCalendarSettings.vue'
import AdminDialog from '../../../../components/admin/AdminDialog.vue'
import AdminMatchTimeForm from '../../../../components/admin/AdminMatchTimeForm.vue'
import AdminTournamentSwitcher from '../../../../components/admin/AdminTournamentSwitcher.vue'
import AppButton from '../../../../components/ui/AppButton.vue'
import AppIcon from '../../../../components/ui/AppIcon.vue'
import RefreshButton from '../../../../components/ui/RefreshButton.vue'
import EmptyState from '../../../../components/ui/EmptyState.vue'
import ErrorState from '../../../../components/ui/ErrorState.vue'
import LoadingState from '../../../../components/ui/LoadingState.vue'
import SectionHeader from '../../../../components/ui/SectionHeader.vue'
import TeamBadge from '../../../../components/ui/TeamBadge.vue'
import TeamLink from '../../../../components/ui/TeamLink.vue'
import { useAdminCalendar } from '../../../../composables/useAdminCalendar'
import { confirmDiscardTeamChanges, useTeamDraftGuard } from '../../../../composables/useAdminTeams'
import {
  buildTimingPatch, calendarFixtureLocks, calendarGenerationBlocks, calendarKnockoutRounds, calendarRounds, describeCalendarError,
  describeTimingIssues, kickoffLabel, kickoffToLocal, localKickoffToUtc, publicationBlock, recalculationClearedMessage,
  recalculationMessage, timingForm, timingReady,
} from '../../../../utils/admin-calendar'
import { matchSideName } from '../../../../utils/match-display'
import { formatGroupLabel } from '../../../../utils/public-tournament'
import { adminTeamPath } from '../../../../utils/team-links'

definePageMeta({ layout: false, key: route => route.path })
useHead({ title: 'Calendario · El Puig Champions League', meta: [{ name: 'robots', content: 'noindex' }] })

type Dialog =
  | { kind: 'generate' | 'delete' | 'publish' }
  | { kind: 'time'; match: MatchDto }
  | { kind: 'recalculate'; changedCount: number; clearedCount: number }
const tournamentId = String(useRoute().params.tournamentId)
const {
  tournament, tournamentSummary, membership, matches, loading, missing, tournamentUnavailable, sessionExpired, loadError, saveError,
  previewError, previewing, timingErrors, saveState, saving, savingAction, clearSaveError, load, save, previewRecalculation,
} = useAdminCalendar(tournamentId)
const disabled = computed(() => saving.value || loading.value || missing.value)
const dialog = shallowRef<Dialog>()
const recalculationNotice = ref('')
const settings = ref(timingForm())
const savedSettings = shallowRef(timingForm())
const settingsValidation = ref<ReturnType<typeof describeTimingIssues>>()
const kickoff = ref(kickoffToLocal(null))
const timeValidation = ref('')
const statusLabels = { scheduled: 'Programado', live: 'En directo', finished: 'Finalizado' }
const destructiveCopy = {
  generate: {
    title: 'Regenerar calendario',
    description: 'Se sustituirán todos los partidos de grupo y se perderán los cambios manuales de hora, orden y equipos. Las horas se recalcularán con el horario base guardado.',
    variant: 'danger',
  },
  delete: {
    title: 'Eliminar calendario de grupos',
    description: 'Se eliminarán los partidos de grupo. Los grupos, sus equipos y las eliminatorias se conservarán.',
    variant: 'danger',
  },
  publish: {
    title: 'Publicar torneo',
    description: 'Toda la edición pasará a ser pública y no se inicia ningún partido.',
    variant: 'primary',
  },
} as const

const settingsDirty = computed(() => {
  const saved = savedSettings.value
  const draft = settings.value
  return draft.date !== saved.date || draft.startTime !== saved.startTime
    || draft.durationGroupMin !== saved.durationGroupMin || draft.breakBetweenMin !== saved.breakBetweenMin
})
const timeDirty = computed(() => {
  if (dialog.value?.kind !== 'time') return false
  const original = kickoffToLocal(dialog.value.match.scheduledAt)
  return kickoff.value.date !== original.date || kickoff.value.time !== original.time
})
useTeamDraftGuard(() => settingsDirty.value || timeDirty.value, () => saving.value, () => sessionExpired.value)

const rounds = computed(() => calendarRounds(matches.value ?? []))
const knockoutRounds = computed(() => calendarKnockoutRounds(matches.value ?? []))
const fixtureSections = computed(() => [
  {
    key: 'group',
    rounds: rounds.value.map(round => ({
      key: round.number ?? 'unassigned',
      title: round.number === null ? 'Sin jornada' : `Jornada ${round.number}`,
      matches: round.matches,
    })),
  },
  {
    key: 'knockout',
    rounds: knockoutRounds.value.map(round => ({ key: round.stage, title: round.label, matches: round.matches })),
  },
] as const)
const hasUntimedKnockoutMatches = computed(() => knockoutRounds.value.some(round =>
  round.matches.some(match => match.status === 'scheduled' && match.scheduledAt === null),
))
const locks = computed(() => calendarFixtureLocks(matches.value ?? []))
const generationBlocks = computed(() => membership.value ? calendarGenerationBlocks(membership.value, locks.value) : [])
const publishBlocked = computed(() => publicationBlock(matches.value ?? []))
const groupNames = computed(() => new Map(membership.value?.groups.map(group => [group.id, formatGroupLabel(group.name)])))
const canGenerate = computed(() => !disabled.value && !settingsDirty.value && !generationBlocks.value.length)
const hasScheduledMatches = computed(() => (matches.value ?? []).some(match => match.status === 'scheduled'))
const canRecalculate = computed(() => !disabled.value && !settingsDirty.value
  && !!tournament.value && timingReady(tournament.value) && hasScheduledMatches.value)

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
watch(kickoff, () => {
  timeValidation.value = ''
  if (savingAction.value === 'time') clearSaveError()
})

function discardSettings() {
  if (confirmDiscardTeamChanges()) resetSettings()
}

function beforeLogout() {
  if (!settingsDirty.value && !timeDirty.value) return true
  if (!confirmDiscardTeamChanges()) return false
  resetSettings()
  dialog.value = undefined
  return true
}

function open(next: Dialog) {
  clearSaveError()
  if (next.kind === 'time') kickoff.value = kickoffToLocal(next.match.scheduledAt)
  dialog.value = next
}

function cancel() {
  if (saving.value || (timeDirty.value && !confirmDiscardTeamChanges())) return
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
  if (saved) await offerRecalculation()
}

async function generate() {
  if (!canGenerate.value) return
  if (rounds.value.length && dialog.value?.kind !== 'generate') {
    open({ kind: 'generate' })
    return
  }
  await afterSave(await save({ action: 'generate' }))
}

async function offerRecalculation() {
  if (!hasScheduledMatches.value || settingsDirty.value || previewing.value) return
  if (!tournament.value || !timingReady(tournament.value)) return
  recalculationNotice.value = ''
  const preview = await previewRecalculation()
  if (!preview) return
  if (preview.changedCount === 0) {
    recalculationNotice.value = 'Las horas de los partidos ya están actualizadas.'
    return
  }
  open({ kind: 'recalculate', changedCount: preview.changedCount, clearedCount: preview.clearedCount })
}

async function confirmAction() {
  if (disabled.value) return
  switch (dialog.value?.kind) {
    case 'generate': return generate()
    case 'delete':
      if (rounds.value.length && !locks.value.groupMatchesStarted) await afterSave(await save({ action: 'delete' }))
      break
    case 'publish':
      if (tournament.value?.status === 'draft' && !publishBlocked.value) await afterSave(await save({ action: 'publish' }))
      break
    case 'recalculate':
      await afterSave(await save({ action: 'recalculate' }))
      break
  }
}

async function saveTime() {
  if (disabled.value || !timeDirty.value || dialog.value?.kind !== 'time') return
  const { match } = dialog.value
  const result = localKickoffToUtc(kickoff.value)
  if (!result.ok) {
    timeValidation.value = result.message
    return
  }
  await afterSave(await save({ action: 'time', matchId: match.id, scheduledAt: result.scheduledAt }))
}
</script>

<template>
  <NuxtLayout name="admin" :save-state="saveState" :tournament-summary="tournamentSummary" :before-logout="beforeLogout">
    <div class="space-y-5">
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div class="min-w-0 space-y-2">
          <SectionHeader title="Calendario" />
          <AdminTournamentSwitcher
            section="calendario" :tournament-id="tournamentId" :name="tournament?.name"
            :unavailable="tournamentUnavailable" :disabled="saving" @session-expired="sessionExpired = true"
          />
        </div>
        <div v-if="matches && !tournamentUnavailable" class="flex flex-wrap gap-2">
          <RefreshButton :loading="loading" :disabled="saving || missing" @click="load" />
          <NuxtLink :to="`/admin/grupos/${tournamentId}`" class="inline-flex min-h-11 items-center gap-2 px-2 text-sm font-semibold text-accent">Ver grupos <AppIcon name="arrow-right" /></NuxtLink>
        </div>
      </div>
      <ErrorState v-if="loadError && !tournamentUnavailable" :message="loadError" :retryable="!matches && !missing" @retry="load" />
      <LoadingState v-else-if="!matches && !tournamentUnavailable" message="Cargando el calendario…" />
      <template v-if="tournament && matches && !tournamentUnavailable">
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
          <p v-if="!timingReady(tournament)" class="text-sm text-muted">Completa la fecha, la hora de inicio y la duración para que los partidos se generen con hora y para poder recalcular las horas.</p>
          <p v-if="settingsDirty" class="text-sm text-muted">Guarda o descarta los cambios del horario base antes de generar o recalcular.</p>
          <div class="flex flex-wrap gap-2">
            <AppButton :variant="rounds.length ? 'secondary' : 'primary'" :icon="rounds.length ? 'rotate-ccw' : 'plus'" :disabled="!canGenerate" @click="generate">
              {{ saving && savingAction === 'generate' ? 'Generando…' : rounds.length ? 'Regenerar calendario' : 'Generar calendario' }}
            </AppButton>
            <AppButton v-if="hasScheduledMatches" variant="secondary" icon="refresh" :disabled="!canRecalculate || previewing" @click="offerRecalculation">
              {{ previewing ? 'Calculando…' : 'Recalcular horas' }}
            </AppButton>
            <AppButton v-if="rounds.length" variant="danger" icon="trash" :disabled="disabled || locks.groupMatchesStarted" @click="open({ kind: 'delete' })">
              Eliminar calendario de grupos
            </AppButton>
          </div>
          <p v-if="locks.groupMatchesStarted" class="text-sm text-muted">{{ describeCalendarError({ error: 'matches_started' }, 'delete') }}</p>
          <p v-if="recalculationNotice && !settingsDirty" role="status" class="text-sm text-success">{{ recalculationNotice }}</p>
          <p v-if="previewError" role="alert" class="text-sm text-danger">{{ previewError }}</p>
          <p v-if="!dialog && savingAction !== 'settings' && saveError" role="alert" class="text-sm text-danger">{{ saveError }}</p>
        </section>
        <EmptyState v-if="!rounds.length" message="Todavía no se ha generado el calendario." />
        <section
          v-for="section in fixtureSections" :key="section.key" class="space-y-4"
          :aria-labelledby="section.key === 'knockout' ? 'calendar-knockout' : undefined"
        >
          <div v-if="section.key === 'knockout'" class="space-y-2">
            <div class="flex flex-wrap items-center justify-between gap-x-4">
              <h2 id="calendar-knockout" class="font-display text-3xl font-bold">Eliminatorias</h2>
              <NuxtLink :to="`/admin/eliminatorias/${tournamentId}`" class="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-accent">
                Gestionar cuadro y cruces <AppIcon name="arrow-right" />
              </NuxtLink>
            </div>
            <EmptyState v-if="!section.rounds.length" message="Todavía no se ha generado el cuadro." />
            <p v-else-if="hasUntimedKnockoutMatches" class="text-sm text-muted">
              Usa «Editar hora» para fijar la fecha y hora de un partido programado que aún no tiene hora.
            </p>
          </div>
          <div v-for="round in section.rounds" :key="round.key" class="space-y-2">
            <component :is="section.key === 'knockout' ? 'h3' : 'h2'" class="font-display text-2xl font-bold">{{ round.title }}</component>
            <ol class="space-y-2">
              <li
                v-for="match in round.matches" :key="match.id"
                class="grid min-w-0 items-center gap-3 rounded-panel border border-border bg-card p-3 lg:grid-cols-[minmax(0,10rem)_minmax(0,1fr)_minmax(0,9rem)_auto]"
              >
                <div class="min-w-0 space-y-1 text-sm">
                  <p class="font-semibold wrap-anywhere">Partido {{ match.matchOrder }}<template v-if="match.groupId !== null && groupNames.has(match.groupId)"> · {{ groupNames.get(match.groupId) }}</template></p>
                  <time v-if="match.scheduledAt" :datetime="match.scheduledAt" class="block text-accent">{{ kickoffLabel(match.scheduledAt, tournament.date) }}</time>
                  <p v-else class="text-muted">{{ kickoffLabel(match.scheduledAt, tournament.date) }}</p>
                </div>
                <div class="grid min-w-0 gap-2 sm:grid-cols-2">
                  <TeamLink
                    v-for="{ team, label, side } in [
                      { team: match.homeTeam, label: match.homeLabel, side: 'home' },
                      { team: match.awayTeam, label: match.awayLabel, side: 'away' },
                    ]"
                    :key="side"
                    :to="team ? adminTeamPath(tournamentId, team.id) : undefined"
                    :name="matchSideName(team, label)"
                    class="flex min-w-0 items-center gap-2"
                    :name-class="['min-w-0 font-semibold wrap-anywhere', { uppercase: team !== null }]"
                  >
                    <TeamBadge v-if="team" :name="team.name" :src="team.badgePath" :shirt-color="team.shirtColor" size="small" decorative />
                  </TeamLink>
                </div>
                <div class="space-y-1">
                  <p class="text-sm font-semibold" :class="match.status === 'live' ? 'text-success' : 'text-muted'">{{ statusLabels[match.status] }}</p>
                  <p v-if="section.key === 'knockout' && match.status === 'finished'" class="text-sm font-semibold tabular-nums">
                    Resultado: {{ match.homeGoals }} – {{ match.awayGoals }}
                  </p>
                </div>
                <AppButton
                  v-if="match.status === 'scheduled'" variant="secondary" icon="clock" :disabled="disabled" class="justify-self-start"
                  :aria-label="`Editar hora del partido ${match.matchOrder}`" @click="open({ kind: 'time', match })"
                >Editar hora</AppButton>
                <p v-else class="max-w-40 text-xs text-muted">{{ describeCalendarError({ error: 'match_not_editable' }, 'time') }}</p>
              </li>
            </ol>
          </div>
        </section>
        <section class="space-y-3 rounded-panel border border-border bg-surface p-4 sm:p-5" aria-labelledby="calendar-publication">
          <h2 id="calendar-publication" class="font-display text-2xl font-bold">Publicación</h2>
          <template v-if="tournament.status === 'draft'">
            <p class="text-sm text-muted">Este torneo está en borrador. {{ publishBlocked || 'El calendario de grupos está listo para publicar.' }}</p>
            <AppButton icon="send" :disabled="disabled || !!publishBlocked" @click="open({ kind: 'publish' })">Publicar torneo</AppButton>
          </template>
          <p v-else class="text-sm text-muted">Los cambios guardados se verán en la web pública.</p>
        </section>
      </template>
    </div>
    <AdminDialog v-if="dialog?.kind === 'time'" title="Editar hora" :busy="saving" @cancel="cancel">
      <div class="space-y-4">
        <p class="wrap-anywhere">
          {{ matchSideName(dialog.match.homeTeam, dialog.match.homeLabel) }} — {{ matchSideName(dialog.match.awayTeam, dialog.match.awayLabel) }}
        </p>
        <AdminMatchTimeForm
          v-model="kickoff" :error="timeValidation || saveError" :saving="saving" :disabled="disabled" :dirty="timeDirty"
          @save="saveTime" @cancel="cancel"
        />
      </div>
    </AdminDialog>
    <AdminDialog v-else-if="dialog?.kind === 'recalculate'" title="Recalcular horas" :busy="saving" @cancel="cancel">
      <div class="space-y-4">
        <p>{{ recalculationMessage(dialog.changedCount) }}</p>
        <p>Se conservarán los equipos, el orden y los resultados.</p>
        <p v-if="dialog.clearedCount > 0">{{ recalculationClearedMessage(dialog.clearedCount) }}</p>
        <p>Se perderán los cambios manuales de hora. Los partidos en directo o finalizados conservan su hora.</p>
        <p v-if="saveError" role="alert" class="text-sm text-danger">{{ saveError }}</p>
        <div class="flex flex-wrap justify-end gap-2">
          <AppButton variant="secondary" icon="x" :disabled="saving" @click="cancel">Ahora no</AppButton>
          <AppButton icon="refresh" :disabled="disabled" @click="confirmAction">
            {{ saving && savingAction === 'recalculate' ? 'Recalculando…' : 'Recalcular horas' }}
          </AppButton>
        </div>
      </div>
    </AdminDialog>
    <AdminDialog v-else-if="dialog" :title="destructiveCopy[dialog.kind].title" :busy="saving" @cancel="cancel">
      <div class="space-y-4">
        <p>{{ destructiveCopy[dialog.kind].description }}</p>
        <p v-if="saveError" role="alert" class="text-sm text-danger">{{ saveError }}</p>
        <div class="flex flex-wrap justify-end gap-2">
          <AppButton variant="secondary" icon="x" :disabled="saving" @click="cancel">Cancelar</AppButton>
          <AppButton :variant="destructiveCopy[dialog.kind].variant" :icon="dialog.kind === 'delete' ? 'trash' : dialog.kind === 'publish' ? 'send' : 'rotate-ccw'" :disabled="disabled" @click="confirmAction">
            {{ saving ? 'Guardando…' : destructiveCopy[dialog.kind].title }}
          </AppButton>
        </div>
      </div>
    </AdminDialog>
  </NuxtLayout>
</template>
