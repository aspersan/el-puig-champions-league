import { and, asc, count, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  groups,
  matches,
  teams,
  tournaments,
  type NewTeam,
  type NewTournament,
} from '../server/database/schema'
import {
  deleteGroupCalendar,
  generateGroupCalendar,
  getMatch,
  listMatches,
  type DeleteGroupCalendarResult,
  type GenerateGroupCalendarResult,
} from '../server/services/calendar'
import {
  createTestDatabase,
  destroyTestDatabase,
  type TestDatabase,
} from './helpers/database'

let testDatabase: TestDatabase
let db: TestDatabase['db']
let previousTimezone: string | undefined

beforeEach(() => {
  previousTimezone = process.env.TOURNAMENT_TIMEZONE
  delete process.env.TOURNAMENT_TIMEZONE
  testDatabase = createTestDatabase()
  db = testDatabase.db
})

afterEach(() => {
  destroyTestDatabase(testDatabase)

  if (previousTimezone === undefined) {
    delete process.env.TOURNAMENT_TIMEZONE
  } else {
    process.env.TOURNAMENT_TIMEZONE = previousTimezone
  }
})

interface TournamentFixture {
  tournamentId: number
  groupIds: number[]
  teamsByGroup: number[][]
}

function insertTournament(
  overrides: Partial<NewTournament> = {},
): number {
  const row = db
    .insert(tournaments)
    .values({ name: 'Torneo', ...overrides })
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
    stage?: 'group' | 'quarterfinal' | 'semifinal' | 'third_place' | 'final'
    groupId?: number | null
    roundNumber?: number | null
    matchOrder?: number
    homeTeamId?: number | null
    awayTeamId?: number | null
    homeLabel?: string | null
    awayLabel?: string | null
    scheduledAt?: string | null
    status?: 'scheduled' | 'live' | 'finished'
  } = {},
): number {
  const row = db
    .insert(matches)
    .values({
      tournamentId,
      stage: options.stage ?? 'group',
      groupId: options.groupId ?? null,
      roundNumber: options.roundNumber ?? null,
      matchOrder: options.matchOrder ?? 1,
      homeTeamId: options.homeTeamId ?? null,
      awayTeamId: options.awayTeamId ?? null,
      homeLabel: options.homeLabel ?? null,
      awayLabel: options.awayLabel ?? null,
      scheduledAt: options.scheduledAt ?? null,
      status: options.status ?? 'scheduled',
    })
    .returning({ id: matches.id })
    .get()

  if (row === undefined) {
    throw new Error('Expected the match to be inserted')
  }

  return row.id
}

function createTournamentFixture(
  groupSizes: readonly number[],
  tournamentOverrides: Partial<NewTournament> = {},
  teamOverrides: Partial<NewTeam> = {},
): TournamentFixture {
  const tournamentId = insertTournament(tournamentOverrides)
  const groupIds: number[] = []
  const teamsByGroup: number[][] = []

  groupSizes.forEach((groupSize, groupIndex) => {
    const groupId = insertGroupRow(
      tournamentId,
      `Grupo ${String.fromCharCode(65 + groupIndex)}`,
      groupIndex + 1,
    )
    const groupTeamIds: number[] = []

    for (let teamIndex = 0; teamIndex < groupSize; teamIndex += 1) {
      groupTeamIds.push(
        insertTeamRow(tournamentId, `Equipo ${groupIndex + 1}-${teamIndex + 1}`, {
          groupId,
          ...teamOverrides,
        }),
      )
    }

    groupIds.push(groupId)
    teamsByGroup.push(groupTeamIds)
  })

  return { tournamentId, groupIds, teamsByGroup }
}

function getMatchRows(tournamentId: number) {
  return db
    .select()
    .from(matches)
    .where(eq(matches.tournamentId, tournamentId))
    .orderBy(asc(matches.matchOrder), asc(matches.id))
    .all()
}

function countGroupMatchRows(tournamentId: number): number {
  return (
    db
      .select({ value: count() })
      .from(matches)
      .where(
        and(
          eq(matches.tournamentId, tournamentId),
          eq(matches.stage, 'group'),
        ),
      )
      .get()?.value ?? 0
  )
}

