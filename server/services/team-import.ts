import { MAX_TEAM_IMPORT_RECORDS, type TeamImportLocation, type TeamImportPreview, type TeamImportResult } from '../../shared/team-import'
import type { Database } from '../database'
import { planTeamImport, type TeamImportCandidate } from './team-import-plan'
import { createTeam, listTeams, teamNameKey } from './teams'
import { getTournament } from './tournaments'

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

function planForTournament(db: Pick<Database, 'select'>, id: number, csv: string, firstWordOnly: boolean) {
  if (getTournament(db, id) === null) return null

  const names = new Set(listTeams(db, id).map(({ name }) => teamNameKey(name)))
  return planTeamImport(csv, names, { firstWordOnly, maxTeams: MAX_TEAM_IMPORT_RECORDS })
}

function excerpt(value: string) {
  return value.length > 240 ? `${value.slice(0, 239).toWellFormed()}…` : value
}

function boundedTeamName<T extends { teamName: string | null }>(item: T): T {
  return item.teamName === null ? item : { ...item, teamName: excerpt(item.teamName) }
}

export function previewTeamImport(db: Database, id: number, csv: string, firstWordOnly: boolean): TeamImportPreview | null {
  const plan = planForTournament(db, id, csv, firstWordOnly)
  if (plan === null) return null

  const { counts, teams, errors, warnings, changes } = plan.report
  return {
    counts,
    teams: teams.map(boundedTeamName),
    errors: errors.map(boundedTeamName),
    warnings: warnings.map(boundedTeamName),
    changes: changes.map(change => ({
      ...boundedTeamName(change), before: excerpt(change.before), after: excerpt(change.after),
    })),
  }
}

export function applyTeamImport(db: Database, id: number, csv: string, firstWordOnly: boolean) {
  return db.transaction((tx) => {
    const plan = planForTournament(tx, id, csv, firstWordOnly)
    if (plan === null) return { status: 'not_found' } as const
    const { errors } = plan.report
    if (errors.some(({ code }) => code === 'invalid_encoding')) return { status: 'invalid_encoding' } as const
    if (errors.some(({ code }) => code !== 'duplicate_team_in_tournament') || !plan.candidates.length) {
      return { status: 'import_validation_failed' } as const
    }
    if (errors.length > 0) return { status: 'duplicate_name' } as const

    return { status: 'applied', result: writeTeamImport(tx, id, plan.candidates) } as const
  }, { behavior: 'immediate' })
}
