import type { MatchDto } from '../../server/services/calendar'
import type { GroupListDto } from '../../server/services/groups'
import type { MatchCounterAdjustment } from '../../server/services/match-live'
import type { AdminTournamentListDto, TournamentDto } from '../../server/services/tournaments'
import type { TvDisplayState } from '../../server/validation/tv-display'
import {
  buildDisplayUpdate,
  defaultMatchId,
  describeAdminError,
  describeAdvanceFailure,
  matchActions,
  mergeServerDisplay,
  type AdminDisplayResponse,
  type MatchAction,
} from '../utils/admin-live'
import { canOfferTournamentClose, describeTournamentError } from '../utils/admin-tournaments'
import { useAdminSaveState } from './useAdminPanel'
import { useApi } from './useApi'

const DISPLAY_SYNC_INTERVAL = 3000
const TOURNAMENTS_ENDPOINT = '/api/admin/tournaments'
const TOURNAMENT_UNAVAILABLE = 'El torneo predeterminado ya no está disponible.'

function isNotFound(result: { ok: true } | { ok: false; status: number | null; error: { error: string } }) {
  return !result.ok && result.status === 404 && result.error.error === 'not_found'
}

export function useAdminLiveControl() {
  const panel = useAdminSaveState()
  const api = useApi()
  const request = new AbortController()
  const options = { retry: 0, timeout: 10000, signal: request.signal }
  const tournament = shallowRef<AdminTournamentListDto['tournaments'][number]>()
  const endpoint = computed(() => tournament.value && `${TOURNAMENTS_ENDPOINT}/${tournament.value.id}`)
  const readOnly = computed(() => tournament.value?.status === 'draft')
  const loading = ref(true)
  const failed = ref(false)
  const tournamentNotice = ref('')
  const matches = shallowRef<MatchDto[]>([])
  const groupList = shallowRef<GroupListDto>()
  const displayState = shallowRef<AdminDisplayResponse>()
  const display = computed(() => displayState.value?.display)
  const selectedId = ref<number>()
  const loadingControls = ref(false)
  const loadError = ref('')
  const saveError = ref('')
  const advanceNotice = ref('')
  const advanceWarning = ref('')
  let syncTimer: ReturnType<typeof setInterval> | undefined
  let syncRequest: AbortController | undefined

  const teamCount = computed(() => groupList.value && groupList.value.groups.reduce(
    (count, group) => count + group.teams.length,
    groupList.value.unassignedTeams.length,
  ))
  const groupNames = computed(() => new Map(groupList.value?.groups.map(group => [group.id, group.name])))
  const selectedMatch = computed(() => matches.value.find(match => match.id === selectedId.value))
  const actions = computed(() => selectedMatch.value && matchActions(
    selectedMatch.value,
    matches.value.find(match => match.status === 'live')?.id,
  ))

  function applyMatches(updatedMatches: MatchDto[]) {
    matches.value = updatedMatches
    if (!updatedMatches.some(match => match.id === selectedId.value)) selectedId.value = defaultMatchId(updatedMatches)
  }

  function clearTournamentData() {
    syncRequest?.abort()
    matches.value = []
    selectedId.value = undefined
    groupList.value = undefined
    displayState.value = undefined
    saveError.value = ''
    advanceNotice.value = ''
    advanceWarning.value = ''
  }

  async function resolveDefault() {
    const result = await api<AdminTournamentListDto>(TOURNAMENTS_ENDPOINT, options)
    if (request.signal.aborted) return false
    if (!result.ok) {
      if (result.status === 401) await panel.redirectToLogin()
      failed.value = true
      return false
    }

    const next = result.data.tournaments.find(edition => edition.id === result.data.defaultTournamentId)
    if (next?.id !== tournament.value?.id) clearTournamentData()
    tournament.value = next
    return true
  }

  async function readControls(base: string) {
    loadError.value = ''
    const [matchResult, groupResult, displayResult] = await Promise.all([
      api<{ matches: MatchDto[] }>(`${base}/matches`, options),
      api<GroupListDto>(`${base}/groups`, options),
      api<AdminDisplayResponse>(`${base}/display`, options),
    ])
    if (request.signal.aborted) return false
    const results = [matchResult, groupResult, displayResult]
    if (results.some(result => !result.ok && result.status === 401)) {
      await panel.redirectToLogin()
      return false
    }
    if (results.some(isNotFound)) return true

    if (matchResult.ok) applyMatches(matchResult.data.matches)
    if (groupResult.ok) groupList.value = groupResult.data
    if (displayResult.ok) displayState.value = displayResult.data
    if (results.some(result => !result.ok)) loadError.value = 'No se pudo cargar el control en directo.'
    return false
  }

  async function recoverDefault(previousBase: string) {
    tournamentNotice.value = 'El torneo anterior ya no está disponible.'
    tournament.value = undefined
    clearTournamentData()
    loadError.value = ''
    if (!await resolveDefault() || !endpoint.value) return

    const replacement = endpoint.value
    if (replacement === previousBase || await readControls(replacement)) {
      loadError.value = TOURNAMENT_UNAVAILABLE
      return
    }
    if (!loadError.value) tournamentNotice.value += ' Se ha abierto el nuevo torneo predeterminado.'
  }

  async function readDefaultControls(base: string) {
    if (await readControls(base)) await recoverDefault(base)
  }

  async function loadTournament() {
    if (loadingControls.value || panel.saving.value) return
    loading.value = true
    failed.value = false
    tournamentNotice.value = ''
    loadError.value = ''
    try {
      if (await resolveDefault() && endpoint.value) await readDefaultControls(endpoint.value)
    } finally {
      loading.value = false
    }
  }

  async function runControlRead(read: (base: string) => Promise<void>) {
    const base = endpoint.value
    if (!base || loading.value || loadingControls.value || panel.saving.value) return
    loadingControls.value = true
    try {
      await read(base)
    } finally {
      loadingControls.value = false
    }
  }

  function loadControls() {
    return runControlRead(readDefaultControls)
  }

  async function syncDisplay() {
    const base = endpoint.value
    if (!base || readOnly.value || !displayState.value || panel.saving.value ||
        loading.value || loadingControls.value || failed.value || loadError.value) return
    if (document.hidden || syncRequest) return

    const controller = new AbortController()
    syncRequest = controller
    try {
      const result = await api<AdminDisplayResponse>(`${base}/display`, {
        retry: 0,
        timeout: 10000,
        signal: controller.signal,
      })
      if (controller.signal.aborted || base !== endpoint.value || loading.value || loadingControls.value) return

      if (result.ok) {
        const merged = mergeServerDisplay(displayState.value, result.data, panel.saving.value)
        if (merged) displayState.value = merged
      } else if (isNotFound(result)) {
        await runControlRead(recoverDefault)
      }
    } finally {
      if (syncRequest === controller) syncRequest = undefined
    }
  }

  function stopDisplaySync() {
    if (syncTimer !== undefined) clearInterval(syncTimer)
    syncTimer = undefined
    syncRequest?.abort()
    syncRequest = undefined
  }

  onMounted(() => {
    void loadTournament()
    syncTimer = setInterval(() => { void syncDisplay() }, DISPLAY_SYNC_INTERVAL)
  })
  onBeforeUnmount(() => {
    request.abort()
    stopDisplaySync()
  })

  async function refreshMatches(base: string) {
    const result = await api<{ matches: MatchDto[] }>(`${base}/matches`, options)
    if (request.signal.aborted) return false

    if (result.ok) applyMatches(result.data.matches)
    else if (result.status === 401) await panel.redirectToLogin()
    else loadError.value = 'No se pudo actualizar la lista de partidos.'
    return isNotFound(result)
  }

  async function reloadMatches() {
    if (readOnly.value) return loadTournament()
    if (loadError.value) return loadControls()

    await runControlRead(async (base) => {
      if (await refreshMatches(base)) await recoverDefault(base)
    })
  }

  async function advanceKnockout(base: string) {
    const result = await api<{ filledCount: number }>(`${base}/knockout/advance`, { ...options, method: 'POST' })
    if (request.signal.aborted) return false

    if (result.ok) {
      if (result.data.filledCount > 0) {
        advanceNotice.value = 'Se han actualizado los equipos de los cruces de eliminatoria.'
        return refreshMatches(base)
      }
    } else if (result.status === 401) {
      await panel.redirectToLogin()
    } else {
      advanceWarning.value = describeAdvanceFailure(result)
    }
    return false
  }

  async function saveMatch(
    command: { action: MatchAction } | { action: 'counters'; adjustment: MatchCounterAdjustment },
  ) {
    const base = endpoint.value
    const match = selectedMatch.value
    if (!base || readOnly.value || !match || !actions.value?.[command.action] ||
        loadError.value || loading.value || loadingControls.value) return

    let needsRecovery = false
    await panel.runSave(async () => {
      saveError.value = ''
      advanceNotice.value = ''
      advanceWarning.value = ''
      const result = await api<{ match: MatchDto }>(`${base}/matches/${match.id}/${command.action}`, {
        ...options,
        method: 'POST',
        body: command.action === 'counters' ? command.adjustment : undefined,
      })
      if (request.signal.aborted) return false

      if (!result.ok) {
        if (result.status === 401) await panel.redirectToLogin()
        else {
          saveError.value = describeAdminError(result)
          if (result.status === 409 || result.status === 404 || result.status === null) {
            needsRecovery = await refreshMatches(base)
          }
        }
        return false
      }

      matches.value = matches.value.map(item => item.id === match.id ? result.data.match : item)
      if (match.stage !== 'group' && (command.action === 'finish' || command.action === 'reopen')) {
        needsRecovery = await advanceKnockout(base)
      }
      return true
    })
    if (needsRecovery) await runControlRead(recoverDefault)
  }

  async function finishTournament() {
    const base = endpoint.value
    const current = tournament.value
    if (
      !base || !current || readOnly.value || loading.value || loadingControls.value ||
      failed.value || panel.saving.value || loadError.value ||
      !canOfferTournamentClose(current.status, matches.value)
    ) return

    let needsRecovery = false
    await panel.runSave(async () => {
      saveError.value = ''
      const result = await api<TournamentDto>(base, {
        ...options,
        method: 'PATCH',
        body: { status: 'finished' },
      })
      if (request.signal.aborted) return false

      if (!result.ok) {
        if (result.status === 401) await panel.redirectToLogin()
        else {
          saveError.value = describeTournamentError(result.error, 'finish')
          if (result.status === 404) needsRecovery = true
        }
        return false
      }

      if (tournament.value) tournament.value = { ...tournament.value, ...result.data }
      return true
    })
    if (needsRecovery) await loadTournament()
  }

  async function saveDisplay(change: Partial<TvDisplayState>) {
    const base = endpoint.value
    if (!base || readOnly.value || !display.value || loadError.value || loading.value || loadingControls.value) return

    let needsRecovery = false
    await panel.runSave(async () => {
      saveError.value = ''
      // The public TV controls can also update these settings. Merge with the latest saved values.
      const current = await api<AdminDisplayResponse>(`${base}/display`, options)
      const result = current.ok
        ? await api<AdminDisplayResponse>(`${base}/display`, {
            ...options,
            method: 'PUT',
            body: buildDisplayUpdate(current.data, change),
          })
        : current
      if (request.signal.aborted) return false

      if (result.ok) displayState.value = result.data
      else if (result.status === 401) await panel.redirectToLogin()
      else {
        if (current.ok) displayState.value = current.data
        saveError.value = describeAdminError(result)
        needsRecovery = isNotFound(result)
      }
      return result.ok
    })
    if (needsRecovery) await runControlRead(recoverDefault)
  }

  return {
    ...panel, tournament, readOnly, loading, failed, tournamentNotice, loadTournament,
    matches, groupNames, teamCount, display, selectedId, selectedMatch, actions,
    loadingControls, loadError, saveError, advanceNotice, advanceWarning, loadControls, reloadMatches, saveMatch,
    finishTournament, saveDisplay,
  }
}
