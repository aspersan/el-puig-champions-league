import type { MatchDto } from '../../server/services/calendar'
import type { TournamentDto } from '../../server/services/tournaments'
import type { TournamentStandingsDto } from '../../server/services/tournament-standings'
import { describeKnockoutError, knockoutReadiness } from '../utils/admin-knockout'
import { isTeamRouteId } from '../utils/admin-teams'
import { useAdminSaveState } from './useAdminPanel'
import { useApi } from './useApi'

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
  const loadError = ref('')
  const saveError = ref('')
  const savingAction = ref<'generate' | 'delete'>()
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
      loadError.value = describeKnockoutError(failure.error, 'read')
    } finally {
      loading.value = false
    }
  }

  function clearSaveFeedback() {
    saveError.value = ''
  }

  async function save(change: { action: 'generate' | 'delete' }) {
    if (loading.value || loadError.value || !readiness.value) return false

    let saved = false
    await panel.runSave(async () => {
      clearSaveFeedback()
      savingAction.value = change.action
      const result = change.action === 'generate'
        ? await api<{ ok: true; matchCount: number; revision: number }>(`${endpoint}/generate`, { ...options, method: 'POST' })
        : await api<{ ok: true; count: number }>(endpoint, { ...options, method: 'DELETE' })
      if (request.signal.aborted) return false
      if (result.ok) {
        saved = true
        return true
      }
      if (result.status === 401) {
        await expireSession()
      } else {
        saveError.value = describeKnockoutError(result.error, change.action)
      }
      return false
    })
    return saved
  }

  onMounted(load)
  onUnmounted(() => request.abort())

  return {
    ...panel, tournament, matches, standings, readiness, loading, missing, loadError, sessionExpired,
    saveError, savingAction, load, save, clearSaveFeedback,
  }
}
