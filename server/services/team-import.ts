import type { TeamImportLocation, TeamImportResult } from '../../shared/team-import'
import type { Database } from '../database'
import type { TeamImportCandidate } from './team-import-plan'
import { createTeam } from './teams'

export class TeamImportWriteError extends Error {
  constructor(
    readonly location: TeamImportLocation,
    readonly code: 'duplicate_name' | 'not_found' | 'import_failed',
  ) {
    super(code)
  }
}

export function writeTeamImport(
  tx: Parameters<Parameters<Database['transaction']>[0]>[0],
  tournamentId: number,
  candidates: readonly TeamImportCandidate[],
): TeamImportResult {
  let importedPlayerCount = 0
  for (const { location, input } of candidates) {
    const { roster, ...team } = input
    let result: ReturnType<typeof createTeam>
    try {
      result = createTeam(tx, tournamentId, team, roster)
    } catch {
      throw new TeamImportWriteError(location, 'import_failed')
    }
    if (result.status !== 'created') {
      throw new TeamImportWriteError(location, result.status === 'duplicate_name' ? 'duplicate_name' : 'not_found')
    }
    importedPlayerCount += result.team.players.length
  }
  return { importedTeamCount: candidates.length, importedPlayerCount }
}
