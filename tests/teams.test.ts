import { count, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  matches,
  players,
  teams,
  tournaments,
  type NewTeam,
} from '../server/database/schema'
import {
  createTeam,
  deleteTeam,
  getTeam,
  listTeams,
  replaceRoster,
  toPublicTeamDto,
  toTeamDto,
  updateTeam,
  type CreateTeamResult,
  type TeamDto,
} from '../server/services/teams'
import {
  rosterSchema,
  teamCreateSchema,
  teamUpdateSchema,
} from '../server/validation/team'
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

function insertPlayerRow(
  teamId: number,
  name: string,
  isCaptain = 0,
  sortOrder = 0,
): number {
  const row = db
    .insert(players)
    .values({ teamId, name, isCaptain, sortOrder })
    .returning({ id: players.id })
    .get()

  if (row === undefined) {
    throw new Error('Expected the player to be inserted')
  }

  return row.id
}

function insertMatchRow(
  tournamentId: number,
  homeTeamId: number,
  awayTeamId: number,
  matchOrder = 1,
): number {
  const row = db
    .insert(matches)
    .values({
      tournamentId,
      stage: 'semifinal',
      matchOrder,
      homeTeamId,
      awayTeamId,
    })
    .returning({ id: matches.id })
    .get()

  if (row === undefined) {
    throw new Error('Expected the match to be inserted')
  }

  return row.id
}

function createParsedTeam(
  tournamentId: number,
  overrides: Record<string, unknown> = {},
  rosterOverrides?: Record<string, unknown>,
): CreateTeamResult {
  const input = teamCreateSchema.parse({ name: 'Equipo', ...overrides })
  const roster =
    rosterOverrides === undefined
      ? undefined
      : rosterSchema.parse(rosterOverrides)

  return createTeam(db, tournamentId, input, roster)
}

function expectCreated(result: CreateTeamResult): TeamDto {
  expect(result.status).toBe('created')

  if (result.status !== 'created') {
    throw new Error('Expected the team to be created')
  }

  return result.team
}

function countTeamRows(tournamentId?: number): number {
  const query = db.select({ value: count() }).from(teams)

  if (tournamentId === undefined) {
    return query.get()?.value ?? 0
  }

  return query.where(eq(teams.tournamentId, tournamentId)).get()?.value ?? 0
}

function countPlayerRows(teamId?: number): number {
  const query = db.select({ value: count() }).from(players)

  if (teamId === undefined) {
    return query.get()?.value ?? 0
  }

  return query.where(eq(players.teamId, teamId)).get()?.value ?? 0
}

