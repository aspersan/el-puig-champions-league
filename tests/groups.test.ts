import { count, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  groups,
  matches,
  teams,
  tournaments,
  type NewTeam,
} from '../server/database/schema'
import {
  applyDraw,
  assignTeamToGroup,
  createGroup,
  deleteGroup,
  listGroups,
  renameGroup,
  type CreateGroupResult,
  type GroupDto,
  type GroupListDto,
} from '../server/services/groups'
import {
  groupCreateSchema,
  groupUpdateSchema,
} from '../server/validation/group'
import {
  createTestDatabase,
  destroyTestDatabase,
  type TestDatabase,
} from './helpers/database'

let testDatabase: TestDatabase
let db: TestDatabase['db']

beforeEach(() => {
  testDatabase = createTestDatabase()
  db = testDatabase.db
})

afterEach(() => {
  destroyTestDatabase(testDatabase)
})

function insertTournament(name = 'Torneo'): number {
  const row = db
    .insert(tournaments)
    .values({ name })
    .returning({ id: tournaments.id })
    .get()

  if (row === undefined) {
    throw new Error('Expected the tournament to be inserted')
  }

  return row.id
}

function insertGroupRow(
  tournamentId: number,
  name: string,
  sortOrder = 1,
): number {
  const row = db
    .insert(groups)
    .values({ tournamentId, name, sortOrder })
    .returning({ id: groups.id })
    .get()

  if (row === undefined) {
    throw new Error('Expected the group to be inserted')
  }

  return row.id
}

function insertTeamRow(
  tournamentId: number,
  name: string,
  overrides: Partial<NewTeam> = {},
): number {
  const row = db
    .insert(teams)
    .values({ tournamentId, name, ...overrides })
    .returning({ id: teams.id })
    .get()

  if (row === undefined) {
    throw new Error('Expected the team to be inserted')
  }

  return row.id
}

function insertMatchRow(
  tournamentId: number,
  options: {
    groupId?: number | null
    stage?: 'group' | 'semifinal'
    homeTeamId?: number | null
    awayTeamId?: number | null
    matchOrder?: number
  } = {},
): number {
  const row = db
    .insert(matches)
    .values({
      tournamentId,
      stage: options.stage ?? 'group',
      groupId: options.groupId ?? null,
      matchOrder: options.matchOrder ?? 1,
      homeTeamId: options.homeTeamId ?? null,
      awayTeamId: options.awayTeamId ?? null,
    })
    .returning({ id: matches.id })
    .get()

  if (row === undefined) {
    throw new Error('Expected the match to be inserted')
  }

  return row.id
}

function createParsedGroup(
  tournamentId: number,
  name: string,
): CreateGroupResult {
  return createGroup(db, tournamentId, groupCreateSchema.parse({ name }))
}

function expectCreatedGroup(result: CreateGroupResult): GroupDto {
  expect(result.status).toBe('created')

  if (result.status !== 'created') {
    throw new Error('Expected the group to be created')
  }

  return result.group
}

function getTeamGroupId(teamId: number): number | null {
  const row = db
    .select({ groupId: teams.groupId })
    .from(teams)
    .where(eq(teams.id, teamId))
    .get()

  if (row === undefined) {
    throw new Error('Expected the team to exist')
  }

  return row.groupId
}

function getGroupRow(
  groupId: number,
): { name: string; sortOrder: number } | undefined {
  return db
    .select({ name: groups.name, sortOrder: groups.sortOrder })
    .from(groups)
    .where(eq(groups.id, groupId))
    .get()
}

function countGroupRows(): number {
  return db.select({ value: count() }).from(groups).get()?.value ?? 0
}

function countMatchRows(): number {
  return db.select({ value: count() }).from(matches).get()?.value ?? 0
}

function findGroupByName(list: GroupListDto, name: string): GroupDto {
  const group = list.groups.find((candidate) => candidate.name === name)

  if (group === undefined) {
    throw new Error(`Expected the group "${name}" to exist`)
  }

  return group
}

