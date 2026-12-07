import { count, eq, inArray } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  groups,
  matches,
  players,
  teams,
  tournaments,
  type NewMatch,
} from '../server/database/schema'
import {
  createTestDatabase,
  destroyTestDatabase,
  type TestDatabase,
} from './helpers/database'

const ISO_INSTANT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
const DEFAULT_TIEBREAKERS =
  '["points","head_to_head","goal_difference","goals_for","fair_play","manual"]'
const DEFAULT_TV_DISPLAY_STATE =
  '{"mode":"full","panel":"standings","showNextMatchPopup":false}'

let testDatabase: TestDatabase
let db: TestDatabase['db']

beforeEach(() => {
  testDatabase = createTestDatabase()
  db = testDatabase.db
})

afterEach(() => {
  destroyTestDatabase(testDatabase)
})

function createTournament(name = 'Torneo'): number {
  const result = db.insert(tournaments).values({ name }).run()

  return Number(result.lastInsertRowid)
}

function createGroup(
  tournamentId: number,
  name = 'Grupo A',
  sortOrder = 1,
): number {
  const result = db
    .insert(groups)
    .values({ tournamentId, name, sortOrder })
    .run()

  return Number(result.lastInsertRowid)
}

function createTeam(
  tournamentId: number,
  name: string,
  groupId: number | null = null,
): number {
  const result = db
    .insert(teams)
    .values({ tournamentId, name, groupId })
    .run()

  return Number(result.lastInsertRowid)
}

function createPlayer(
  teamId: number,
  name: string,
  isCaptain = 0,
  sortOrder = 1,
): number {
  const result = db
    .insert(players)
    .values({ teamId, name, isCaptain, sortOrder })
    .run()

  return Number(result.lastInsertRowid)
}

function createMatch(
  tournamentId: number,
  matchOrder: number,
  overrides: Partial<NewMatch> = {},
): number {
  const result = db
    .insert(matches)
    .values({
      tournamentId,
      matchOrder,
      stage: 'group',
      ...overrides,
    })
    .run()

  return Number(result.lastInsertRowid)
}

function countRows(): {
  groups: number
  teams: number
  players: number
  matches: number
} {
  return {
    groups: db.select({ value: count() }).from(groups).get()?.value ?? 0,
    teams: db.select({ value: count() }).from(teams).get()?.value ?? 0,
    players: db.select({ value: count() }).from(players).get()?.value ?? 0,
    matches: db.select({ value: count() }).from(matches).get()?.value ?? 0,
  }
}

describe('tournaments', () => {
  it('applies the defaults when only the name is provided', () => {
    const tournament = db
      .insert(tournaments)
      .values({ name: 'IX Edición' })
      .returning()
      .get()

    if (!tournament) {
      throw new Error('Expected the tournament to be inserted')
    }

    expect(tournament.status).toBe('draft')
    expect(tournament.completeness).toBe('complete')
    expect(tournament.pointsWin).toBe(3)
    expect(tournament.pointsDraw).toBe(1)
    expect(tournament.pointsLoss).toBe(0)
    expect(tournament.knockoutStart).toBe('semifinal')
    expect(tournament.thirdPlaceMatch).toBe(0)
    expect(tournament.qualifiersPerGroup).toBe(1)
    expect(tournament.breakBetweenMin).toBe(0)
    expect(tournament.revision).toBe(0)
    expect(tournament.tiebreakers).toBe(DEFAULT_TIEBREAKERS)
    expect(tournament.tvDisplayState).toBe(DEFAULT_TV_DISPLAY_STATE)
    expect(tournament.createdAt).toMatch(ISO_INSTANT_PATTERN)
    expect(tournament.updatedAt).toMatch(ISO_INSTANT_PATTERN)
    expect(new Date(tournament.createdAt).toISOString()).toBe(
      tournament.createdAt,
    )
    expect(new Date(tournament.updatedAt).toISOString()).toBe(
      tournament.updatedAt,
    )
  })

  it('rejects invalid enum values and the third place match flag', () => {
    const tournamentId = createTournament()

    expect(() =>
      db.$client
        .prepare('UPDATE tournaments SET status = ? WHERE id = ?')
        .run('bogus', tournamentId),
    ).toThrow(/constraint failed/i)

    expect(() =>
      db.$client
        .prepare('UPDATE tournaments SET completeness = ? WHERE id = ?')
        .run('unknown', tournamentId),
    ).toThrow(/constraint failed/i)

    expect(() =>
      db.$client
        .prepare('UPDATE tournaments SET knockout_start = ? WHERE id = ?')
        .run('final', tournamentId),
    ).toThrow(/constraint failed/i)

    expect(() =>
      db.$client
        .prepare('UPDATE tournaments SET third_place_match = ? WHERE id = ?')
        .run(2, tournamentId),
    ).toThrow(/constraint failed/i)

    db.$client
      .prepare(
        'UPDATE tournaments SET status = ?, completeness = ?, knockout_start = ?, third_place_match = ? WHERE id = ?',
      )
      .run('in_progress', 'partial', 'quarterfinal', 1, tournamentId)

    const tournament = db
      .select()
      .from(tournaments)
      .where(eq(tournaments.id, tournamentId))
      .get()

    expect(tournament?.status).toBe('in_progress')
    expect(tournament?.completeness).toBe('partial')
    expect(tournament?.knockoutStart).toBe('quarterfinal')
    expect(tournament?.thirdPlaceMatch).toBe(1)
  })
})

