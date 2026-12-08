import { eq } from 'drizzle-orm'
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
import {
  getTournamentStandings,
  groupNeedsManualDecision,
  type GroupStandingsDto,
  type StandingsRowDto,
  type TournamentStandingsDto,
} from '../server/services/tournament-standings'
import type { StandingRow } from '../server/services/standings'
import {
  createTestDatabase,
  destroyTestDatabase,
  type TestDatabase,
} from './helpers/database'

let testDatabase: TestDatabase
let db: TestDatabase['db']
let nextMatchOrder: number

const GROUP_KEYS = [
  'complete',
  'id',
  'name',
  'needsManualDecision',
  'rows',
  'unresolvedTies',
]

const ROW_KEYS = [
  'drawn',
  'fouls',
  'goalDifference',
  'goalsAgainst',
  'goalsFor',
  'lost',
  'played',
  'points',
  'position',
  'qualifies',
  'team',
  'unresolvedTie',
  'won',
]

const TEAM_KEYS = ['badgePath', 'id', 'name', 'shirtColor']

beforeEach(() => {
  testDatabase = createTestDatabase()
  db = testDatabase.db
  nextMatchOrder = 1
})

afterEach(() => {
  destroyTestDatabase(testDatabase)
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

interface MatchOptions {
  groupId?: number | null
  stage?: NewMatch['stage']
  status?: NewMatch['status']
  homeTeamId: number
  awayTeamId: number
  homeGoals?: number
  awayGoals?: number
  homeFouls?: number
  awayFouls?: number
}

function insertMatchRow(
  tournamentId: number,
  options: MatchOptions,
): number {
  const row = db
    .insert(matches)
    .values({
      tournamentId,
      stage: options.stage ?? 'group',
      groupId: options.groupId ?? null,
      matchOrder: nextMatchOrder,
      homeTeamId: options.homeTeamId,
      awayTeamId: options.awayTeamId,
      status: options.status ?? 'finished',
      homeGoals: options.homeGoals ?? 0,
      awayGoals: options.awayGoals ?? 0,
      homeFouls: options.homeFouls ?? 0,
      awayFouls: options.awayFouls ?? 0,
    })
    .returning({ id: matches.id })
    .get()

  nextMatchOrder += 1

  if (row === undefined) {
    throw new Error('Expected the match to be inserted')
  }

  return row.id
}

interface FullGroupFixture {
  groupId: number
  teamIds: {
    a: number
    b: number
    c: number
    d: number
  }
}

function createFullGroup(
  tournamentId: number,
  groupName = 'Grupo A',
): FullGroupFixture {
  const groupId = insertGroupRow(tournamentId, groupName)
  const a = insertTeamRow(tournamentId, 'Alfa', groupId, {
    shirtColor: '#DC2626',
    badgePath: '/badges/alfa.png',
  })
  const b = insertTeamRow(tournamentId, 'Beta', groupId, {
    shirtColor: '#2563EB',
    badgePath: '/badges/beta.png',
  })
  const c = insertTeamRow(tournamentId, 'Gamma', groupId, {
    shirtColor: '#16A34A',
    badgePath: '/badges/gamma.png',
  })
  const d = insertTeamRow(tournamentId, 'Delta', groupId, {
    shirtColor: '#FACC15',
    badgePath: '/badges/delta.png',
  })

  insertMatchRow(tournamentId, {
    groupId,
    homeTeamId: a,
    awayTeamId: b,
    homeGoals: 1,
    awayGoals: 0,
  })
  insertMatchRow(tournamentId, {
    groupId,
    homeTeamId: a,
    awayTeamId: c,
    homeGoals: 0,
    awayGoals: 3,
  })
  insertMatchRow(tournamentId, {
    groupId,
    homeTeamId: a,
    awayTeamId: d,
    homeGoals: 2,
    awayGoals: 0,
  })
  insertMatchRow(tournamentId, {
    groupId,
    homeTeamId: b,
    awayTeamId: c,
    homeGoals: 5,
    awayGoals: 0,
  })
  insertMatchRow(tournamentId, {
    groupId,
    homeTeamId: b,
    awayTeamId: d,
    homeGoals: 2,
    awayGoals: 0,
  })
  insertMatchRow(tournamentId, {
    groupId,
    homeTeamId: c,
    awayTeamId: d,
    homeGoals: 1,
    awayGoals: 1,
  })

  return { groupId, teamIds: { a, b, c, d } }
}

function requireStandings(
  result: TournamentStandingsDto | null,
): TournamentStandingsDto {
  if (result === null) {
    throw new Error('Expected standings to exist')
  }

  return result
}

function findGroup(
  result: TournamentStandingsDto,
  name: string,
): GroupStandingsDto {
  const group = result.groups.find((candidate) => candidate.name === name)

  if (group === undefined) {
    throw new Error(`Expected the group "${name}" to exist`)
  }

  return group
}

function findRow(
  group: GroupStandingsDto,
  teamId: number,
): StandingsRowDto {
  const row = group.rows.find((candidate) => candidate.team.id === teamId)

  if (row === undefined) {
    throw new Error(`Expected a standings row for team ${teamId}`)
  }

  return row
}

describe('getTournamentStandings', () => {
  it('computes a full group with hand-verified values and head-to-head order', () => {
    const tournamentId = insertTournament()
    const { teamIds } = createFullGroup(tournamentId)

    const group = findGroup(
      requireStandings(
        getTournamentStandings(db, tournamentId, { provisional: false }),
      ),
      'Grupo A',
    )

    expect(group.rows.map((row) => row.team.name)).toEqual([
      'Alfa',
      'Beta',
      'Gamma',
      'Delta',
    ])
    expect(group.rows.map((row) => row.position)).toEqual([1, 2, 3, 4])
    expect(group.rows.map((row) => row.team.id)).toEqual([
      teamIds.a,
      teamIds.b,
      teamIds.c,
      teamIds.d,
    ])

    expect(findRow(group, teamIds.a)).toMatchObject({
      position: 1,
      team: {
        id: teamIds.a,
        name: 'Alfa',
        shirtColor: '#DC2626',
        badgePath: '/badges/alfa.png',
      },
      played: 3,
      won: 2,
      drawn: 0,
      lost: 1,
      goalsFor: 3,
      goalsAgainst: 3,
      goalDifference: 0,
      points: 6,
      fouls: 0,
      qualifies: true,
      unresolvedTie: false,
    })
    expect(findRow(group, teamIds.b)).toMatchObject({
      position: 2,
      played: 3,
      won: 2,
      drawn: 0,
      lost: 1,
      goalsFor: 7,
      goalsAgainst: 1,
      goalDifference: 6,
      points: 6,
      fouls: 0,
      qualifies: false,
      unresolvedTie: false,
    })
    expect(findRow(group, teamIds.c)).toMatchObject({
      position: 3,
      played: 3,
      won: 1,
      drawn: 1,
      lost: 1,
      goalsFor: 4,
      goalsAgainst: 6,
      goalDifference: -2,
      points: 4,
      fouls: 0,
      qualifies: false,
      unresolvedTie: false,
    })
    expect(findRow(group, teamIds.d)).toMatchObject({
      position: 4,
      played: 3,
      won: 0,
      drawn: 1,
      lost: 2,
      goalsFor: 1,
      goalsAgainst: 5,
      goalDifference: -4,
      points: 1,
      fouls: 0,
      qualifies: false,
      unresolvedTie: false,
    })

    expect(group.unresolvedTies).toEqual([])
    expect(group.complete).toBe(true)
    expect(group.needsManualDecision).toBe(false)
  })

  it('includes the live match only provisionally and writes nothing', () => {
    const tournamentId = insertTournament()
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    const a = insertTeamRow(tournamentId, 'Alfa', groupId)
    const b = insertTeamRow(tournamentId, 'Beta', groupId)
    const c = insertTeamRow(tournamentId, 'Gamma', groupId)

    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId: a,
      awayTeamId: b,
      homeGoals: 1,
      awayGoals: 0,
    })
    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId: b,
      awayTeamId: c,
      status: 'live',
      homeGoals: 2,
      awayGoals: 1,
    })
    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId: a,
      awayTeamId: c,
      status: 'scheduled',
      homeGoals: 0,
      awayGoals: 0,
    })

    const before = {
      tournament: db
        .select()
        .from(tournaments)
        .where(eq(tournaments.id, tournamentId))
        .get(),
      teams: db
        .select()
        .from(teams)
        .where(eq(teams.tournamentId, tournamentId))
        .all(),
      matches: db
        .select()
        .from(matches)
        .where(eq(matches.tournamentId, tournamentId))
        .all(),
    }

    const finalGroup = findGroup(
      requireStandings(
        getTournamentStandings(db, tournamentId, { provisional: false }),
      ),
      'Grupo A',
    )
    expect(finalGroup.rows.map((row) => row.team.id)).toEqual([a, c, b])
    expect(findRow(finalGroup, a)).toMatchObject({
      played: 1,
      goalsFor: 1,
      goalsAgainst: 0,
      points: 3,
    })
    expect(findRow(finalGroup, b)).toMatchObject({
      played: 1,
      goalsFor: 0,
      goalsAgainst: 1,
      points: 0,
    })
    expect(findRow(finalGroup, c)).toMatchObject({
      played: 0,
      goalsFor: 0,
      goalsAgainst: 0,
      points: 0,
    })
    expect(finalGroup.complete).toBe(false)
    expect(finalGroup.needsManualDecision).toBe(false)

    const provisionalGroup = findGroup(
      requireStandings(
        getTournamentStandings(db, tournamentId, { provisional: true }),
      ),
      'Grupo A',
    )
    expect(provisionalGroup.rows.map((row) => row.team.id)).toEqual([a, b, c])
    expect(findRow(provisionalGroup, b)).toMatchObject({
      played: 2,
      won: 1,
      drawn: 0,
      lost: 1,
      goalsFor: 2,
      goalsAgainst: 2,
      goalDifference: 0,
      points: 3,
    })
    expect(findRow(provisionalGroup, c)).toMatchObject({
      played: 1,
      goalsFor: 1,
      goalsAgainst: 2,
      goalDifference: -1,
      points: 0,
    })
    expect(provisionalGroup.complete).toBe(false)

    const after = {
      tournament: db
        .select()
        .from(tournaments)
        .where(eq(tournaments.id, tournamentId))
        .get(),
      teams: db
        .select()
        .from(teams)
        .where(eq(teams.tournamentId, tournamentId))
        .all(),
      matches: db
        .select()
        .from(matches)
        .where(eq(matches.tournamentId, tournamentId))
        .all(),
    }

    expect(after).toEqual(before)
  })

  it('returns zero rows for a group without matches', () => {
    const tournamentId = insertTournament()
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    const beta = insertTeamRow(tournamentId, 'Beta', groupId)
    const alfa = insertTeamRow(tournamentId, 'Alfa', groupId)

    const group = findGroup(
      requireStandings(
        getTournamentStandings(db, tournamentId, { provisional: false }),
      ),
      'Grupo A',
    )

    expect(group.rows.map((row) => row.team.id)).toEqual([beta, alfa])
    expect(group.rows.map((row) => row.position)).toEqual([1, 2])
    expect(group.rows.every((row) => row.played === 0)).toBe(true)
    expect(group.rows.every((row) => row.points === 0)).toBe(true)
    expect(group.rows.every((row) => !row.unresolvedTie)).toBe(true)
    expect(group.rows.map((row) => row.qualifies)).toEqual([true, false])
    expect(group.unresolvedTies).toEqual([])
    expect(group.complete).toBe(false)
    expect(group.needsManualDecision).toBe(false)
  })

  it('handles unequal group sizes and orders groups by sort order then id', () => {
    const tournamentId = insertTournament()
    const groupA = insertGroupRow(tournamentId, 'Grupo A', 2)
    const a1 = insertTeamRow(tournamentId, 'A1', groupA)
    const a2 = insertTeamRow(tournamentId, 'A2', groupA)
    insertTeamRow(tournamentId, 'A3', groupA)

    const groupB = insertGroupRow(tournamentId, 'Grupo B', 1)
    insertTeamRow(tournamentId, 'B1', groupB)
    insertTeamRow(tournamentId, 'B2', groupB)
    insertTeamRow(tournamentId, 'B3', groupB)
    insertTeamRow(tournamentId, 'B4', groupB)

    insertMatchRow(tournamentId, {
      groupId: groupA,
      homeTeamId: a1,
      awayTeamId: a2,
      homeGoals: 2,
      awayGoals: 0,
    })

    const result = requireStandings(
      getTournamentStandings(db, tournamentId, { provisional: false }),
    )

    expect(result.groups.map((group) => group.name)).toEqual([
      'Grupo B',
      'Grupo A',
    ])
    expect(result.groups.map((group) => group.rows.length)).toEqual([4, 3])
    expect(result.groups[0]?.rows.every((row) => row.played === 0)).toBe(true)
    expect(
      result.groups[1]?.rows.filter((row) => row.team.name.startsWith('A'))
        .length,
    ).toBe(3)
  })

  it('ignores knockout matches, other groups and other tournaments', () => {
    const tournamentId = insertTournament()
    const groupA = insertGroupRow(tournamentId, 'Grupo A', 1)
    const a = insertTeamRow(tournamentId, 'Alfa', groupA)
    const b = insertTeamRow(tournamentId, 'Beta', groupA)

    const groupB = insertGroupRow(tournamentId, 'Grupo B', 2)
    const c = insertTeamRow(tournamentId, 'Gamma', groupB)
    const d = insertTeamRow(tournamentId, 'Delta', groupB)

    insertMatchRow(tournamentId, {
      groupId: groupA,
      homeTeamId: a,
      awayTeamId: b,
      homeGoals: 1,
      awayGoals: 0,
    })
    insertMatchRow(tournamentId, {
      groupId: null,
      stage: 'semifinal',
      homeTeamId: a,
      awayTeamId: b,
      homeGoals: 9,
      awayGoals: 0,
    })
    insertMatchRow(tournamentId, {
      groupId: groupB,
      homeTeamId: c,
      awayTeamId: d,
      homeGoals: 10,
      awayGoals: 0,
    })

    const otherTournament = insertTournament({ name: 'Otro torneo' })
    const otherGroup = insertGroupRow(otherTournament, 'Grupo A')
    const e = insertTeamRow(otherTournament, 'Epsilon', otherGroup)
    const f = insertTeamRow(otherTournament, 'Zeta', otherGroup)
    insertMatchRow(otherTournament, {
      groupId: otherGroup,
      homeTeamId: e,
      awayTeamId: f,
      homeGoals: 20,
      awayGoals: 0,
    })

    const result = requireStandings(
      getTournamentStandings(db, tournamentId, { provisional: false }),
    )
    const resultGroupA = findGroup(result, 'Grupo A')

    expect(result.groups).toHaveLength(2)
    expect(findRow(resultGroupA, a)).toMatchObject({
      played: 1,
      won: 1,
      goalsFor: 1,
      goalsAgainst: 0,
      points: 3,
    })
    expect(findRow(resultGroupA, b)).toMatchObject({
      played: 1,
      won: 0,
      goalsFor: 0,
      goalsAgainst: 1,
      points: 0,
    })
  })

  it('uses the tournament points configuration', () => {
    const tournamentId = insertTournament({
      pointsWin: 2,
      pointsDraw: 1,
      pointsLoss: 0,
    })
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    const a = insertTeamRow(tournamentId, 'Alfa', groupId)
    const b = insertTeamRow(tournamentId, 'Beta', groupId)
    const c = insertTeamRow(tournamentId, 'Gamma', groupId)
    const d = insertTeamRow(tournamentId, 'Delta', groupId)

    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId: a,
      awayTeamId: b,
      homeGoals: 1,
      awayGoals: 0,
    })
    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId: c,
      awayTeamId: d,
      homeGoals: 1,
      awayGoals: 1,
    })

    const group = findGroup(
      requireStandings(
        getTournamentStandings(db, tournamentId, { provisional: false }),
      ),
      'Grupo A',
    )

    expect(group.rows.map((row) => row.team.id)).toEqual([a, c, d, b])
    expect(group.rows.map((row) => row.points)).toEqual([2, 1, 1, 0])
  })

  it('uses the tournament tiebreaker order', () => {
    const tournamentId = insertTournament({
      tiebreakers: JSON.stringify(['points', 'goal_difference']),
    })
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    const a = insertTeamRow(tournamentId, 'Alfa', groupId)
    const b = insertTeamRow(tournamentId, 'Beta', groupId)
    const c = insertTeamRow(tournamentId, 'Gamma', groupId)
    const d = insertTeamRow(tournamentId, 'Delta', groupId)

    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId: a,
      awayTeamId: c,
      homeGoals: 1,
      awayGoals: 0,
    })
    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId: a,
      awayTeamId: d,
      homeGoals: 1,
      awayGoals: 0,
    })
    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId: b,
      awayTeamId: c,
      homeGoals: 4,
      awayGoals: 0,
    })
    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId: b,
      awayTeamId: d,
      homeGoals: 0,
      awayGoals: 1,
    })

    const pointsFirst = findGroup(
      requireStandings(
        getTournamentStandings(db, tournamentId, { provisional: false }),
      ),
      'Grupo A',
    )
    expect(pointsFirst.rows.map((row) => row.team.id)).toEqual([a, b, d, c])

    db.update(tournaments)
      .set({
        tiebreakers: JSON.stringify(['goal_difference', 'points']),
      })
      .where(eq(tournaments.id, tournamentId))
      .run()

    const goalDifferenceFirst = findGroup(
      requireStandings(
        getTournamentStandings(db, tournamentId, { provisional: false }),
      ),
      'Grupo A',
    )
    expect(goalDifferenceFirst.rows.map((row) => row.team.id)).toEqual([
      b,
      a,
      d,
      c,
    ])
  })

  it('marks the qualification cut for one qualifier', () => {
    const tournamentId = insertTournament({ qualifiersPerGroup: 1 })
    const { teamIds } = createFullGroup(tournamentId)

    const group = findGroup(
      requireStandings(
        getTournamentStandings(db, tournamentId, { provisional: false }),
      ),
      'Grupo A',
    )

    expect(
      group.rows
        .filter((row) => row.qualifies)
        .map((row) => row.team.id),
    ).toEqual([teamIds.a])
    expect(group.rows.map((row) => row.qualifies)).toEqual([
      true,
      false,
      false,
      false,
    ])
  })

  it('marks the qualification cut for two qualifiers', () => {
    const tournamentId = insertTournament({ qualifiersPerGroup: 2 })
    const { teamIds } = createFullGroup(tournamentId)

    const group = findGroup(
      requireStandings(
        getTournamentStandings(db, tournamentId, { provisional: false }),
      ),
      'Grupo A',
    )

    expect(
      group.rows
        .filter((row) => row.qualifies)
        .map((row) => row.team.id),
    ).toEqual([teamIds.a, teamIds.b])
    expect(group.rows.map((row) => row.qualifies)).toEqual([
      true,
      true,
      false,
      false,
    ])
  })

  it('sets complete only when the group has matches and all are finished', () => {
    const tournamentId = insertTournament()
    const noMatches = insertGroupRow(tournamentId, 'Sin partidos', 1)
    insertTeamRow(tournamentId, 'S1', noMatches)
    insertTeamRow(tournamentId, 'S2', noMatches)

    const finished = insertGroupRow(tournamentId, 'Terminado', 2)
    const f1 = insertTeamRow(tournamentId, 'F1', finished)
    const f2 = insertTeamRow(tournamentId, 'F2', finished)
    insertMatchRow(tournamentId, {
      groupId: finished,
      homeTeamId: f1,
      awayTeamId: f2,
      homeGoals: 1,
      awayGoals: 0,
    })

    const scheduled = insertGroupRow(tournamentId, 'Programado', 3)
    const p1 = insertTeamRow(tournamentId, 'P1', scheduled)
    const p2 = insertTeamRow(tournamentId, 'P2', scheduled)
    insertMatchRow(tournamentId, {
      groupId: scheduled,
      homeTeamId: p1,
      awayTeamId: p2,
      status: 'scheduled',
    })

    const live = insertGroupRow(tournamentId, 'En directo', 4)
    const l1 = insertTeamRow(tournamentId, 'L1', live)
    const l2 = insertTeamRow(tournamentId, 'L2', live)
    insertMatchRow(tournamentId, {
      groupId: live,
      homeTeamId: l1,
      awayTeamId: l2,
      status: 'live',
    })

    const result = requireStandings(
      getTournamentStandings(db, tournamentId, { provisional: false }),
    )

    expect(findGroup(result, 'Sin partidos').complete).toBe(false)
    expect(findGroup(result, 'Terminado').complete).toBe(true)
    expect(findGroup(result, 'Programado').complete).toBe(false)
    expect(findGroup(result, 'En directo').complete).toBe(false)

    const provisional = requireStandings(
      getTournamentStandings(db, tournamentId, { provisional: true }),
    )
    expect(findGroup(provisional, 'En directo').complete).toBe(false)
  })

  it('needs a manual decision when a complete group tie crosses the cut', () => {
    const tournamentId = insertTournament({ qualifiersPerGroup: 1 })
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    const a = insertTeamRow(tournamentId, 'Alfa', groupId)
    const b = insertTeamRow(tournamentId, 'Beta', groupId)
    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId: a,
      awayTeamId: b,
      homeGoals: 1,
      awayGoals: 1,
    })

    const group = findGroup(
      requireStandings(
        getTournamentStandings(db, tournamentId, { provisional: false }),
      ),
      'Grupo A',
    )

    expect(group.complete).toBe(true)
    expect(group.unresolvedTies).toEqual([{ teamIds: [a, b] }])
    expect(group.rows.map((row) => row.unresolvedTie)).toEqual([true, true])
    expect(group.needsManualDecision).toBe(true)
  })

  it('does not need a manual decision when the tie is entirely above the cut', () => {
    const tournamentId = insertTournament({ qualifiersPerGroup: 2 })
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    const a = insertTeamRow(tournamentId, 'Alfa', groupId)
    const b = insertTeamRow(tournamentId, 'Beta', groupId)
    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId: a,
      awayTeamId: b,
      homeGoals: 1,
      awayGoals: 1,
    })

    const group = findGroup(
      requireStandings(
        getTournamentStandings(db, tournamentId, { provisional: false }),
      ),
      'Grupo A',
    )

    expect(group.complete).toBe(true)
    expect(group.unresolvedTies).toEqual([{ teamIds: [a, b] }])
    expect(group.needsManualDecision).toBe(false)
  })

  it('does not need a manual decision when the tie is entirely below the cut', () => {
    const tournamentId = insertTournament({ qualifiersPerGroup: 1 })
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    const a = insertTeamRow(tournamentId, 'Alfa', groupId)
    const b = insertTeamRow(tournamentId, 'Beta', groupId)
    const c = insertTeamRow(tournamentId, 'Gamma', groupId)
    const d = insertTeamRow(tournamentId, 'Delta', groupId)

    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId: a,
      awayTeamId: b,
      homeGoals: 1,
      awayGoals: 0,
    })
    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId: a,
      awayTeamId: c,
      homeGoals: 1,
      awayGoals: 0,
    })
    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId: a,
      awayTeamId: d,
      homeGoals: 1,
      awayGoals: 0,
    })
    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId: b,
      awayTeamId: c,
      homeGoals: 1,
      awayGoals: 0,
    })
    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId: b,
      awayTeamId: d,
      homeGoals: 1,
      awayGoals: 0,
    })
    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId: c,
      awayTeamId: d,
      homeGoals: 0,
      awayGoals: 0,
    })

    const group = findGroup(
      requireStandings(
        getTournamentStandings(db, tournamentId, { provisional: false }),
      ),
      'Grupo A',
    )

    expect(group.complete).toBe(true)
    expect(group.unresolvedTies).toEqual([{ teamIds: [c, d] }])
    expect(group.rows.map((row) => row.team.id)).toEqual([a, b, c, d])
    expect(group.needsManualDecision).toBe(false)
  })

  it('does not need a manual decision when the group is incomplete', () => {
    const tournamentId = insertTournament({ qualifiersPerGroup: 1 })
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    const a = insertTeamRow(tournamentId, 'Alfa', groupId)
    const b = insertTeamRow(tournamentId, 'Beta', groupId)
    const c = insertTeamRow(tournamentId, 'Gamma', groupId)

    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId: a,
      awayTeamId: b,
      homeGoals: 1,
      awayGoals: 1,
    })
    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId: a,
      awayTeamId: c,
      status: 'scheduled',
    })

    const group = findGroup(
      requireStandings(
        getTournamentStandings(db, tournamentId, { provisional: false }),
      ),
      'Grupo A',
    )

    expect(group.complete).toBe(false)
    expect(group.unresolvedTies).toEqual([{ teamIds: [a, b] }])
    expect(group.rows.map((row) => row.unresolvedTie)).toEqual([
      true,
      true,
      false,
    ])
    expect(group.needsManualDecision).toBe(false)
  })

  it('reports a two-way unresolved tie from real matches', () => {
    const tournamentId = insertTournament()
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    const a = insertTeamRow(tournamentId, 'Alfa', groupId)
    const b = insertTeamRow(tournamentId, 'Beta', groupId)
    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId: a,
      awayTeamId: b,
      homeGoals: 1,
      awayGoals: 1,
    })

    const group = findGroup(
      requireStandings(
        getTournamentStandings(db, tournamentId, { provisional: false }),
      ),
      'Grupo A',
    )

    expect(group.unresolvedTies).toEqual([{ teamIds: [a, b] }])
    expect(group.rows.map((row) => row.position)).toEqual([1, 2])
    expect(group.rows.map((row) => row.team.id)).toEqual([a, b])
    expect(group.rows.map((row) => row.unresolvedTie)).toEqual([true, true])
  })

  it('reports a three-way unresolved tie from real matches', () => {
    const tournamentId = insertTournament()
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    const a = insertTeamRow(tournamentId, 'Alfa', groupId)
    const b = insertTeamRow(tournamentId, 'Beta', groupId)
    const c = insertTeamRow(tournamentId, 'Gamma', groupId)

    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId: a,
      awayTeamId: b,
      homeGoals: 0,
      awayGoals: 0,
    })
    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId: a,
      awayTeamId: c,
      homeGoals: 0,
      awayGoals: 0,
    })
    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId: b,
      awayTeamId: c,
      homeGoals: 0,
      awayGoals: 0,
    })

    const group = findGroup(
      requireStandings(
        getTournamentStandings(db, tournamentId, { provisional: false }),
      ),
      'Grupo A',
    )

    expect(group.complete).toBe(true)
    expect(group.unresolvedTies).toEqual([{ teamIds: [a, b, c] }])
    expect(group.rows.map((row) => row.team.id)).toEqual([a, b, c])
    expect(group.rows.map((row) => row.unresolvedTie)).toEqual([
      true,
      true,
      true,
    ])
  })

  it('keeps adjacent unresolved ties separate', () => {
    const tournamentId = insertTournament({ qualifiersPerGroup: 2 })
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    const a = insertTeamRow(tournamentId, 'Alfa', groupId)
    const b = insertTeamRow(tournamentId, 'Beta', groupId)
    const c = insertTeamRow(tournamentId, 'Gamma', groupId)
    const d = insertTeamRow(tournamentId, 'Delta', groupId)

    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId: a,
      awayTeamId: b,
      homeGoals: 0,
      awayGoals: 0,
    })
    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId: a,
      awayTeamId: c,
      homeGoals: 1,
      awayGoals: 0,
    })
    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId: a,
      awayTeamId: d,
      homeGoals: 1,
      awayGoals: 0,
    })
    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId: b,
      awayTeamId: c,
      homeGoals: 1,
      awayGoals: 0,
    })
    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId: b,
      awayTeamId: d,
      homeGoals: 1,
      awayGoals: 0,
    })
    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId: c,
      awayTeamId: d,
      homeGoals: 0,
      awayGoals: 0,
    })

    const group = findGroup(
      requireStandings(
        getTournamentStandings(db, tournamentId, { provisional: false }),
      ),
      'Grupo A',
    )

    expect(group.unresolvedTies).toEqual([
      { teamIds: [a, b] },
      { teamIds: [c, d] },
    ])
    expect(group.rows.every((row) => row.unresolvedTie)).toBe(true)
    expect(group.complete).toBe(true)
    expect(group.needsManualDecision).toBe(false)
  })

  it('returns null for a tournament that does not exist', () => {
    expect(
      getTournamentStandings(db, 999, { provisional: false }),
    ).toBeNull()
  })

  it('returns the tournament revision without bumping it', () => {
    const tournamentId = insertTournament()

    const initial = requireStandings(
      getTournamentStandings(db, tournamentId, { provisional: false }),
    )
    expect(initial.revision).toBe(0)

    db.update(tournaments)
      .set({ revision: 7 })
      .where(eq(tournaments.id, tournamentId))
      .run()

    const updated = requireStandings(
      getTournamentStandings(db, tournamentId, { provisional: false }),
    )
    expect(updated.revision).toBe(7)

    const row = db
      .select({ revision: tournaments.revision })
      .from(tournaments)
      .where(eq(tournaments.id, tournamentId))
      .get()
    expect(row).toEqual({ revision: 7 })
  })

  it('does not include a live match from another group provisionally', () => {
    const tournamentId = insertTournament()
    const groupA = insertGroupRow(tournamentId, 'Grupo A', 1)
    const a = insertTeamRow(tournamentId, 'Alfa', groupA)
    const b = insertTeamRow(tournamentId, 'Beta', groupA)
    insertMatchRow(tournamentId, {
      groupId: groupA,
      homeTeamId: a,
      awayTeamId: b,
      homeGoals: 1,
      awayGoals: 0,
    })

    const groupB = insertGroupRow(tournamentId, 'Grupo B', 2)
    const c = insertTeamRow(tournamentId, 'Gamma', groupB)
    const d = insertTeamRow(tournamentId, 'Delta', groupB)
    insertMatchRow(tournamentId, {
      groupId: groupB,
      homeTeamId: c,
      awayTeamId: d,
      status: 'live',
      homeGoals: 3,
      awayGoals: 0,
    })

    const result = requireStandings(
      getTournamentStandings(db, tournamentId, { provisional: true }),
    )
    const resultGroupA = findGroup(result, 'Grupo A')
    const resultGroupB = findGroup(result, 'Grupo B')

    expect(findRow(resultGroupA, a).played).toBe(1)
    expect(findRow(resultGroupA, b).played).toBe(1)
    expect(resultGroupA.rows.map((row) => row.team.id)).toEqual([a, b])
    expect(findRow(resultGroupB, c)).toMatchObject({
      played: 1,
      goalsFor: 3,
      points: 3,
    })
    expect(findRow(resultGroupB, d)).toMatchObject({
      played: 1,
      goalsAgainst: 3,
      points: 0,
    })
  })

  it('exposes only public DTO keys', () => {
    const tournamentId = insertTournament()
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    const a = insertTeamRow(tournamentId, 'Alfa', groupId, {
      captainEmail: 'captain@example.com',
      cycle: 'DAW',
      badgePath: '/badges/alfa.png',
      shirtColor: '#DC2626',
      tiebreakOverride: 1,
    })
    const b = insertTeamRow(tournamentId, 'Beta', groupId, {
      captainEmail: 'beta@example.com',
      cycle: 'ASIX',
      tiebreakOverride: 1,
    })
    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId: a,
      awayTeamId: b,
      homeGoals: 1,
      awayGoals: 1,
    })

    const result = requireStandings(
      getTournamentStandings(db, tournamentId, { provisional: false }),
    )

    expect(Object.keys(result).sort()).toEqual(['groups', 'revision'])

    const group = findGroup(result, 'Grupo A')
    expect(Object.keys(group).sort()).toEqual(GROUP_KEYS)
    expect(Object.keys(group.unresolvedTies[0] ?? {}).sort()).toEqual([
      'teamIds',
    ])

    for (const row of group.rows) {
      expect(Object.keys(row).sort()).toEqual(ROW_KEYS)
      expect(Object.keys(row.team).sort()).toEqual(TEAM_KEYS)
    }

    const serialized = JSON.stringify(result)
    expect(serialized).not.toContain('captainEmail')
    expect(serialized).not.toContain('tiebreakOverride')
    expect(serialized).not.toContain('cycle')
    expect(serialized).not.toContain('groupId')
    expect(serialized).not.toContain('tournamentId')
    expect(serialized).not.toContain('captain@example.com')
    expect(serialized).not.toContain('beta@example.com')
  })
})

