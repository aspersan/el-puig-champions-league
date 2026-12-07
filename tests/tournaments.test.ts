import { count, eq, inArray } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  groups,
  matches,
  players,
  teams,
  tournaments,
} from '../server/database/schema'
import { TIEBREAKER_CRITERIA } from '../server/services/standings'
import {
  createTournament,
  deleteTournament,
  getTournament,
  listTournaments,
  toPublicTournamentDto,
  updateTournament,
} from '../server/services/tournaments'
import {
  tournamentCreateSchema,
  tournamentUpdateSchema,
} from '../server/validation/tournament'
import {
  createTestDatabase,
  destroyTestDatabase,
  type TestDatabase,
} from './helpers/database'

const ISO_INSTANT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/

let testDatabase: TestDatabase
let db: TestDatabase['db']

beforeEach(() => {
  testDatabase = createTestDatabase()
  db = testDatabase.db
})

afterEach(() => {
  destroyTestDatabase(testDatabase)
})

function create(overrides: Record<string, unknown> = {}) {
  const input = tournamentCreateSchema.parse({ name: 'Torneo', ...overrides })

  return createTournament(db, input)
}

function insertGroup(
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

function insertTeam(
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

function insertPlayer(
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

function insertMatch(
  tournamentId: number,
  groupId: number,
  homeTeamId: number,
  awayTeamId: number,
  matchOrder = 1,
): number {
  const result = db
    .insert(matches)
    .values({
      tournamentId,
      groupId,
      stage: 'group',
      matchOrder,
      homeTeamId,
      awayTeamId,
    })
    .run()

  return Number(result.lastInsertRowid)
}

function countTournamentRows(tournamentId: number): {
  groups: number
  teams: number
  matches: number
} {
  return {
    groups:
      db
        .select({ value: count() })
        .from(groups)
        .where(eq(groups.tournamentId, tournamentId))
        .get()?.value ?? 0,
    teams:
      db
        .select({ value: count() })
        .from(teams)
        .where(eq(teams.tournamentId, tournamentId))
        .get()?.value ?? 0,
    matches:
      db
        .select({ value: count() })
        .from(matches)
        .where(eq(matches.tournamentId, tournamentId))
        .get()?.value ?? 0,
  }
}

function countPlayers(teamIds: readonly number[]): number {
  if (teamIds.length === 0) {
    return 0
  }

  return (
    db
      .select({ value: count() })
      .from(players)
      .where(inArray(players.teamId, [...teamIds]))
      .get()?.value ?? 0
  )
}

describe('createTournament', () => {
  it('applies the defaults when only the name is provided', () => {
    const tournament = create({ name: '  IX Edición  ' })

    expect(tournament.name).toBe('IX Edición')
    expect(tournament.editionLabel).toBeNull()
    expect(tournament.year).toBeNull()
    expect(tournament.date).toBeNull()
    expect(tournament.startTime).toBeNull()
    expect(tournament.location).toBeNull()
    expect(tournament.notes).toBeNull()
    expect(tournament.articleUrl).toBeNull()
    expect(tournament.status).toBe('draft')
    expect(tournament.completeness).toBe('complete')
    expect(tournament.championName).toBeNull()
    expect(tournament.runnerUpName).toBeNull()
    expect(tournament.pointsWin).toBe(3)
    expect(tournament.pointsDraw).toBe(1)
    expect(tournament.pointsLoss).toBe(0)
    expect(tournament.tiebreakers).toEqual([...TIEBREAKER_CRITERIA])
    expect(tournament.qualifiersPerGroup).toBe(1)
    expect(tournament.thirdPlaceMatch).toBe(false)
    expect(tournament.knockoutStart).toBe('semifinal')
    expect(tournament.durationGroupMin).toBeNull()
    expect(tournament.durationQuarterfinalMin).toBeNull()
    expect(tournament.durationSemifinalMin).toBeNull()
    expect(tournament.durationThirdPlaceMin).toBeNull()
    expect(tournament.durationFinalMin).toBeNull()
    expect(tournament.breakBetweenMin).toBe(0)
    expect(tournament.revision).toBe(0)
    expect(tournament.createdAt).toMatch(ISO_INSTANT_PATTERN)
    expect(tournament.updatedAt).toMatch(ISO_INSTANT_PATTERN)

    const row = db
      .select()
      .from(tournaments)
      .where(eq(tournaments.id, tournament.id))
      .get()

    expect(row?.tiebreakers).toBe(JSON.stringify(TIEBREAKER_CRITERIA))
    expect(row?.tvDisplayState).toBe(
      '{"mode":"full","panel":"standings","showNextMatchPopup":false}',
    )
    expect(row?.thirdPlaceMatch).toBe(0)
    expect(tournament).not.toHaveProperty('tvDisplayState')
  })

  it('creates a tournament with the full configuration', () => {
    const tournament = create({
      name: 'IX Edición',
      editionLabel: 'IX Edición',
      year: 2026,
      date: '2026-12-18',
      startTime: '09:30',
      location: 'Patio del instituto',
      notes: 'Notas del torneo',
      articleUrl: 'https://example.com/noticia',
      status: 'in_progress',
      completeness: 'partial',
      championName: 'Campeón',
      runnerUpName: 'Subcampeón',
      pointsWin: 4,
      pointsDraw: 2,
      pointsLoss: 1,
      tiebreakers: ['points', 'goal_difference', 'manual'],
      qualifiersPerGroup: 2,
      thirdPlaceMatch: true,
      knockoutStart: 'quarterfinal',
      durationGroupMin: 15,
      durationQuarterfinalMin: 20,
      durationSemifinalMin: 25,
      durationThirdPlaceMin: 30,
      durationFinalMin: 35,
      breakBetweenMin: 5,
    })

    expect(tournament).toMatchObject({
      name: 'IX Edición',
      editionLabel: 'IX Edición',
      year: 2026,
      date: '2026-12-18',
      startTime: '09:30',
      location: 'Patio del instituto',
      notes: 'Notas del torneo',
      articleUrl: 'https://example.com/noticia',
      status: 'in_progress',
      completeness: 'partial',
      championName: 'Campeón',
      runnerUpName: 'Subcampeón',
      pointsWin: 4,
      pointsDraw: 2,
      pointsLoss: 1,
      tiebreakers: ['points', 'goal_difference', 'manual'],
      qualifiersPerGroup: 2,
      thirdPlaceMatch: true,
      knockoutStart: 'quarterfinal',
      durationGroupMin: 15,
      durationQuarterfinalMin: 20,
      durationSemifinalMin: 25,
      durationThirdPlaceMin: 30,
      durationFinalMin: 35,
      breakBetweenMin: 5,
    })

    const row = db
      .select()
      .from(tournaments)
      .where(eq(tournaments.id, tournament.id))
      .get()

    expect(row?.tiebreakers).toBe(
      JSON.stringify(['points', 'goal_difference', 'manual']),
    )
    expect(row?.thirdPlaceMatch).toBe(1)

    expect(getTournament(db, tournament.id)).toEqual(tournament)
  })
})

describe('updateTournament', () => {
  it('updates only the provided fields and bumps the revision on a tiebreakers change', () => {
    const tournament = create({
      name: 'Original',
      location: 'Patio',
      notes: 'Notas originales',
    })
    const oldTimestamp = '2020-01-01T00:00:00.000Z'

    db.$client
      .prepare(
        'UPDATE tournaments SET created_at = ?, updated_at = ?, revision = ? WHERE id = ?',
      )
      .run(oldTimestamp, oldTimestamp, 7, tournament.id)

    const patch = tournamentUpdateSchema.parse({
      name: 'Editado',
      notes: 'Notas nuevas',
      thirdPlaceMatch: true,
      tiebreakers: ['points', 'manual'],
    })
    const updated = updateTournament(db, tournament.id, patch)

    expect(updated).not.toBeNull()
    expect(updated?.name).toBe('Editado')
    expect(updated?.notes).toBe('Notas nuevas')
    expect(updated?.location).toBe('Patio')
    expect(updated?.thirdPlaceMatch).toBe(true)
    expect(updated?.tiebreakers).toEqual(['points', 'manual'])

    const row = db
      .select()
      .from(tournaments)
      .where(eq(tournaments.id, tournament.id))
      .get()

    expect(row?.createdAt).toBe(oldTimestamp)
    expect(row?.revision).toBe(8)
    expect(row?.updatedAt).not.toBe(oldTimestamp)
    expect(new Date(row?.updatedAt ?? '').getTime()).toBeGreaterThan(
      new Date(oldTimestamp).getTime(),
    )
    expect(row?.tiebreakers).toBe(JSON.stringify(['points', 'manual']))
    expect(row?.thirdPlaceMatch).toBe(1)
  })

  it('preserves the revision when only unrelated fields change', () => {
    const tournament = create({
      name: 'Original',
      location: 'Patio',
      notes: 'Notas originales',
    })
    const oldTimestamp = '2020-01-01T00:00:00.000Z'

    db.$client
      .prepare(
        'UPDATE tournaments SET created_at = ?, updated_at = ?, revision = ? WHERE id = ?',
      )
      .run(oldTimestamp, oldTimestamp, 7, tournament.id)

    const patch = tournamentUpdateSchema.parse({
      name: 'Editado',
      notes: 'Notas nuevas',
    })
    const updated = updateTournament(db, tournament.id, patch)

    const row = db
      .select()
      .from(tournaments)
      .where(eq(tournaments.id, tournament.id))
      .get()

    expect(updated?.name).toBe('Editado')
    expect(updated?.revision).toBe(7)
    expect(row?.revision).toBe(7)
    expect(row?.updatedAt).not.toBe(oldTimestamp)
  })

  it('returns null when the tournament does not exist', () => {
    const patch = tournamentUpdateSchema.parse({ name: 'No existe' })

    expect(updateTournament(db, 9999, patch)).toBeNull()
  })

  it('allows editing a finished tournament', () => {
    const tournament = create({ status: 'finished' })
    const patch = tournamentUpdateSchema.parse({ name: 'Corregido' })

    const updated = updateTournament(db, tournament.id, patch)

    expect(updated?.name).toBe('Corregido')
    expect(updated?.status).toBe('finished')
  })
})

describe('listTournaments', () => {
  it('orders by date descending with missing dates last and id descending', () => {
    const draft = create({ name: 'Borrador', date: '2026-04-01', status: 'draft' })
    const finishedOld = create({
      name: 'Terminado antiguo',
      date: '2026-03-01',
      status: 'finished',
    })
    const inProgress = create({
      name: 'En curso',
      date: '2026-02-01',
      status: 'in_progress',
    })
    const withoutDateA = create({
      name: 'Sin fecha A',
      date: null,
      status: 'finished',
    })
    const withoutDateB = create({
      name: 'Sin fecha B',
      date: null,
      status: 'finished',
    })
    const finishedTie = create({
      name: 'Terminado con la misma fecha',
      date: '2026-03-01',
      status: 'finished',
    })

    expect(listTournaments(db, { includeDrafts: false }).map(({ id }) => id)).toEqual([
      finishedTie.id,
      finishedOld.id,
      inProgress.id,
      withoutDateB.id,
      withoutDateA.id,
    ])

    expect(listTournaments(db, { includeDrafts: true }).map(({ id }) => id)).toEqual([
      draft.id,
      finishedTie.id,
      finishedOld.id,
      inProgress.id,
      withoutDateB.id,
      withoutDateA.id,
    ])
  })
})

describe('deleteTournament', () => {
  it('deletes the tournament and all of its child rows', () => {
    const tournament = create({ name: 'Borrar Torneo' })
    const otherTournament = create({ name: 'Conservar Torneo' })
    const group = insertGroup(tournament.id)
    const otherGroup = insertGroup(otherTournament.id)
    const team1 = insertTeam(tournament.id, 'Equipo 1', group)
    const team2 = insertTeam(tournament.id, 'Equipo 2', group)
    const otherTeam1 = insertTeam(otherTournament.id, 'Equipo 1', otherGroup)
    const otherTeam2 = insertTeam(otherTournament.id, 'Equipo 2', otherGroup)

    insertPlayer(team1, 'Capitán 1', 1)
    insertPlayer(team2, 'Jugador 2')
    insertPlayer(otherTeam1, 'Capitán 3', 1)
    insertMatch(tournament.id, group, team1, team2)
    insertMatch(otherTournament.id, otherGroup, otherTeam1, otherTeam2)

    const result = deleteTournament(db, tournament.id, '  Borrar Torneo  ')

    expect(result).toEqual({ status: 'deleted' })
    expect(
      db.select().from(tournaments).where(eq(tournaments.id, tournament.id)).get(),
    ).toBeUndefined()
    expect(countTournamentRows(tournament.id)).toEqual({
      groups: 0,
      teams: 0,
      matches: 0,
    })
    expect(countPlayers([team1, team2])).toBe(0)

    expect(countTournamentRows(otherTournament.id)).toEqual({
      groups: 1,
      teams: 2,
      matches: 1,
    })
    expect(countPlayers([otherTeam1])).toBe(1)
  })

  it('does not delete anything when the confirmation name does not match', () => {
    const tournament = create({ name: 'Borrar Torneo' })
    const group = insertGroup(tournament.id)
    const team = insertTeam(tournament.id, 'Equipo', group)
    const opponent = insertTeam(tournament.id, 'Rival', group)

    insertPlayer(team, 'Capitán', 1)
    insertMatch(tournament.id, group, team, opponent, 1)

    const before = countTournamentRows(tournament.id)

    expect(deleteTournament(db, tournament.id, 'Otro nombre')).toEqual({
      status: 'name_mismatch',
    })
    expect(deleteTournament(db, tournament.id, 'borrar torneo')).toEqual({
      status: 'name_mismatch',
    })

    expect(
      db.select().from(tournaments).where(eq(tournaments.id, tournament.id)).get(),
    ).toBeDefined()
    expect(countTournamentRows(tournament.id)).toEqual(before)
    expect(countPlayers([team])).toBe(1)
  })

  it('returns not_found when the tournament does not exist', () => {
    expect(deleteTournament(db, 9999, 'Torneo')).toEqual({ status: 'not_found' })
  })
})

describe('toPublicTournamentDto', () => {
  it('omits the notes field', () => {
    const tournament = create({ name: 'Torneo', notes: 'Notas privadas' })
    const publicTournament = toPublicTournamentDto(tournament)

    expect(publicTournament).not.toHaveProperty('notes')
    expect(publicTournament.name).toBe('Torneo')
    expect(publicTournament.status).toBe('draft')
  })
})
