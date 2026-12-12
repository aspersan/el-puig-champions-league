import type { TeamDto, TeamSummaryDto } from '../../server/services/teams'
import type { TournamentDto } from '../../server/services/tournaments'
import type { RosterInput, TeamCreateWithRosterInput, TeamUpdateInput } from '../../server/validation/team'
import { describeTeamError, isTeamRouteId, type RosterErrors, type TeamFieldErrors } from '../utils/admin-teams'
import { tournamentDate } from '../utils/public-tournament'
import { useAdminSaveState } from './useAdminPanel'
import { useApi } from './useApi'

const requestOptions = { retry: 0, timeout: 10000 }
type TeamChange = { method: 'POST'; body: TeamCreateWithRosterInput }
  | { method: 'PATCH'; body: Partial<TeamUpdateInput> }
  | { method: 'PUT'; body: RosterInput }
  | { method: 'DELETE' }

export function useAdminTeams(tournamentId?: string, teamId?: string) {
  const api = useApi()
  const panel = useAdminSaveState()
  const baseUrl = '/api/admin/tournaments'
  const tournamentUrl = `${baseUrl}/${encodeURIComponent(tournamentId ?? '')}`
  const teamsUrl = `${tournamentUrl}/teams`
  const teamUrl = `${teamsUrl}/${encodeURIComponent(teamId ?? '')}`
  const request = new AbortController()
  const tournaments = shallowRef<TournamentDto[]>()
  const tournament = shallowRef<TournamentDto>()
  const teams = shallowRef<TeamSummaryDto[]>()
  const team = shallowRef<TeamDto>()
  const loading = ref(false)
  const loadError = ref('')
  const saveError = ref('')
  const saveMethod = ref<TeamChange['method']>()
  const fieldErrors = ref<TeamFieldErrors>({})
  const rosterErrors = ref<RosterErrors>()
  const missing = ref(false)
  const sessionExpired = ref(false)

  const tournamentSummary = computed(() => {
    if (!tournament.value) return undefined

    return [
      tournament.value.name,
      tournamentDate(tournament.value.date),
      teams.value && `${teams.value.length} ${teams.value.length === 1 ? 'equipo' : 'equipos'}`,
    ].filter(Boolean).join(' · ')
  })

  function clearSaveErrors() {
    saveError.value = ''
    fieldErrors.value = {}
    rosterErrors.value = undefined
  }

  async function redirectToLogin() {
    sessionExpired.value = true
    await panel.redirectToLogin()
  }

  async function load() {
    if (loading.value || panel.saving.value) return

    loading.value = true
    loadError.value = ''
    const options = { ...requestOptions, signal: request.signal }
    try {
      if (tournamentId === undefined) {
        const result = await api<{ tournaments: TournamentDto[] }>(baseUrl, options)
        if (request.signal.aborted) return
        if (result.ok) tournaments.value = result.data.tournaments
        else if (result.status === 401) await redirectToLogin()
        else loadError.value = describeTeamError(result.error, 'tournament', 'read').message
        return
      }

      if (!isTeamRouteId(tournamentId) || (teamId !== undefined && !isTeamRouteId(teamId))) {
        missing.value = true
        loadError.value = describeTeamError({ error: 'invalid_id' }, 'tournament', 'read').message
        return
      }

      const [edition, items] = await Promise.all([
        api<TournamentDto>(tournamentUrl, options),
        teamId === undefined
          ? api<{ teams: TeamSummaryDto[] }>(teamsUrl, options)
          : api<TeamDto>(teamUrl, options),
      ])
      if (request.signal.aborted) return
      if ((!edition.ok && edition.status === 401) || (!items.ok && items.status === 401)) {
        await redirectToLogin()
        return
      }
      const failure = !edition.ok ? edition : !items.ok ? items : undefined
      if (!edition.ok || !items.ok) {
        if (!failure) return
        loadError.value = describeTeamError(failure.error, edition.ok && teamId !== undefined ? 'team' : 'tournament', 'read').message
        if (failure.status === 400 || failure.status === 404) {
          missing.value = true
          tournament.value = undefined
          teams.value = undefined
          team.value = undefined
        }
        return
      }
      missing.value = false
      tournament.value = edition.data
      if ('teams' in items.data) teams.value = items.data.teams
      else team.value = items.data
    } finally {
      loading.value = false
    }
  }

  async function save(change: TeamChange) {
    let updated: TeamDto | { ok: true } | undefined
    if (loading.value || missing.value || !tournament.value) return updated

    await panel.runSave(async () => {
      clearSaveErrors()
      saveMethod.value = change.method
      const url = change.method === 'POST' ? teamsUrl : change.method === 'PUT' ? `${teamUrl}/roster` : teamUrl
      const result = await api<TeamDto | { ok: true }>(
        url,
        { ...requestOptions, ...change, signal: request.signal },
      )
      if (request.signal.aborted) return false
      if (result.ok) {
        updated = result.data
        if ('id' in updated) team.value = updated
        return true
      }
      if (result.status === 401) {
        await redirectToLogin()
      } else {
        const error = describeTeamError(result.error, change.method === 'POST' ? 'tournament' : 'team', 'write')
        saveError.value = error.message
        fieldErrors.value = error.fields ?? {}
        rosterErrors.value = error.roster
        if (result.status === 404) missing.value = true
      }
      return false
    })
    return updated
  }

  onMounted(load)
  onUnmounted(() => request.abort())

  return {
    ...panel, tournaments, tournament, teams, team, loading, loadError, saveError, saveMethod, fieldErrors, rosterErrors,
    missing, sessionExpired, tournamentSummary, load, save, clearSaveErrors,
  }
}

export function confirmDiscardTeamChanges() {
  return window.confirm('Hay cambios sin guardar. ¿Quieres descartarlos?')
}

export function useTeamDraftGuard(dirty: () => boolean, saving: () => boolean, sessionExpired: () => boolean) {
  function canLeave() {
    return sessionExpired() || (!saving() && (!dirty() || confirmDiscardTeamChanges()))
  }

  function beforeUnload(event: BeforeUnloadEvent) {
    event.preventDefault()
    event.returnValue = true
  }

  onBeforeRouteLeave(canLeave)
  onBeforeRouteUpdate((to, from) => to.path === from.path || canLeave())
  watchEffect((onCleanup) => {
    if (!import.meta.client || (!dirty() && !saving())) return
    window.addEventListener('beforeunload', beforeUnload)
    onCleanup(() => window.removeEventListener('beforeunload', beforeUnload))
  })
}
