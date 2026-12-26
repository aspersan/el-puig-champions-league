<script setup lang="ts">
import AdminDialog from '../../../../components/admin/AdminDialog.vue'
import AdminKnockoutPairings from '../../../../components/admin/AdminKnockoutPairings.vue'
import AdminTiebreakDialog from '../../../../components/admin/AdminTiebreakDialog.vue'
import AdminTournamentSwitcher from '../../../../components/admin/AdminTournamentSwitcher.vue'
import AppButton from '../../../../components/ui/AppButton.vue'
import AppIcon from '../../../../components/ui/AppIcon.vue'
import RefreshButton from '../../../../components/ui/RefreshButton.vue'
import EmptyState from '../../../../components/ui/EmptyState.vue'
import ErrorState from '../../../../components/ui/ErrorState.vue'
import LoadingState from '../../../../components/ui/LoadingState.vue'
import MatchCard from '../../../../components/ui/MatchCard.vue'
import SectionHeader from '../../../../components/ui/SectionHeader.vue'
import { useAdminKnockout } from '../../../../composables/useAdminKnockout'
import { confirmDiscardTeamChanges, useTeamDraftGuard } from '../../../../composables/useAdminTeams'
import {
  buildManualPairings, describeKnockoutError, knockoutMatchTitle, knockoutPairingBlock,
  knockoutRoundLabels, knockoutRounds, manualPairingDraft, type PairingDraft,
} from '../../../../utils/admin-knockout'
import { tournamentResult } from '../../../../utils/admin-tournaments'
import { groupTiebreaks, nextTiebreakChoice, tiebreakBracketWarning } from '../../../../utils/admin-tiebreak'
import { formatGroupLabel, tournamentDate } from '../../../../utils/public-tournament'
import { adminTeamPath, type TeamLinkBuilder } from '../../../../utils/team-links'

definePageMeta({ layout: false, key: route => route.path })
useHead({ title: 'Eliminatorias · El Puig Champions League', meta: [{ name: 'robots', content: 'noindex' }] })

const tournamentId = String(useRoute().params.tournamentId)
const settingsPath = `/admin/torneos/${tournamentId}`
const teamLinkBuilder: TeamLinkBuilder = team => adminTeamPath(tournamentId, team.id)
const {
  tournament, matches, standings, readiness, loading, missing, tournamentUnavailable, loadError, sessionExpired,
  saveState, saving, saveError, saveErrorCode, saveNotice, savingAction, load, save, clearSaveFeedback,
} = useAdminKnockout(tournamentId)
const confirmations = {
  generate: {
    title: 'Regenerar cuadro',
    description: 'Se sustituirán todos los partidos de eliminatoria. Se perderán los cruces asignados y los horarios editados.',
    variant: 'danger',
  },
  delete: {
    title: 'Eliminar cuadro',
    description: 'Se eliminarán todos los partidos de eliminatoria. Se conservarán los partidos de grupo.',
    variant: 'danger',
  },
  classification: {
    title: 'Aplicar cruces por clasificación',
    description: 'Se asignarán los equipos de la primera ronda según la clasificación. Se sustituirán los cruces actuales y las rondas siguientes volverán a mostrar sus etiquetas provisionales.',
    variant: 'primary',
  },
} as const
const dialog = ref<keyof typeof confirmations>()
type TieChoice = ReturnType<typeof groupTiebreaks>[number]
type TiebreakDialog = { groupId: number; groupName: string } & (
  | { kind: 'choose'; tie: TieChoice; continuing: boolean }
  | { kind: 'clear' }
)
const tiebreakDialog = shallowRef<TiebreakDialog>()
const selectedTeamId = ref<number | null>(null)
const tiebreakDirty = computed(() => selectedTeamId.value !== null)
const savingTiebreak = computed(() => savingAction.value === 'choose-tiebreak' || savingAction.value === 'clear-tiebreak')
const groupClassifications = computed(() => standings.value?.groups.map(group => ({
  ...group, name: formatGroupLabel(group.name), ties: groupTiebreaks(group),
})))
const rounds = computed(() => knockoutRounds(matches.value ?? []))
const firstRound = computed(() => rounds.value.find(round => round.stage === tournament.value?.knockoutStart)?.matches ?? [])
const qualifiedIds = computed(() => new Set(readiness.value?.qualifiers.map(team => team.id)))
const assigned = computed(() => manualPairingDraft(firstRound.value, qualifiedIds.value))
const baseline = shallowRef<PairingDraft[]>([])
const draft = ref<PairingDraft[]>([])
const dirty = computed(() => draft.value.length !== baseline.value.length || draft.value.some((row, index) => {
  const saved = baseline.value[index]
  return row.matchId !== saved?.matchId || row.homeTeamId !== saved.homeTeamId || row.awayTeamId !== saved.awayTeamId
}))
const payload = computed(() => buildManualPairings(draft.value, firstRound.value, qualifiedIds.value))
const pairingBlock = computed(() => tournament.value && readiness.value && matches.value
  ? knockoutPairingBlock(tournament.value, readiness.value, matches.value)
  : undefined,
)
const disabled = computed(() => loading.value || saving.value || !!loadError.value || !readiness.value)
const canGenerate = computed(() => !disabled.value && !dirty.value && !readiness.value?.generationBlocks.length)
const result = computed(() => tournament.value && matches.value && tournamentResult(tournament.value, matches.value))
const tournamentSummary = computed(() => tournament.value
  ? [tournament.value.name, tournamentDate(tournament.value.date)].filter(Boolean).join(' · ')
  : undefined,
)
useTeamDraftGuard(() => dirty.value || tiebreakDirty.value, () => saving.value, () => sessionExpired.value)

