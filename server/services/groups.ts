import { and, asc, eq, inArray, max, or } from 'drizzle-orm'
import type { Database } from '../database'
import {
  groups,
  matches,
  teams,
  tournaments,
  type Group,
  type Team,
} from '../database/schema'
import type {
  DrawAssignmentInput,
  GroupCreateInput,
  GroupUpdateInput,
} from '../validation/group'

export interface GroupTeamDto {
  id: number
  name: string
  shirtColor: string | null
  badgePath: string | null
}

export interface GroupDto {
  id: number
  tournamentId: number
  name: string
  sortOrder: number
  teams: GroupTeamDto[]
}

export interface GroupListDto {
  groups: GroupDto[]
  unassignedTeams: GroupTeamDto[]
}

export type CreateGroupResult =
  | { status: 'created'; group: GroupDto }
  | { status: 'tournament_not_found' }
  | { status: 'duplicate_name' }

export type RenameGroupResult =
  | { status: 'updated'; group: GroupDto }
  | { status: 'not_found' }
  | { status: 'duplicate_name' }

export type DeleteGroupResult =
  | { status: 'deleted' }
  | { status: 'not_found' }
  | { status: 'has_matches' }

export type AssignTeamToGroupResult =
  | { status: 'assigned' }
  | { status: 'team_not_found' }
  | { status: 'group_not_found' }
  | { status: 'team_has_matches' }

export type ApplyDrawResult =
  | { status: 'applied' }
  | { status: 'tournament_not_found' }
  | { status: 'group_not_found' }
  | { status: 'team_not_found' }
  | { status: 'group_repeated' }
  | { status: 'team_repeated' }
  | { status: 'teams_missing' }
  | { status: 'matches_exist' }

type DatabaseExecutor = Pick<
  Database,
  'select' | 'insert' | 'update' | 'delete'
>

type GroupTeamRow = Pick<
  Team,
  'id' | 'name' | 'shirtColor' | 'badgePath' | 'groupId'
>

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

function collapseWhitespace(value: string): string {
  return value.trim().replace(/\s+/g, ' ')
}

function normalizeGroupName(value: string): string {
  return collapseWhitespace(value).toLowerCase()
}

function toGroupTeamDto(team: GroupTeamRow): GroupTeamDto {
  return {
    id: team.id,
    name: team.name,
    shirtColor: team.shirtColor,
    badgePath: team.badgePath,
  }
}

function toGroupDto(
  group: Group,
  teamRows: readonly GroupTeamRow[],
): GroupDto {
  return {
    id: group.id,
    tournamentId: group.tournamentId,
    name: group.name,
    sortOrder: group.sortOrder,
    teams: teamRows.map(toGroupTeamDto),
  }
}

function findGroup(
  db: DatabaseExecutor,
  tournamentId: number,
  groupId: number,
): Group | null {
  const row = db
    .select()
    .from(groups)
    .where(
      and(eq(groups.tournamentId, tournamentId), eq(groups.id, groupId)),
    )
    .get()

  return row ?? null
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

function isGroupNameTaken(
  db: DatabaseExecutor,
  tournamentId: number,
  name: string,
  excludeGroupId?: number,
): boolean {
  const normalizedName = normalizeGroupName(name)
  const rows = db
    .select({ id: groups.id, name: groups.name })
    .from(groups)
    .where(eq(groups.tournamentId, tournamentId))
    .all()

  return rows.some(
    (row) =>
      row.id !== excludeGroupId &&
      normalizeGroupName(row.name) === normalizedName,
  )
}

function groupHasMatches(
  db: DatabaseExecutor,
  tournamentId: number,
  groupId: number,
): boolean {
  const row = db
    .select({ id: matches.id })
    .from(matches)
    .where(
      and(
        eq(matches.tournamentId, tournamentId),
        eq(matches.groupId, groupId),
      ),
    )
    .get()

  return row !== undefined
}

function tournamentHasGroupMatches(
  db: DatabaseExecutor,
  tournamentId: number,
): boolean {
  const row = db
    .select({ id: matches.id })
    .from(matches)
    .where(
      and(
        eq(matches.tournamentId, tournamentId),
        eq(matches.stage, 'group'),
      ),
    )
    .get()

  return row !== undefined
}

export function hasGroupStageMatches(
  db: Database,
  tournamentId: number,
): boolean {
  return tournamentHasGroupMatches(db, tournamentId)
}

function teamHasGroupMatches(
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
        eq(matches.stage, 'group'),
        or(
          eq(matches.homeTeamId, teamId),
          eq(matches.awayTeamId, teamId),
        ),
      ),
    )
    .get()

  return row !== undefined
}