describe('createGroup', () => {
  it('creates a group with the next sort order and no teams', () => {
    const tournamentId = insertTournament()

    const first = expectCreatedGroup(createParsedGroup(tournamentId, 'Grupo A'))
    const second = expectCreatedGroup(
      createParsedGroup(tournamentId, 'Grupo B'),
    )

    expect(first).toMatchObject({
      tournamentId,
      name: 'Grupo A',
      sortOrder: 1,
      teams: [],
    })
    expect(second.sortOrder).toBe(2)
  })

  it('normalizes whitespace in the name', () => {
    const tournamentId = insertTournament()

    const group = expectCreatedGroup(
      createParsedGroup(tournamentId, '  Grupo   A  '),
    )

    expect(group.name).toBe('Grupo A')
  })

  it('returns duplicate_name for the same name ignoring case and repeated spaces', () => {
    const tournamentId = insertTournament()

    expectCreatedGroup(createParsedGroup(tournamentId, 'Grupo A'))

    expect(createParsedGroup(tournamentId, '  grupo   a  ')).toEqual({
      status: 'duplicate_name',
    })
    expect(countGroupRows()).toBe(1)
  })

  it('allows the same group name in another tournament', () => {
    const tournamentA = insertTournament('Torneo A')
    const tournamentB = insertTournament('Torneo B')

    expectCreatedGroup(createParsedGroup(tournamentA, 'Grupo A'))
    expectCreatedGroup(createParsedGroup(tournamentB, 'Grupo A'))

    expect(countGroupRows()).toBe(2)
  })

  it('returns tournament_not_found and inserts nothing', () => {
    expect(createParsedGroup(9999, 'Grupo A')).toEqual({
      status: 'tournament_not_found',
    })
    expect(countGroupRows()).toBe(0)
  })

  it('maps a UNIQUE constraint race to duplicate_name', () => {
    const tournamentId = insertTournament()

    db.$client.exec(`
      CREATE TRIGGER groups_unique_race
      BEFORE INSERT ON groups
      WHEN NEW.name = 'Carrera'
      BEGIN
        SELECT RAISE(ABORT, 'UNIQUE constraint failed: groups.tournament_id, groups.name');
      END;
    `)

    expect(createParsedGroup(tournamentId, 'Carrera')).toEqual({
      status: 'duplicate_name',
    })
    expect(countGroupRows()).toBe(0)
  })

  it('uses max(sort_order) + 1 after a group was deleted', () => {
    const tournamentId = insertTournament()
    expectCreatedGroup(createParsedGroup(tournamentId, 'Grupo A'))
    const groupB = expectCreatedGroup(
      createParsedGroup(tournamentId, 'Grupo B'),
    )
    expectCreatedGroup(createParsedGroup(tournamentId, 'Grupo C'))

    expect(deleteGroup(db, tournamentId, groupB.id)).toEqual({
      status: 'deleted',
    })

    const groupD = expectCreatedGroup(
      createParsedGroup(tournamentId, 'Grupo D'),
    )

    expect(groupD.sortOrder).toBe(4)
  })
})

