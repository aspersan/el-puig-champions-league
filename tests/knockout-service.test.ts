import { and, asc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  groups,
  matches,
  teams,
  tournaments,
  type NewMatch,
  type NewTeam,
  type NewTournament,
} from '../server/database/schema'
import { generateGroupCalendar } from '../server/services/calendar'
import {
  deleteKnockoutBracket,
  generateKnockoutBracket,
  type DeleteKnockoutResult,
  type GenerateKnockoutResult,
} from '../server/services/knockout'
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
  groupId: number | null,
  overrides: Partial<NewTeam> = {},
): number {
  const row = db
    .insert(teams)
    .values({ tournamentId, name, groupId, ...overrides })
    .returning({ id: teams.id })
    .get()

  if (row === undefined) {
    throw new Error('Expected the team to be inserted')
  }

  return row.id
}

interface InsertMatchOptions {
  stage?: NewMatch['stage']
  groupId?: number | null
  roundNumber?: number | null
  matchOrder?: number
  homeTeamId?: number | null
  awayTeamId?: number | null
  homeLabel?: string | null
  awayLabel?: string | null
  scheduledAt?: string | null
  status?: NewMatch['status']
  homeGoals?: number
  awayGoals?: number
}

function nextMatchOrder(tournamentId: number): number {
  const rows = db
    .select({ matchOrder: matches.matchOrder })
    .from(matches)
    .where(eq(matches.tournamentId, tournamentId))
    .all()

  return (
    rows.reduce((maximum, row) => Math.max(maximum, row.matchOrder), 0) + 1
  )
}

function insertMatchRow(
  tournamentId: number,
  options: InsertMatchOptions = {},
): number {
  const row = db
    .insert(matches)
    .values({
      tournamentId,
      stage: options.stage ?? 'group',
      groupId: options.groupId ?? null,
      roundNumber: options.roundNumber ?? null,
      matchOrder: options.matchOrder ?? nextMatchOrder(tournamentId),
      homeTeamId: options.homeTeamId ?? null,
      awayTeamId: options.awayTeamId ?? null,
      homeLabel: options.homeLabel ?? null,
      awayLabel: options.awayLabel ?? null,
      scheduledAt: options.scheduledAt ?? null,
      status: options.status ?? 'scheduled',
      homeGoals: options.homeGoals ?? 0,
      awayGoals: options.awayGoals ?? 0,
    })
    .returning({ id: matches.id })
    .get()

  if (row === undefined) {
    throw new Error('Expected the match to be inserted')
  }

  return row.id
}

interface GroupFixture {
  groupId: number
  teamIds: number[]
}

function createGroups(
  tournamentId: number,
  groupSizes: readonly number[],
): GroupFixture[] {
  return groupSizes.map((groupSize, groupIndex) => {
    const groupId = insertGroupRow(
      tournamentId,
      `Grupo ${String.fromCharCode(65 + groupIndex)}`,
      groupIndex + 1,
    )
    const teamIds = Array.from({ length: groupSize }, (_, teamIndex) =>
      insertTeamRow(
        tournamentId,
        `Equipo ${groupIndex + 1}-${teamIndex + 1}`,
        groupId,
      ),
    )

    return { groupId, teamIds }
  })
}

function finishGroupMatch(
  tournamentId: number,
  groupId: number,
  homeTeamId: number,
  awayTeamId: number,
  homeGoals = 1,
  awayGoals = 0,
  matchOrder?: number,
): number {
  return insertMatchRow(tournamentId, {
    stage: 'group',
    groupId,
    roundNumber: 1,
    matchOrder,
    homeTeamId,
    awayTeamId,
    homeGoals,
    awayGoals,
    status: 'finished',
  })
}

function createCompletedGroups(
  tournamentId: number,
  groupSizes: readonly number[],
  options: { draw?: boolean } = {},
): GroupFixture[] {
  const fixture = createGroups(tournamentId, groupSizes)

  for (const group of fixture) {
    const [homeTeamId, awayTeamId] = group.teamIds

    if (homeTeamId === undefined || awayTeamId === undefined) {
      throw new Error('Expected at least two teams per group')
    }

    finishGroupMatch(
      tournamentId,
      group.groupId,
      homeTeamId,
      awayTeamId,
      1,
      options.draw === true ? 1 : 0,
    )
  }

  return fixture
}

