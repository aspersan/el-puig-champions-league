import type { MatchDto } from '../../server/services/calendar'
import type { GroupListDto } from '../../server/services/groups'
import type { TournamentDto } from '../../server/services/tournaments'
import { describeCalendarError, describeTimingIssues, type TimingErrors, type TimingSettings } from '../utils/admin-calendar'
import { isTeamRouteId } from '../utils/admin-teams'
import { tournamentDate } from '../utils/public-tournament'
import { useAdminSaveState } from './useAdminPanel'
import { useApi } from './useApi'

type CalendarChange =
  | { action: 'settings'; body: Partial<TimingSettings> }
  | { action: 'generate' }
  | { action: 'delete' }
  | { action: 'time'; matchId: number; scheduledAt: string | null }
  | { action: 'publish' }
  | { action: 'recalculate' }

export type RecalculationPreview = {
  matchCount: number
  scheduledCount: number
  changedCount: number
  clearedCount: number
  revision: number
}

export function useAdminCalendar(tournamentId: string) {
  const api = useApi()
  const panel = useAdminSaveState()
  const base = `/api/admin/tournaments/${encodeURIComponent(tournamentId)}`
  const request = new AbortController()
  const options = { retry: 0, timeout: 10000, signal: request.signal }
  const tournament = shallowRef<TournamentDto>()
  const membership = shallowRef<GroupListDto>()
  const matches = shallowRef<MatchDto[]>()
  const loading = ref(false)
  const loadError = ref('')
  const saveError = ref('')
  const previewError = ref('')
  const previewing = ref(false)
  const timingErrors = ref<TimingErrors>({})
  const savingAction = ref<CalendarChange['action']>()
  const missing = ref(false)
  const tournamentUnavailable = ref(false)
  const sessionExpired = ref(false)
  const tournamentSummary = computed(() => tournament.value
    ? [tournament.value.name, tournamentDate(tournament.value.date)].filter(Boolean).join(' · ')
    : undefined,
  )

  async function expireSession() {
    sessionExpired.value = true
    await panel.redirectToLogin()
  }

  async function load() {
    if (loading.value || panel.saving.value) return
    if (!isTeamRouteId(tournamentId)) {
      missing.value = true
      loadError.value = describeCalendarError({ error: 'invalid_id' }, 'read')
      return
    }

    loading.value = true
    loadError.value = ''
    try {
      const [edition, groups, fixtures] = await Promise.all([
        api<TournamentDto>(base, options),
        api<GroupListDto>(`${base}/groups`, options),
        api<{ matches: MatchDto[] }>(`${base}/matches`, options),
      ])
      if (request.signal.aborted) return
      if (edition.ok && groups.ok && fixtures.ok) {
        missing.value = false
        tournamentUnavailable.value = false
        tournament.value = edition.data
        membership.value = groups.data
        matches.value = fixtures.data.matches
        return
      }
      const failures = [edition, groups, fixtures].filter(result => !result.ok)
      if (failures.some(result => result.status === 401)) {
        await expireSession()
        return
      }
      const failure = failures[0]
      if (!failure) return
      missing.value = failures.some(result => result.status === 404 || result.status === 400)
      tournamentUnavailable.value = failures.some(result => result.status === 404 && result.error.error === 'not_found')
      loadError.value = describeCalendarError(failure.error, 'read')
    } finally {
      loading.value = false
    }
  }

  function clearSaveError() {
    saveError.value = ''
    timingErrors.value = {}
  }

  async function save(change: CalendarChange) {
    if (loading.value || missing.value || !matches.value) return false
    let saved = false
    await panel.runSave(async () => {
      clearSaveError()
      savingAction.value = change.action
      const result = await sendChange(change)
      if (request.signal.aborted) return false
      if (result.ok) {
        saved = true
        if ('date' in result.data) tournament.value = result.data
        return true
      }
      if (result.status === 401) await expireSession()
      else {
        saveError.value = describeCalendarError(result.error, change.action)
        if (change.action === 'settings' && result.error.error === 'invalid_request') {
          timingErrors.value = describeTimingIssues(result.error.issues).fields
        }
      }
      return false
    })
    return saved
  }

  function sendChange(change: CalendarChange) {
    switch (change.action) {
      case 'settings': return api<TournamentDto>(base, { ...options, method: 'PATCH', body: change.body })
      case 'publish': return api<TournamentDto>(base, { ...options, method: 'PATCH', body: { status: 'in_progress' } })
      case 'generate': return api<{ ok: true; matchCount: number }>(`${base}/calendar/generate`, { ...options, method: 'POST' })
      case 'delete': return api<{ ok: true; count: number }>(`${base}/calendar`, { ...options, method: 'DELETE' })
      case 'recalculate': return api<{ ok: true; matchCount: number; scheduledCount: number; changedCount: number; clearedCount: number; revision: number }>(
        `${base}/calendar/recalculate`, { ...options, method: 'POST' },
      )
      case 'time': return api<MatchDto>(`${base}/matches/${change.matchId}`, {
        ...options, method: 'PATCH', body: { scheduledAt: change.scheduledAt },
      })
    }
  }

  async function previewRecalculation(): Promise<RecalculationPreview | null> {
    if (previewing.value) return null
    previewing.value = true
    previewError.value = ''
    try {
      const result = await api<RecalculationPreview>(`${base}/calendar/recalculate`, options)
      if (request.signal.aborted) return null
      if (result.ok) return result.data
      if (result.status === 401) {
        await expireSession()
        return null
      }
      previewError.value = describeCalendarError(result.error, 'recalculate')
      return null
    } finally {
      previewing.value = false
    }
  }

  onMounted(load)
  onUnmounted(() => request.abort())

  return {
    ...panel, tournament, tournamentSummary, membership, matches, loading, missing, tournamentUnavailable, sessionExpired,
    loadError, saveError, previewError, previewing, timingErrors, savingAction, clearSaveError, load, save, previewRecalculation,
  }
}