function resetPairings(rows: PairingDraft[]) {
  baseline.value = rows
  draft.value = rows
}

watch(assigned, (rows) => {
  if (!dirty.value) resetPairings(rows)
})

function discard() {
  if (confirmDiscardTeamChanges()) {
    clearSaveFeedback()
    resetPairings(assigned.value)
  }
}

function beforeLogout() {
  if (!dirty.value && !tiebreakDirty.value) return true
  if (!confirmDiscardTeamChanges()) return false
  resetPairings(assigned.value)
  selectedTeamId.value = null
  tiebreakDialog.value = undefined
  return true
}

function openDialog(kind: NonNullable<typeof dialog.value>) {
  clearSaveFeedback()
  dialog.value = kind
}

function cancelDialog() {
  if (saving.value) return
  dialog.value = undefined
  clearSaveFeedback()
}

async function afterSave(saved: boolean) {
  if (!saved) return
  dialog.value = undefined
  await load()
}

async function generate() {
  if (!canGenerate.value) return
  if (rounds.value.length && dialog.value !== 'generate') {
    openDialog('generate')
    return
  }
  await afterSave(await save({ action: 'generate' }))
}

async function confirmAction() {
  if (disabled.value || dirty.value) return
  switch (dialog.value) {
    case 'generate': return generate()
    case 'delete':
      if (rounds.value.length && !readiness.value?.started) await afterSave(await save({ action: 'delete' }))
      break
    case 'classification':
      if (!pairingBlock.value) await afterSave(await save({ action: 'pairings', body: { mode: 'classification' } }))
      break
  }
}

async function saveManualPairings() {
  if (disabled.value || pairingBlock.value || !dirty.value || !payload.value) return
  const saved = await save({ action: 'pairings', body: payload.value })
  if (saved) baseline.value = draft.value
  await afterSave(saved)
}

async function advance() {
  if (disabled.value || dirty.value || !rounds.value.length) return
  await afterSave(await save({ action: 'advance' }))
}

function openTiebreak(next: TiebreakDialog) {
  clearSaveFeedback()
  selectedTeamId.value = null
  tiebreakDialog.value = next
}

function cancelTiebreak() {
  if (saving.value || loading.value || (tiebreakDirty.value && !confirmDiscardTeamChanges())) return
  selectedTeamId.value = null
  tiebreakDialog.value = undefined
  clearSaveFeedback()
}