function getTournamentRow(
  tournamentId: number,
): { revision: number; updatedAt: string } | undefined {
  return db
    .select({
      revision: tournaments.revision,
      updatedAt: tournaments.updatedAt,
    })
    .from(tournaments)
    .where(eq(tournaments.id, tournamentId))
    .get()
}

function expectGenerated(
  result: GenerateGroupCalendarResult,
  matchCount: number,
): void {
  expect(result).toEqual({ status: 'generated', matchCount })
}

function expectDeleted(
  result: DeleteGroupCalendarResult,
  deletedCount: number,
): void {
  expect(result).toEqual({ status: 'deleted', count: deletedCount })
}

describe('generateGroupCalendar', () => {
  it('generates the full interleaved calendar for four groups of four teams', () => {
    const fixture = createTournamentFixture([4, 4, 4, 4], {
      date: '2026-12-18',
      startTime: '09:00',
      durationGroupMin: 20,
      breakBetweenMin: 5,
      updatedAt: '2026-01-01T00:00:00.000Z',
    })

    expectGenerated(generateGroupCalendar(db, fixture.tournamentId), 24)

    const rows = getMatchRows(fixture.tournamentId)
    const teamGroupRows = db
      .select({ id: teams.id, groupId: teams.groupId })
      .from(teams)
      .where(eq(teams.tournamentId, fixture.tournamentId))
      .all()
    const groupByTeamId = new Map(
      teamGroupRows.map((team) => [team.id, team.groupId]),
    )

    expect(rows).toHaveLength(24)
    expect(rows.map((match) => match.matchOrder)).toEqual(
      Array.from({ length: 24 }, (_, index) => index + 1),
    )
    expect(rows.every((match) => match.stage === 'group')).toBe(true)
    expect(rows.every((match) => match.status === 'scheduled')).toBe(true)
    expect(rows.every((match) => match.groupId !== null)).toBe(true)
    expect(rows.every((match) => match.roundNumber !== null)).toBe(true)
    expect(rows.every((match) => match.homeLabel === null)).toBe(true)
    expect(rows.every((match) => match.awayLabel === null)).toBe(true)

    for (const groupId of fixture.groupIds) {
      const groupMatches = rows.filter((match) => match.groupId === groupId)
      const roundCounts = new Map<number, number>()

      expect(groupMatches).toHaveLength(6)

      for (const match of groupMatches) {
        const roundNumber = match.roundNumber

        if (roundNumber === null) {
          throw new Error('Expected a group match round')
        }

        roundCounts.set(roundNumber, (roundCounts.get(roundNumber) ?? 0) + 1)
        expect(groupByTeamId.get(match.homeTeamId ?? -1)).toBe(groupId)
        expect(groupByTeamId.get(match.awayTeamId ?? -1)).toBe(groupId)
      }

      expect([...roundCounts.keys()].sort()).toEqual([1, 2, 3])
      expect([...roundCounts.values()]).toEqual([2, 2, 2])
      expect(groupMatches.map((match) => match.roundNumber)).toEqual([
        1, 1, 2, 2, 3, 3,
      ])
    }

    const expectedGroupOrder = [...fixture.groupIds, ...fixture.groupIds]

    for (let roundIndex = 0; roundIndex < 3; roundIndex += 1) {
      expect(
        rows
          .slice(roundIndex * 8, (roundIndex + 1) * 8)
          .map((match) => match.groupId),
      ).toEqual(expectedGroupOrder)
    }

    expect(getTournamentRow(fixture.tournamentId)).toEqual({
      revision: 1,
      updatedAt: expect.any(String),
    })
    expect(getTournamentRow(fixture.tournamentId)?.updatedAt).not.toBe(
      '2026-01-01T00:00:00.000Z',
    )
    expect(rows[0]?.scheduledAt).toBe('2026-12-18T08:00:00.000Z')
    expect(rows[1]?.scheduledAt).toBe('2026-12-18T08:25:00.000Z')
    expect(rows[23]?.scheduledAt).toBe('2026-12-18T17:35:00.000Z')
  })

  it('generates 3 and 10 matches for groups of three and five teams', () => {
    const fixture = createTournamentFixture([3, 5])

    expectGenerated(generateGroupCalendar(db, fixture.tournamentId), 13)

    const rows = getMatchRows(fixture.tournamentId)

    expect(
      rows.filter((match) => match.groupId === fixture.groupIds[0]),
    ).toHaveLength(3)
    expect(
      rows.filter((match) => match.groupId === fixture.groupIds[1]),
    ).toHaveLength(10)
    expect(getTournamentRow(fixture.tournamentId)?.revision).toBe(1)
  })

  it('returns tournament_not_found and changes nothing', () => {
    expect(generateGroupCalendar(db, 9999)).toEqual({
      status: 'tournament_not_found',
    })
    expect(
      db.select({ value: count() }).from(matches).get()?.value,
    ).toBe(0)
  })

  it('returns no_groups before checking teams or matches', () => {
    const tournamentId = insertTournament()
    insertTeamRow(tournamentId, 'Sin grupo')
    insertMatchRow(tournamentId, {
      stage: 'semifinal',
      matchOrder: 1,
      homeLabel: '1.º Grupo A',
      awayLabel: '2.º Grupo B',
    })

    expect(generateGroupCalendar(db, tournamentId)).toEqual({
      status: 'no_groups',
    })
    expect(countGroupMatchRows(tournamentId)).toBe(0)
    expect(getTournamentRow(tournamentId)?.revision).toBe(0)
  })

  it('returns unassigned_teams and changes nothing', () => {
    const fixture = createTournamentFixture([2, 2])
    insertTeamRow(fixture.tournamentId, 'Sin grupo')

    expect(generateGroupCalendar(db, fixture.tournamentId)).toEqual({
      status: 'unassigned_teams',
    })
    expect(countGroupMatchRows(fixture.tournamentId)).toBe(0)
    expect(getTournamentRow(fixture.tournamentId)?.revision).toBe(0)
  })

  it('returns group_too_small for a group with one team and changes nothing', () => {
    const fixture = createTournamentFixture([1, 2])

    expect(generateGroupCalendar(db, fixture.tournamentId)).toEqual({
      status: 'group_too_small',
    })
    expect(countGroupMatchRows(fixture.tournamentId)).toBe(0)
    expect(getTournamentRow(fixture.tournamentId)?.revision).toBe(0)
  })

  it('returns group_too_small for an empty group and changes nothing', () => {
    const fixture = createTournamentFixture([0, 2])

    expect(generateGroupCalendar(db, fixture.tournamentId)).toEqual({
      status: 'group_too_small',
    })
    expect(countGroupMatchRows(fixture.tournamentId)).toBe(0)
    expect(getTournamentRow(fixture.tournamentId)?.revision).toBe(0)
  })

  it('checks preconditions in the documented order', () => {
    const tournamentId = insertTournament()
    const groupA = insertGroupRow(tournamentId, 'Grupo A', 1)
    const groupB = insertGroupRow(tournamentId, 'Grupo B', 2)
    insertTeamRow(tournamentId, 'Equipo A', { groupId: groupA })
    const teamB1 = insertTeamRow(tournamentId, 'Equipo B1', { groupId: groupB })
    const teamB2 = insertTeamRow(tournamentId, 'Equipo B2', { groupId: groupB })
    const unassignedTeamId = insertTeamRow(tournamentId, 'Sin grupo')
    insertMatchRow(tournamentId, {
      groupId: groupB,
      roundNumber: 1,
      matchOrder: 1,
      homeTeamId: teamB1,
      awayTeamId: teamB2,
      status: 'live',
    })
    insertMatchRow(tournamentId, {
      stage: 'semifinal',
      matchOrder: 2,
      homeLabel: '1.º Grupo A',
      awayLabel: '2.º Grupo B',
    })

    expect(generateGroupCalendar(db, tournamentId)).toEqual({
      status: 'unassigned_teams',
    })

    db.update(teams)
      .set({ groupId: groupA })
      .where(eq(teams.id, unassignedTeamId))
      .run()
    const emptyGroupId = insertGroupRow(tournamentId, 'Grupo C', 3)

    expect(generateGroupCalendar(db, tournamentId)).toEqual({
      status: 'group_too_small',
    })

    db.delete(groups).where(eq(groups.id, emptyGroupId)).run()

    expect(generateGroupCalendar(db, tournamentId)).toEqual({
      status: 'matches_started',
    })

    db.update(matches)
      .set({ status: 'scheduled' })
      .where(eq(matches.status, 'live'))
      .run()

    expect(generateGroupCalendar(db, tournamentId)).toEqual({
      status: 'knockout_matches_exist',
    })
    expect(countGroupMatchRows(tournamentId)).toBe(1)
    expect(getTournamentRow(tournamentId)?.revision).toBe(0)
  })

  it.each(['live', 'finished'] as const)(
    'blocks generate and delete when a group match is %s',
    (status) => {
      const fixture = createTournamentFixture([2, 2])

      expectGenerated(generateGroupCalendar(db, fixture.tournamentId), 2)
      const target = getMatchRows(fixture.tournamentId)[0]

      if (target === undefined) {
        throw new Error('Expected a generated match')
      }

      db.update(matches)
        .set({ status })
        .where(eq(matches.id, target.id))
        .run()

      expect(generateGroupCalendar(db, fixture.tournamentId)).toEqual({
        status: 'matches_started',
      })
      expect(deleteGroupCalendar(db, fixture.tournamentId)).toEqual({
        status: 'matches_started',
      })
      expect(getMatchRows(fixture.tournamentId)).toHaveLength(2)
      expect(getTournamentRow(fixture.tournamentId)?.revision).toBe(1)
    },
  )

  it('regenerates scheduled group matches without duplicates and bumps the revision', () => {
    const fixture = createTournamentFixture([4, 4, 4, 4])

    expectGenerated(generateGroupCalendar(db, fixture.tournamentId), 24)
    expectGenerated(generateGroupCalendar(db, fixture.tournamentId), 24)

    const rows = getMatchRows(fixture.tournamentId)

    expect(rows).toHaveLength(24)
    expect(new Set(rows.map((match) => match.matchOrder)).size).toBe(24)
    expect(rows.map((match) => match.matchOrder)).toEqual(
      Array.from({ length: 24 }, (_, index) => index + 1),
    )

    for (const groupId of fixture.groupIds) {
      expect(rows.filter((match) => match.groupId === groupId)).toHaveLength(6)
    }

    expect(getTournamentRow(fixture.tournamentId)?.revision).toBe(2)
  })

  it('rejects generation when a knockout match exists', () => {
    const fixture = createTournamentFixture([2, 2])
    const knockoutId = insertMatchRow(fixture.tournamentId, {
      stage: 'semifinal',
      matchOrder: 1,
      homeLabel: '1.º Grupo A',
      awayLabel: '2.º Grupo B',
    })

    expect(generateGroupCalendar(db, fixture.tournamentId)).toEqual({
      status: 'knockout_matches_exist',
    })
    expect(getMatchRows(fixture.tournamentId)).toEqual([
      expect.objectContaining({
        id: knockoutId,
        stage: 'semifinal',
        matchOrder: 1,
      }),
    ])
    expect(getTournamentRow(fixture.tournamentId)?.revision).toBe(0)
  })

  it('leaves other tournaments untouched when generating', () => {
    const fixtureA = createTournamentFixture([2, 2])
    const fixtureB = createTournamentFixture([2, 2], { revision: 7 })

    expectGenerated(generateGroupCalendar(db, fixtureA.tournamentId), 2)

    expect(getTournamentRow(fixtureA.tournamentId)?.revision).toBe(1)
    expect(getTournamentRow(fixtureB.tournamentId)?.revision).toBe(7)
    expect(getMatchRows(fixtureB.tournamentId)).toEqual([])

    expectGenerated(generateGroupCalendar(db, fixtureB.tournamentId), 2)
    expect(getTournamentRow(fixtureB.tournamentId)?.revision).toBe(8)
  })

  it('keeps scheduledAt null when the tournament timing is incomplete', () => {
    const cases: {
      label: string
      overrides: Partial<NewTournament>
    }[] = [
      { label: 'date', overrides: { date: null } },
      { label: 'start time', overrides: { startTime: null } },
      { label: 'group duration', overrides: { durationGroupMin: null } },
      {
        label: 'all three values',
        overrides: {
          date: null,
          startTime: null,
          durationGroupMin: null,
        },
      },
    ]

    for (const testCase of cases) {
      const fixture = createTournamentFixture([2, 2], {
        date: '2026-12-18',
        startTime: '09:00',
        durationGroupMin: 20,
        breakBetweenMin: 5,
        ...testCase.overrides,
      })

      expectGenerated(generateGroupCalendar(db, fixture.tournamentId), 2)
      expect(
        getMatchRows(fixture.tournamentId).every(
          (match) => match.scheduledAt === null,
        ),
        testCase.label,
      ).toBe(true)
    }
  })

  it('reads the TOURNAMENT_TIMEZONE override at generation time', () => {
    const previous = process.env.TOURNAMENT_TIMEZONE
    process.env.TOURNAMENT_TIMEZONE = 'UTC'

    try {
      const fixture = createTournamentFixture([2, 2], {
        date: '2026-12-18',
        startTime: '09:00',
        durationGroupMin: 20,
        breakBetweenMin: 0,
      })

      expectGenerated(generateGroupCalendar(db, fixture.tournamentId), 2)
      expect(getMatchRows(fixture.tournamentId)[0]?.scheduledAt).toBe(
        '2026-12-18T09:00:00.000Z',
      )
    } finally {
      if (previous === undefined) {
        delete process.env.TOURNAMENT_TIMEZONE
      } else {
        process.env.TOURNAMENT_TIMEZONE = previous
      }
    }
  })

  it('rolls back the first generation when an insert fails', () => {
    const fixture = createTournamentFixture([2, 2])

    db.$client.exec(`
      CREATE TRIGGER matches_calendar_insert_failure
      BEFORE INSERT ON matches
      WHEN NEW.stage = 'group' AND NEW.match_order = 2
      BEGIN
        SELECT RAISE(ABORT, 'calendar insert failure');
      END;
    `)

    expect(() => generateGroupCalendar(db, fixture.tournamentId)).toThrow(
      /calendar insert failure/,
    )
    expect(countGroupMatchRows(fixture.tournamentId)).toBe(0)
    expect(getTournamentRow(fixture.tournamentId)?.revision).toBe(0)
  })

  it('rolls back a regeneration and keeps the previous calendar and revision', () => {
    const fixture = createTournamentFixture([4, 4, 4, 4])

    expectGenerated(generateGroupCalendar(db, fixture.tournamentId), 24)
    const previousRows = getMatchRows(fixture.tournamentId)

    db.$client.exec(`
      CREATE TRIGGER matches_calendar_regeneration_failure
      BEFORE INSERT ON matches
      WHEN NEW.stage = 'group' AND NEW.match_order = 2
      BEGIN
        SELECT RAISE(ABORT, 'calendar regeneration failure');
      END;
    `)

    expect(() => generateGroupCalendar(db, fixture.tournamentId)).toThrow(
      /calendar regeneration failure/,
    )
    expect(getMatchRows(fixture.tournamentId)).toEqual(previousRows)
    expect(getTournamentRow(fixture.tournamentId)?.revision).toBe(1)
  })
})