function getMatchRows(tournamentId: number) {
  return db
    .select()
    .from(matches)
    .where(eq(matches.tournamentId, tournamentId))
    .orderBy(asc(matches.matchOrder), asc(matches.id))
    .all()
}

function getGroupRows(tournamentId: number) {
  return getMatchRows(tournamentId).filter(
    (match) => match.stage === 'group',
  )
}

function getKnockoutRows(tournamentId: number) {
  return getMatchRows(tournamentId).filter(
    (match) => match.stage !== 'group',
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
  result: GenerateKnockoutResult,
  matchCount: number,
  revision: number,
): void {
  expect(result).toEqual({ status: 'generated', matchCount, revision })
}

function expectDeleted(
  result: DeleteKnockoutResult,
  deletedCount: number,
): void {
  expect(result).toEqual({ status: 'deleted', count: deletedCount })
}

describe('generateKnockoutBracket', () => {
  it('returns tournament_not_found and changes nothing', () => {
    expect(generateKnockoutBracket(db, 9999)).toEqual({
      status: 'tournament_not_found',
    })
    expect(
      db.select({ id: matches.id }).from(matches).all(),
    ).toEqual([])
  })

  it('returns no_groups before checking matches', () => {
    const tournamentId = insertTournament()
    insertTeamRow(tournamentId, 'Sin grupo', null)

    expect(generateKnockoutBracket(db, tournamentId)).toEqual({
      status: 'no_groups',
    })
    expect(getTournamentRow(tournamentId)?.revision).toBe(0)
  })

  it('returns groups_incomplete when a group has no matches', () => {
    const tournamentId = insertTournament({
      qualifiersPerGroup: 2,
      knockoutStart: 'semifinal',
    })
    createGroups(tournamentId, [2, 2])

    expect(generateKnockoutBracket(db, tournamentId)).toEqual({
      status: 'groups_incomplete',
    })
    expect(getKnockoutRows(tournamentId)).toEqual([])
    expect(getTournamentRow(tournamentId)?.revision).toBe(0)
  })

  it.each(['scheduled', 'live'] as const)(
    'returns groups_incomplete when a group match is %s',
    (status) => {
      const tournamentId = insertTournament({
        qualifiersPerGroup: 2,
        knockoutStart: 'semifinal',
      })
      const fixture = createGroups(tournamentId, [2, 2])
      const groupA = fixture[0]
      const groupB = fixture[1]

      if (groupA === undefined || groupB === undefined) {
        throw new Error('Expected two groups')
      }

      finishGroupMatch(
        tournamentId,
        groupA.groupId,
        groupA.teamIds[0] ?? 0,
        groupA.teamIds[1] ?? 0,
      )
      insertMatchRow(tournamentId, {
        stage: 'group',
        groupId: groupB.groupId,
        roundNumber: 1,
        homeTeamId: groupB.teamIds[0] ?? null,
        awayTeamId: groupB.teamIds[1] ?? null,
        status,
      })

      expect(generateKnockoutBracket(db, tournamentId)).toEqual({
        status: 'groups_incomplete',
      })
      expect(getKnockoutRows(tournamentId)).toEqual([])
      expect(getTournamentRow(tournamentId)?.revision).toBe(0)
    },
  )

  it('returns unresolved_tie when a tie crosses the cut', () => {
    const tournamentId = insertTournament({
      qualifiersPerGroup: 1,
      knockoutStart: 'semifinal',
    })
    const fixture = createGroups(tournamentId, [2, 2, 2, 2])

    for (const [index, group] of fixture.entries()) {
      finishGroupMatch(
        tournamentId,
        group.groupId,
        group.teamIds[0] ?? 0,
        group.teamIds[1] ?? 0,
        1,
        index === 0 ? 1 : 0,
      )
    }

    expect(generateKnockoutBracket(db, tournamentId)).toEqual({
      status: 'unresolved_tie',
    })
    expect(getKnockoutRows(tournamentId)).toEqual([])
    expect(getTournamentRow(tournamentId)?.revision).toBe(0)
  })

  it('allows a tie entirely inside the cut', () => {
    const tournamentId = insertTournament({
      qualifiersPerGroup: 2,
      knockoutStart: 'semifinal',
      thirdPlaceMatch: 1,
    })
    createCompletedGroups(tournamentId, [2, 2], { draw: true })

    expectGenerated(generateKnockoutBracket(db, tournamentId), 4, 1)
  })

  it('allows a tie entirely outside the cut', () => {
    const tournamentId = insertTournament({
      qualifiersPerGroup: 1,
      knockoutStart: 'semifinal',
      thirdPlaceMatch: 1,
    })
    const fixture = createGroups(tournamentId, [3, 2, 2, 2])
    const groupA = fixture[0]

    if (groupA === undefined) {
      throw new Error('Expected group A')
    }

    const [first, second, third] = groupA.teamIds

    if (first === undefined || second === undefined || third === undefined) {
      throw new Error('Expected three teams in group A')
    }

    finishGroupMatch(tournamentId, groupA.groupId, first, second, 1, 0)
    finishGroupMatch(tournamentId, groupA.groupId, first, third, 1, 0)

    for (const group of fixture.slice(1)) {
      finishGroupMatch(
        tournamentId,
        group.groupId,
        group.teamIds[0] ?? 0,
        group.teamIds[1] ?? 0,
      )
    }

    expectGenerated(generateKnockoutBracket(db, tournamentId), 4, 1)
  })

  it('returns qualifier_count_mismatch for two groups with one qualifier', () => {
    const tournamentId = insertTournament({
      qualifiersPerGroup: 1,
      knockoutStart: 'semifinal',
    })
    createCompletedGroups(tournamentId, [2, 2])

    expect(generateKnockoutBracket(db, tournamentId)).toEqual({
      status: 'qualifier_count_mismatch',
    })
    expect(getKnockoutRows(tournamentId)).toEqual([])
    expect(getTournamentRow(tournamentId)?.revision).toBe(0)
  })

  it('generates eight matches for four groups of two with quarterfinals', () => {
    const tournamentId = insertTournament({
      qualifiersPerGroup: 2,
      knockoutStart: 'quarterfinal',
      thirdPlaceMatch: 1,
    })
    createCompletedGroups(tournamentId, [2, 2, 2, 2])

    expectGenerated(generateKnockoutBracket(db, tournamentId), 8, 1)

    const rows = getKnockoutRows(tournamentId)

    expect(rows.map((match) => match.stage)).toEqual([
      'quarterfinal',
      'quarterfinal',
      'quarterfinal',
      'quarterfinal',
      'semifinal',
      'semifinal',
      'third_place',
      'final',
    ])
    expect(rows.map((match) => match.matchOrder)).toEqual([
      5, 6, 7, 8, 9, 10, 11, 12,
    ])
    expect(rows.map((match) => [match.homeLabel, match.awayLabel])).toEqual([
      ['1.º Grupo A', '2.º Grupo D'],
      ['1.º Grupo B', '2.º Grupo C'],
      ['1.º Grupo C', '2.º Grupo B'],
      ['1.º Grupo D', '2.º Grupo A'],
      ['Ganador CF1', 'Ganador CF2'],
      ['Ganador CF3', 'Ganador CF4'],
      ['Perdedor SF1', 'Perdedor SF2'],
      ['Ganador SF1', 'Ganador SF2'],
    ])
    expect(
      rows.every(
        (match) =>
          match.homeTeamId === null &&
          match.awayTeamId === null &&
          match.groupId === null &&
          match.roundNumber === null &&
          match.status === 'scheduled',
      ),
    ).toBe(true)
  })

  it('generates four matches for two groups of two with semifinals', () => {
    const tournamentId = insertTournament({
      qualifiersPerGroup: 2,
      knockoutStart: 'semifinal',
      thirdPlaceMatch: 1,
    })
    createCompletedGroups(tournamentId, [2, 2])

    expectGenerated(generateKnockoutBracket(db, tournamentId), 4, 1)

    const rows = getKnockoutRows(tournamentId)

    expect(rows.map((match) => match.stage)).toEqual([
      'semifinal',
      'semifinal',
      'third_place',
      'final',
    ])
    expect(rows.map((match) => match.matchOrder)).toEqual([3, 4, 5, 6])
    expect(rows.map((match) => [match.homeLabel, match.awayLabel])).toEqual([
      ['1.º Grupo A', '2.º Grupo B'],
      ['1.º Grupo B', '2.º Grupo A'],
      ['Perdedor SF1', 'Perdedor SF2'],
      ['Ganador SF1', 'Ganador SF2'],
    ])
  })

  it('omits the third-place match when it is disabled', () => {
    const tournamentId = insertTournament({
      qualifiersPerGroup: 2,
      knockoutStart: 'semifinal',
      thirdPlaceMatch: 0,
    })
    createCompletedGroups(tournamentId, [2, 2])

    expectGenerated(generateKnockoutBracket(db, tournamentId), 3, 1)

    const rows = getKnockoutRows(tournamentId)

    expect(rows.map((match) => match.stage)).toEqual([
      'semifinal',
      'semifinal',
      'final',
    ])
  })

  it('starts match_order after the maximum group match_order', () => {
    const tournamentId = insertTournament({
      qualifiersPerGroup: 2,
      knockoutStart: 'semifinal',
    })
    const fixture = createGroups(tournamentId, [2, 2])
    const groupA = fixture[0]
    const groupB = fixture[1]

    if (groupA === undefined || groupB === undefined) {
      throw new Error('Expected two groups')
    }

    finishGroupMatch(
      tournamentId,
      groupA.groupId,
      groupA.teamIds[0] ?? 0,
      groupA.teamIds[1] ?? 0,
      1,
      0,
      10,
    )
    finishGroupMatch(
      tournamentId,
      groupB.groupId,
      groupB.teamIds[0] ?? 0,
      groupB.teamIds[1] ?? 0,
      1,
      0,
      20,
    )

    expectGenerated(generateKnockoutBracket(db, tournamentId), 3, 1)
    expect(getKnockoutRows(tournamentId).map((match) => match.matchOrder)).toEqual(
      [21, 22, 23],
    )
  })

  it('estimates times after the last group match with per-stage durations', () => {
    const tournamentId = insertTournament({
      date: '2026-12-18',
      startTime: '09:00',
      durationGroupMin: 20,
      breakBetweenMin: 5,
      qualifiersPerGroup: 2,
      knockoutStart: 'quarterfinal',
      thirdPlaceMatch: 1,
      durationQuarterfinalMin: 15,
      durationSemifinalMin: 30,
      durationThirdPlaceMin: 15,
      durationFinalMin: 40,
    })
    createGroups(tournamentId, [2, 2, 2, 2])

    expect(generateGroupCalendar(db, tournamentId)).toEqual({
      status: 'generated',
      matchCount: 4,
    })

    db.update(matches)
      .set({ status: 'finished', homeGoals: 1, awayGoals: 0 })
      .where(
        and(
          eq(matches.tournamentId, tournamentId),
          eq(matches.stage, 'group'),
        ),
      )
      .run()

    expectGenerated(generateKnockoutBracket(db, tournamentId), 8, 2)
    expect(
      getKnockoutRows(tournamentId).map((match) => match.scheduledAt),
    ).toEqual([
      '2026-12-18T09:40:00.000Z',
      '2026-12-18T10:00:00.000Z',
      '2026-12-18T10:20:00.000Z',
      '2026-12-18T10:40:00.000Z',
      '2026-12-18T11:00:00.000Z',
      '2026-12-18T11:35:00.000Z',
      '2026-12-18T12:10:00.000Z',
      '2026-12-18T12:30:00.000Z',
    ])
  })

  it.each([
    { label: 'date', overrides: { date: null } },
    { label: 'start time', overrides: { startTime: null } },
    { label: 'group duration', overrides: { durationGroupMin: null } },
  ])(
    'keeps every knockout time null when the $label is missing',
    ({ overrides }) => {
      const tournamentId = insertTournament({
        date: '2026-12-18',
        startTime: '09:00',
        durationGroupMin: 20,
        breakBetweenMin: 5,
        qualifiersPerGroup: 2,
        knockoutStart: 'semifinal',
        thirdPlaceMatch: 1,
        durationSemifinalMin: 30,
        durationThirdPlaceMin: 15,
        durationFinalMin: 40,
        ...overrides,
      })
      createGroups(tournamentId, [2, 2])

      expect(generateGroupCalendar(db, tournamentId)).toEqual({
        status: 'generated',
        matchCount: 2,
      })

      db.update(matches)
        .set({ status: 'finished', homeGoals: 1, awayGoals: 0 })
        .where(
          and(
            eq(matches.tournamentId, tournamentId),
            eq(matches.stage, 'group'),
          ),
        )
        .run()

      expectGenerated(generateKnockoutBracket(db, tournamentId), 4, 2)
      expect(
        getKnockoutRows(tournamentId).every(
          (match) => match.scheduledAt === null,
        ),
      ).toBe(true)
    },
  )

  it('nulls a stage and the following stages after the first null duration', () => {
    const tournamentId = insertTournament({
      date: '2026-12-18',
      startTime: '09:00',
      durationGroupMin: 20,
      breakBetweenMin: 5,
      qualifiersPerGroup: 2,
      knockoutStart: 'semifinal',
      thirdPlaceMatch: 1,
      durationSemifinalMin: 30,
      durationThirdPlaceMin: null,
      durationFinalMin: 40,
    })
    createGroups(tournamentId, [2, 2])

    expect(generateGroupCalendar(db, tournamentId)).toEqual({
      status: 'generated',
      matchCount: 2,
    })

    db.update(matches)
      .set({ status: 'finished', homeGoals: 1, awayGoals: 0 })
      .where(
        and(
          eq(matches.tournamentId, tournamentId),
          eq(matches.stage, 'group'),
        ),
      )
      .run()

    expectGenerated(generateKnockoutBracket(db, tournamentId), 4, 2)
    expect(
      getKnockoutRows(tournamentId).map((match) => match.scheduledAt),
    ).toEqual([
      '2026-12-18T08:50:00.000Z',
      '2026-12-18T09:25:00.000Z',
      null,
      null,
    ])
  })

  it('replaces a scheduled bracket and bumps the revision once per run', () => {
    const tournamentId = insertTournament({
      qualifiersPerGroup: 2,
      knockoutStart: 'semifinal',
      thirdPlaceMatch: 1,
    })
    createCompletedGroups(tournamentId, [2, 2])

    expectGenerated(generateKnockoutBracket(db, tournamentId), 4, 1)
    expectGenerated(generateKnockoutBracket(db, tournamentId), 4, 2)
    expect(getKnockoutRows(tournamentId)).toHaveLength(4)
    expect(getTournamentRow(tournamentId)?.revision).toBe(2)
  })

  it.each(['live', 'finished'] as const)(
    'returns matches_started when a knockout match is %s',
    (status) => {
      const tournamentId = insertTournament({
        qualifiersPerGroup: 2,
        knockoutStart: 'semifinal',
        thirdPlaceMatch: 1,
      })
      createCompletedGroups(tournamentId, [2, 2])
      expectGenerated(generateKnockoutBracket(db, tournamentId), 4, 1)

      const target = getKnockoutRows(tournamentId)[0]

      if (target === undefined) {
        throw new Error('Expected a knockout match')
      }

      db.update(matches)
        .set({ status })
        .where(eq(matches.id, target.id))
        .run()

      const rowsBefore = getMatchRows(tournamentId)
      const revisionBefore = getTournamentRow(tournamentId)?.revision

      expect(generateKnockoutBracket(db, tournamentId)).toEqual({
        status: 'matches_started',
      })
      expect(getMatchRows(tournamentId)).toEqual(rowsBefore)
      expect(getTournamentRow(tournamentId)?.revision).toBe(revisionBefore)
    },
  )

  it('rolls back the first generation when an insert fails', () => {
    const tournamentId = insertTournament({
      qualifiersPerGroup: 2,
      knockoutStart: 'semifinal',
      thirdPlaceMatch: 1,
    })
    createCompletedGroups(tournamentId, [2, 2])

    db.$client.exec(`
      CREATE TRIGGER knockout_generation_failure
      BEFORE INSERT ON matches
      WHEN NEW.stage = 'final'
      BEGIN
        SELECT RAISE(ABORT, 'knockout insert failure');
      END;
    `)

    expect(() => generateKnockoutBracket(db, tournamentId)).toThrow(
      /knockout insert failure/,
    )
    expect(getKnockoutRows(tournamentId)).toEqual([])
    expect(getGroupRows(tournamentId)).toHaveLength(2)
    expect(getTournamentRow(tournamentId)?.revision).toBe(0)
  })

  it('rolls back a regeneration and keeps the previous bracket', () => {
    const tournamentId = insertTournament({
      qualifiersPerGroup: 2,
      knockoutStart: 'semifinal',
      thirdPlaceMatch: 1,
    })
    createCompletedGroups(tournamentId, [2, 2])
    expectGenerated(generateKnockoutBracket(db, tournamentId), 4, 1)

    const rowsBefore = getMatchRows(tournamentId)

    db.$client.exec(`
      CREATE TRIGGER knockout_regeneration_failure
      BEFORE INSERT ON matches
      WHEN NEW.stage = 'final'
      BEGIN
        SELECT RAISE(ABORT, 'knockout regeneration failure');
      END;
    `)

    expect(() => generateKnockoutBracket(db, tournamentId)).toThrow(
      /knockout regeneration failure/,
    )
    expect(getMatchRows(tournamentId)).toEqual(rowsBefore)
    expect(getTournamentRow(tournamentId)?.revision).toBe(1)
  })
})

describe('deleteKnockoutBracket', () => {
  it('deletes all knockout matches, keeps group matches and bumps the revision', () => {
    const tournamentId = insertTournament({
      qualifiersPerGroup: 2,
      knockoutStart: 'semifinal',
      thirdPlaceMatch: 1,
    })
    createCompletedGroups(tournamentId, [2, 2])
    expectGenerated(generateKnockoutBracket(db, tournamentId), 4, 1)

    const groupRowsBefore = getGroupRows(tournamentId)

    expectDeleted(deleteKnockoutBracket(db, tournamentId), 4)
    expect(getKnockoutRows(tournamentId)).toEqual([])
    expect(getGroupRows(tournamentId)).toEqual(groupRowsBefore)
    expect(getTournamentRow(tournamentId)?.revision).toBe(2)
  })

  it('returns count zero and does not bump the revision without knockout matches', () => {
    const tournamentId = insertTournament()
    createCompletedGroups(tournamentId, [2, 2])

    expectDeleted(deleteKnockoutBracket(db, tournamentId), 0)
    expect(getGroupRows(tournamentId)).toHaveLength(2)
    expect(getTournamentRow(tournamentId)?.revision).toBe(0)
  })

  it.each(['live', 'finished'] as const)(
    'returns matches_started when a knockout match is %s and changes nothing',
    (status) => {
      const tournamentId = insertTournament({
        qualifiersPerGroup: 2,
        knockoutStart: 'semifinal',
        thirdPlaceMatch: 1,
      })
      createCompletedGroups(tournamentId, [2, 2])
      expectGenerated(generateKnockoutBracket(db, tournamentId), 4, 1)

      const target = getKnockoutRows(tournamentId)[0]

      if (target === undefined) {
        throw new Error('Expected a knockout match')
      }

      db.update(matches)
        .set({ status })
        .where(eq(matches.id, target.id))
        .run()

      const rowsBefore = getMatchRows(tournamentId)
      const revisionBefore = getTournamentRow(tournamentId)?.revision

      expect(deleteKnockoutBracket(db, tournamentId)).toEqual({
        status: 'matches_started',
      })
      expect(getMatchRows(tournamentId)).toEqual(rowsBefore)
      expect(getTournamentRow(tournamentId)?.revision).toBe(revisionBefore)
    },
  )

  it('returns tournament_not_found and changes nothing', () => {
    expect(deleteKnockoutBracket(db, 9999)).toEqual({
      status: 'tournament_not_found',
    })
    expect(db.select({ id: matches.id }).from(matches).all()).toEqual([])
  })
})
