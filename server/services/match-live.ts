import { and, eq, sql } from 'drizzle-orm'
import type { Database } from '../database'
import { matches, tournaments } from '../database/schema'
import type { TvDisplayState } from '../validation/tv-display'
import {
  bumpTournamentRevision,
  getMatch,
  listMatches,
  type MatchDto,
} from './calendar'
import { parseTvDisplayState } from './tv-display'

export type MatchCounter = 'goals' | 'fouls'

export type MatchSide = 'home' | 'away'

export interface MatchCounterAdjustment {
  counter: MatchCounter
  side: MatchSide
  delta: 1 | -1
}

export type StartMatchResult =
  | { status: 'started'; match: MatchDto }
  | { status: 'tournament_not_found' }
  | { status: 'match_not_found' }
  | { status: 'match_not_scheduled' }
  | { status: 'teams_missing' }
  | { status: 'another_match_live' }

export type AdjustMatchCounterResult =
  | { status: 'adjusted'; match: MatchDto; changed: boolean }
  | { status: 'tournament_not_found' }
  | { status: 'match_not_found' }
  | { status: 'match_not_live' }

export type FinishMatchResult =
  | { status: 'finished'; match: MatchDto }
  | { status: 'tournament_not_found' }
  | { status: 'match_not_found' }
  | { status: 'match_not_live' }
  | { status: 'knockout_draw' }

export type ReopenMatchResult =
  | { status: 'reopened'; match: MatchDto }
  | { status: 'tournament_not_found' }
  | { status: 'match_not_found' }
  | { status: 'match_not_finished' }
  | { status: 'another_match_live' }

export type UnstartMatchResult =
  | { status: 'unstarted'; match: MatchDto }
  | { status: 'tournament_not_found' }
  | { status: 'match_not_found' }
  | { status: 'match_not_live' }

export interface LiveStateDto {
  revision: number
  liveMatch: MatchDto | null
  upcomingMatches: MatchDto[]
  display: TvDisplayState
}

type DatabaseReader = Pick<Database, 'select'>

type DatabaseTransaction = Parameters<
  Parameters<Database['transaction']>[0]
>[0]

function errorStringProperty(
  error: unknown,
  property: 'code' | 'message',
): string | null {
  if (!(error instanceof Error)) {
    return null
  }

  const value: unknown = Reflect.get(error, property)

  return typeof value === 'string' ? value : null
}

function isUniqueConstraintError(error: unknown): boolean {
  const code = errorStringProperty(error, 'code')
  const message = errorStringProperty(error, 'message') ?? ''

  return (
    code === 'SQLITE_CONSTRAINT_UNIQUE' ||
    /UNIQUE constraint failed/i.test(message)
  )
}

function tournamentExists(
  db: DatabaseReader,
  tournamentId: number,
): boolean {
  return (
    db
      .select({ id: tournaments.id })
      .from(tournaments)
      .where(eq(tournaments.id, tournamentId))
      .get() !== undefined
  )
}

function hasLiveMatch(db: DatabaseReader, tournamentId: number): boolean {
  return (
    db
      .select({ id: matches.id })
      .from(matches)
      .where(
        and(
          eq(matches.tournamentId, tournamentId),
          eq(matches.status, 'live'),
        ),
      )
      .get() !== undefined
  )
}

function readUpdatedMatch(
  db: DatabaseReader,
  tournamentId: number,
  matchId: number,
): MatchDto {
  const match = getMatch(db, tournamentId, matchId)

  if (match === null) {
    throw new Error('Updated match was not found after commit')
  }

  return match
}

function applyCounterUpdate(
  tx: DatabaseTransaction,
  tournamentId: number,
  matchId: number,
  adjustment: MatchCounterAdjustment,
): number {
  const delta = adjustment.delta
  const matchWhere = and(
    eq(matches.tournamentId, tournamentId),
    eq(matches.id, matchId),
    eq(matches.status, 'live'),
  )

  if (adjustment.counter === 'goals') {
    if (adjustment.side === 'home') {
      return tx
        .update(matches)
        .set({
          homeGoals: sql`MAX(0, ${matches.homeGoals} + ${delta})`,
        })
        .where(
          and(
            matchWhere,
            sql`${matches.homeGoals} + ${delta} >= 0`,
          ),
        )
        .run().changes
    }

    return tx
      .update(matches)
      .set({
        awayGoals: sql`MAX(0, ${matches.awayGoals} + ${delta})`,
      })
      .where(
        and(
          matchWhere,
          sql`${matches.awayGoals} + ${delta} >= 0`,
        ),
      )
      .run().changes
  }

  if (adjustment.side === 'home') {
    return tx
      .update(matches)
      .set({
        homeFouls: sql`MAX(0, ${matches.homeFouls} + ${delta})`,
      })
      .where(
        and(
          matchWhere,
          sql`${matches.homeFouls} + ${delta} >= 0`,
        ),
      )
      .run().changes
  }

  return tx
    .update(matches)
    .set({
      awayFouls: sql`MAX(0, ${matches.awayFouls} + ${delta})`,
    })
    .where(
      and(
        matchWhere,
        sql`${matches.awayFouls} + ${delta} >= 0`,
      ),
    )
    .run().changes
}

