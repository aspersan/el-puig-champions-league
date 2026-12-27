import type { RouteLocationRaw } from 'vue-router'
import type { PublicTournamentQuery } from './public-tournament-selection'

export type TeamLinkBuilder = (team: { id: number }) => RouteLocationRaw | null | undefined

export interface PublicTeamRoute {
  path: '/jugadores'
  query?: Record<string, string>
  hash: string
}

export function publicTeamPath(teamId: number, query?: PublicTournamentQuery): PublicTeamRoute {
  const location: PublicTeamRoute = {
    path: '/jugadores',
    hash: `#equipo-${teamId}`,
  }
  if (query && typeof query.torneo === 'string' && query.torneo.length > 0) {
    location.query = { torneo: query.torneo }
  }
  return location
}

export function adminTeamPath(tournamentId: string | number, teamId: string | number): string {
  return `/admin/equipos/${encodeURIComponent(String(tournamentId))}/${encodeURIComponent(String(teamId))}`
}

export function parseTeamHash(hash: string | null | undefined): number | null {
  if (typeof hash !== 'string') return null
  const match = /^#equipo-([1-9]\d*)$/.exec(hash)
  if (!match) return null
  const id = Number(match[1])
  return Number.isSafeInteger(id) ? id : null
}

export function isPublicTeamLinkRoute(to: { path: string; hash: string }): boolean {
  return to.path.replace(/\/$/, '') === '/jugadores' && parseTeamHash(to.hash) !== null
}
