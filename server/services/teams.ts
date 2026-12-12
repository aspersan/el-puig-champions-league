import { and, asc, count, desc, eq, or } from 'drizzle-orm'
import type { Database } from '../database'
import {
  matches,
  players,
  teams,
  tournaments,
  type NewPlayer,
  type NewTeam,
  type Player,
  type Team,
} from '../database/schema'
import type {
  RosterInput,
  TeamCreateInput,
  TeamUpdateInput,
} from '../validation/team'

export interface TeamPlayerDto {
  id: number
  name: string
  isCaptain: boolean
  sortOrder: number
}

export type TeamDto = Team & { players: TeamPlayerDto[] }

export type PublicTeamDto = Omit<TeamDto, 'captainEmail' | 'tiebreakOverride'>

export interface TeamSummaryDto {
  id: number
  tournamentId: number
  name: string
  shirtColor: string | null
  cycle: string | null
  badgePath: string | null
  groupId: number | null
  playerCount: number
}

export type CreateTeamResult =
  | { status: 'created'; team: TeamDto }
  | { status: 'tournament_not_found' }
  | { status: 'duplicate_name' }

export type UpdateTeamResult =
  | { status: 'updated'; team: TeamDto }
  | { status: 'not_found' }
  | { status: 'duplicate_name' }

export type DeleteTeamResult =
  | { status: 'deleted' }
  | { status: 'not_found' }
  | { status: 'has_matches' }

export type ReplaceRosterResult =
  | { status: 'replaced'; team: TeamDto }
  | { status: 'not_found' }

type DatabaseExecutor = Pick<
  Database,
  'select' | 'insert' | 'update' | 'delete'
>

type TransactionExecutor = Pick<Database, keyof DatabaseExecutor | 'transaction'>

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
    code === 'SQLITE_CONSTRAINT_PRIMARYKEY' ||
    /UNIQUE constraint failed/i.test(message)
  )
}

function isForeignKeyConstraintError(error: unknown): boolean {
  const code = errorStringProperty(error, 'code')
  const message = errorStringProperty(error, 'message') ?? ''

  return (
    code === 'SQLITE_CONSTRAINT_FOREIGNKEY' ||
    /FOREIGN KEY constraint failed/i.test(message)
  )
}

function toTeamPlayerDto(player: Player): TeamPlayerDto {
  return {
    id: player.id,
    name: player.name,
    isCaptain: player.isCaptain === 1,
    sortOrder: player.sortOrder,
  }
}

export function toTeamDto(
  team: Team,
  playerRows: readonly Player[],
): TeamDto {
  return {
    ...team,
    players: playerRows.map(toTeamPlayerDto),
  }
}

export function toPublicTeamDto(team: TeamDto): PublicTeamDto {
  const {
    captainEmail: _captainEmail,
    tiebreakOverride: _tiebreakOverride,
    ...publicTeam
  } = team
  void _captainEmail
  void _tiebreakOverride

  return publicTeam
}

function toTeamInsertValues(
  input: TeamCreateInput,
): Omit<NewTeam, 'tournamentId'> {
  return {
    name: input.name,
    shirtColor: input.shirtColor,
    cycle: input.cycle,
    captainEmail: input.captainEmail,
  }
}

function toTeamUpdateValues(patch: TeamUpdateInput): Partial<NewTeam> {
  const values: Partial<NewTeam> = {}

  if (patch.name !== undefined) values.name = patch.name
  if (patch.shirtColor !== undefined) values.shirtColor = patch.shirtColor
  if (patch.cycle !== undefined) values.cycle = patch.cycle
  if (patch.captainEmail !== undefined) {
    values.captainEmail = patch.captainEmail
  }

  return values
}

function findTeam(
  db: DatabaseExecutor,
  tournamentId: number,
  teamId: number,
): Team | null {
  const row = db
    .select()
    .from(teams)
    .where(
      and(eq(teams.tournamentId, tournamentId), eq(teams.id, teamId)),
    )
    .get()

  return row ?? null
}

export function teamNameKey(name: string): string {
  return name.trim().toLowerCase()
}

function isTeamNameTaken(
  db: DatabaseExecutor,
  tournamentId: number,
  name: string,
  excludeTeamId?: number,
): boolean {
  const normalizedName = teamNameKey(name)
  const rows = db
    .select({ id: teams.id, name: teams.name })
    .from(teams)
    .where(eq(teams.tournamentId, tournamentId))
    .all()

  return rows.some(
    (row) =>
      row.id !== excludeTeamId &&
      teamNameKey(row.name) === normalizedName,
  )
}

function buildRosterRows(teamId: number, roster: RosterInput): NewPlayer[] {
  const rows: NewPlayer[] = []

  if (roster.captain !== null) {
    rows.push({
      teamId,
      name: roster.captain,
      isCaptain: 1,
      sortOrder: 0,
    })
  }

  roster.players.forEach((name, index) => {
    rows.push({
      teamId,
      name,
      isCaptain: 0,
      sortOrder: index + 1,
    })
  })

  return rows
}

function insertRoster(
  db: DatabaseExecutor,
  teamId: number,
  roster: RosterInput,
): void {
  const rows = buildRosterRows(teamId, roster)

  if (rows.length > 0) {
    db.insert(players).values(rows).run()
  }
}

