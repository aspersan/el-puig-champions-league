import type { MatchDto } from '../../server/services/calendar'
import type { TournamentDto } from '../../server/services/tournaments'
import type { TournamentStandingsDto } from '../../server/services/tournament-standings'
import type { KnockoutPairingsInput } from '../../server/validation/knockout'
import { describeKnockoutError, knockoutReadiness } from '../utils/admin-knockout'
import { isTeamRouteId } from '../utils/admin-teams'
import { describeTiebreakError } from '../utils/admin-tiebreak'
import { useAdminSaveState } from './useAdminPanel'
import { useApi } from './useApi'

type Change =
  | { action: 'generate' | 'delete' | 'advance' }
  | { action: 'pairings'; body: KnockoutPairingsInput }
  | { action: 'choose-tiebreak'; groupId: number; teamId: number }
  | { action: 'clear-tiebreak'; groupId: number }

export function useAdminKnockout(tournamentId: string) {
  const api = useApi()
  const panel = useAdminSaveState()
  const base = `/api/admin/tournaments/${encodeURIComponent(tournamentId)}`
  const endpoint = `${base}/knockout`
  const request = new AbortController()
  const options = { retry: 0, timeout: 10000, signal: request.signal }
  const tournament = shallowRef<TournamentDto>()
  const matches = shallowRef<MatchDto[]>()
  const standings = shallowRef<TournamentStandingsDto>()
  const loading = ref(false)
  const missing = ref(false)
  const tournamentUnavailable = ref(false)
  const loadError = ref('')
  const saveError = ref('')
  const saveErrorCode = ref('')
  const saveNotice = ref('')
  const savingAction = ref<Change['action']>()
  const sessionExpired = ref(false)
  const readiness = computed(() => tournament.value && standings.value && matches.value
    ? knockoutReadiness(tournament.value, standings.value.groups, matches.value)
    : undefined,
  )

  function expireSession() {
    sessionExpired.value = true
    return panel.redirectToLogin()
  }

  async function load() {
    if (loading.value || panel.saving.value) return
    if (!isTeamRouteId(tournamentId)) {
      missing.value = true
      loadError.value = describeKnockoutError({ error: 'invalid_id' }, 'read')
      return
    }

    loading.value = true
    loadError.value = ''
    try {
      const [edition, fixtures, table] = await Promise.all([
        api<TournamentDto>(base, options),
        api<{ matches: MatchDto[] }>(`${base}/matches`, options),
        api<TournamentStandingsDto>(`${base}/standings`, options),
      ])
      if (request.signal.aborted) return
      if (edition.ok && fixtures.ok && table.ok) {
        missing.value = false
        tournamentUnavailable.value = false
        tournament.value = edition.data
        matches.value = fixtures.data.matches
        standings.value = table.data
        return
      }

      const failures = [edition, fixtures, table].filter(result => !result.ok)
      if (failures.some(result => result.status === 401)) {
        await expireSession()
        return
      }
      const failure = failures[0]
      if (!failure) return
      missing.value = failures.some(result => result.status === 400 || result.status === 404)
      tournamentUnavailable.value = failures.some(result => result.status === 404 && result.error.error === 'not_found')
      loadError.value = describeKnockoutError(failure.error, 'read')
    } finally {
      loading.value = false
    }
  }

  function clearSaveFeedback() {
    saveError.value = ''
    saveErrorCode.value = ''
    saveNotice.value = ''
  }

  function sendChange(change: Change) {
    switch (change.action) {
      case 'generate': return api<{ ok: true; matchCount: number; revision: number }>(`${endpoint}/generate`, { ...options, method: 'POST' })
      case 'delete': return api<{ ok: true; count: number }>(endpoint, { ...options, method: 'DELETE' })
      case 'pairings': return api<{ ok: true; revision: number }>(`${endpoint}/pairings`, { ...options, method: 'PUT', body: change.body })
      case 'advance': return api<{ ok: true; filledCount: number; revision: number }>(`${endpoint}/advance`, { ...options, method: 'POST' })
      case 'choose-tiebreak': return api<{ ok: true; tiebreakOverride: number; revision: number }>(
        `${base}/groups/${change.groupId}/tiebreak`, { ...options, method: 'POST', body: { teamId: change.teamId } },
      )
      case 'clear-tiebreak': return api<{ ok: true; count: number; revision: number }>(
        `${base}/groups/${change.groupId}/tiebreak`, { ...options, method: 'DELETE' },
      )
    }
  }

  async function save(change: Change) {
    if (loading.value || loadError.value || !readiness.value) return false

    let saved = false
    await panel.runSave(async () => {
      clearSaveFeedback()
      savingAction.value = change.action
      const result = await sendChange(change)
      if (request.signal.aborted) return false
      if (result.ok) {
        saved = true
        if ('filledCount' in result.data && typeof result.data.filledCount === 'number') {
          saveNotice.value = result.data.filledCount > 0
            ? 'Se han actualizado los equipos de los cruces de eliminatoria.'
            : 'Los cruces ya están actualizados.'
        }
        if (change.action === 'choose-tiebreak') saveNotice.value = 'Se ha guardado la decisión de desempate.'
        if (change.action === 'clear-tiebreak' && 'count' in result.data) {
          saveNotice.value = result.data.count === 0 ? 'No había decisiones que borrar.' : 'Se han borrado las decisiones del grupo.'
        }
        return true
      }
      if (change.action === 'choose-tiebreak' || change.action === 'clear-tiebreak') {
        saveErrorCode.value = result.error.error
        saveError.value = describeTiebreakError(result.error)
        if (result.status === 401) await expireSession()
        return false
      }
      if (result.status === 401) {
        await expireSession()
      } else {
        const message = describeKnockoutError(result.error, change.action)
        if (result.status === 409 && result.error.error === 'round_incomplete') {
          saveNotice.value = message
          return true
        }
        saveError.value = message
      }
      return false
    })
    return saved
  }

  onMounted(load)
  onUnmounted(() => request.abort())

  return {
    ...panel, tournament, matches, standings, readiness, loading, missing, tournamentUnavailable, loadError, sessionExpired,
    saveError, saveErrorCode, saveNotice, savingAction, load, save, clearSaveFeedback,
  }
}
