import type { MatchDto } from '../../server/services/calendar'
import type { GroupListDto } from '../../server/services/groups'
import type { MatchCounterAdjustment } from '../../server/services/match-live'
import type { TvDisplayState } from '../../server/validation/tv-display'
import {
  buildDisplayUpdate,
  defaultMatchId,
  describeAdminError,
  matchActions,
  type AdminDisplayResponse,
  type MatchAction,
} from '../utils/admin-live'
import { useAdminPanel } from './useAdminPanel'
import { useApi } from './useApi'

export function useAdminLiveControl() {
  const panel = useAdminPanel()
  const api = useApi()
  const request = new AbortController()
  const options = { retry: 0, timeout: 10000, signal: request.signal }
  const endpoint = computed(() => panel.tournament.value && `/api/admin/tournaments/${panel.tournament.value.id}`)
  const matches = shallowRef<MatchDto[]>([])
  const groupList = shallowRef<GroupListDto>()
  const display = shallowRef<TvDisplayState>()
  const selectedId = ref<number>()
  const loadingControls = ref(false)
  const loadError = ref('')
  const saveError = ref('')
  const advanceNotice = ref('')
  const advanceWarning = ref('')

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
      if (displayResult.ok) display.value = displayResult.data.display
      if (!matchResult.ok || !groupResult.ok || !displayResult.ok) {
        loadError.value = 'No se pudo cargar el control en directo.'
      }
    } finally {
      loadingControls.value = false
    }
  }

  watch(endpoint, loadControls, { immediate: true })
  onBeforeUnmount(() => request.abort())

  async function refreshMatches(base: string) {
    const result = await api<{ matches: MatchDto[] }>(`${base}/matches`, options)
    if (request.signal.aborted) return

    if (result.ok) applyMatches(result.data.matches)
    else if (result.status === 401) await panel.redirectToLogin()
    else loadError.value = 'No se pudo actualizar la lista de partidos.'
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
    } else if (result.status !== 409 || result.error.error !== 'round_incomplete') {
      advanceWarning.value = `El partido se guardó, pero no se pudieron actualizar los cruces. ${describeAdminError(result)}`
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
        ? await api<{ display: TvDisplayState }>(`${base}/display`, {
            ...options,
            method: 'PUT',
            body: buildDisplayUpdate(current.data, change),
          })
        : current
      if (request.signal.aborted) return false

      if (result.ok) display.value = result.data.display
      else if (result.status === 401) await panel.redirectToLogin()
      else {
        if (current.ok) display.value = current.data.display
        saveError.value = describeAdminError(result)
      }
      return result.ok
    })
  }

  return {
    ...panel, matches, groupNames, teamCount, display, selectedId, selectedMatch, actions,
    loadingControls, loadError, saveError, advanceNotice, advanceWarning, loadControls, saveMatch, saveDisplay,
  }
}
