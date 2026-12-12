import type { TournamentDto } from '../../server/services/tournaments'
import type { ApiErrorBody } from '../../server/utils/http-errors'

export function describeTeamLoadError(error: ApiErrorBody, context: 'tournament' | 'team'): string {
  switch (error.error) {
    case 'invalid_id':
      return 'El enlace del torneo o del equipo no es v?lido.'
    case 'not_found':
      return context === 'team' ? 'El equipo ya no est? disponible en este torneo.' : 'El torneo ya no est? disponible.'
    default:
      return 'No se pudieron cargar los datos. Int?ntalo de nuevo.'
  }
}

export function filterTeams<T extends { name: string }>(teams: readonly T[], query: string): T[] {
  const search = query.trim().toLowerCase()
  return teams.filter(team => team.name.toLowerCase().includes(search))
}

export function isTeamRouteId(id: string): boolean {
  return /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id))
}

// The admin endpoint already sorts by date (undated last) and then by ID, descending.
export function defaultTeamTournament(tournaments: readonly Pick<TournamentDto, 'id' | 'status'>[]) {
  return tournaments.find(tournament => tournament.status === 'in_progress')
    ?? tournaments.find(tournament => tournament.status === 'finished')
}
