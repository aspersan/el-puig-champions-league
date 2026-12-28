import { asc, count, eq, inArray } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  groups,
  matches,
  players,
  teams,
  tournaments,
  tournamentSettings,
} from '../server/database/schema'
import { listGroups } from '../server/services/groups'
import {
  createTournament,
  duplicateTournament,
  getAdminTournamentList,
  getPublicTournamentList,
  setActiveTournament,
} from '../server/services/tournaments'
import {
  tournamentCreateSchema,
  tournamentDuplicateSchema,
} from '../server/validation/tournament'
import {
  createTestDatabase,
  destroyTestDatabase,
  type TestDatabase,
} from './helpers/database'

const OLD_TIMESTAMP = '2020-01-01T00:00:00.000Z'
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

function createSource(overrides: Record<string, unknown> = {}) {
  const input = tournamentCreateSchema.parse({
    name: 'IX Edición',
    editionLabel: 'IX Edición',
    year: 2026,
    date: '2026-12-18',
    startTime: '09:30',
    location: 'Patio del instituto',
    notes: 'Notas de la edición original',
    articleUrl: 'https://example.com/noticia',
    status: 'finished',
    completeness: 'partial',
    championName: 'Campeón anterior',
    runnerUpName: 'Subcampeón anterior',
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
    ...overrides,
  })

  return createTournament(db, input)
}

function duplicate(sourceId: number, body: Record<string, unknown> = {}) {
  return duplicateTournament(
    db,
    sourceId,
    tournamentDuplicateSchema.parse({ name: 'X Edición', ...body }),
  )
}

function duplicateSuccessfully(
  sourceId: number,
  body: Record<string, unknown> = {},
) {
  const result = duplicate(sourceId, body)

  if (result.status !== 'duplicated') {
    throw new Error(`Expected duplication to succeed, got ${result.status}`)
  }

  return result.tournament
}

function readTournamentRow(id: number) {
  return db.select().from(tournaments).where(eq(tournaments.id, id)).get()
}

function insertGroup(
  tournamentId: number,
  name: string,
  sortOrder: number,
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
  tiebreakOverride: number | null = null,
): number {
  const result = db
    .insert(teams)
    .values({ tournamentId, name, groupId, tiebreakOverride })
    .run()

  return Number(result.lastInsertRowid)
}

function insertPlayer(teamId: number, name: string, sortOrder: number): number {
  const result = db
    .insert(players)
    .values({
      teamId,
      name,
      isCaptain: sortOrder === 0 ? 1 : 0,
      sortOrder,
    })
    .run()

  return Number(result.lastInsertRowid)
}

function insertMatch(
  tournamentId: number,
  values: Partial<typeof matches.$inferInsert> & { matchOrder: number },
): number {
  const result = db
    .insert(matches)
    .values({
      tournamentId,
      stage: 'group',
      ...values,
    })
    .run()

  return Number(result.lastInsertRowid)
}

