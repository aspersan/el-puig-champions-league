import { and, eq } from 'drizzle-orm'
import type { Database } from '../database'
import { teamCrests, teams } from '../database/schema'
import { bumpTournamentRevision } from './calendar'
import { getTeam, type TeamDto } from './teams'

const UPLOADED_CREST_URL_PREFIX = '/api/tournaments/'

export interface TeamCrestPayload {
  webp: Buffer
  hash: string
}

export type PutTeamCrestResult =
  | { status: 'updated'; team: TeamDto }
  | { status: 'unchanged'; team: TeamDto }
  | { status: 'not_found' }

export type RemoveTeamCrestResult =
  | { status: 'removed'; team: TeamDto }
  | { status: 'unchanged'; team: TeamDto }
  | { status: 'not_found' }

export type GetTeamCrestResult =
  | { status: 'found'; data: Buffer; hash: string }
  | { status: 'not_found' }

function crestUrl(tournamentId: number, teamId: number, hash: string): string {
  return `${UPLOADED_CREST_URL_PREFIX}${tournamentId}/crests/${teamId}-${hash}.webp`
}

export function putTeamCrest(
  db: Database,
  tournamentId: number,
  teamId: number,
  crest: TeamCrestPayload,
): PutTeamCrestResult {
  return db.transaction((tx): PutTeamCrestResult => {
    const team = tx
      .select({ id: teams.id, badgePath: teams.badgePath })
      .from(teams)
      .where(and(eq(teams.tournamentId, tournamentId), eq(teams.id, teamId)))
      .get()

    if (team === undefined) {
      return { status: 'not_found' }
    }

    const url = crestUrl(tournamentId, teamId, crest.hash)
    const existing = tx
      .select({ contentHash: teamCrests.contentHash })
      .from(teamCrests)
      .where(
        and(
          eq(teamCrests.tournamentId, tournamentId),
          eq(teamCrests.teamId, teamId),
        ),
      )
      .get()

    if (
      existing !== undefined &&
      existing.contentHash === crest.hash &&
      team.badgePath === url
    ) {
      const unchangedTeam = getTeam(tx, tournamentId, teamId)

      if (unchangedTeam === null) {
        throw new Error('Failed to load the team with an unchanged crest')
      }

      return { status: 'unchanged', team: unchangedTeam }
    }

    const now = new Date().toISOString()

    tx.insert(teamCrests)
      .values({
        teamId,
        tournamentId,
        contentHash: crest.hash,
        data: crest.webp,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: teamCrests.teamId,
        set: {
          tournamentId,
          contentHash: crest.hash,
          data: crest.webp,
          updatedAt: now,
        },
      })
      .run()

    tx.update(teams)
      .set({ badgePath: url })
      .where(and(eq(teams.tournamentId, tournamentId), eq(teams.id, teamId)))
      .run()

    bumpTournamentRevision(tx, tournamentId)

    const updatedTeam = getTeam(tx, tournamentId, teamId)

    if (updatedTeam === null) {
      throw new Error('Failed to load the updated team')
    }

    return { status: 'updated', team: updatedTeam }
  }, { behavior: 'immediate' })
}

export function removeTeamCrest(
  db: Database,
  tournamentId: number,
  teamId: number,
): RemoveTeamCrestResult {
  return db.transaction((tx): RemoveTeamCrestResult => {
    const team = tx
      .select({ id: teams.id, badgePath: teams.badgePath })
      .from(teams)
      .where(and(eq(teams.tournamentId, tournamentId), eq(teams.id, teamId)))
      .get()

    if (team === undefined) {
      return { status: 'not_found' }
    }

    const existing = tx
      .select({ teamId: teamCrests.teamId })
      .from(teamCrests)
      .where(
        and(
          eq(teamCrests.tournamentId, tournamentId),
          eq(teamCrests.teamId, teamId),
        ),
      )
      .get()

    if (existing === undefined) {
      const unchangedTeam = getTeam(tx, tournamentId, teamId)

      if (unchangedTeam === null) {
        throw new Error('Failed to load the team without a crest')
      }

      return { status: 'unchanged', team: unchangedTeam }
    }

    tx.delete(teamCrests)
      .where(
        and(
          eq(teamCrests.tournamentId, tournamentId),
          eq(teamCrests.teamId, teamId),
        ),
      )
      .run()

    if (
      team.badgePath !== null &&
      team.badgePath.startsWith(UPLOADED_CREST_URL_PREFIX)
    ) {
      tx.update(teams)
        .set({ badgePath: null })
        .where(and(eq(teams.tournamentId, tournamentId), eq(teams.id, teamId)))
        .run()
    }

    bumpTournamentRevision(tx, tournamentId)

    const updatedTeam = getTeam(tx, tournamentId, teamId)

    if (updatedTeam === null) {
      throw new Error('Failed to load the team without a crest')
    }

    return { status: 'removed', team: updatedTeam }
  }, { behavior: 'immediate' })
}

export function getTeamCrest(
  db: Pick<Database, 'select'>,
  tournamentId: number,
  teamId: number,
  hash: string,
): GetTeamCrestResult {
  const row = db
    .select({ data: teamCrests.data, contentHash: teamCrests.contentHash })
    .from(teamCrests)
    .where(
      and(
        eq(teamCrests.tournamentId, tournamentId),
        eq(teamCrests.teamId, teamId),
        eq(teamCrests.contentHash, hash),
      ),
    )
    .get()

  if (row === undefined) {
    return { status: 'not_found' }
  }

  return { status: 'found', data: row.data, hash: row.contentHash }
}
