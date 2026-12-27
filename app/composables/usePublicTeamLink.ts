import type { RouteLocationRaw } from 'vue-router'
import { publicTeamPath } from '../utils/team-links'
import { useSharedPublicTournamentQuery } from './usePublicTournament'

export function usePublicTeamLink(): (teamId: number) => RouteLocationRaw {
  const query = useSharedPublicTournamentQuery()
  return teamId => publicTeamPath(teamId, query.value)
}