function countChildren(tournamentId: number) {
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
    players:
      db
        .select({ value: count() })
        .from(players)
        .innerJoin(teams, eq(players.teamId, teams.id))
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

describe('duplicateTournament', () => {
  it('copies every configuration field exactly, including tiebreaker order and all durations', () => {
    const source = createSource()

    const copy = duplicateSuccessfully(source.id, {
      name: 'X Edición',
      date: '2027-12-17',
    })

    expect(copy).toMatchObject({
      startTime: '09:30',
      location: 'Patio del instituto',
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

    const sourceRow = readTournamentRow(source.id)
    const copyRow = readTournamentRow(copy.id)
    expect(copyRow?.tiebreakers).toBe(sourceRow?.tiebreakers)
    expect(copyRow?.thirdPlaceMatch).toBe(1)
  })

  it('copies the stored tiebreakers value verbatim, including legacy lists without manual', () => {
    const source = createSource()
    const storedValue = '["points","fair_play","manual"]'

    db.$client
      .prepare('UPDATE tournaments SET tiebreakers = ? WHERE id = ?')
      .run(storedValue, source.id)

    const copy = duplicateSuccessfully(source.id)

    expect(readTournamentRow(copy.id)?.tiebreakers).toBe(storedValue)
    expect(copy.tiebreakers).toEqual(['points', 'fair_play', 'manual'])
  })

  it('resets edition data, derives year from the date and leaves the source untouched', () => {
    const source = createSource()
    db.update(tournaments)
      .set({
        coverImagePath: 'covers/original.webp',
        tvDisplayState:
          '{"mode":"split","panel":"upcoming","showNextMatchPopup":true}',
        revision: 7,
        updatedAt: OLD_TIMESTAMP,
      })
      .where(eq(tournaments.id, source.id))
      .run()
    const sourceRowBefore = readTournamentRow(source.id)
    const sourceBefore = { ...sourceRowBefore }

    const copy = duplicateSuccessfully(source.id, {
      name: '  X Edición  ',
      date: '2027-12-17',
    })

    expect(copy.id).not.toBe(source.id)
    expect(copy.name).toBe('X Edición')
    expect(copy.date).toBe('2027-12-17')
    expect(copy.year).toBe(2027)
    expect(copy.status).toBe('draft')
    expect(copy.completeness).toBe('complete')
    expect(copy.editionLabel).toBeNull()
    expect(copy.notes).toBeNull()
    expect(copy.coverImagePath).toBeNull()
    expect(copy.articleUrl).toBeNull()
    expect(copy.championName).toBeNull()
    expect(copy.runnerUpName).toBeNull()
    expect(copy.revision).toBe(0)
    expect(copy).not.toHaveProperty('tvDisplayState')
    expect(readTournamentRow(copy.id)?.tvDisplayState).toBe(
      DEFAULT_TV_DISPLAY_STATE,
    )

    const sourceRowAfter = readTournamentRow(source.id)
    expect(sourceRowAfter).toEqual(sourceRowBefore)
    expect(sourceRowAfter).toEqual(sourceBefore)
  })

  it('leaves date and year null when the date is omitted or null', () => {
    const source = createSource({ date: '2026-12-18', year: 2026 })

    const omitted = duplicateSuccessfully(source.id, { name: 'Sin fecha' })
    expect(omitted.date).toBeNull()
    expect(omitted.year).toBeNull()

    const explicitNull = duplicateSuccessfully(source.id, {
      name: 'Fecha nula',
      date: null,
    })
    expect(explicitNull.date).toBeNull()
    expect(explicitNull.year).toBeNull()
  })

  it('excludes teams, players, matches, brackets and tiebreak overrides while keeping source children intact', () => {
    const source = createSource({ status: 'finished' })
    const groupId = insertGroup(source.id, 'Grupo A', 1)
    const teamA = insertTeam(source.id, 'Equipo A', groupId, 1)
    const teamB = insertTeam(source.id, 'Equipo B', groupId, 2)
    insertPlayer(teamA, 'Capitán A', 0)
    insertPlayer(teamA, 'Jugador A', 1)
    insertPlayer(teamB, 'Jugador B', 0)
    insertMatch(source.id, {
      stage: 'group',
      groupId,
      roundNumber: 1,
      matchOrder: 1,
      homeTeamId: teamA,
      awayTeamId: teamB,
      status: 'finished',
      homeGoals: 3,
      awayGoals: 2,
    })
    insertMatch(source.id, {
      stage: 'semifinal',
      matchOrder: 2,
      homeTeamId: teamA,
      awayTeamId: teamB,
      status: 'finished',
      homeGoals: 2,
      awayGoals: 1,
    })
    insertMatch(source.id, {
      stage: 'final',
      matchOrder: 3,
      homeTeamId: teamA,
      awayTeamId: teamB,
      status: 'finished',
      homeGoals: 1,
      awayGoals: 0,
    })

    const sourceGroupRowsBefore = db
      .select()
      .from(groups)
      .where(eq(groups.tournamentId, source.id))
      .all()
    const sourceTeamRowsBefore = db
      .select()
      .from(teams)
      .where(eq(teams.tournamentId, source.id))
      .all()
    const sourcePlayerRowsBefore = db
      .select()
      .from(players)
      .where(inArray(players.teamId, [teamA, teamB]))
      .all()
    const sourceMatchRowsBefore = db
      .select()
      .from(matches)
      .where(eq(matches.tournamentId, source.id))
      .all()

    const copy = duplicateSuccessfully(source.id)

    expect(countChildren(copy.id)).toEqual({
      groups: 1,
      teams: 0,
      players: 0,
      matches: 0,
    })

    expect(
      db.select().from(groups).where(eq(groups.tournamentId, source.id)).all(),
    ).toEqual(sourceGroupRowsBefore)
    expect(
      db.select().from(teams).where(eq(teams.tournamentId, source.id)).all(),
    ).toEqual(sourceTeamRowsBefore)
    expect(
      db
        .select()
        .from(players)
        .where(inArray(players.teamId, [teamA, teamB]))
        .all(),
    ).toEqual(sourcePlayerRowsBefore)
    expect(
      db.select().from(matches).where(eq(matches.tournamentId, source.id)).all(),
    ).toEqual(sourceMatchRowsBefore)
  })

  it('copies group names and sort orders including gaps, with new ids and no assignments', () => {
    const source = createSource()
    insertGroup(source.id, 'Grupo C', 7)
    const sourceGroupA = insertGroup(source.id, 'Grupo A', 1)
    insertGroup(source.id, 'Grupo B', 4)
    const sourceTeam = insertTeam(source.id, 'Equipo A', sourceGroupA)

    const sourceGroupRows = db
      .select()
      .from(groups)
      .where(eq(groups.tournamentId, source.id))
      .orderBy(asc(groups.sortOrder), asc(groups.id))
      .all()

    const copy = duplicateSuccessfully(source.id)

    const copyGroups = db
      .select()
      .from(groups)
      .where(eq(groups.tournamentId, copy.id))
      .orderBy(asc(groups.sortOrder), asc(groups.id))
      .all()

    expect(copyGroups.map(({ name, sortOrder }) => ({ name, sortOrder }))).toEqual([
      { name: 'Grupo A', sortOrder: 1 },
      { name: 'Grupo B', sortOrder: 4 },
      { name: 'Grupo C', sortOrder: 7 },
    ])
    const sourceIds = new Set(sourceGroupRows.map(({ id }) => id))
    expect(copyGroups.every(({ id }) => !sourceIds.has(id))).toBe(true)
    expect(listGroups(db, copy.id)).toEqual({
      groups: copyGroups.map((group) => ({ ...group, teams: [] })),
      unassignedTeams: [],
    })

    const sourceTeamRow = db
      .select()
      .from(teams)
      .where(eq(teams.id, sourceTeam))
      .get()
    expect(sourceTeamRow?.groupId).toBe(sourceGroupA)
  })

  it('works when the source has no groups', () => {
    const source = createSource()

    const copy = duplicateSuccessfully(source.id)

    expect(countChildren(copy.id)).toEqual({
      groups: 0,
      teams: 0,
      players: 0,
      matches: 0,
    })
  })

  it.each(['draft', 'in_progress', 'finished'] as const)(
    'duplicates a %s source into a draft',
    (status) => {
      const source = createSource({ status })

      const copy = duplicateSuccessfully(source.id)

      expect(copy.status).toBe('draft')
      expect(copy.id).not.toBe(source.id)
    },
  )

  it('returns not_found for a missing source without creating anything', () => {
    const source = createSource()

    expect(duplicate(9999)).toEqual({ status: 'not_found' })
    expect(db.select().from(tournaments).all().map(({ id }) => id)).toEqual([
      source.id,
    ])
  })

  it('rolls back the tournament insert when a copied group insert fails', () => {
    const source = createSource()
    insertGroup(source.id, 'Grupo A', 1)
    insertGroup(source.id, 'Grupo B', 2)

    db.$client.exec(`
      CREATE TRIGGER tournament_duplicate_group_failure
      BEFORE INSERT ON groups
      WHEN NEW.name = 'Grupo B'
      BEGIN
        SELECT RAISE(ABORT, 'duplicate group failure');
      END;
    `)

    const tournamentsBefore = db.select().from(tournaments).all()
    const groupsBefore = db.select().from(groups).all()

    expect(() => duplicate(source.id, { name: 'Copia fallida' })).toThrow(
      /duplicate group failure/,
    )

    expect(db.select().from(tournaments).all()).toEqual(tournamentsBefore)
    expect(db.select().from(groups).all()).toEqual(groupsBefore)
    expect(
      db
        .select()
        .from(tournaments)
        .all()
        .some(({ name }) => name === 'Copia fallida'),
    ).toBe(false)
  })

  it('keeps an explicit active selection and the public list unchanged', () => {
    const active = createSource({
      name: 'Edición activa',
      status: 'finished',
      date: '2025-12-19',
    })
    const source = createSource({
      name: 'Edición en curso',
      status: 'in_progress',
      date: '2026-12-18',
    })
    expect(setActiveTournament(db, active.id)).toBe(true)

    const settingsBefore = db.select().from(tournamentSettings).all()
    expect(settingsBefore).toEqual([{ id: 1, activeTournamentId: active.id }])
    const publicListBefore = getPublicTournamentList(db)
    expect(publicListBefore.current).toBe(active.id)

    const copy = duplicateSuccessfully(source.id, {
      name: 'Copia borrador',
      date: '2027-12-17',
    })

    expect(copy.status).toBe('draft')
    expect(db.select().from(tournamentSettings).all()).toEqual(settingsBefore)
    expect(getPublicTournamentList(db)).toEqual(publicListBefore)
    expect(getPublicTournamentList(db).current).toBe(active.id)

    const adminList = getAdminTournamentList(db)
    expect(adminList.defaultTournamentId).toBe(active.id)
    expect(adminList.publicCurrentId).toBe(active.id)
    expect(adminList.tournaments.find(({ id }) => id === copy.id)).toMatchObject({
      isActive: false,
      status: 'draft',
      teamCount: 0,
      groupCount: 0,
    })
  })

  it('does not create a tournament_settings row and keeps the public list and current unchanged', () => {
    const source = createSource({
      name: 'Edición publicada',
      status: 'finished',
      date: '2026-12-18',
    })
    expect(db.select().from(tournamentSettings).all()).toEqual([])
    const publicListBefore = getPublicTournamentList(db)
    expect(publicListBefore.current).toBe(source.id)

    const copy = duplicateSuccessfully(source.id, {
      name: 'Copia borrador',
      date: '2027-12-17',
    })

    expect(db.select().from(tournamentSettings).all()).toEqual([])
    expect(getPublicTournamentList(db)).toEqual(publicListBefore)
    expect(getPublicTournamentList(db).current).toBe(source.id)

    const adminList = getAdminTournamentList(db)
    expect(adminList.publicCurrentId).toBe(source.id)
    expect(adminList.tournaments.map(({ id }) => id)).toContain(copy.id)
    expect(adminList.tournaments.find(({ id }) => id === copy.id)).toMatchObject({
      isActive: false,
      status: 'draft',
    })
  })
})