describe('createTeam', () => {
  it('creates a team with null optional fields and an empty roster', () => {
    const tournamentId = insertTournament()
    const input = teamCreateSchema.parse({
      name: '  Equipo  ',
      shirtColor: null,
      cycle: null,
      captainEmail: null,
    })
    const roster = rosterSchema.parse({ captain: null, players: [] })

    const team = expectCreated(createTeam(db, tournamentId, input, roster))

    expect(team).toMatchObject({
      tournamentId,
      name: 'Equipo',
      shirtColor: null,
      cycle: null,
      captainEmail: null,
      badgePath: null,
      groupId: null,
      tiebreakOverride: null,
      players: [],
    })
    expect(countTeamRows(tournamentId)).toBe(1)
  })

  it('trims the fields and normalizes the shirt color', () => {
    const tournamentId = insertTournament()

    const team = expectCreated(
      createParsedTeam(tournamentId, {
        name: '  Equipo Azul  ',
        shirtColor: ' #dc2626 ',
        cycle: '  Segundo ciclo  ',
        captainEmail: '  Capitan@Example.COM  ',
      }),
    )

    expect(team.name).toBe('Equipo Azul')
    expect(team.shirtColor).toBe('#DC2626')
    expect(team.cycle).toBe('Segundo ciclo')
    expect(team.captainEmail).toBe('Capitan@Example.COM')
  })

  it('returns tournament_not_found when the tournament does not exist', () => {
    const result = createParsedTeam(9999, { name: 'Equipo' })

    expect(result).toEqual({ status: 'tournament_not_found' })
    expect(countTeamRows()).toBe(0)
  })

  it('returns duplicate_name for an exact name and for names differing only in case or spacing', () => {
    const tournamentId = insertTournament()

    expectCreated(createParsedTeam(tournamentId, { name: 'Equipo A' }))

    expect(createParsedTeam(tournamentId, { name: 'Equipo A' })).toEqual({
      status: 'duplicate_name',
    })
    expect(createParsedTeam(tournamentId, { name: '  equipo a  ' })).toEqual({
      status: 'duplicate_name',
    })
    expect(countTeamRows(tournamentId)).toBe(1)
  })

  it('allows the same name in another tournament', () => {
    const tournamentA = insertTournament('Torneo A')
    const tournamentB = insertTournament('Torneo B')

    expectCreated(createParsedTeam(tournamentA, { name: 'Equipo' }))
    expectCreated(createParsedTeam(tournamentB, { name: 'Equipo' }))

    expect(countTeamRows()).toBe(2)
  })

  it('maps a UNIQUE constraint race to duplicate_name', () => {
    const tournamentId = insertTournament()

    db.$client.exec(`
      CREATE TRIGGER teams_unique_race
      BEFORE INSERT ON teams
      WHEN NEW.name = 'Carrera'
      BEGIN
        SELECT RAISE(ABORT, 'UNIQUE constraint failed: teams.tournament_id, teams.name');
      END;
    `)

    const result = createParsedTeam(tournamentId, { name: 'Carrera' })

    expect(result).toEqual({ status: 'duplicate_name' })
    expect(countTeamRows()).toBe(0)
  })

  it('creates the team and its roster with the captain first', () => {
    const tournamentId = insertTournament()

    const team = expectCreated(
      createParsedTeam(
        tournamentId,
        { name: 'Con plantilla' },
        {
          captain: '  Capitán  ',
          players: ['Jugador 1', '  Jugador   2  '],
        },
      ),
    )

    expect(team.players.map(({ name }) => name)).toEqual([
      'Capitán',
      'Jugador 1',
      'Jugador 2',
    ])
    expect(team.players.map(({ isCaptain }) => isCaptain)).toEqual([
      true,
      false,
      false,
    ])
    expect(team.players.map(({ sortOrder }) => sortOrder)).toEqual([0, 1, 2])
  })

  it('rolls back the team when a player insert fails', () => {
    const tournamentId = insertTournament()

    db.$client.exec(`
      CREATE TRIGGER players_insert_failure
      BEFORE INSERT ON players
      WHEN NEW.name = 'Bloqueado'
      BEGIN
        SELECT RAISE(ABORT, 'player insert failed');
      END;
    `)

    expect(() =>
      createParsedTeam(
        tournamentId,
        { name: 'Plantilla rota' },
        { captain: 'Capitán', players: ['Bloqueado'] },
      ),
    ).toThrow(/player insert failed/)

    expect(countTeamRows()).toBe(0)
    expect(countPlayerRows()).toBe(0)
  })
})

describe('listTeams', () => {
  it('lists teams by name with the player count, including the captain and excluding other tournaments', () => {
    const tournamentA = insertTournament('Torneo A')
    const tournamentB = insertTournament('Torneo B')
    const betaId = insertTeamRow(tournamentA, 'Beta')
    const alfaId = insertTeamRow(tournamentA, 'Alfa')

    insertPlayerRow(betaId, 'Capitán', 1, 0)
    insertPlayerRow(betaId, 'Jugador', 0, 1)
    const otherTeamId = insertTeamRow(tournamentB, 'Alfa')
    insertPlayerRow(otherTeamId, 'Capitán', 1, 0)

    const summaries = listTeams(db, tournamentA)

    expect(summaries.map(({ id }) => id)).toEqual([alfaId, betaId])
    expect(summaries.map(({ name }) => name)).toEqual(['Alfa', 'Beta'])
    expect(summaries.map(({ playerCount }) => playerCount)).toEqual([0, 2])

    expect(listTeams(db, 9999)).toEqual([])
  })

  it('does not expose the captain email or the tiebreak override', () => {
    const tournamentId = insertTournament()
    insertTeamRow(tournamentId, 'Equipo', {
      captainEmail: 'capitan@example.com',
      tiebreakOverride: 3,
    })

    const [summary] = listTeams(db, tournamentId)

    expect(summary).toBeDefined()
    expect(summary).not.toHaveProperty('captainEmail')
    expect(summary).not.toHaveProperty('tiebreakOverride')
    expect(Object.keys(summary ?? {}).sort()).toEqual([
      'badgePath',
      'cycle',
      'groupId',
      'id',
      'name',
      'playerCount',
      'shirtColor',
      'tournamentId',
    ])
  })
})