export function startMatch(
  db: Database,
  tournamentId: number,
  matchId: number,
): StartMatchResult {
  try {
    return db.transaction((tx): StartMatchResult => {
      if (!tournamentExists(tx, tournamentId)) {
        return { status: 'tournament_not_found' }
      }

      const match = getMatch(tx, tournamentId, matchId)

      if (match === null) {
        return { status: 'match_not_found' }
      }

      if (match.status !== 'scheduled') {
        return { status: 'match_not_scheduled' }
      }

      if (match.homeTeam === null || match.awayTeam === null) {
        return { status: 'teams_missing' }
      }

      if (hasLiveMatch(tx, tournamentId)) {
        return { status: 'another_match_live' }
      }

      tx.update(matches)
        .set({
          status: 'live',
          startedAt: new Date().toISOString(),
          finishedAt: null,
        })
        .where(
          and(
            eq(matches.tournamentId, tournamentId),
            eq(matches.id, matchId),
          ),
        )
        .run()

      bumpTournamentRevision(tx, tournamentId)

      return {
        status: 'started',
        match: readUpdatedMatch(tx, tournamentId, matchId),
      }
    })
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return { status: 'another_match_live' }
    }

    throw error
  }
}

export function adjustMatchCounter(
  db: Database,
  tournamentId: number,
  matchId: number,
  adjustment: MatchCounterAdjustment,
): AdjustMatchCounterResult {
  return db.transaction((tx): AdjustMatchCounterResult => {
    if (!tournamentExists(tx, tournamentId)) {
      return { status: 'tournament_not_found' }
    }

    const match = getMatch(tx, tournamentId, matchId)

    if (match === null) {
      return { status: 'match_not_found' }
    }

    if (match.status !== 'live') {
      return { status: 'match_not_live' }
    }

    const changed =
      applyCounterUpdate(tx, tournamentId, matchId, adjustment) === 1

    if (changed) {
      bumpTournamentRevision(tx, tournamentId)
    }

    return {
      status: 'adjusted',
      match: readUpdatedMatch(tx, tournamentId, matchId),
      changed,
    }
  })
}

export function finishMatch(
  db: Database,
  tournamentId: number,
  matchId: number,
): FinishMatchResult {
  return db.transaction((tx): FinishMatchResult => {
    if (!tournamentExists(tx, tournamentId)) {
      return { status: 'tournament_not_found' }
    }

    const match = getMatch(tx, tournamentId, matchId)

    if (match === null) {
      return { status: 'match_not_found' }
    }

    if (match.status !== 'live') {
      return { status: 'match_not_live' }
    }

    if (match.stage !== 'group' && match.homeGoals === match.awayGoals) {
      return { status: 'knockout_draw' }
    }

    tx.update(matches)
      .set({
        status: 'finished',
        finishedAt: new Date().toISOString(),
      })
      .where(
        and(
          eq(matches.tournamentId, tournamentId),
          eq(matches.id, matchId),
        ),
      )
      .run()

    bumpTournamentRevision(tx, tournamentId)

    return {
      status: 'finished',
      match: readUpdatedMatch(tx, tournamentId, matchId),
    }
  })
}

export function reopenMatch(
  db: Database,
  tournamentId: number,
  matchId: number,
): ReopenMatchResult {
  try {
    return db.transaction((tx): ReopenMatchResult => {
      if (!tournamentExists(tx, tournamentId)) {
        return { status: 'tournament_not_found' }
      }

      const match = getMatch(tx, tournamentId, matchId)

      if (match === null) {
        return { status: 'match_not_found' }
      }

      if (match.status !== 'finished') {
        return { status: 'match_not_finished' }
      }

      if (hasLiveMatch(tx, tournamentId)) {
        return { status: 'another_match_live' }
      }

      tx.update(matches)
        .set({
          status: 'live',
          finishedAt: null,
        })
        .where(
          and(
            eq(matches.tournamentId, tournamentId),
            eq(matches.id, matchId),
          ),
        )
        .run()

      bumpTournamentRevision(tx, tournamentId)

      return {
        status: 'reopened',
        match: readUpdatedMatch(tx, tournamentId, matchId),
      }
    })
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return { status: 'another_match_live' }
    }

    throw error
  }
}

export function unstartMatch(
  db: Database,
  tournamentId: number,
  matchId: number,
): UnstartMatchResult {
  return db.transaction((tx): UnstartMatchResult => {
    if (!tournamentExists(tx, tournamentId)) {
      return { status: 'tournament_not_found' }
    }

    const match = getMatch(tx, tournamentId, matchId)

    if (match === null) {
      return { status: 'match_not_found' }
    }

    if (match.status !== 'live') {
      return { status: 'match_not_live' }
    }

    tx.update(matches)
      .set({
        status: 'scheduled',
        startedAt: null,
        finishedAt: null,
        homeGoals: 0,
        awayGoals: 0,
        homeFouls: 0,
        awayFouls: 0,
      })
      .where(
        and(
          eq(matches.tournamentId, tournamentId),
          eq(matches.id, matchId),
        ),
      )
      .run()

    bumpTournamentRevision(tx, tournamentId)

    return {
      status: 'unstarted',
      match: readUpdatedMatch(tx, tournamentId, matchId),
    }
  })
}

export function getLiveState(
  db: Database,
  tournamentId: number,
): LiveStateDto | null {
  return db.transaction((tx): LiveStateDto | null => {
    const tournament = tx
      .select({
        revision: tournaments.revision,
        tvDisplayState: tournaments.tvDisplayState,
      })
      .from(tournaments)
      .where(eq(tournaments.id, tournamentId))
      .get()

    if (tournament === undefined) {
      return null
    }

    const matchRows = listMatches(tx, tournamentId)
    const liveMatch =
      matchRows.find((match) => match.status === 'live') ?? null
    const upcomingMatches = matchRows
      .filter((match) => match.status === 'scheduled')
      .slice(0, 2)

    return {
      revision: tournament.revision,
      liveMatch,
      upcomingMatches,
      display: parseTvDisplayState(tournament.tvDisplayState),
    }
  })
}
