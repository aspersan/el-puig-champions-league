import type { TournamentDto } from '../../server/services/tournaments'
import { describeTournamentError, describeTournamentIssues } from '../utils/admin-tournaments'
import { useAdminSaveState } from './useAdminPanel'
import { useApi } from './useApi'

export function useAdminTournaments() {
  const api = useApi()
  const panel = useAdminSaveState()
  const base = '/api/admin/tournaments'
  const request = new AbortController()
  const options = { retry: 0, timeout: 10000, signal: request.signal }
  const tournaments = shallowRef<TournamentDto[]>()
  const loading = ref(false)
  const sessionExpired = ref(false)
  const loadError = ref('')
  const saveError = ref('')
  const fieldErrors = ref<ReturnType<typeof describeTournamentIssues>['fields']>({})

  function expireSession() {
    sessionExpired.value = true
    return panel.redirectToLogin()
  }

  async function load() {
    if (loading.value || panel.saving.value) return

    loading.value = true
    loadError.value = ''
    try {
      const result = await api<{ tournaments: TournamentDto[] }>(base, options)
      if (request.signal.aborted) return
      if (result.ok) tournaments.value = result.data.tournaments
      else if (result.status === 401) await expireSession()
      else loadError.value = describeTournamentError(result.error, 'read')
    } finally {
      loading.value = false
    }
  }

  function clearSaveError() {
    saveError.value = ''
    fieldErrors.value = {}
  }

  async function save(change: { action: 'create'; name: string }) {
    if (loading.value || loadError.value || !tournaments.value) return

    let updated: TournamentDto | undefined
    await panel.runSave(async () => {
      clearSaveError()
      const result = await api<TournamentDto>(base, { ...options, method: 'POST', body: { name: change.name } })
      if (request.signal.aborted) return false
      if (result.ok) {
        updated = result.data
        return true
      }

      if (result.status === 401) {
        await expireSession()
      } else {
        saveError.value = describeTournamentError(result.error, change.action)
        if (result.error.error === 'invalid_request') {
          fieldErrors.value = describeTournamentIssues(result.error.issues).fields
        }
      }
      return false
    })
    return updated
  }

  onMounted(load)
  onUnmounted(() => request.abort())

  return {
    ...panel, tournaments, loading, sessionExpired, loadError, saveError, fieldErrors, load, save, clearSaveError,
  }
}