describe('getTeam', () => {
  it('returns the players with the captain first and then by sort order', () => {
    const tournamentA = insertTournament('Torneo A')
    const tournamentB = insertTournament('Torneo B')
    const teamId = insertTeamRow(tournamentA, 'Equipo')

    insertPlayerRow(teamId, 'Jugador B', 0, 2)
    insertPlayerRow(teamId, 'Capitán', 1, 5)
    insertPlayerRow(teamId, 'Jugador A', 0, 1)
    insertTeamRow(tournamentB, 'Otro')

    const team = getTeam(db, tournamentA, teamId)

    expect(team?.players.map(({ name }) => name)).toEqual([
      'Capitán',
      'Jugador A',
      'Jugador B',
    ])
    expect(team?.players.map(({ isCaptain }) => isCaptain)).toEqual([
      true,
      false,
      false,
    ])

    expect(getTeam(db, tournamentB, teamId)).toBeNull()
    expect(getTeam(db, tournamentA, 9999)).toBeNull()
  })
})

describe('updateTeam', () => {
  it('updates only the provided fields and preserves the roster', () => {
    const tournamentId = insertTournament()
    const created = expectCreated(
      createParsedTeam(
        tournamentId,
        {
          name: 'Equipo',
          shirtColor: '#DC2626',
          cycle: 'Ciclo',
          captainEmail: 'capitan@example.com',
        },
        { captain: 'Capitán', players: ['Jugador'] },
      ),
    )

    const patch = teamUpdateSchema.parse({ shirtColor: ' #2563eb ' })
    const result = updateTeam(db, tournamentId, created.id, patch)

    expect(result.status).toBe('updated')

    if (result.status !== 'updated') {
      throw new Error('Expected the team to be updated')
    }

    expect(result.team).toMatchObject({
      id: created.id,
      name: 'Equipo',
      shirtColor: '#2563EB',
      cycle: 'Ciclo',
      captainEmail: 'capitan@example.com',
      players: created.players,
    })
  })

  it('allows changing the case of its own name', () => {
    const tournamentId = insertTournament()
    const created = expectCreated(
      createParsedTeam(tournamentId, { name: 'Equipo Uno' }),
    )

    const result = updateTeam(
      db,
      tournamentId,
      created.id,
      teamUpdateSchema.parse({ name: 'eQuIpO uNo' }),
    )

    expect(result.status).toBe('updated')

    if (result.status !== 'updated') {
      throw new Error('Expected the team to be updated')
    }

    expect(result.team.name).toBe('eQuIpO uNo')
  })

  it('returns duplicate_name when another team already uses the name', () => {
    const tournamentId = insertTournament()
    expectCreated(createParsedTeam(tournamentId, { name: 'Equipo A' }))
    const teamB = expectCreated(
      createParsedTeam(tournamentId, { name: 'Equipo B' }),
    )

    const result = updateTeam(
      db,
      tournamentId,
      teamB.id,
      teamUpdateSchema.parse({ name: ' equipo a ' }),
    )

    expect(result).toEqual({ status: 'duplicate_name' })
    expect(getTeam(db, tournamentId, teamB.id)?.name).toBe('Equipo B')
  })

  it('returns not_found for a team from another tournament', () => {
    const tournamentA = insertTournament('Torneo A')
    const tournamentB = insertTournament('Torneo B')
    const created = expectCreated(
      createParsedTeam(tournamentA, { name: 'Equipo' }),
    )
    const patch = teamUpdateSchema.parse({ name: 'Nuevo nombre' })

    expect(updateTeam(db, tournamentB, created.id, patch)).toEqual({
      status: 'not_found',
    })
    expect(updateTeam(db, tournamentA, 9999, patch)).toEqual({
      status: 'not_found',
    })
    expect(getTeam(db, tournamentA, created.id)?.name).toBe('Equipo')
  })
})