function standingRow(teamId: number, position: number): StandingRow {
  return {
    teamId,
    position,
    played: 1,
    won: 0,
    drawn: 1,
    lost: 0,
    goalsFor: 1,
    goalsAgainst: 1,
    goalDifference: 0,
    points: 1,
    fouls: 0,
    unresolvedTie: false,
  }
}

describe('groupNeedsManualDecision', () => {
  it('needs a decision when a tie crosses the qualification cut', () => {
    expect(
      groupNeedsManualDecision(
        {
          rows: [standingRow(1, 1), standingRow(2, 2), standingRow(3, 3)],
          unresolvedTies: [{ teamIds: [1, 2] }],
          complete: true,
        },
        1,
      ),
    ).toBe(true)
  })

  it('does not need a decision when the tie is entirely inside the cut', () => {
    expect(
      groupNeedsManualDecision(
        {
          rows: [standingRow(1, 1), standingRow(2, 2), standingRow(3, 3)],
          unresolvedTies: [{ teamIds: [1, 2] }],
          complete: true,
        },
        2,
      ),
    ).toBe(false)
  })

  it('does not need a decision when the tie is entirely outside the cut', () => {
    expect(
      groupNeedsManualDecision(
        {
          rows: [standingRow(1, 1), standingRow(2, 2), standingRow(3, 3)],
          unresolvedTies: [{ teamIds: [2, 3] }],
          complete: true,
        },
        1,
      ),
    ).toBe(false)
  })

  it('does not need a decision when the group is incomplete', () => {
    expect(
      groupNeedsManualDecision(
        {
          rows: [standingRow(1, 1), standingRow(2, 2)],
          unresolvedTies: [{ teamIds: [1, 2] }],
          complete: false,
        },
        1,
      ),
    ).toBe(false)
  })

  it('does not need a decision without unresolved ties', () => {
    expect(
      groupNeedsManualDecision(
        {
          rows: [standingRow(1, 1), standingRow(2, 2)],
          unresolvedTies: [],
          complete: true,
        },
        1,
      ),
    ).toBe(false)
  })
})