describe('deleteGroupCalendar', () => {
  it('deletes all scheduled group matches and bumps the revision once', () => {
    const fixture = createTournamentFixture([4, 4, 4, 4])

    expectGenerated(generateGroupCalendar(db, fixture.tournamentId), 24)

    expectDeleted(deleteGroupCalendar(db, fixture.tournamentId), 24)
    expect(countGroupMatchRows(fixture.tournamentId)).toBe(0)
    expect(getMatchRows(fixture.tournamentId)).toEqual([])
    expect(getTournamentRow(fixture.tournamentId)?.revision).toBe(2)
    expect(listMatches(db, fixture.tournamentId)).toEqual([])
  })

  it('returns count zero and does not bump the revision when there is no calendar', () => {
    const tournamentId = insertTournament()

    expectDeleted(deleteGroupCalendar(db, tournamentId), 0)
    expect(getTournamentRow(tournamentId)?.revision).toBe(0)
  })

  it('returns tournament_not_found and changes nothing', () => {
    expect(deleteGroupCalendar(db, 9999)).toEqual({
      status: 'tournament_not_found',
    })
  })

  it('leaves knockout matches untouched', () => {
    const fixture = createTournamentFixture([2, 2])
    const knockoutId = insertMatchRow(fixture.tournamentId, {
      stage: 'semifinal',
      matchOrder: 1,
      homeLabel: '1.º Grupo A',
      awayLabel: '2.º Grupo B',
      scheduledAt: '2026-12-18T10:00:00.000Z',
    })

    expect(generateGroupCalendar(db, fixture.tournamentId)).toEqual({
      status: 'knockout_matches_exist',
    })
    expect(countGroupMatchRows(fixture.tournamentId)).toBe(0)
    expect(getTournamentRow(fixture.tournamentId)?.revision).toBe(0)

    db.delete(matches).where(eq(matches.id, knockoutId)).run()
    expectGenerated(generateGroupCalendar(db, fixture.tournamentId), 2)

    const secondKnockoutId = insertMatchRow(fixture.tournamentId, {
      stage: 'final',
      matchOrder: 100,
      homeLabel: 'Ganador semifinal 1',
      awayLabel: 'Ganador semifinal 2',
      scheduledAt: '2026-12-18T18:00:00.000Z',
    })
    const knockoutBefore = getMatchRows(fixture.tournamentId).find(
      (match) => match.id === secondKnockoutId,
    )

    expectDeleted(deleteGroupCalendar(db, fixture.tournamentId), 2)
    expect(countGroupMatchRows(fixture.tournamentId)).toBe(0)
    expect(
      getMatchRows(fixture.tournamentId).find(
        (match) => match.id === secondKnockoutId,
      ),
    ).toEqual(knockoutBefore)
    expect(getTournamentRow(fixture.tournamentId)?.revision).toBe(2)
  })

  it('leaves other tournaments untouched when deleting', () => {
    const fixtureA = createTournamentFixture([2, 2])
    const fixtureB = createTournamentFixture([2, 2])

    expectGenerated(generateGroupCalendar(db, fixtureA.tournamentId), 2)
    expectGenerated(generateGroupCalendar(db, fixtureB.tournamentId), 2)

    expectDeleted(deleteGroupCalendar(db, fixtureA.tournamentId), 2)
    expect(getMatchRows(fixtureA.tournamentId)).toEqual([])
    expect(getMatchRows(fixtureB.tournamentId)).toHaveLength(2)
    expect(getTournamentRow(fixtureB.tournamentId)?.revision).toBe(1)
  })

  it('follows the expected revision sequence', () => {
    const fixture = createTournamentFixture([2, 2])

    expectGenerated(generateGroupCalendar(db, fixture.tournamentId), 2)
    expect(getTournamentRow(fixture.tournamentId)?.revision).toBe(1)
    expectGenerated(generateGroupCalendar(db, fixture.tournamentId), 2)
    expect(getTournamentRow(fixture.tournamentId)?.revision).toBe(2)
    expectDeleted(deleteGroupCalendar(db, fixture.tournamentId), 2)
    expect(getTournamentRow(fixture.tournamentId)?.revision).toBe(3)
    expectDeleted(deleteGroupCalendar(db, fixture.tournamentId), 0)
    expect(getTournamentRow(fixture.tournamentId)?.revision).toBe(3)
    expectGenerated(generateGroupCalendar(db, fixture.tournamentId), 2)
    expect(getTournamentRow(fixture.tournamentId)?.revision).toBe(4)
  })
})