function teamHasMatches(
  db: DatabaseExecutor,
  tournamentId: number,
  teamId: number,
): boolean {
  const row = db
    .select({ id: matches.id })
    .from(matches)
    .where(
      and(
        eq(matches.tournamentId, tournamentId),
        or(
          eq(matches.homeTeamId, teamId),
          eq(matches.awayTeamId, teamId),
        ),
      ),
    )
    .get()

  return row !== undefined
}

export function listTeams(
  db: Pick<Database, 'select'>,
  tournamentId: number,
): TeamSummaryDto[] {
  return db
    .select({
      id: teams.id,
      tournamentId: teams.tournamentId,
      name: teams.name,
      shirtColor: teams.shirtColor,
      cycle: teams.cycle,
      badgePath: teams.badgePath,
      groupId: teams.groupId,
      playerCount: count(players.id),
    })
    .from(teams)
    .leftJoin(players, eq(players.teamId, teams.id))
    .where(eq(teams.tournamentId, tournamentId))
    .groupBy(teams.id)
    .orderBy(asc(teams.name), asc(teams.id))
    .all()
}

export function getTeam(
  db: DatabaseExecutor,
  tournamentId: number,
  teamId: number,
): TeamDto | null {
  const team = findTeam(db, tournamentId, teamId)

  if (team === null) {
    return null
  }

  const playerRows = db
    .select()
    .from(players)
    .where(eq(players.teamId, team.id))
    .orderBy(
      desc(players.isCaptain),
      asc(players.sortOrder),
      asc(players.id),
    )
    .all()

  return toTeamDto(team, playerRows)
}

export function createTeam(
  db: TransactionExecutor,
  tournamentId: number,
  input: TeamCreateInput,
  roster?: RosterInput,
): CreateTeamResult {
  try {
    return db.transaction((tx): CreateTeamResult => {
      const tournament = tx
        .select({ id: tournaments.id })
        .from(tournaments)
        .where(eq(tournaments.id, tournamentId))
        .get()

      if (tournament === undefined) {
        return { status: 'tournament_not_found' }
      }

      if (isTeamNameTaken(tx, tournamentId, input.name)) {
        return { status: 'duplicate_name' }
      }

      const row = tx
        .insert(teams)
        .values({
          tournamentId,
          ...toTeamInsertValues(input),
        })
        .returning()
        .get()

      if (row === undefined) {
        throw new Error('Failed to create team')
      }

      if (roster !== undefined) {
        insertRoster(tx, row.id, roster)
      }

      const team = getTeam(tx, tournamentId, row.id)

      if (team === null) {
        throw new Error('Failed to load the created team')
      }

      return { status: 'created', team }
    })
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return { status: 'duplicate_name' }
    }

    if (isForeignKeyConstraintError(error)) {
      return { status: 'tournament_not_found' }
    }

    throw error
  }
}

export function updateTeam(
  db: Database,
  tournamentId: number,
  teamId: number,
  input: TeamUpdateInput,
): UpdateTeamResult {
  const existingTeam = findTeam(db, tournamentId, teamId)

  if (existingTeam === null) {
    return { status: 'not_found' }
  }

  if (
    input.name !== undefined &&
    isTeamNameTaken(db, tournamentId, input.name, existingTeam.id)
  ) {
    return { status: 'duplicate_name' }
  }

  const values = toTeamUpdateValues(input)

  if (Object.keys(values).length > 0) {
    try {
      db.update(teams)
        .set(values)
        .where(
          and(eq(teams.tournamentId, tournamentId), eq(teams.id, teamId)),
        )
        .run()
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        return { status: 'duplicate_name' }
      }

      throw error
    }
  }

  const team = getTeam(db, tournamentId, teamId)

  if (team === null) {
    return { status: 'not_found' }
  }

  return { status: 'updated', team }
}

export function deleteTeam(
  db: Database,
  tournamentId: number,
  teamId: number,
): DeleteTeamResult {
  const team = findTeam(db, tournamentId, teamId)

  if (team === null) {
    return { status: 'not_found' }
  }

  if (teamHasMatches(db, tournamentId, teamId)) {
    return { status: 'has_matches' }
  }

  try {
    db.delete(teams)
      .where(and(eq(teams.tournamentId, tournamentId), eq(teams.id, teamId)))
      .run()
  } catch (error) {
    if (isForeignKeyConstraintError(error)) {
      return { status: 'has_matches' }
    }

    throw error
  }

  return { status: 'deleted' }
}

export function replaceRoster(
  db: Database,
  tournamentId: number,
  teamId: number,
  roster: RosterInput,
): ReplaceRosterResult {
  return db.transaction((tx): ReplaceRosterResult => {
    const team = findTeam(tx, tournamentId, teamId)

    if (team === null) {
      return { status: 'not_found' }
    }

    tx.delete(players).where(eq(players.teamId, team.id)).run()
    insertRoster(tx, team.id, roster)

    const updatedTeam = getTeam(tx, tournamentId, team.id)

    if (updatedTeam === null) {
      throw new Error('Failed to load the updated team')
    }

    return { status: 'replaced', team: updatedTeam }
  })
}
