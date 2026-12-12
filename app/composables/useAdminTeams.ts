import type { TeamDto, TeamSummaryDto } from '../../server/services/teams'
import type { TournamentDto } from '../../server/services/tournaments'
import { describeTeamLoadError, isTeamRouteId } from '../utils/admin-teams'
import { tournamentDate } from '../utils/public-tournament'
import { useAdminSaveState } from './useAdminPanel'
import { useApi } from './useApi'

const requestOptions = { retry: 0, timeout: 10000 }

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
  const missing = ref(false)

  const tournamentSummary = computed(() => {
    if (!tournament.value) return undefined

    return [
      tournament.value.name,
      tournamentDate(tournament.value.date),
      teams.value && `${teams.value.length} ${teams.value.length === 1 ? 'equipo' : 'equipos'}`,
    ].filter(Boolean).join(' · ')
  })

  async function redirectToLogin() {
    await panel.redirectToLogin()
  }

  async function load() {
    if (loading.value) return

    loading.value = true
    loadError.value = ''
    const options = { ...requestOptions, signal: request.signal }
    try {
      if (tournamentId === undefined) {
        const result = await api<{ tournaments: TournamentDto[] }>(baseUrl, options)
        if (request.signal.aborted) return
        if (result.ok) tournaments.value = result.data.tournaments
        else if (result.status === 401) await redirectToLogin()
        else loadError.value = describeTeamLoadError(result.error, 'tournament')
        return
      }

      if (!isTeamRouteId(tournamentId) || (teamId !== undefined && !isTeamRouteId(teamId))) {
        missing.value = true
        loadError.value = describeTeamLoadError({ error: 'invalid_id' }, 'tournament')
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
        loadError.value = describeTeamLoadError(failure.error, edition.ok && teamId !== undefined ? 'team' : 'tournament')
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

  onMounted(load)
  onUnmounted(() => request.abort())

  return {
    ...panel, tournaments, tournament, teams, team, loading, loadError, missing, tournamentSummary, load,
  }
}