describe('listMatches', () => {
  it('orders matches and exposes only the public DTO fields', () => {
    const tournamentId = insertTournament({
      date: '2026-12-18',
      startTime: '09:00',
      durationGroupMin: 20,
      breakBetweenMin: 0,
    })
    const groupA = insertGroupRow(tournamentId, 'Grupo A', 1)
    const groupB = insertGroupRow(tournamentId, 'Grupo B', 2)
    const teamA1 = insertTeamRow(tournamentId, 'Alfa', {
      groupId: groupA,
      shirtColor: '#DC2626',
      badgePath: 'badges/alfa.png',
      cycle: 'Ciclo A',
      captainEmail: 'alfa@example.com',
      tiebreakOverride: 3,
    })
    const teamA2 = insertTeamRow(tournamentId, 'Beta', {
      groupId: groupA,
      shirtColor: '#2563EB',
      badgePath: null,
      cycle: 'Ciclo B',
      captainEmail: 'beta@example.com',
      tiebreakOverride: 1,
    })
    const teamB1 = insertTeamRow(tournamentId, 'Gamma', {
      groupId: groupB,
      shirtColor: '#16A34A',
      badgePath: 'badges/gamma.png',
    })
    const teamB2 = insertTeamRow(tournamentId, 'Delta', {
      groupId: groupB,
      shirtColor: '#FACC15',
      badgePath: null,
    })

    expectGenerated(generateGroupCalendar(db, tournamentId), 2)
    const knockoutId = insertMatchRow(tournamentId, {
      stage: 'semifinal',
      matchOrder: 3,
      homeLabel: '1.º Grupo A',
      awayLabel: '2.º Grupo B',
      scheduledAt: '2026-12-18T10:00:00.000Z',
    })

    const rows = listMatches(db, tournamentId)

    expect(rows.map((match) => match.matchOrder)).toEqual([1, 2, 3])
    expect(rows.map((match) => match.stage)).toEqual([
      'group',
      'group',
      'semifinal',
    ])

    const [first, second, knockout] = rows

    if (first === undefined || second === undefined || knockout === undefined) {
      throw new Error('Expected three matches')
    }

    expect(Object.keys(first).sort()).toEqual([
      'awayFouls',
      'awayGoals',
      'awayLabel',
      'awayTeam',
      'groupId',
      'homeFouls',
      'homeGoals',
      'homeLabel',
      'homeTeam',
      'id',
      'matchOrder',
      'roundNumber',
      'scheduledAt',
      'stage',
      'status',
      'tournamentId',
    ])
    expect(first).toMatchObject({
      tournamentId,
      stage: 'group',
      groupId: groupA,
      roundNumber: 1,
      matchOrder: 1,
      homeLabel: null,
      awayLabel: null,
      status: 'scheduled',
      homeGoals: 0,
      awayGoals: 0,
      homeFouls: 0,
      awayFouls: 0,
    })
    expect(first.homeTeam).toEqual({
      id: teamA1,
      name: 'Alfa',
      shirtColor: '#DC2626',
      badgePath: 'badges/alfa.png',
    })
    expect(first.awayTeam).toEqual({
      id: teamA2,
      name: 'Beta',
      shirtColor: '#2563EB',
      badgePath: null,
    })
    expect(Object.keys(first.homeTeam ?? {}).sort()).toEqual([
      'badgePath',
      'id',
      'name',
      'shirtColor',
    ])
    expect(second.groupId).toBe(groupB)
    expect(second.homeTeam?.id).toBe(teamB1)
    expect(second.awayTeam?.id).toBe(teamB2)
    expect(knockout).toMatchObject({
      id: knockoutId,
      stage: 'semifinal',
      groupId: null,
      roundNumber: null,
      matchOrder: 3,
      homeTeam: null,
      awayTeam: null,
      homeLabel: '1.º Grupo A',
      awayLabel: '2.º Grupo B',
      scheduledAt: '2026-12-18T10:00:00.000Z',
    })
    expect(Object.keys(knockout).sort()).not.toContain('startedAt')
    expect(Object.keys(knockout).sort()).not.toContain('finishedAt')
    expect(Object.keys(first.homeTeam ?? {}).sort()).not.toContain(
      'captainEmail',
    )
    expect(Object.keys(first.homeTeam ?? {}).sort()).not.toContain(
      'tiebreakOverride',
    )
    expect(Object.keys(first.homeTeam ?? {}).sort()).not.toContain('cycle')
    expect(Object.keys(first.homeTeam ?? {}).sort()).not.toContain('groupId')
  })

  it('returns an empty list for a nonexistent tournament', () => {
    expect(listMatches(db, 9999)).toEqual([])
  })
})