describe('groups', () => {
  it('enforces unique names per tournament', () => {
    const tournamentA = createTournament('Torneo A')
    const tournamentB = createTournament('Torneo B')

    createGroup(tournamentA, 'Grupo A')

    expect(() => createGroup(tournamentA, 'Grupo A')).toThrow(
      /constraint failed/i,
    )

    const groupInOtherTournament = createGroup(tournamentB, 'Grupo A')
    expect(groupInOtherTournament).toBeGreaterThan(0)
  })
})

describe('teams', () => {
  it('enforces unique names and the composite group foreign key', () => {
    const tournamentA = createTournament('Torneo A')
    const tournamentB = createTournament('Torneo B')
    const groupA = createGroup(tournamentA, 'Grupo A')
    const groupB = createGroup(tournamentB, 'Grupo A')

    createTeam(tournamentA, 'Equipo', groupA)

    expect(() => createTeam(tournamentA, 'Equipo', null)).toThrow(
      /constraint failed/i,
    )

    const teamInOtherTournament = createTeam(tournamentB, 'Equipo', groupB)
    expect(teamInOtherTournament).toBeGreaterThan(0)

    const teamWithoutGroup = createTeam(tournamentA, 'Sin grupo', null)
    expect(teamWithoutGroup).toBeGreaterThan(0)

    expect(() => createTeam(tournamentA, 'Equipo cruzado', groupB)).toThrow(
      /constraint failed/i,
    )
  })
})

describe('players', () => {
  it('allows one captain per team and validates the captain flag', () => {
    const tournament = createTournament()
    const team1 = createTeam(tournament, 'Equipo 1')
    const team2 = createTeam(tournament, 'Equipo 2')

    createPlayer(team1, 'Capitán 1', 1)

    expect(() => createPlayer(team1, 'Capitán 2', 1)).toThrow(
      /constraint failed/i,
    )

    for (let index = 0; index < 5; index += 1) {
      createPlayer(team1, `Jugador ${index}`, 0, index + 2)
    }

    const captainInOtherTeam = createPlayer(team2, 'Capitán 2', 1)
    expect(captainInOtherTeam).toBeGreaterThan(0)

    expect(() =>
      db.$client
        .prepare(
          'INSERT INTO players (team_id, name, is_captain, sort_order) VALUES (?, ?, ?, ?)',
        )
        .run(team1, 'Inválido', 2, 10),
    ).toThrow(/constraint failed/i)
  })
})