describe('deleteTeam', () => {
  it('deletes a team without matches and cascades its players', () => {
    const tournamentId = insertTournament()
    const created = expectCreated(
      createParsedTeam(
        tournamentId,
        { name: 'Equipo' },
        { captain: 'Capitán', players: ['Jugador 1', 'Jugador 2'] },
      ),
    )

    expect(deleteTeam(db, tournamentId, created.id)).toEqual({
      status: 'deleted',
    })
    expect(getTeam(db, tournamentId, created.id)).toBeNull()
    expect(countPlayerRows(created.id)).toBe(0)
  })

  it('rejects deleting a team that is home or away in a match and keeps its players', () => {
    const tournamentId = insertTournament()
    const created = expectCreated(
      createParsedTeam(
        tournamentId,
        { name: 'Equipo' },
        { captain: 'Capitán', players: [] },
      ),
    )
    const opponentId = insertTeamRow(tournamentId, 'Rival')
    const homeMatchId = insertMatchRow(tournamentId, created.id, opponentId, 1)

    expect(deleteTeam(db, tournamentId, created.id)).toEqual({
      status: 'has_matches',
    })
    expect(getTeam(db, tournamentId, created.id)).not.toBeNull()
    expect(countPlayerRows(created.id)).toBe(1)

    db.delete(matches).where(eq(matches.id, homeMatchId)).run()

    insertMatchRow(tournamentId, opponentId, created.id, 2)

    expect(deleteTeam(db, tournamentId, created.id)).toEqual({
      status: 'has_matches',
    })
    expect(getTeam(db, tournamentId, created.id)).not.toBeNull()
    expect(countPlayerRows(created.id)).toBe(1)
  })

  it('returns not_found for a team from another tournament', () => {
    const tournamentA = insertTournament('Torneo A')
    const tournamentB = insertTournament('Torneo B')
    const created = expectCreated(
      createParsedTeam(tournamentA, { name: 'Equipo' }),
    )

    expect(deleteTeam(db, tournamentB, created.id)).toEqual({
      status: 'not_found',
    })
    expect(getTeam(db, tournamentA, created.id)).not.toBeNull()
  })

  it('maps a foreign key error to has_matches', () => {
    const tournamentId = insertTournament()
    const teamId = insertTeamRow(tournamentId, 'Con restricción')

    db.$client.exec(`
      CREATE TRIGGER teams_delete_failure
      BEFORE DELETE ON teams
      WHEN OLD.id = ${teamId}
      BEGIN
        SELECT RAISE(ABORT, 'FOREIGN KEY constraint failed');
      END;
    `)

    expect(deleteTeam(db, tournamentId, teamId)).toEqual({
      status: 'has_matches',
    })
    expect(getTeam(db, tournamentId, teamId)).not.toBeNull()
  })
})