async function chooseTiebreak() {
  const current = tiebreakDialog.value
  const teamId = selectedTeamId.value
  if (disabled.value || dirty.value || current?.kind !== 'choose'
    || teamId === null || !current.tie.options.some(row => row.team.id === teamId)) return

  if (!await save({ action: 'choose-tiebreak', groupId: current.groupId, teamId })) return
  selectedTeamId.value = null
  await load()
  const group = !loadError.value && standings.value?.groups.find(group => group.id === current.groupId)
  const next = group && nextTiebreakChoice(group, current.tie.teamIds, teamId)
  tiebreakDialog.value = next ? { ...current, tie: next, continuing: true } : undefined
}

async function clearTiebreak() {
  if (disabled.value || dirty.value || tiebreakDialog.value?.kind !== 'clear') return
  if (!await save({ action: 'clear-tiebreak', groupId: tiebreakDialog.value.groupId })) return
  tiebreakDialog.value = undefined
  await load()
}
</script>

<template>
  <NuxtLayout name="admin" :save-state="saveState" :tournament-summary="tournamentSummary" :before-logout="beforeLogout">
    <div class="space-y-5">
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div class="min-w-0 space-y-2">
          <SectionHeader title="Eliminatorias" />
          <AdminTournamentSwitcher
            section="eliminatorias" :tournament-id="tournamentId" :name="tournament?.name"
            :unavailable="tournamentUnavailable" :disabled="saving" @session-expired="sessionExpired = true"
          />
        </div>
        <RefreshButton v-if="tournament && !tournamentUnavailable" :loading="loading" :disabled="saving" @click="load" />
      </div>
      <ErrorState v-if="loadError && !tournamentUnavailable" :message="loadError" :retryable="!tournament && !missing" @retry="load" />
      <LoadingState v-else-if="!tournament && !tournamentUnavailable" message="Cargando el cuadro…" />

      <template v-if="tournament && standings && readiness && !tournamentUnavailable">
        <nav class="flex flex-wrap gap-x-4" aria-label="Gestionar esta edición">
          <NuxtLink :to="settingsPath" class="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-accent">Configuración del torneo <AppIcon name="arrow-right" /></NuxtLink>
          <NuxtLink :to="`/admin/calendario/${tournamentId}`" class="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-accent">Calendario <AppIcon name="arrow-right" /></NuxtLink>
          <NuxtLink to="/admin/directo" class="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-accent">Control en directo <AppIcon name="arrow-right" /></NuxtLink>
        </nav>

        <section class="space-y-3 rounded-panel border border-border bg-surface p-4 sm:p-5" aria-labelledby="knockout-readiness">
          <h2 id="knockout-readiness" class="font-display text-2xl font-bold">Preparación del cuadro</h2>
          <p class="text-sm text-muted">
            {{ readiness.completeGroups }} de {{ standings.groups.length }} grupos finalizados ·
            {{ readiness.qualifiers.length }} de {{ readiness.expected }} equipos necesarios para {{ knockoutRoundLabels[tournament.knockoutStart].toLowerCase() }}.
          </p>
          <ul v-if="readiness.generationBlocks.length" class="list-disc space-y-1 pl-5 text-sm text-muted">
            <li v-for="error in readiness.generationBlocks" :key="error">
              {{ describeKnockoutError({ error }, 'generate', { expected: readiness.expected, actual: readiness.qualifiers.length }) }}
            </li>
          </ul>
          <p v-else class="text-sm text-muted">La clasificación definitiva está lista para generar el cuadro.</p>
          <p v-if="dirty" class="text-sm text-muted">Guarda o descarta los cambios de los cruces manuales antes de continuar.</p>
          <div class="flex flex-wrap gap-2">
            <AppButton :variant="rounds.length ? 'secondary' : 'primary'" :icon="rounds.length ? 'rotate-ccw' : 'plus'" :disabled="!canGenerate" @click="generate">
              {{ saving && savingAction === 'generate' ? 'Generando…' : rounds.length ? 'Regenerar cuadro' : 'Generar cuadro' }}
            </AppButton>
            <template v-if="rounds.length">
              <RefreshButton label="Actualizar cruces" :loading="saving && savingAction === 'advance'" :disabled="disabled || dirty" @click="advance" />
              <AppButton variant="danger" icon="trash" :disabled="disabled || dirty || readiness.started" aria-haspopup="dialog" @click="openDialog('delete')">
                Eliminar cuadro
              </AppButton>
            </template>
          </div>
          <p v-if="!dialog && !savingTiebreak && savingAction !== 'pairings' && saveError" role="alert" class="text-sm text-danger">{{ saveError }}</p>
          <p v-if="!savingTiebreak && saveNotice" role="status" class="text-sm text-muted">{{ saveNotice }}</p>
        </section>

        <section class="space-y-3" aria-labelledby="knockout-standings">
          <h2 id="knockout-standings" class="font-display text-2xl font-bold">Clasificación definitiva</h2>
          <p v-if="rounds.length" class="text-sm text-muted">{{ tiebreakBracketWarning }}</p>
          <p v-if="savingTiebreak && saveNotice && !tiebreakDialog" role="status" class="text-sm text-accent">{{ saveNotice }}</p>
          <EmptyState v-if="!groupClassifications?.length" message="Todavía no hay grupos en este torneo." />
          <div v-else class="grid min-w-0 gap-3 xl:grid-cols-2">
            <section
              v-for="group in groupClassifications" :key="group.id" :aria-labelledby="`classification-${group.id}`"
              class="min-w-0 space-y-3 rounded-panel border border-border bg-surface p-4 sm:p-5"
            >
              <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <h3 :id="`classification-${group.id}`" class="min-w-0 font-display text-xl font-bold wrap-anywhere">{{ group.name }}</h3>
                <p class="text-sm text-muted">{{ group.complete ? 'Grupo finalizado' : 'Grupo sin finalizar' }}</p>
              </div>
              <ul v-if="group.ties.length" class="space-y-2">
                <li v-for="tie in group.ties" :key="tie.teamIds.join('-')" class="space-y-1 text-sm">
                  <p :class="tie.actionable ? 'font-semibold text-accent' : 'text-muted'">
                    {{ tie.actionable ? 'Empate pendiente de desempate' : 'Empate sin resolver' }}
                  </p>
                  <p class="text-muted wrap-anywhere">{{ tie.options.map(row => row.team.name).join(' · ') }}</p>
                  <AppButton
                    v-if="tie.actionable" variant="secondary" icon="check" :disabled="disabled || dirty" aria-haspopup="dialog"
                    @click="openTiebreak({ kind: 'choose', groupId: group.id, groupName: group.name, tie, continuing: false })"
                  >Resolver empate</AppButton>
                  <p v-else class="text-muted">
                    {{ group.complete ? 'No afecta al corte de clasificación.' : 'El grupo aún tiene partidos pendientes.' }}
                  </p>
                </li>
              </ul>
              <p v-else class="text-sm text-muted">Sin empates pendientes.</p>
              <AppButton
                variant="danger" icon="trash" :disabled="disabled || dirty" aria-haspopup="dialog"
                @click="openTiebreak({ kind: 'clear', groupId: group.id, groupName: group.name })"
              >Borrar decisiones</AppButton>
            </section>
          </div>
        </section>

        <EmptyState v-if="!rounds.length" message="Todavía no se ha generado el cuadro." />
        <template v-else>
          <section class="space-y-4 rounded-panel border border-border bg-surface p-4 sm:p-5" aria-labelledby="knockout-pairings">
            <h2 id="knockout-pairings" class="font-display text-2xl font-bold">Cruces de la primera ronda</h2>
            <p v-if="pairingBlock" class="text-sm text-muted">
              {{ describeKnockoutError({ error: pairingBlock }, 'pairings', { expected: readiness.expected, actual: readiness.qualifiers.length }) }}
            </p>
            <AdminKnockoutPairings
              v-if="draft.length" v-model="draft" :stage="tournament.knockoutStart" :teams="readiness.qualifiers"
              :disabled="disabled || !!pairingBlock" :saving="saving && !dialog && savingAction === 'pairings'"
              :dirty="dirty" :valid="!!payload" @save="saveManualPairings" @discard="discard"
              @update:model-value="clearSaveFeedback"
            />
            <p v-if="!dialog && savingAction === 'pairings' && saveError" role="alert" class="text-sm text-danger">{{ saveError }}</p>
            <div class="border-t border-border pt-4">
              <AppButton
                variant="secondary" icon="check" :disabled="disabled || !!pairingBlock || dirty"
                aria-haspopup="dialog" @click="openDialog('classification')"
              >Aplicar cruces por clasificación</AppButton>
            </div>
          </section>

          <section v-for="round in rounds" :key="round.stage" class="space-y-3" :aria-labelledby="`round-${round.stage}`">
            <h2 :id="`round-${round.stage}`" class="font-display text-2xl font-bold">{{ knockoutRoundLabels[round.stage] }}</h2>
            <div class="grid min-w-0 gap-3 xl:grid-cols-2">
              <div v-for="(match, index) in round.matches" :key="match.id" class="min-w-0 space-y-1">
                <h3 v-if="round.matches.length > 1" class="text-sm font-semibold text-muted">{{ knockoutMatchTitle(round.stage, index + 1) }}</h3>
                <MatchCard :match="match" :team-link="teamLinkBuilder" />
              </div>
            </div>
            <dl
              v-if="round.stage === 'final' && (result?.champion || result?.runnerUp)"
              class="flex flex-wrap gap-x-6 gap-y-2 rounded-panel border border-border bg-surface p-4"
            >
              <div v-if="result.champion" class="min-w-0">
                <dt class="text-sm text-success">Campeón</dt><dd class="font-semibold wrap-anywhere">{{ result.champion }}</dd>
              </div>
              <div v-if="result.runnerUp" class="min-w-0">
                <dt class="text-sm text-muted">Subcampeón</dt><dd class="font-semibold wrap-anywhere">{{ result.runnerUp }}</dd>
              </div>
            </dl>
          </section>
        </template>
      </template>
    </div>
    <AdminDialog v-if="dialog" :title="confirmations[dialog].title" :busy="saving" @cancel="cancelDialog">
      <div class="space-y-4">
        <p>{{ confirmations[dialog].description }}</p>
        <p v-if="saveError" role="alert" class="text-sm text-danger">{{ saveError }}</p>
        <div class="flex flex-wrap justify-end gap-2">
          <AppButton variant="secondary" icon="x" :disabled="saving" @click="cancelDialog">Cancelar</AppButton>
          <AppButton :variant="confirmations[dialog].variant" :icon="dialog === 'delete' ? 'trash' : dialog === 'classification' ? 'check' : 'rotate-ccw'" :disabled="disabled" @click="confirmAction">
            {{ saving ? 'Guardando…' : confirmations[dialog].title }}
          </AppButton>
        </div>
      </div>
    </AdminDialog>
    <AdminTiebreakDialog
      v-if="tiebreakDialog?.kind === 'choose'" v-model="selectedTeamId"
      :group-name="tiebreakDialog.groupName" :options="tiebreakDialog.tie.options" :continuing="tiebreakDialog.continuing"
      :has-bracket="!!rounds.length" :error="saveError" :busy="saving || loading"
      :settings-path="saveErrorCode === 'manual_tiebreak_not_configured' ? settingsPath : undefined"
      @confirm="chooseTiebreak" @cancel="cancelTiebreak" @update:model-value="clearSaveFeedback"
    />
    <AdminDialog v-else-if="tiebreakDialog?.kind === 'clear'" title="Borrar decisiones" :busy="saving" @cancel="cancelTiebreak">
      <div class="space-y-4">
        <p>Se borrarán todas las decisiones manuales de <strong class="wrap-anywhere">{{ tiebreakDialog.groupName }}</strong>. Puede volver a aparecer un empate que afecte al corte de clasificación.</p>
        <p class="text-sm text-muted">{{ tiebreakBracketWarning }}</p>
        <p v-if="saveError" role="alert" class="text-sm text-danger">{{ saveError }}</p>
        <div class="flex flex-wrap justify-end gap-2">
          <AppButton variant="secondary" icon="x" :disabled="saving" @click="cancelTiebreak">Cancelar</AppButton>
          <AppButton variant="danger" icon="trash" :disabled="disabled" @click="clearTiebreak">{{ saving ? 'Borrando…' : 'Borrar decisiones' }}</AppButton>
        </div>
      </div>
    </AdminDialog>
  </NuxtLayout>
</template>
