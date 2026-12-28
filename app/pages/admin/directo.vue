<script setup lang="ts">
import type { MatchDto } from '../../../server/services/calendar'
import AdminDialog from '../../components/admin/AdminDialog.vue'
import AdminTeamCounters from '../../components/admin/AdminTeamCounters.vue'
import AdminTvControls from '../../components/admin/AdminTvControls.vue'
import AppButton from '../../components/ui/AppButton.vue'
import AppIcon from '../../components/ui/AppIcon.vue'
import EmptyState from '../../components/ui/EmptyState.vue'
import ErrorState from '../../components/ui/ErrorState.vue'
import LiveBadge from '../../components/ui/LiveBadge.vue'
import LoadingState from '../../components/ui/LoadingState.vue'
import RefreshButton from '../../components/ui/RefreshButton.vue'
import SectionHeader from '../../components/ui/SectionHeader.vue'
import { useAdminLiveControl } from '../../composables/useAdminLiveControl'
import { defaultMatchId, matchStatusLabels, shouldOfferChampionScreen, type MatchAction } from '../../utils/admin-live'
import { canOfferTournamentClose, tournamentStatusLabels } from '../../utils/admin-tournaments'
import { estimatedMatchTime, matchSideName, matchStageLabels } from '../../utils/match-display'
import { formatGroupLabel, tournamentDate } from '../../utils/public-tournament'
import { deriveTvChampion } from '../../utils/tv-view'

definePageMeta({ layout: false })
useHead({
  title: 'Control en directo · El Puig Champions League',
  meta: [{ name: 'robots', content: 'noindex' }],
})

const {
  tournament, readOnly, loading, failed, tournamentNotice, loadTournament, teamCount, groupNames, saveState, saving,
  matches, selectedId, selectedMatch, actions, display, loadingControls, loadError, saveError,
  advanceNotice, advanceWarning, loadControls, reloadMatches, saveMatch, finishTournament, saveDisplay,
} = useAdminLiveControl()

const dialog = ref<'select' | Exclude<MatchAction, 'start'>>()
const matchList = useTemplateRef<HTMLUListElement>('matchList')
const closePromptDismissed = ref(false)
const closePromptVisible = computed(() =>
  !!tournament.value
  && !loading.value
  && !loadingControls.value
  && !failed.value
  && !loadError.value
  && !closePromptDismissed.value
  && canOfferTournamentClose(tournament.value.status, matches.value),
)
const champion = computed(() => deriveTvChampion(matches.value))
const championPromptDismissed = ref(false)
const championPromptVisible = computed(() =>
  !!tournament.value
  && !readOnly.value
  && !loading.value
  && !loadingControls.value
  && !failed.value
  && !loadError.value
  && shouldOfferChampionScreen({
    champion: champion.value !== null,
    hasLiveMatch: matches.value.some(match => match.status === 'live'),
    displayMode: display.value?.mode,
    dismissed: championPromptDismissed.value,
  }),
)
watch(() => tournament.value?.id, () => {
  dialog.value = undefined
  closePromptDismissed.value = false
  championPromptDismissed.value = false
})
watch(dialog, async (kind) => {
  if (kind !== 'select') return

  await nextTick()
  const list = matchList.value
  const id = defaultMatchId(matches.value)
  if (!list || id === undefined) return

  const row = list.querySelector<HTMLElement>(`[data-match-id="${id}"]`)
  if (!row) return

  list.scrollTop = row.offsetTop - (list.clientHeight - row.offsetHeight) / 2
  row.querySelector('button')?.focus({ preventScroll: true })
}, { flush: 'post' })

const matchRowStyles = {
  scheduled: 'border-border bg-card',
  live: 'border-success/60 bg-success/10',
  finished: 'border-border bg-bg/55 text-muted',
}
const dialogCopy = computed(() => {
  if (dialog.value === 'finish' && selectedMatch.value) {
    const { homeGoals, awayGoals } = selectedMatch.value
    return {
      title: 'Finalizar partido',
      question: `¿Finalizar el partido con el resultado ${homeGoals} – ${awayGoals}?`,
      confirm: 'Finalizar',
    }
  }
  if (dialog.value === 'reopen') {
    return {
      title: 'Corregir partido',
      question: '¿Reabrir el partido? Volverá a estar en directo y conservará el marcador y las faltas.',
      confirm: 'Reabrir partido',
    }
  }
  if (dialog.value === 'unstart') {
    return {
      title: 'Reiniciar partido',
      question: '¿Deshacer el inicio? El partido volverá a estar programado y se pondrán a cero el marcador y las faltas.',
      confirm: 'Deshacer inicio',
    }
  }
})