describe('listGroups', () => {
  it('orders groups by sortOrder and id', () => {
    const tournamentId = insertTournament()
    const groupB = insertGroupRow(tournamentId, 'Grupo B', 1)
    const groupA = insertGroupRow(tournamentId, 'Grupo A', 1)
    const groupC = insertGroupRow(tournamentId, 'Grupo C', 2)

    const list = listGroups(db, tournamentId)

    expect(list.groups.map(({ id }) => id)).toEqual([
      groupB,
      groupA,
      groupC,
    ])
    expect(list.groups.map(({ name }) => name)).toEqual([
      'Grupo B',
      'Grupo A',
      'Grupo C',
    ])
  })

  it('orders the teams of each group by name', () => {
    const tournamentId = insertTournament()
    const groupA = insertGroupRow(tournamentId, 'Grupo A')
    insertGroupRow(tournamentId, 'Grupo B')
    insertTeamRow(tournamentId, 'Zeta', { groupId: groupA })
    insertTeamRow(tournamentId, 'Alfa', { groupId: groupA })

    const group = findGroupByName(listGroups(db, tournamentId), 'Grupo A')

    expect(group.teams.map(({ name }) => name)).toEqual(['Alfa', 'Zeta'])
  })

  it('returns unassigned teams separately and ordered by name', () => {
    const tournamentId = insertTournament()
    const groupA = insertGroupRow(tournamentId, 'Grupo A')
    insertTeamRow(tournamentId, 'Zeta')
    insertTeamRow(tournamentId, 'Alfa')
    insertTeamRow(tournamentId, 'Asignado', { groupId: groupA })

    const list = listGroups(db, tournamentId)

    expect(list.unassignedTeams.map(({ name }) => name)).toEqual([
      'Alfa',
      'Zeta',
    ])
    expect(findGroupByName(list, 'Grupo A').teams.map(({ name }) => name)).toEqual(
      ['Asignado'],
    )
  })

  it('excludes groups and teams from other tournaments', () => {
    const tournamentA = insertTournament('Torneo A')
    const tournamentB = insertTournament('Torneo B')
    const groupA = insertGroupRow(tournamentA, 'Grupo A')
    insertGroupRow(tournamentB, 'Grupo A')
    insertTeamRow(tournamentA, 'Equipo A', { groupId: groupA })
    insertTeamRow(tournamentB, 'Equipo B')

    const list = listGroups(db, tournamentA)

    expect(list.groups).toHaveLength(1)
    expect(list.groups[0]?.teams.map(({ name }) => name)).toEqual(['Equipo A'])
    expect(list.unassignedTeams).toEqual([])
  })

  it('returns empty groups and keeps unassigned teams when there are no groups', () => {
    const tournamentId = insertTournament()
    insertTeamRow(tournamentId, 'Equipo')

    const list = listGroups(db, tournamentId)

    expect(list.groups).toEqual([])
    expect(list.unassignedTeams.map(({ name }) => name)).toEqual(['Equipo'])
  })

  it('returns empty lists for a tournament without groups or teams', () => {
    const tournamentId = insertTournament()

    expect(listGroups(db, tournamentId)).toEqual({
      groups: [],
      unassignedTeams: [],
    })
    expect(listGroups(db, 9999)).toEqual({
      groups: [],
      unassignedTeams: [],
    })
  })

  it('returns only the group team fields and does not expose private team fields', () => {
    const tournamentId = insertTournament()
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    insertTeamRow(tournamentId, 'Equipo', {
      groupId,
      shirtColor: '#DC2626',
      badgePath: 'badges/equipo.png',
      cycle: 'Ciclo',
      captainEmail: 'capitan@example.com',
      tiebreakOverride: 2,
    })

    const [group] = listGroups(db, tournamentId).groups

    expect(group).toBeDefined()
    expect(Object.keys(group ?? {}).sort()).toEqual([
      'id',
      'name',
      'sortOrder',
      'teams',
      'tournamentId',
    ])

    const [team] = group?.teams ?? []

    expect(team).toEqual({
      id: expect.any(Number),
      name: 'Equipo',
      shirtColor: '#DC2626',
      badgePath: 'badges/equipo.png',
    })
    expect(Object.keys(team ?? {}).sort()).toEqual([
      'badgePath',
      'id',
      'name',
      'shirtColor',
    ])
  })
})

describe('renameGroup', () => {
  it('renames a group and returns it with its teams', () => {
    const tournamentId = insertTournament()
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    insertTeamRow(tournamentId, 'Equipo', { groupId })

    const result = renameGroup(
      db,
      tournamentId,
      groupId,
      groupUpdateSchema.parse({ name: 'Grupo B' }),
    )

    expect(result.status).toBe('updated')

    if (result.status !== 'updated') {
      throw new Error('Expected the group to be updated')
    }

    expect(result.group.name).toBe('Grupo B')
    expect(result.group.teams.map(({ name }) => name)).toEqual(['Equipo'])
  })

  it('allows changing only the capitalization of its own name', () => {
    const tournamentId = insertTournament()
    const groupId = insertGroupRow(tournamentId, 'Grupo A')

    const result = renameGroup(
      db,
      tournamentId,
      groupId,
      groupUpdateSchema.parse({ name: 'GRUPO A' }),
    )

    expect(result.status).toBe('updated')

    if (result.status !== 'updated') {
      throw new Error('Expected the group to be updated')
    }

    expect(result.group.name).toBe('GRUPO A')
  })

  it('returns duplicate_name when another group uses the name ignoring case and spacing', () => {
    const tournamentId = insertTournament()
    insertGroupRow(tournamentId, 'Grupo A')
    const groupB = insertGroupRow(tournamentId, 'Grupo B')

    const result = renameGroup(
      db,
      tournamentId,
      groupB,
      groupUpdateSchema.parse({ name: ' grupo   a ' }),
    )

    expect(result).toEqual({ status: 'duplicate_name' })
    expect(getGroupRow(groupB)?.name).toBe('Grupo B')
  })

  it('returns not_found for a group from another tournament or a nonexistent group', () => {
    const tournamentA = insertTournament('Torneo A')
    const tournamentB = insertTournament('Torneo B')
    const groupId = insertGroupRow(tournamentA, 'Grupo A')
    const patch = groupUpdateSchema.parse({ name: 'Nuevo nombre' })

    expect(renameGroup(db, tournamentB, groupId, patch)).toEqual({
      status: 'not_found',
    })
    expect(renameGroup(db, tournamentA, 9999, patch)).toEqual({
      status: 'not_found',
    })
    expect(getGroupRow(groupId)?.name).toBe('Grupo A')
  })

  it('maps a UNIQUE constraint race to duplicate_name', () => {
    const tournamentId = insertTournament()
    const groupId = insertGroupRow(tournamentId, 'Grupo A')

    db.$client.exec(`
      CREATE TRIGGER groups_rename_unique_race
      BEFORE UPDATE ON groups
      WHEN NEW.name = 'Carrera'
      BEGIN
        SELECT RAISE(ABORT, 'UNIQUE constraint failed: groups.tournament_id, groups.name');
      END;
    `)

    expect(
      renameGroup(
        db,
        tournamentId,
        groupId,
        groupUpdateSchema.parse({ name: 'Carrera' }),
      ),
    ).toEqual({ status: 'duplicate_name' })
    expect(getGroupRow(groupId)?.name).toBe('Grupo A')
  })
})