describe('matches', () => {
  it('validates scores, stages, teams and the live match rule', () => {
    const tournamentA = createTournament('Torneo A')
    const tournamentB = createTournament('Torneo B')
    const teamA1 = createTeam(tournamentA, 'Equipo A1')
    const teamA2 = createTeam(tournamentA, 'Equipo A2')
    const teamB1 = createTeam(tournamentB, 'Equipo B1')

    const matchA1 = createMatch(tournamentA, 1, {
      homeTeamId: teamA1,
      awayTeamId: teamA2,
    })
    const matchA2 = createMatch(tournamentA, 2, {
      homeTeamId: teamA2,
      awayTeamId: teamA1,
    })
    const matchB1 = createMatch(tournamentB, 1, {
      stage: 'semifinal',
      homeTeamId: teamB1,
    })

    expect(() =>
      createMatch(tournamentA, 3, {
        homeTeamId: teamA1,
        awayTeamId: teamA1,
      }),
    ).toThrow(/constraint failed/i)

    for (const column of [
      'home_goals',
      'away_goals',
      'home_fouls',
      'away_fouls',
    ]) {
      expect(() =>
        db.$client
          .prepare(`UPDATE matches SET ${column} = ? WHERE id = ?`)
          .run(-1, matchA1),
      ).toThrow(/constraint failed/i)
    }

    expect(() =>
      db.$client
        .prepare('UPDATE matches SET stage = ? WHERE id = ?')
        .run('round_of_16', matchA1),
    ).toThrow(/constraint failed/i)

    expect(() =>
      db.$client
        .prepare('UPDATE matches SET status = ? WHERE id = ?')
        .run('paused', matchA1),
    ).toThrow(/constraint failed/i)

    expect(() =>
      createMatch(tournamentA, 1, {
        homeTeamId: teamA1,
        awayTeamId: teamA2,
      }),
    ).toThrow(/constraint failed/i)

    expect(() =>
      createMatch(tournamentA, 4, {
        stage: 'semifinal',
        homeTeamId: teamB1,
        awayTeamId: teamA1,
      }),
    ).toThrow(/constraint failed/i)

    const knockoutMatch = createMatch(tournamentA, 5, {
      stage: 'semifinal',
      homeTeamId: null,
      awayTeamId: null,
      homeLabel: '1.º Grupo A',
      awayLabel: '2.º Grupo B',
    })
    const knockout = db
      .select()
      .from(matches)
      .where(eq(matches.id, knockoutMatch))
      .get()

    expect(knockout?.homeTeamId).toBeNull()
    expect(knockout?.awayTeamId).toBeNull()
    expect(knockout?.homeLabel).toBe('1.º Grupo A')
    expect(knockout?.awayLabel).toBe('2.º Grupo B')

    db.$client
      .prepare('UPDATE matches SET status = ? WHERE id = ?')
      .run('live', matchA1)

    expect(() =>
      db.$client
        .prepare('UPDATE matches SET status = ? WHERE id = ?')
        .run('live', matchA2),
    ).toThrow(/constraint failed/i)

    db.$client
      .prepare('UPDATE matches SET status = ? WHERE id = ?')
      .run('live', matchB1)

    const liveA1 = db
      .select()
      .from(matches)
      .where(eq(matches.id, matchA1))
      .get()
    const liveA2 = db
      .select()
      .from(matches)
      .where(eq(matches.id, matchA2))
      .get()
    const liveB1 = db
      .select()
      .from(matches)
      .where(eq(matches.id, matchB1))
      .get()

    expect(liveA1?.status).toBe('live')
    expect(liveA2?.status).toBe('scheduled')
    expect(liveB1?.status).toBe('live')
  })
})

describe('deletions', () => {
  it('rejects deleting a team with matches and keeps unrelated data intact', () => {
    const tournament = createTournament()
    const teamWithMatch = createTeam(tournament, 'Con partido')
    const teamWithoutMatch = createTeam(tournament, 'Sin partido')
    const opponent = createTeam(tournament, 'Rival')
    const player = createPlayer(teamWithMatch, 'Jugador')

    createMatch(tournament, 1, {
      homeTeamId: teamWithMatch,
      awayTeamId: opponent,
    })

    expect(() =>
      db.delete(teams).where(eq(teams.id, teamWithMatch)).run(),
    ).toThrow(/constraint failed/i)

    expect(
      db.select().from(teams).where(eq(teams.id, teamWithMatch)).get(),
    ).toBeDefined()

    db.delete(teams).where(eq(teams.id, teamWithoutMatch)).run()

    expect(
      db.select().from(teams).where(eq(teams.id, teamWithoutMatch)).get(),
    ).toBeUndefined()

    const beforeDeletePlayer = countRows()

    db.delete(players).where(eq(players.id, player)).run()

    expect(
      db.select().from(players).where(eq(players.id, player)).get(),
    ).toBeUndefined()
    expect(countRows().teams).toBe(beforeDeletePlayer.teams)
    expect(countRows().matches).toBe(beforeDeletePlayer.matches)
    expect(
      db.select().from(teams).where(eq(teams.id, teamWithMatch)).get(),
    ).toBeDefined()
  })
})