describe('replaceRoster', () => {
  it('replaces the roster, removes the old players and orders the captain first', () => {
    const tournamentId = insertTournament()
    const created = expectCreated(
      createParsedTeam(
        tournamentId,
        { name: 'Equipo' },
        {
          captain: 'Viejo Capitán',
          players: ['Viejo Jugador 1', 'Viejo Jugador 2'],
        },
      ),
    )
    const players12 = Array.from(
      { length: 11 },
      (_, index) => `Jugador ${index + 1}`,
    )
    const roster = rosterSchema.parse({
      captain: 'Nuevo Capitán',
      players: players12,
    })

    const result = replaceRoster(db, tournamentId, created.id, roster)

    expect(result.status).toBe('replaced')

    if (result.status !== 'replaced') {
      throw new Error('Expected the roster to be replaced')
    }

    expect(result.team.players).toHaveLength(12)
    expect(result.team.players.map(({ name }) => name)).toEqual([
      'Nuevo Capitán',
      ...players12,
    ])
    expect(result.team.players.map(({ sortOrder }) => sortOrder)).toEqual([
      0,
      ...Array.from({ length: 11 }, (_, index) => index + 1),
    ])
    expect(result.team.players.map(({ isCaptain }) => isCaptain)).toEqual([
      true,
      ...Array.from({ length: 11 }, () => false),
    ])
    expect(
      result.team.players.some(({ name }) => name.startsWith('Viejo')),
    ).toBe(false)
  })

  it('returns not_found for a team from another tournament without touching its roster', () => {
    const tournamentA = insertTournament('Torneo A')
    const tournamentB = insertTournament('Torneo B')
    const created = expectCreated(
      createParsedTeam(
        tournamentA,
        { name: 'Equipo' },
        { captain: 'Capitán original', players: ['Jugador original'] },
      ),
    )
    const roster = rosterSchema.parse({
      captain: 'Otro capitán',
      players: ['Otro jugador'],
    })

    expect(replaceRoster(db, tournamentB, created.id, roster)).toEqual({
      status: 'not_found',
    })

    const unchanged = getTeam(db, tournamentA, created.id)

    expect(unchanged?.players.map(({ name }) => name)).toEqual([
      'Capitán original',
      'Jugador original',
    ])
  })

  it('rolls back and keeps the previous roster when an insert fails', () => {
    const tournamentId = insertTournament()
    const created = expectCreated(
      createParsedTeam(
        tournamentId,
        { name: 'Equipo' },
        {
          captain: 'Capitán original',
          players: ['Jugador original 1', 'Jugador original 2'],
        },
      ),
    )

    db.$client.exec(`
      CREATE TRIGGER players_replace_failure
      BEFORE INSERT ON players
      WHEN NEW.name = 'Bloqueado'
      BEGIN
        SELECT RAISE(ABORT, 'roster replace failed');
      END;
    `)

    const roster = rosterSchema.parse({
      captain: 'Nuevo capitán',
      players: ['Bloqueado'],
    })

    expect(() =>
      replaceRoster(db, tournamentId, created.id, roster),
    ).toThrow(/roster replace failed/)

    const unchanged = getTeam(db, tournamentId, created.id)

    expect(unchanged?.players.map(({ name }) => name)).toEqual([
      'Capitán original',
      'Jugador original 1',
      'Jugador original 2',
    ])
    expect(unchanged?.players.map(({ isCaptain }) => isCaptain)).toEqual([
      true,
      false,
      false,
    ])
  })
})

describe('team DTOs', () => {
  it('toTeamDto includes the captain email and the tiebreak override', () => {
    const tournamentId = insertTournament()
    const teamId = insertTeamRow(tournamentId, 'Equipo', {
      captainEmail: 'capitan@example.com',
      tiebreakOverride: 4,
    })
    insertPlayerRow(teamId, 'Capitán', 1, 0)

    const row = db
      .select()
      .from(teams)
      .where(eq(teams.id, teamId))
      .get()
    const playerRows = db
      .select()
      .from(players)
      .where(eq(players.teamId, teamId))
      .all()

    if (row === undefined) {
      throw new Error('Expected the team to exist')
    }

    const team = toTeamDto(row, playerRows)

    expect(team.captainEmail).toBe('capitan@example.com')
    expect(team.tiebreakOverride).toBe(4)
    expect(team.players).toEqual([
      {
        id: playerRows[0]?.id,
        name: 'Capitán',
        isCaptain: true,
        sortOrder: 0,
      },
    ])
  })

  it('toPublicTeamDto omits the private fields and preserves the rest', () => {
    const tournamentId = insertTournament()
    const teamId = insertTeamRow(tournamentId, 'Equipo', {
      shirtColor: '#DC2626',
      captainEmail: 'capitan@example.com',
      tiebreakOverride: 2,
      badgePath: 'badges/equipo.png',
    })
    insertPlayerRow(teamId, 'Capitán', 1, 0)

    const team = getTeam(db, tournamentId, teamId)

    if (team === null) {
      throw new Error('Expected the team to exist')
    }

    const publicTeam = toPublicTeamDto(team)

    expect(publicTeam).not.toHaveProperty('captainEmail')
    expect(publicTeam).not.toHaveProperty('tiebreakOverride')
    expect(publicTeam).toMatchObject({
      id: team.id,
      tournamentId,
      name: 'Equipo',
      shirtColor: '#DC2626',
      badgePath: 'badges/equipo.png',
      players: team.players,
    })
  })
})