describe('deleteGroup', () => {
  it('deletes an empty group', () => {
    const tournamentId = insertTournament()
    const groupId = insertGroupRow(tournamentId, 'Grupo A')

    expect(deleteGroup(db, tournamentId, groupId)).toEqual({
      status: 'deleted',
    })
    expect(countGroupRows()).toBe(0)
  })

  it('deletes a group with teams and leaves them unassigned', () => {
    const tournamentId = insertTournament()
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    const firstTeam = insertTeamRow(tournamentId, 'Equipo A', {
      groupId,
    })
    const secondTeam = insertTeamRow(tournamentId, 'Equipo B', {
      groupId,
    })

    expect(deleteGroup(db, tournamentId, groupId)).toEqual({
      status: 'deleted',
    })
    expect(countGroupRows()).toBe(0)
    expect(getTeamGroupId(firstTeam)).toBeNull()
    expect(getTeamGroupId(secondTeam)).toBeNull()
  })

  it('returns has_matches and changes nothing when the group has matches', () => {
    const tournamentId = insertTournament()
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    const homeTeamId = insertTeamRow(tournamentId, 'Equipo A', {
      groupId,
    })
    const awayTeamId = insertTeamRow(tournamentId, 'Equipo B', {
      groupId,
    })
    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId,
      awayTeamId,
    })

    expect(deleteGroup(db, tournamentId, groupId)).toEqual({
      status: 'has_matches',
    })
    expect(countGroupRows()).toBe(1)
    expect(getTeamGroupId(homeTeamId)).toBe(groupId)
    expect(getTeamGroupId(awayTeamId)).toBe(groupId)
    expect(countMatchRows()).toBe(1)
  })

  it('returns not_found for a group from another tournament and changes nothing', () => {
    const tournamentA = insertTournament('Torneo A')
    const tournamentB = insertTournament('Torneo B')
    const groupId = insertGroupRow(tournamentA, 'Grupo A')

    expect(deleteGroup(db, tournamentB, groupId)).toEqual({
      status: 'not_found',
    })
    expect(countGroupRows()).toBe(1)
  })

  it('rolls back the team unassignment when the group deletion fails', () => {
    const tournamentId = insertTournament()
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    const teamId = insertTeamRow(tournamentId, 'Equipo', { groupId })

    db.$client.exec(`
      CREATE TRIGGER groups_delete_failure
      BEFORE DELETE ON groups
      WHEN OLD.id = ${groupId}
      BEGIN
        SELECT RAISE(ABORT, 'FOREIGN KEY constraint failed');
      END;
    `)

    expect(deleteGroup(db, tournamentId, groupId)).toEqual({
      status: 'has_matches',
    })
    expect(countGroupRows()).toBe(1)
    expect(getTeamGroupId(teamId)).toBe(groupId)
  })
})