const tournamentSummary = computed(() => {
  if (!tournament.value) return

  const { year, date } = tournament.value
  const teams = teamCount.value
  return [
    year === null ? tournament.value.name : `TORNEO ${year}`,
    tournamentDate(date),
    teams === undefined ? undefined : `${teams} ${teams === 1 ? 'equipo' : 'equipos'}`,
  ].filter(Boolean).join(' · ')
})
const savedMatchNames = computed(() => selectedMatch.value && {
  home: matchSideName(selectedMatch.value.homeTeam, selectedMatch.value.homeLabel),
  away: matchSideName(selectedMatch.value.awayTeam, selectedMatch.value.awayLabel),
})
const blockedReason = computed(() => {
  const status = selectedMatch.value?.status
  if (actions.value?.knockoutDraw) return 'Una eliminatoria no puede terminar en empate. Anota los penaltis en el marcador.'
  if (status === 'scheduled' && actions.value?.teamsMissing) return 'El partido necesita los dos equipos para poder iniciarse.'
  if (status !== 'live' && actions.value?.anotherLive) return 'Ya hay otro partido en directo.'
})

function matchContext(match: MatchDto): string {
  if (match.stage !== 'group') return matchStageLabels[match.stage]

  const groupName = match.groupId === null ? undefined : groupNames.value.get(match.groupId)
  return [
    match.roundNumber === null ? undefined : `Jornada ${match.roundNumber}`,
    groupName ? formatGroupLabel(groupName) : undefined,
  ].filter(Boolean).join(' / ') || matchStageLabels.group
}

function selectMatch(id: number) {
  selectedId.value = id
  dialog.value = undefined
}

function confirmAction() {
  const action = dialog.value
  if (!action || action === 'select') return

  dialog.value = undefined
  void saveMatch({ action })
}

function confirmFinishTournament() {
  void finishTournament()
}
</script>