function listTournamentTeamRows(
  db: DatabaseExecutor,
  tournamentId: number,
): GroupTeamRow[] {
  return db
    .select({
      id: teams.id,
      name: teams.name,
      shirtColor: teams.shirtColor,
      badgePath: teams.badgePath,
      groupId: teams.groupId,
    })
    .from(teams)
    .where(eq(teams.tournamentId, tournamentId))
    .orderBy(asc(teams.name), asc(teams.id))
    .all()
}

function listGroupTeamRows(
  db: DatabaseExecutor,
  tournamentId: number,
  groupId: number,
): GroupTeamRow[] {
  return db
    .select({
      id: teams.id,
      name: teams.name,
      shirtColor: teams.shirtColor,
      badgePath: teams.badgePath,
      groupId: teams.groupId,
    })
    .from(teams)
    .where(
      and(
        eq(teams.tournamentId, tournamentId),
        eq(teams.groupId, groupId),
      ),
    )
    .orderBy(asc(teams.name), asc(teams.id))
    .all()
}

function getGroup(
  db: DatabaseExecutor,
  tournamentId: number,
  groupId: number,
): GroupDto | null {
  const group = findGroup(db, tournamentId, groupId)

  if (group === null) {
    return null
  }

  const teamRows = listGroupTeamRows(db, tournamentId, groupId)

  return toGroupDto(group, teamRows)
}

export function listGroups(
  db: Database,
  tournamentId: number,
): GroupListDto {
  const groupRows = db
    .select({
      id: groups.id,
      tournamentId: groups.tournamentId,
      name: groups.name,
      sortOrder: groups.sortOrder,
    })
    .from(groups)
    .where(eq(groups.tournamentId, tournamentId))
    .orderBy(asc(groups.sortOrder), asc(groups.id))
    .all()

  const teamRows = listTournamentTeamRows(db, tournamentId)
  const teamsByGroup = new Map<number, GroupTeamDto[]>()
  const unassignedTeams: GroupTeamDto[] = []

  for (const team of teamRows) {
    if (team.groupId === null) {
      unassignedTeams.push(toGroupTeamDto(team))
      continue
    }

    const groupTeams = teamsByGroup.get(team.groupId)

    if (groupTeams === undefined) {
      teamsByGroup.set(team.groupId, [toGroupTeamDto(team)])
    } else {
      groupTeams.push(toGroupTeamDto(team))
    }
  }

  return {
    groups: groupRows.map((group) => ({
      ...group,
      teams: teamsByGroup.get(group.id) ?? [],
    })),
    unassignedTeams,
  }
}

