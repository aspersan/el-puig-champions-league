import type { MatchDto } from '../../server/services/calendar'
import type { GroupListDto } from '../../server/services/groups'
import type { MatchCounterAdjustment } from '../../server/services/match-live'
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
import { useAdminPanel } from './useAdminPanel'
import { useApi } from './useApi'

const DISPLAY_SYNC_INTERVAL = 3000

export function useAdminLiveControl() {
  const panel = useAdminPanel()
  const api = useApi()
  const request = new AbortController()
  const options = { retry: 0, timeout: 10000, signal: request.signal }
  const endpoint = computed(() => panel.tournament.value && `/api/admin/tournaments/${panel.tournament.value.id}`)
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

  async function loadControls() {
    const base = endpoint.value
    if (!base || loadingControls.value) return

    loadError.value = ''
    loadingControls.value = true
    try {
      const [matchResult, groupResult, displayResult] = await Promise.all([
        api<{ matches: MatchDto[] }>(`${base}/matches`, options),
        api<GroupListDto>(`${base}/groups`, options),
        api<AdminDisplayResponse>(`${base}/display`, options),
      ])
      if (request.signal.aborted) return
      if ([matchResult, groupResult, displayResult].some(result => !result.ok && result.status === 401)) {
        await panel.redirectToLogin()
        return
      }

      if (matchResult.ok) applyMatches(matchResult.data.matches)
      if (groupResult.ok) groupList.value = groupResult.data
      if (displayResult.ok) displayState.value = displayResult.data
      if (!matchResult.ok || !groupResult.ok || !displayResult.ok) {
        loadError.value = 'No se pudo cargar el control en directo.'
      }
    } finally {
      loadingControls.value = false
    }
  }

  async function syncDisplay() {
    const base = endpoint.value
    if (!base || !displayState.value || panel.saving.value || loadingControls.value || loadError.value) return
    if (document.hidden || syncRequest) return

    const controller = new AbortController()
    syncRequest = controller
    try {
      const result = await api<AdminDisplayResponse>(`${base}/display`, {
        retry: 0,
        timeout: 10000,
        signal: controller.signal,
      })
      if (controller.signal.aborted) return

      if (result.ok) {
        const merged = mergeServerDisplay(displayState.value, result.data, panel.saving.value)
        if (merged) displayState.value = merged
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

  watch(endpoint, loadControls, { immediate: true })
  onMounted(() => {
    syncTimer = setInterval(() => { void syncDisplay() }, DISPLAY_SYNC_INTERVAL)
  })
  onBeforeUnmount(() => {
    request.abort()
    stopDisplaySync()
  })

  async function refreshMatches(base: string) {
    const result = await api<{ matches: MatchDto[] }>(`${base}/matches`, options)
    if (request.signal.aborted) return

    if (result.ok) applyMatches(result.data.matches)
    else if (result.status === 401) await panel.redirectToLogin()
    else loadError.value = 'No se pudo actualizar la lista de partidos.'
  }

  async function reloadMatches() {
    const base = endpoint.value
    if (!base || loadingControls.value || panel.saving.value) return
    if (loadError.value) return loadControls()

    loadingControls.value = true
    try {
      await refreshMatches(base)
    } finally {
      loadingControls.value = false
    }
  }

  async function advanceKnockout(base: string) {
    const result = await api<{ filledCount: number }>(`${base}/knockout/advance`, { ...options, method: 'POST' })
    if (request.signal.aborted) return

    if (result.ok) {
      if (result.data.filledCount > 0) {
        advanceNotice.value = 'Se han actualizado los equipos de los cruces de eliminatoria.'
        await refreshMatches(base)
      }
    } else if (result.status === 401) {
      await panel.redirectToLogin()
    } else {
      advanceWarning.value = describeAdvanceFailure(result)
    }
  }

  async function saveMatch(
    command: { action: MatchAction } | { action: 'counters'; adjustment: MatchCounterAdjustment },
  ) {
    const base = endpoint.value
    const match = selectedMatch.value
    if (!base || !match || !actions.value?.[command.action] || loadError.value || loadingControls.value) return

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
          if (result.status === 409 || result.status === 404 || result.status === null) await refreshMatches(base)
        }
        return false
      }

      matches.value = matches.value.map(item => item.id === match.id ? result.data.match : item)
      if (match.stage !== 'group' && (command.action === 'finish' || command.action === 'reopen')) {
        await advanceKnockout(base)
      }
      return true
    })
  }

  async function saveDisplay(change: Partial<TvDisplayState>) {
    const base = endpoint.value
    if (!base || !display.value || loadError.value || loadingControls.value) return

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
      }
      return result.ok
    })
  }

  return {
    ...panel, matches, groupNames, teamCount, display, selectedId, selectedMatch, actions,
    loadingControls, loadError, saveError, advanceNotice, advanceWarning, loadControls, reloadMatches, saveMatch, saveDisplay,
  }
}