describe('assignTeamToGroup', () => {
  it('assigns an ungrouped team to a group', () => {
    const tournamentId = insertTournament()
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    const teamId = insertTeamRow(tournamentId, 'Equipo')

    expect(assignTeamToGroup(db, tournamentId, teamId, groupId)).toEqual({
      status: 'assigned',
    })
    expect(getTeamGroupId(teamId)).toBe(groupId)
  })

  it('is idempotent when the team is already in that group', () => {
    const tournamentId = insertTournament()
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    const teamId = insertTeamRow(tournamentId, 'Equipo', { groupId })

    expect(assignTeamToGroup(db, tournamentId, teamId, groupId)).toEqual({
      status: 'assigned',
    })
    expect(getTeamGroupId(teamId)).toBe(groupId)
  })

  it('moves a team between groups', () => {
    const tournamentId = insertTournament()
    const groupA = insertGroupRow(tournamentId, 'Grupo A')
    const groupB = insertGroupRow(tournamentId, 'Grupo B')
    const teamId = insertTeamRow(tournamentId, 'Equipo', {
      groupId: groupA,
    })

    expect(assignTeamToGroup(db, tournamentId, teamId, groupB)).toEqual({
      status: 'assigned',
    })
    expect(getTeamGroupId(teamId)).toBe(groupB)
  })

  it('removes a team from its group with null', () => {
    const tournamentId = insertTournament()
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    const teamId = insertTeamRow(tournamentId, 'Equipo', { groupId })

    expect(assignTeamToGroup(db, tournamentId, teamId, null)).toEqual({
      status: 'assigned',
    })
    expect(getTeamGroupId(teamId)).toBeNull()
  })

  it('returns team_not_found for a nonexistent or other-tournament team', () => {
    const tournamentA = insertTournament('Torneo A')
    const tournamentB = insertTournament('Torneo B')
    const groupId = insertGroupRow(tournamentA, 'Grupo A')
    const teamB = insertTeamRow(tournamentB, 'Equipo B')

    expect(assignTeamToGroup(db, tournamentA, teamB, groupId)).toEqual({
      status: 'team_not_found',
    })
    expect(assignTeamToGroup(db, tournamentA, 9999, groupId)).toEqual({
      status: 'team_not_found',
    })
    expect(getTeamGroupId(teamB)).toBeNull()
  })

  it('returns group_not_found for a nonexistent or other-tournament group and leaves the team unchanged', () => {
    const tournamentA = insertTournament('Torneo A')
    const tournamentB = insertTournament('Torneo B')
    const groupA = insertGroupRow(tournamentA, 'Grupo A')
    const groupB = insertGroupRow(tournamentB, 'Grupo A')
    const teamId = insertTeamRow(tournamentA, 'Equipo', {
      groupId: groupA,
    })

    expect(assignTeamToGroup(db, tournamentA, teamId, groupB)).toEqual({
      status: 'group_not_found',
    })
    expect(assignTeamToGroup(db, tournamentA, teamId, 9999)).toEqual({
      status: 'group_not_found',
    })
    expect(getTeamGroupId(teamId)).toBe(groupA)
  })

  it('returns team_has_matches when moving a team with group-stage matches', () => {
    const tournamentId = insertTournament()
    const groupA = insertGroupRow(tournamentId, 'Grupo A')
    const groupB = insertGroupRow(tournamentId, 'Grupo B')
    const homeTeamId = insertTeamRow(tournamentId, 'Equipo A', {
      groupId: groupA,
    })
    const awayTeamId = insertTeamRow(tournamentId, 'Equipo B', {
      groupId: groupA,
    })
    insertMatchRow(tournamentId, {
      groupId: groupA,
      homeTeamId,
      awayTeamId,
    })

    expect(
      assignTeamToGroup(db, tournamentId, homeTeamId, groupB),
    ).toEqual({ status: 'team_has_matches' })
    expect(getTeamGroupId(homeTeamId)).toBe(groupA)
  })

  it('returns team_has_matches when removing a team with group-stage matches from its group', () => {
    const tournamentId = insertTournament()
    const groupA = insertGroupRow(tournamentId, 'Grupo A')
    const homeTeamId = insertTeamRow(tournamentId, 'Equipo A', {
      groupId: groupA,
    })
    const awayTeamId = insertTeamRow(tournamentId, 'Equipo B', {
      groupId: groupA,
    })
    insertMatchRow(tournamentId, {
      groupId: groupA,
      homeTeamId,
      awayTeamId,
    })

    expect(assignTeamToGroup(db, tournamentId, homeTeamId, null)).toEqual({
      status: 'team_has_matches',
    })
    expect(getTeamGroupId(homeTeamId)).toBe(groupA)
  })

  it('allows keeping the same group when the team has group-stage matches', () => {
    const tournamentId = insertTournament()
    const groupA = insertGroupRow(tournamentId, 'Grupo A')
    const homeTeamId = insertTeamRow(tournamentId, 'Equipo A', {
      groupId: groupA,
    })
    const awayTeamId = insertTeamRow(tournamentId, 'Equipo B', {
      groupId: groupA,
    })
    insertMatchRow(tournamentId, {
      groupId: groupA,
      homeTeamId,
      awayTeamId,
    })

    expect(
      assignTeamToGroup(db, tournamentId, homeTeamId, groupA),
    ).toEqual({ status: 'assigned' })
    expect(getTeamGroupId(homeTeamId)).toBe(groupA)
  })

  it('allows moving a team that only has knockout matches', () => {
    const tournamentId = insertTournament()
    const groupA = insertGroupRow(tournamentId, 'Grupo A')
    const groupB = insertGroupRow(tournamentId, 'Grupo B')
    const homeTeamId = insertTeamRow(tournamentId, 'Equipo A', {
      groupId: groupA,
    })
    const awayTeamId = insertTeamRow(tournamentId, 'Equipo B', {
      groupId: groupA,
    })
    insertMatchRow(tournamentId, {
      stage: 'semifinal',
      homeTeamId,
      awayTeamId,
    })

    expect(
      assignTeamToGroup(db, tournamentId, homeTeamId, groupB),
    ).toEqual({ status: 'assigned' })
    expect(getTeamGroupId(homeTeamId)).toBe(groupB)
  })
})