describe('getMatch', () => {
  it('returns the same DTO as the matching listMatches entry', () => {
    const fixture = createTournamentFixture([2, 2], {
      date: '2026-12-18',
      startTime: '09:00',
      durationGroupMin: 20,
      breakBetweenMin: 0,
    })

    expectGenerated(generateGroupCalendar(db, fixture.tournamentId), 2)

    const knockoutId = insertMatchRow(fixture.tournamentId, {
      stage: 'semifinal',
      matchOrder: 3,
      homeLabel: '1.º Grupo A',
      awayLabel: '2.º Grupo B',
      scheduledAt: '2026-12-18T10:00:00.000Z',
    })
    const rows = listMatches(db, fixture.tournamentId)

    expect(rows).toHaveLength(3)

    for (const row of rows) {
      expect(getMatch(db, fixture.tournamentId, row.id)).toEqual(row)
    }

    expect(getMatch(db, fixture.tournamentId, knockoutId)).toMatchObject({
      id: knockoutId,
      stage: 'semifinal',
      homeTeam: null,
      awayTeam: null,
      homeLabel: '1.º Grupo A',
      awayLabel: '2.º Grupo B',
    })
  })

  it('returns null for missing and foreign matches and nonexistent tournaments', () => {
    const fixture = createTournamentFixture([2, 2])
    const otherFixture = createTournamentFixture([2, 2])

    expectGenerated(generateGroupCalendar(db, fixture.tournamentId), 2)
    expectGenerated(generateGroupCalendar(db, otherFixture.tournamentId), 2)

    const matchId = getMatchRows(fixture.tournamentId)[0]?.id
    const otherMatchId = getMatchRows(otherFixture.tournamentId)[0]?.id

    if (matchId === undefined || otherMatchId === undefined) {
      throw new Error('Expected generated matches')
    }

    expect(getMatch(db, fixture.tournamentId, 9999)).toBeNull()
    expect(getMatch(db, fixture.tournamentId, otherMatchId)).toBeNull()
    expect(getMatch(db, 9999, matchId)).toBeNull()
    expect(getMatch(db, 9999, otherMatchId)).toBeNull()
  })

  it('returns the public MatchDto and team keys only', () => {
    const fixture = createTournamentFixture(
      [2, 2],
      {},
      {
        shirtColor: '#DC2626',
        badgePath: 'badges/alfa.png',
        cycle: 'Ciclo A',
        captainEmail: 'alfa@example.com',
        tiebreakOverride: 1,
      },
    )

    expectGenerated(generateGroupCalendar(db, fixture.tournamentId), 2)

    const matchId = getMatchRows(fixture.tournamentId)[0]?.id

    if (matchId === undefined) {
      throw new Error('Expected a generated match')
    }

    const match = getMatch(db, fixture.tournamentId, matchId)

    if (match === null) {
      throw new Error('Expected the match to exist')
    }

    expect(Object.keys(match).sort()).toEqual([
      'awayFouls',
      'awayGoals',
      'awayLabel',
      'awayTeam',
      'groupId',
      'homeFouls',
      'homeGoals',
      'homeLabel',
      'homeTeam',
      'id',
      'matchOrder',
      'roundNumber',
      'scheduledAt',
      'stage',
      'status',
      'tournamentId',
    ])
    expect(Object.keys(match).sort()).not.toContain('startedAt')
    expect(Object.keys(match).sort()).not.toContain('finishedAt')
    expect(Object.keys(match.homeTeam ?? {}).sort()).toEqual([
      'badgePath',
      'id',
      'name',
      'shirtColor',
    ])
    expect(Object.keys(match.homeTeam ?? {}).sort()).not.toContain(
      'captainEmail',
    )
    expect(Object.keys(match.homeTeam ?? {}).sort()).not.toContain(
      'tiebreakOverride',
    )
    expect(Object.keys(match.homeTeam ?? {}).sort()).not.toContain('cycle')
    expect(Object.keys(match.homeTeam ?? {}).sort()).not.toContain('groupId')
  })
})
