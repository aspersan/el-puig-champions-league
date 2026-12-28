import type { MatchDto } from '../../server/services/calendar'
import type { AdminTournamentListDto, TournamentDto } from '../../server/services/tournaments'
import type { TournamentDuplicateInput, TournamentUpdateInput } from '../../server/validation/tournament'
import { isTeamRouteId } from '../utils/admin-teams'
import { describeTournamentError, describeTournamentIssues } from '../utils/admin-tournaments'
import { useAdminSaveState } from './useAdminPanel'
import { useApi } from './useApi'

type TournamentChange =
  | { action: 'create'; name: string }
  | { action: 'settings'; body: TournamentUpdateInput }
  | { action: 'finish' }
  | { action: 'reopen' }
  | { action: 'delete'; id: number; confirmName: string }
  | { action: 'setActive'; tournamentId: number | null }
  | { action: 'duplicate'; id: number; body: TournamentDuplicateInput }

export function useAdminTournaments(tournamentId?: string, config: {
  immediate?: boolean
  onSessionExpired?: () => void
} = {}) {
  const api = useApi()
  const panel = useAdminSaveState()
  const base = '/api/admin/tournaments'
  const detail = `${base}/${encodeURIComponent(tournamentId ?? '')}`
  const request = new AbortController()
  const options = { retry: 0, timeout: 10000, signal: request.signal }
  const list = shallowRef<AdminTournamentListDto>()
  const tournaments = computed(() => list.value?.tournaments)
  const defaultTournamentId = computed(() => list.value?.defaultTournamentId ?? null)
  const publicCurrentId = computed(() => list.value?.publicCurrentId ?? null)
  const tournament = shallowRef<TournamentDto>()
  const matches = shallowRef<MatchDto[]>()
  const loading = ref(false)
  const missing = ref(false)
  const sessionExpired = ref(false)
  const loadError = ref('')
  const saveError = ref('')
  const saveAction = ref<TournamentChange['action']>()
  const fieldErrors = ref<ReturnType<typeof describeTournamentIssues>['fields']>({})

  function expireSession() {
    sessionExpired.value = true
    config.onSessionExpired?.()
    return panel.redirectToLogin()
  }

  async function load() {
    if (loading.value || panel.saving.value) return
    if (tournamentId !== undefined && !isTeamRouteId(tournamentId)) {
      missing.value = true
      loadError.value = describeTournamentError({ error: 'invalid_id' }, 'read')
      return
    }

    loading.value = true
    loadError.value = ''
    try {
      if (tournamentId === undefined) {
        const result = await api<AdminTournamentListDto>(base, options)
        if (request.signal.aborted) return
        if (result.ok) list.value = result.data
        else if (result.status === 401) await expireSession()
        else loadError.value = describeTournamentError(result.error, 'read')
        return
      }

      const [edition, fixtures] = await Promise.all([
        api<TournamentDto>(detail, options),
        api<{ matches: MatchDto[] }>(`${detail}/matches`, options),
      ])
      if (request.signal.aborted) return
      if (edition.ok && fixtures.ok) {
        missing.value = false
        tournament.value = edition.data
        matches.value = fixtures.data.matches
        return
      }

      const failures = [edition, fixtures].filter(result => !result.ok)
      if (failures.some(result => result.status === 401)) {
        await expireSession()
        return
      }
      const failure = failures[0]
      if (!failure) return
      missing.value = failure.status === 400 || failure.status === 404
      loadError.value = describeTournamentError(failure.error, 'read')
    } finally {
      loading.value = false
    }
  }

  function clearSaveError() {
    saveError.value = ''
    fieldErrors.value = {}
  }

  function sendChange(change: TournamentChange) {
    switch (change.action) {
      case 'create': return api<TournamentDto>(base, { ...options, method: 'POST', body: { name: change.name } })
      case 'settings': return api<TournamentDto>(detail, { ...options, method: 'PATCH', body: change.body })
      case 'finish': return api<TournamentDto>(detail, { ...options, method: 'PATCH', body: { status: 'finished' } })
      case 'reopen': return api<TournamentDto>(detail, { ...options, method: 'PATCH', body: { status: 'in_progress' } })
      case 'delete': return api<{ ok: true }>(`${base}/${change.id}`, { ...options, method: 'DELETE', body: { confirmName: change.confirmName } })
      case 'setActive': return api<{ activeTournamentId: number | null }>(`${base}/active`, {
        ...options, method: 'PUT', body: { tournamentId: change.tournamentId },
      })
      case 'duplicate': return api<TournamentDto>(`${base}/${change.id}/duplicate`, {
        ...options, method: 'POST', body: change.body,
      })
    }
  }

  async function save(change: TournamentChange) {
    if (loading.value || loadError.value) return
    if ((change.action === 'create' || change.action === 'setActive') && !list.value) return
    if ((change.action === 'settings' || change.action === 'finish' || change.action === 'reopen') && !tournament.value) return
    if (change.action === 'delete' && tournament.value?.id !== change.id &&
        !tournaments.value?.some(edition => edition.id === change.id)) return
    if (change.action === 'duplicate' && !tournaments.value?.some(edition => edition.id === change.id)) return

    let updated: TournamentDto | { ok: true } | { activeTournamentId: number | null } | undefined
    await panel.runSave(async () => {
      clearSaveError()
      saveAction.value = change.action
      const result = await sendChange(change)
      if (request.signal.aborted) return false
      if (result.ok) {
        updated = result.data
        if (change.action !== 'create' && change.action !== 'duplicate' && 'id' in updated) tournament.value = updated
        if (change.action === 'delete' && list.value) {
          list.value = {
            ...list.value,
            tournaments: list.value.tournaments.filter(edition => edition.id !== change.id),
          }
        }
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

  async function setActive(tournamentId: number | null) {
    const updated = await save({ action: 'setActive', tournamentId })
    if (!updated || !('activeTournamentId' in updated)) return false

    await load()
    // The write succeeded; an unsuccessful read must not leave the old badges visible.
    if (loadError.value) list.value = undefined
    return true
  }

  if (config.immediate !== false) onMounted(load)
  onUnmounted(() => request.abort())

  return {
    ...panel, list, tournaments, defaultTournamentId, publicCurrentId,
    tournament, matches, loading, missing, sessionExpired,
    loadError, saveError, saveAction, fieldErrors, load, save, setActive, clearSaveError,
  }
}