describe('applyDraw', () => {
  it('applies a complete draw and assigns every team exactly once', () => {
    const tournamentId = insertTournament()
    const groupA = insertGroupRow(tournamentId, 'Grupo A')
    const groupB = insertGroupRow(tournamentId, 'Grupo B')
    const team1 = insertTeamRow(tournamentId, 'Equipo 1', {
      groupId: groupA,
    })
    const team2 = insertTeamRow(tournamentId, 'Equipo 2', {
      groupId: groupA,
    })
    const team3 = insertTeamRow(tournamentId, 'Equipo 3', {
      groupId: groupB,
    })
    const team4 = insertTeamRow(tournamentId, 'Equipo 4', {
      groupId: groupB,
    })

    expect(
      applyDraw(db, tournamentId, [
        { groupId: groupA, teamIds: [team1, team3] },
        { groupId: groupB, teamIds: [team2, team4] },
      ]),
    ).toEqual({ status: 'applied' })

    expect(getTeamGroupId(team1)).toBe(groupA)
    expect(getTeamGroupId(team2)).toBe(groupB)
    expect(getTeamGroupId(team3)).toBe(groupA)
    expect(getTeamGroupId(team4)).toBe(groupB)
  })

  it('overwrites previous assignments and leaves an omitted group empty', () => {
    const tournamentId = insertTournament()
    const groupA = insertGroupRow(tournamentId, 'Grupo A')
    const groupB = insertGroupRow(tournamentId, 'Grupo B')
    const team1 = insertTeamRow(tournamentId, 'Equipo 1', {
      groupId: groupA,
    })
    const team2 = insertTeamRow(tournamentId, 'Equipo 2', {
      groupId: groupB,
    })

    expect(
      applyDraw(db, tournamentId, [
        { groupId: groupA, teamIds: [team1, team2] },
      ]),
    ).toEqual({ status: 'applied' })

    expect(getTeamGroupId(team1)).toBe(groupA)
    expect(getTeamGroupId(team2)).toBe(groupA)
    expect(
      findGroupByName(listGroups(db, tournamentId), 'Grupo B').teams,
    ).toEqual([])
  })

  it('returns tournament_not_found', () => {
    expect(applyDraw(db, 9999, [])).toEqual({
      status: 'tournament_not_found',
    })
  })

  it('returns group_not_found for a group from another tournament and changes nothing', () => {
    const tournamentA = insertTournament('Torneo A')
    const tournamentB = insertTournament('Torneo B')
    const groupA = insertGroupRow(tournamentA, 'Grupo A')
    const groupB = insertGroupRow(tournamentB, 'Grupo A')
    const teamId = insertTeamRow(tournamentA, 'Equipo', {
      groupId: groupA,
    })

    expect(
      applyDraw(db, tournamentA, [
        { groupId: groupB, teamIds: [teamId] },
      ]),
    ).toEqual({ status: 'group_not_found' })
    expect(getTeamGroupId(teamId)).toBe(groupA)
  })

  it('returns team_not_found for a team from another tournament and changes nothing', () => {
    const tournamentA = insertTournament('Torneo A')
    const tournamentB = insertTournament('Torneo B')
    const groupA = insertGroupRow(tournamentA, 'Grupo A')
    const teamA = insertTeamRow(tournamentA, 'Equipo A', {
      groupId: groupA,
    })
    const teamB = insertTeamRow(tournamentB, 'Equipo B')

    expect(
      applyDraw(db, tournamentA, [
        { groupId: groupA, teamIds: [teamB] },
      ]),
    ).toEqual({ status: 'team_not_found' })
    expect(getTeamGroupId(teamA)).toBe(groupA)
    expect(getTeamGroupId(teamB)).toBeNull()
  })

  it('returns group_repeated when a group appears twice and changes nothing', () => {
    const tournamentId = insertTournament()
    const groupA = insertGroupRow(tournamentId, 'Grupo A')
    const teamId = insertTeamRow(tournamentId, 'Equipo', {
      groupId: groupA,
    })

    expect(
      applyDraw(db, tournamentId, [
        { groupId: groupA, teamIds: [] },
        { groupId: groupA, teamIds: [] },
      ]),
    ).toEqual({ status: 'group_repeated' })
    expect(getTeamGroupId(teamId)).toBe(groupA)
  })

  it('returns team_repeated when a team appears twice and changes nothing', () => {
    const tournamentId = insertTournament()
    const groupA = insertGroupRow(tournamentId, 'Grupo A')
    const groupB = insertGroupRow(tournamentId, 'Grupo B')
    const team1 = insertTeamRow(tournamentId, 'Equipo 1', {
      groupId: groupA,
    })
    const team2 = insertTeamRow(tournamentId, 'Equipo 2', {
      groupId: groupB,
    })

    expect(
      applyDraw(db, tournamentId, [
        { groupId: groupA, teamIds: [team1, team1] },
        { groupId: groupB, teamIds: [team2] },
      ]),
    ).toEqual({ status: 'team_repeated' })
    expect(getTeamGroupId(team1)).toBe(groupA)
    expect(getTeamGroupId(team2)).toBe(groupB)
  })

  it('returns teams_missing when a tournament team is absent and changes nothing', () => {
    const tournamentId = insertTournament()
    const groupA = insertGroupRow(tournamentId, 'Grupo A')
    const team1 = insertTeamRow(tournamentId, 'Equipo 1', {
      groupId: groupA,
    })
    const team2 = insertTeamRow(tournamentId, 'Equipo 2', {
      groupId: groupA,
    })

    expect(
      applyDraw(db, tournamentId, [
        { groupId: groupA, teamIds: [team1] },
      ]),
    ).toEqual({ status: 'teams_missing' })
    expect(getTeamGroupId(team1)).toBe(groupA)
    expect(getTeamGroupId(team2)).toBe(groupA)
  })

  it('returns teams_missing for an empty assignment list when the tournament has teams', () => {
    const tournamentId = insertTournament()
    const groupA = insertGroupRow(tournamentId, 'Grupo A')
    const teamId = insertTeamRow(tournamentId, 'Equipo', {
      groupId: groupA,
    })

    expect(applyDraw(db, tournamentId, [])).toEqual({
      status: 'teams_missing',
    })
    expect(getTeamGroupId(teamId)).toBe(groupA)
  })

  it('returns matches_exist when group-stage matches exist and changes nothing', () => {
    const tournamentId = insertTournament()
    const groupA = insertGroupRow(tournamentId, 'Grupo A')
    const homeTeamId = insertTeamRow(tournamentId, 'Equipo A', {
      groupId: groupA,
    })
    const awayTeamId = insertTeamRow(tournamentId, 'Equipo B', {
      groupId: groupA,
    })
    insertMatchRow(tournamentId, {
      groupId: groupA,
      homeTeamId,
      awayTeamId,
    })

    expect(
      applyDraw(db, tournamentId, [
        { groupId: groupA, teamIds: [homeTeamId, awayTeamId] },
      ]),
    ).toEqual({ status: 'matches_exist' })
    expect(getTeamGroupId(homeTeamId)).toBe(groupA)
    expect(getTeamGroupId(awayTeamId)).toBe(groupA)
  })

  it('allows a draw when the only matches are knockout matches or belong to another tournament', () => {
    const tournamentA = insertTournament('Torneo A')
    const tournamentB = insertTournament('Torneo B')
    const groupA = insertGroupRow(tournamentA, 'Grupo A')
    const groupB = insertGroupRow(tournamentA, 'Grupo B')
    const team1 = insertTeamRow(tournamentA, 'Equipo 1', {
      groupId: groupA,
    })
    const team2 = insertTeamRow(tournamentA, 'Equipo 2', {
      groupId: groupA,
    })
    insertMatchRow(tournamentA, {
      stage: 'semifinal',
      homeTeamId: team1,
      awayTeamId: team2,
    })

    const otherGroup = insertGroupRow(tournamentB, 'Grupo A')
    const otherHome = insertTeamRow(tournamentB, 'Equipo A', {
      groupId: otherGroup,
    })
    const otherAway = insertTeamRow(tournamentB, 'Equipo B', {
      groupId: otherGroup,
    })
    insertMatchRow(tournamentB, {
      groupId: otherGroup,
      homeTeamId: otherHome,
      awayTeamId: otherAway,
    })

    expect(
      applyDraw(db, tournamentA, [
        { groupId: groupA, teamIds: [team1] },
        { groupId: groupB, teamIds: [team2] },
      ]),
    ).toEqual({ status: 'applied' })
    expect(getTeamGroupId(team1)).toBe(groupA)
    expect(getTeamGroupId(team2)).toBe(groupB)
  })

  it('treats an empty tournament with an empty assignment list as applied', () => {
    const tournamentId = insertTournament()

    expect(applyDraw(db, tournamentId, [])).toEqual({ status: 'applied' })
    expect(listGroups(db, tournamentId)).toEqual({
      groups: [],
      unassignedTeams: [],
    })
  })

  it('rolls back all changes when an update fails mid-transaction', () => {
    const tournamentId = insertTournament()
    const groupA = insertGroupRow(tournamentId, 'Grupo A')
    const groupB = insertGroupRow(tournamentId, 'Grupo B')
    const team1 = insertTeamRow(tournamentId, 'Equipo 1', {
      groupId: groupA,
    })
    const team2 = insertTeamRow(tournamentId, 'Equipo 2', {
      groupId: groupA,
    })
    const team3 = insertTeamRow(tournamentId, 'Equipo 3', {
      groupId: groupA,
    })
    const team4 = insertTeamRow(tournamentId, 'Equipo 4', {
      groupId: groupA,
    })

    db.$client.exec(`
      CREATE TRIGGER teams_draw_failure
      BEFORE UPDATE OF group_id ON teams
      WHEN OLD.id = ${team3} AND NEW.group_id = ${groupB}
      BEGIN
        SELECT RAISE(ABORT, 'draw update failed');
      END;
    `)

    expect(() =>
      applyDraw(db, tournamentId, [
        { groupId: groupA, teamIds: [team1, team2] },
        { groupId: groupB, teamIds: [team3, team4] },
      ]),
    ).toThrow(/draw update failed/)

    expect(getTeamGroupId(team1)).toBe(groupA)
    expect(getTeamGroupId(team2)).toBe(groupA)
    expect(getTeamGroupId(team3)).toBe(groupA)
    expect(getTeamGroupId(team4)).toBe(groupA)
  })

  it('does not change group names or sort orders', () => {
    const tournamentId = insertTournament()
    const groupA = insertGroupRow(tournamentId, 'Grupo A', 1)
    const groupB = insertGroupRow(tournamentId, 'Grupo B', 2)
    const teamId = insertTeamRow(tournamentId, 'Equipo', {
      groupId: groupA,
    })

    expect(
      applyDraw(db, tournamentId, [
        { groupId: groupB, teamIds: [teamId] },
      ]),
    ).toEqual({ status: 'applied' })

    expect(getGroupRow(groupA)).toEqual({
      name: 'Grupo A',
      sortOrder: 1,
    })
    expect(getGroupRow(groupB)).toEqual({
      name: 'Grupo B',
      sortOrder: 2,
    })
  })
})