describe('cascades', () => {
  it('deletes every child row of a tournament and preserves the other tournament', () => {
    const tournamentToDelete = createTournament('Borrar')
    const tournamentToKeep = createTournament('Conservar')

    const groupToDelete = createGroup(tournamentToDelete, 'Grupo A')
    const groupToKeep = createGroup(tournamentToKeep, 'Grupo A')

    const teamToDelete1 = createTeam(
      tournamentToDelete,
      'Equipo 1',
      groupToDelete,
    )
    const teamToDelete2 = createTeam(
      tournamentToDelete,
      'Equipo 2',
      groupToDelete,
    )
    const teamToKeep = createTeam(tournamentToKeep, 'Equipo 1', groupToKeep)

    createPlayer(teamToDelete1, 'Capitán 1', 1)
    createPlayer(teamToDelete2, 'Jugador 2', 0)
    const playerToKeep = createPlayer(teamToKeep, 'Capitán 2', 1)

    createMatch(tournamentToDelete, 1, {
      homeTeamId: teamToDelete1,
      awayTeamId: teamToDelete2,
      groupId: groupToDelete,
    })
    const matchToKeep = createMatch(tournamentToKeep, 1, {
      stage: 'semifinal',
      homeTeamId: teamToKeep,
    })

    expect(countRows()).toEqual({
      groups: 2,
      teams: 3,
      players: 3,
      matches: 2,
    })

    db.delete(tournaments)
      .where(eq(tournaments.id, tournamentToDelete))
      .run()

    expect(countRows()).toEqual({
      groups: 1,
      teams: 1,
      players: 1,
      matches: 1,
    })

    const deletedTournamentRows = {
      groups:
        db
          .select({ value: count() })
          .from(groups)
          .where(eq(groups.tournamentId, tournamentToDelete))
          .get()?.value ?? 0,
      teams:
        db
          .select({ value: count() })
          .from(teams)
          .where(eq(teams.tournamentId, tournamentToDelete))
          .get()?.value ?? 0,
      players:
        db
          .select({ value: count() })
          .from(players)
          .where(inArray(players.teamId, [teamToDelete1, teamToDelete2]))
          .get()?.value ?? 0,
      matches:
        db
          .select({ value: count() })
          .from(matches)
          .where(eq(matches.tournamentId, tournamentToDelete))
          .get()?.value ?? 0,
    }

    expect(deletedTournamentRows).toEqual({
      groups: 0,
      teams: 0,
      players: 0,
      matches: 0,
    })

    expect(db.select({ id: groups.id }).from(groups).all()).toEqual([
      { id: groupToKeep },
    ])
    expect(db.select({ id: teams.id }).from(teams).all()).toEqual([
      { id: teamToKeep },
    ])
    expect(db.select({ id: players.id }).from(players).all()).toEqual([
      { id: playerToKeep },
    ])
    expect(db.select({ id: matches.id }).from(matches).all()).toEqual([
      { id: matchToKeep },
    ])

    const keptTournamentRows = {
      groups:
        db
          .select({ value: count() })
          .from(groups)
          .where(eq(groups.tournamentId, tournamentToKeep))
          .get()?.value ?? 0,
      teams:
        db
          .select({ value: count() })
          .from(teams)
          .where(eq(teams.tournamentId, tournamentToKeep))
          .get()?.value ?? 0,
      players:
        db
          .select({ value: count() })
          .from(players)
          .where(eq(players.teamId, teamToKeep))
          .get()?.value ?? 0,
      matches:
        db
          .select({ value: count() })
          .from(matches)
          .where(eq(matches.tournamentId, tournamentToKeep))
          .get()?.value ?? 0,
    }

    expect(keptTournamentRows).toEqual({
      groups: 1,
      teams: 1,
      players: 1,
      matches: 1,
    })
  })
})

describe('foreign keys', () => {
  it('leaves no foreign key violations after deletes', () => {
    const tournament = createTournament()
    const group = createGroup(tournament, 'Grupo A')
    const team1 = createTeam(tournament, 'Equipo 1', group)
    const team2 = createTeam(tournament, 'Equipo 2', group)

    createPlayer(team1, 'Capitán', 1)
    createMatch(tournament, 1, {
      homeTeamId: team1,
      awayTeamId: team2,
      groupId: group,
    })

    db.delete(tournaments).where(eq(tournaments.id, tournament)).run()

    expect(db.$client.pragma('foreign_key_check')).toEqual([])
  })
})