<template>
  <NuxtLayout name="admin" :tournament-summary="tournamentSummary" :save-state="saveState">
    <div class="space-y-5">
      <div class="flex flex-wrap items-end justify-between gap-4">
        <SectionHeader
          title="CONTROL EN DIRECTO"
          :subtitle="readOnly ? 'Consulta los partidos de esta edición.' : 'Los cambios se guardan automáticamente y actualizan la pantalla pública.'"
        />
        <div class="flex flex-wrap gap-2">
          <RefreshButton
            v-if="tournament" :loading="loading || loadingControls" :disabled="saving"
            @click="reloadMatches"
          />
          <NuxtLink
            v-if="!readOnly"
            to="/directo"
            target="_blank"
            rel="noopener"
            class="action-surface inline-flex min-h-11 items-center gap-2 rounded-panel border border-border bg-card px-4 py-2 text-sm font-semibold hover:border-accent"
          >Ver pantalla pública <AppIcon name="external-link" /></NuxtLink>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <p v-if="tournament" class="min-w-0 text-muted wrap-anywhere">
          Torneo: <strong class="text-fg">{{ tournament.name }}</strong>
        </p>
        <span
          v-if="tournament"
          class="rounded-full border bg-surface px-2.5 py-1 text-xs font-semibold"
          :class="tournament.status === 'in_progress' ? 'border-success/45 text-success' : 'border-border text-fg'"
        >{{ tournamentStatusLabels[tournament.status] }}</span>
        <NuxtLink to="/admin/torneos" class="inline-flex min-h-11 items-center gap-2 font-semibold text-accent hover:underline">
          Ir a Torneos <AppIcon name="arrow-right" />
        </NuxtLink>
      </div>
      <div v-if="tournament && readOnly" class="rounded-panel border border-border bg-surface px-4 py-3 text-sm text-muted">
        <p role="status">Esta edición todavía no está publicada. El control en directo está en modo de solo lectura.</p>
        <NuxtLink
          :to="`/admin/calendario/${tournament.id}`"
          class="inline-flex min-h-11 items-center gap-2 font-semibold text-accent hover:underline"
        >Ir a Calendario para publicar <AppIcon name="arrow-right" /></NuxtLink>
      </div>
      <p v-if="tournamentNotice" role="status" class="text-sm text-muted">{{ tournamentNotice }}</p>
      <p v-if="saveError" role="alert" class="rounded-panel border border-danger/50 bg-surface px-4 py-3 text-sm text-danger">{{ saveError }}</p>
      <p v-if="advanceWarning && tournament" role="alert" class="rounded-panel border border-danger/50 bg-surface px-4 py-3 text-sm text-danger">
        {{ advanceWarning }}
        <NuxtLink :to="`/admin/eliminatorias/${tournament.id}`" class="font-semibold text-accent underline">Ir a Eliminatorias <AppIcon name="arrow-right" /></NuxtLink>
      </p>
      <p v-if="advanceNotice" role="status" class="rounded-panel border border-success/50 bg-surface px-4 py-3 text-sm text-success">{{ advanceNotice }}</p>

      <section
        v-if="closePromptVisible"
        aria-labelledby="close-tournament-title"
        class="flex flex-wrap items-center justify-between gap-3 rounded-panel border border-success/50 bg-surface p-4"
      >
        <p id="close-tournament-title" class="font-semibold wrap-anywhere">La final ha terminado. ¿Marcar el torneo como finalizado?</p>
        <div class="flex flex-wrap gap-2">
          <AppButton variant="secondary" icon="x" :disabled="saving" @click="closePromptDismissed = true">Ahora no</AppButton>
          <AppButton icon="flag" :disabled="saving" @click="confirmFinishTournament">Finalizar torneo</AppButton>
        </div>
      </section>

      <section
        v-if="championPromptVisible"
        aria-labelledby="champion-screen-title"
        class="flex flex-wrap items-center justify-between gap-3 rounded-panel border border-success/50 bg-surface p-4"
      >
        <p id="champion-screen-title" class="font-semibold wrap-anywhere">El campeón ya está decidido.</p>
        <div class="flex flex-wrap gap-2">
          <AppButton variant="secondary" icon="x" :disabled="saving" @click="championPromptDismissed = true">Ahora no</AppButton>
          <AppButton icon="trophy" :disabled="saving" @click="saveDisplay({ mode: 'champion' })">Mostrar el campeón en la TV</AppButton>
        </div>
      </section>

      <LoadingState v-if="loading || loadingControls" />
      <ErrorState v-else-if="failed" message="No se pudo cargar el torneo." retryable @retry="loadTournament" />
      <EmptyState v-else-if="!tournament" message="Todavía no hay torneos disponibles." />
      <ErrorState v-else-if="loadError" :message="loadError" retryable @retry="loadControls" />

      <template v-else>
        <section class="flex flex-wrap items-center justify-between gap-3 rounded-panel border border-border bg-surface p-4">
          <div class="min-w-0 space-y-1 wrap-anywhere">
            <h2 class="text-xs font-semibold tracking-widest text-accent">PARTIDO ACTUAL</h2>
            <p v-if="selectedMatch && savedMatchNames" class="font-semibold">
              {{ matchContext(selectedMatch) }} · {{ savedMatchNames.home }} — {{ savedMatchNames.away }}
            </p>
            <p v-else class="text-sm text-muted">Ningún partido seleccionado.</p>
          </div>
          <AppButton
            variant="secondary"
            :disabled="saving || !matches.length"
            aria-haspopup="dialog"
            @click="dialog = 'select'"
          >{{ readOnly ? 'Consultar partidos' : 'Cambiar partido' }} <AppIcon name="chevron-down" /></AppButton>
        </section>

        <template v-if="selectedMatch && savedMatchNames && actions">
          <div class="grid gap-4 md:grid-cols-2">
            <AdminTeamCounters
              side="home"
              :team="selectedMatch.homeTeam"
              :name="savedMatchNames.home"
              :goals="selectedMatch.homeGoals"
              :fouls="selectedMatch.homeFouls"
              :read-only="readOnly"
              :disabled="saving || !actions.counters"
              @adjust="saveMatch({ action: 'counters', adjustment: $event })"
            />
            <AdminTeamCounters
              side="away"
              :team="selectedMatch.awayTeam"
              :name="savedMatchNames.away"
              :goals="selectedMatch.awayGoals"
              :fouls="selectedMatch.awayFouls"
              :read-only="readOnly"
              :disabled="saving || !actions.counters"
              @adjust="saveMatch({ action: 'counters', adjustment: $event })"
            />
          </div>

          <section aria-label="Estado del partido" class="space-y-3 rounded-panel border border-border bg-surface p-4">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <LiveBadge v-if="selectedMatch.status === 'live'" />
              <p v-else class="text-xs font-semibold tracking-widest text-muted uppercase">
                {{ matchStatusLabels[selectedMatch.status] }}
              </p>
              <div v-if="!readOnly" class="flex flex-wrap gap-2">
                <AppButton variant="secondary" icon="play" :disabled="saving || !actions.start" @click="saveMatch({ action: 'start' })">
                  Iniciar partido
                </AppButton>
                <AppButton icon="flag" :disabled="saving || !actions.finish" aria-haspopup="dialog" @click="dialog = 'finish'">
                  Finalizar
                </AppButton>
                <AppButton
                   variant="danger"
                  icon="rotate-ccw"
                  :disabled="saving || (!actions.reopen && !actions.unstart)"
                  aria-haspopup="dialog"
                  @click="dialog = actions.reopen ? 'reopen' : 'unstart'"
                >Corregir / reiniciar</AppButton>
              </div>
            </div>
            <p v-if="!readOnly && blockedReason" class="text-sm text-muted">{{ blockedReason }}</p>
          </section>
        </template>
        <EmptyState
          v-else
          :message="matches.length ? (readOnly ? 'Selecciona un partido para consultar el resultado.' : 'Selecciona un partido para consultar o corregir el resultado.') : 'Todavía no hay partidos en el calendario.'"
        />

        <AdminTvControls
          v-if="display && !readOnly"
          :display="display"
          :champion-available="champion !== null"
          :disabled="saving"
          @change="saveDisplay"
        />
      </template>

      <AdminDialog v-if="dialog === 'select'" title="Seleccionar partido" :busy="saving" @cancel="dialog = undefined">
        <ul ref="matchList" class="relative max-h-[50dvh] space-y-2 overflow-y-auto overscroll-contain p-1.5">
          <li
            v-for="match in matches"
            :key="match.id"
            :data-match-id="match.id"
            class="flex flex-wrap items-center justify-between gap-3 rounded-panel border p-3"
            :class="matchRowStyles[match.status]"
          >
            <div class="min-w-0 space-y-1 wrap-anywhere">
              <p class="text-xs font-semibold" :class="match.status === 'finished' ? 'text-muted' : 'text-accent'">{{ matchContext(match) }}</p>
              <p class="font-semibold">
                {{ matchSideName(match.homeTeam, match.homeLabel) }} — {{ matchSideName(match.awayTeam, match.awayLabel) }}
              </p>
              <p class="text-sm" :class="match.status === 'live' ? 'text-success' : 'text-muted'">
                <template v-if="match.scheduledAt">
                  <time :datetime="match.scheduledAt">{{ estimatedMatchTime(match.scheduledAt, 'Europe/Madrid') }}</time> ·
                </template>
                {{ matchStatusLabels[match.status] }}<template v-if="match.id === selectedId"> · Seleccionado</template>
              </p>
            </div>
            <AppButton
              variant="secondary"
              :aria-label="`Seleccionar: ${matchSideName(match.homeTeam, match.homeLabel)} contra ${matchSideName(match.awayTeam, match.awayLabel)}`"
              @click="selectMatch(match.id)"
            >Seleccionar <AppIcon name="arrow-right" /></AppButton>
          </li>
        </ul>
        <div class="mt-4 flex justify-end">
          <AppButton variant="secondary" icon="x" @click="dialog = undefined">Cancelar</AppButton>
        </div>
      </AdminDialog>

      <AdminDialog v-else-if="dialogCopy && !readOnly" :title="dialogCopy.title" :busy="saving" @cancel="dialog = undefined">
        <p>{{ dialogCopy.question }}</p>
        <div class="mt-5 flex flex-wrap justify-end gap-2">
          <AppButton variant="secondary" icon="x" @click="dialog = undefined">Cancelar</AppButton>
          <AppButton :variant="dialog === 'finish' ? 'primary' : 'danger'" :icon="dialog === 'finish' ? 'flag' : 'rotate-ccw'" @click="confirmAction">
            {{ dialogCopy.confirm }}
          </AppButton>
        </div>
      </AdminDialog>
    </div>
  </NuxtLayout>
</template>