export function createGroup(
  db: Database,
  tournamentId: number,
  input: GroupCreateInput,
): CreateGroupResult {
  try {
    return db.transaction((tx): CreateGroupResult => {
      const tournament = tx
        .select({ id: tournaments.id })
        .from(tournaments)
        .where(eq(tournaments.id, tournamentId))
        .get()

      if (tournament === undefined) {
        return { status: 'tournament_not_found' }
      }

      if (isGroupNameTaken(tx, tournamentId, input.name)) {
        return { status: 'duplicate_name' }
      }

      const lastSortOrder =
        tx
          .select({ value: max(groups.sortOrder) })
          .from(groups)
          .where(eq(groups.tournamentId, tournamentId))
          .get()?.value ?? 0

      const row = tx
        .insert(groups)
        .values({
          tournamentId,
          name: input.name,
          sortOrder: lastSortOrder + 1,
        })
        .returning()
        .get()

      if (row === undefined) {
        throw new Error('Failed to create group')
      }

      return { status: 'created', group: toGroupDto(row, []) }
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

export function renameGroup(
  db: Database,
  tournamentId: number,
  groupId: number,
  input: GroupUpdateInput,
): RenameGroupResult {
  const existingGroup = findGroup(db, tournamentId, groupId)

  if (existingGroup === null) {
    return { status: 'not_found' }
  }

  if (
    isGroupNameTaken(db, tournamentId, input.name, existingGroup.id)
  ) {
    return { status: 'duplicate_name' }
  }

  try {
    db.update(groups)
      .set({ name: input.name })
      .where(
        and(
          eq(groups.tournamentId, tournamentId),
          eq(groups.id, groupId),
        ),
      )
      .run()
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return { status: 'duplicate_name' }
    }

    throw error
  }

  const group = getGroup(db, tournamentId, groupId)

  if (group === null) {
    return { status: 'not_found' }
  }

  return { status: 'updated', group }
}

export function deleteGroup(
  db: Database,
  tournamentId: number,
  groupId: number,
): DeleteGroupResult {
  try {
    return db.transaction((tx): DeleteGroupResult => {
      const group = findGroup(tx, tournamentId, groupId)

      if (group === null) {
        return { status: 'not_found' }
      }

      if (groupHasMatches(tx, tournamentId, groupId)) {
        return { status: 'has_matches' }
      }

      tx.update(teams)
        .set({ groupId: null })
        .where(
          and(
            eq(teams.tournamentId, tournamentId),
            eq(teams.groupId, groupId),
          ),
        )
        .run()

      tx.delete(groups)
        .where(
          and(
            eq(groups.tournamentId, tournamentId),
            eq(groups.id, groupId),
          ),
        )
        .run()

      return { status: 'deleted' }
    })
  } catch (error) {
    if (isForeignKeyConstraintError(error)) {
      return { status: 'has_matches' }
    }

    throw error
  }
}

export function assignTeamToGroup(
  db: Database,
  tournamentId: number,
  teamId: number,
  groupId: number | null,
): AssignTeamToGroupResult {
  return db.transaction((tx): AssignTeamToGroupResult => {
    const team = findTeam(tx, tournamentId, teamId)

    if (team === null) {
      return { status: 'team_not_found' }
    }

    if (groupId !== null && findGroup(tx, tournamentId, groupId) === null) {
      return { status: 'group_not_found' }
    }

    if (team.groupId === groupId) {
      return { status: 'assigned' }
    }

    if (teamHasGroupMatches(tx, tournamentId, teamId)) {
      return { status: 'team_has_matches' }
    }

    tx.update(teams)
      .set({ groupId })
      .where(
        and(
          eq(teams.tournamentId, tournamentId),
          eq(teams.id, teamId),
        ),
      )
      .run()

    return { status: 'assigned' }
  })
}

export function applyDraw(
  db: Database,
  tournamentId: number,
  assignments: readonly DrawAssignmentInput[],
): ApplyDrawResult {
  return db.transaction((tx): ApplyDrawResult => {
    const tournament = tx
      .select({ id: tournaments.id })
      .from(tournaments)
      .where(eq(tournaments.id, tournamentId))
      .get()

    if (tournament === undefined) {
      return { status: 'tournament_not_found' }
    }

    const groupRows = tx
      .select({ id: groups.id })
      .from(groups)
      .where(eq(groups.tournamentId, tournamentId))
      .all()
    const tournamentGroupIds = new Set(
      groupRows.map((row) => row.id),
    )
    const seenGroupIds = new Set<number>()

    for (const assignment of assignments) {
      if (seenGroupIds.has(assignment.groupId)) {
        return { status: 'group_repeated' }
      }

      if (!tournamentGroupIds.has(assignment.groupId)) {
        return { status: 'group_not_found' }
      }

      seenGroupIds.add(assignment.groupId)
    }

    const teamRows = tx
      .select({ id: teams.id })
      .from(teams)
      .where(eq(teams.tournamentId, tournamentId))
      .all()
    const tournamentTeamIds = new Set(
      teamRows.map((row) => row.id),
    )
    const seenTeamIds = new Set<number>()

    for (const assignment of assignments) {
      for (const teamId of assignment.teamIds) {
        if (seenTeamIds.has(teamId)) {
          return { status: 'team_repeated' }
        }

        if (!tournamentTeamIds.has(teamId)) {
          return { status: 'team_not_found' }
        }

        seenTeamIds.add(teamId)
      }
    }

    if (seenTeamIds.size !== tournamentTeamIds.size) {
      return { status: 'teams_missing' }
    }

    if (tournamentHasGroupMatches(tx, tournamentId)) {
      return { status: 'matches_exist' }
    }

    tx.update(teams)
      .set({ groupId: null })
      .where(eq(teams.tournamentId, tournamentId))
      .run()

    for (const assignment of assignments) {
      if (assignment.teamIds.length === 0) {
        continue
      }

      tx.update(teams)
        .set({ groupId: assignment.groupId })
        .where(
          and(
            eq(teams.tournamentId, tournamentId),
            inArray(teams.id, assignment.teamIds),
          ),
        )
        .run()
    }

    return { status: 'applied' }
  })
}
