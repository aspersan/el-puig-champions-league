import type { MatchDto } from '../../server/services/calendar'
import type { GroupDto, GroupListDto } from '../../server/services/groups'
import type { TournamentDto } from '../../server/services/tournaments'
import type { DrawAssignmentInput, GroupCreateInput, TeamGroupAssignmentInput } from '../../server/validation/group'
import { describeGroupError, groupFixtureLocks } from '../utils/admin-groups'
import { isTeamRouteId } from '../utils/admin-teams'
import { tournamentDate } from '../utils/public-tournament'
import { useAdminSaveState } from './useAdminPanel'
import { useApi } from './useApi'

type Draw = { assignments: DrawAssignmentInput[] }
type GroupChange =
  | { action: 'create'; body: GroupCreateInput }
  | { action: 'rename'; groupId: number; body: GroupCreateInput }
  | { action: 'delete'; groupId: number }
  | { action: 'assign'; teamId: number; body: TeamGroupAssignmentInput }
  | { action: 'apply'; body: Draw }

export function useAdminGroups(tournamentId: string) {
  const api = useApi()
  const panel = useAdminSaveState()
  const base = `/api/admin/tournaments/${encodeURIComponent(tournamentId)}`
  const groupsUrl = `${base}/groups`
  const request = new AbortController()
  const options = { retry: 0, timeout: 10000, signal: request.signal }
  const tournament = shallowRef<TournamentDto>()
  const membership = shallowRef<GroupListDto>()
  const matches = shallowRef<MatchDto[]>([])
  const loading = ref(false)
  const previewing = ref(false)
  const loadError = ref('')
  const saveError = ref('')
  const missing = ref(false)
  const tournamentUnavailable = ref(false)
  const sessionExpired = ref(false)
  const locks = computed(() => groupFixtureLocks(matches.value))
  const tournamentSummary = computed(() => tournament.value
    ? [tournament.value.name, tournamentDate(tournament.value.date)].filter(Boolean).join(' · ')
    : undefined,
  )

  async function expireSession() {
    sessionExpired.value = true
    await panel.redirectToLogin()
  }

  async function load() {
    if (loading.value || panel.saving.value || previewing.value) return
    if (!isTeamRouteId(tournamentId)) {
      missing.value = true
      loadError.value = describeGroupError({ error: 'invalid_id' }, 'read')
      return
    }

    loading.value = true
    loadError.value = ''
    try {
      const [edition, groups, fixtures] = await Promise.all([
        api<TournamentDto>(base, options),
        api<GroupListDto>(groupsUrl, options),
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
      loadError.value = describeGroupError(failure.error, 'read')
    } finally {
      loading.value = false
    }
  }

  function clearSaveError() {
    saveError.value = ''
  }

  async function preview() {
    if (loading.value || panel.saving.value || previewing.value || missing.value || !membership.value) return
    previewing.value = true
    clearSaveError()
    try {
      const result = await api<Draw>(`${groupsUrl}/draw/preview`, { ...options, method: 'POST' })
      if (request.signal.aborted) return
      if (result.ok) return result.data.assignments
      if (result.status === 401) await expireSession()
      else saveError.value = describeGroupError(result.error, 'preview')
    } finally {
      previewing.value = false
    }
  }

  async function save(change: GroupChange) {
    if (loading.value || previewing.value || missing.value || !membership.value) return false

    let saved = false
    await panel.runSave(async () => {
      clearSaveError()
      const result = await sendChange(change)
      if (request.signal.aborted) return false
      if (result.ok) {
        saved = true
        return true
      }
      if (result.status === 401) await expireSession()
      else saveError.value = describeGroupError(result.error, change.action)
      return false
    })
    return saved
  }

  function sendChange(change: GroupChange) {
    switch (change.action) {
      case 'create': return api<GroupDto>(groupsUrl, { ...options, method: 'POST', body: change.body })
      case 'rename': return api<GroupDto>(`${groupsUrl}/${change.groupId}`, { ...options, method: 'PATCH', body: change.body })
      case 'delete': return api<{ ok: true }>(`${groupsUrl}/${change.groupId}`, { ...options, method: 'DELETE' })
      case 'assign': return api<{ ok: true }>(`${base}/teams/${change.teamId}/group`, { ...options, method: 'PUT', body: change.body })
      case 'apply': return api<{ ok: true }>(`${groupsUrl}/draw`, { ...options, method: 'POST', body: change.body })
    }
  }

  onMounted(load)
  onUnmounted(() => request.abort())

  return {
    ...panel, tournament, tournamentSummary, membership, locks, loading, previewing, missing, tournamentUnavailable, sessionExpired,
    loadError, saveError, clearSaveError, load, preview, save,
  }
}
