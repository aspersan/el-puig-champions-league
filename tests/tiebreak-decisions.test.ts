import { asc, eq } from 'drizzle-orm'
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
  chooseTieWinner,
  clearTiebreakDecisions,
} from '../server/services/tiebreak-decisions'
import {
  getTournamentStandings,
  type GroupStandingsDto,
  type StandingsRowDto,
  type TournamentStandingsDto,
} from '../server/services/tournament-standings'
import {
  createTestDatabase,
  destroyTestDatabase,
  type TestDatabase,
} from './helpers/database'

let testDatabase: TestDatabase
let db: TestDatabase['db']
let nextMatchOrder: number

const OLD_UPDATED_AT = '2026-01-01T00:00:00.000Z'

const TIEBREAKERS_WITHOUT_MANUAL = [
  'points',
  'head_to_head',
  'goal_difference',
  'goals_for',
  'fair_play',
]

const TIEBREAKERS_WITH_MANUAL_NOT_LAST = [
  'points',
  'manual',
  'goal_difference',
]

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

interface TwoWayFixture {
  tournamentId: number
  groupId: number
  matchId: number
  teamIds: { a: number; b: number }
}

interface TeamOverrides {
  a?: Partial<NewTeam>
  b?: Partial<NewTeam>
}

function createTwoWayTieFixture(
  tournamentOverrides: Partial<NewTournament> = {},
  teamOverrides: TeamOverrides = {},
): TwoWayFixture {
  const tournamentId = insertTournament({
    qualifiersPerGroup: 1,
    ...tournamentOverrides,
  })
  const groupId = insertGroupRow(tournamentId, 'Grupo A')
  const a = insertTeamRow(tournamentId, 'Alfa', groupId, teamOverrides.a)
  const b = insertTeamRow(tournamentId, 'Beta', groupId, teamOverrides.b)
  const matchId = insertMatchRow(tournamentId, {
    groupId,
    homeTeamId: a,
    awayTeamId: b,
    homeGoals: 1,
    awayGoals: 1,
  })

  return { tournamentId, groupId, matchId, teamIds: { a, b } }
}

interface ThreeWayFixture {
  tournamentId: number
  groupId: number
  teamIds: { a: number; b: number; c: number }
}

function createThreeWayTieFixture(): ThreeWayFixture {
  const tournamentId = insertTournament({ qualifiersPerGroup: 2 })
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

  return { tournamentId, groupId, teamIds: { a, b, c } }
}

interface AdjacentTiesFixture {
  tournamentId: number
  groupId: number
  teamIds: { a: number; b: number; c: number; d: number }
}

function createAdjacentTiesFixture(): AdjacentTiesFixture {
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

  return { tournamentId, groupId, teamIds: { a, b, c, d } }
}

function requireStandings(
  result: TournamentStandingsDto | null,
): TournamentStandingsDto {
  if (result === null) {
    throw new Error('Expected standings to exist')
  }

  return result
}

function readStandings(
  tournamentId: number,
  provisional = false,
): TournamentStandingsDto {
  return requireStandings(
    getTournamentStandings(db, tournamentId, { provisional }),
  )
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

function readGroup(
  tournamentId: number,
  name = 'Grupo A',
  provisional = false,
): GroupStandingsDto {
  return findGroup(readStandings(tournamentId, provisional), name)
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

function markUpdatedAtOld(tournamentId: number): void {
  db.update(tournaments)
    .set({ updatedAt: OLD_UPDATED_AT })
    .where(eq(tournaments.id, tournamentId))
    .run()
}

function readTournamentState(tournamentId: number) {
  return {
    tournament: db
      .select()
      .from(tournaments)
      .where(eq(tournaments.id, tournamentId))
      .get(),
    teams: db
      .select()
      .from(teams)
      .where(eq(teams.tournamentId, tournamentId))
      .orderBy(asc(teams.id))
      .all(),
  }
}

function readRevision(tournamentId: number): number {
  const row = db
    .select({ revision: tournaments.revision })
    .from(tournaments)
    .where(eq(tournaments.id, tournamentId))
    .get()

  if (row === undefined) {
    throw new Error(`Expected tournament ${tournamentId} to exist`)
  }

  return row.revision
}

function readOverride(teamId: number): number | null {
  const row = db
    .select({ tiebreakOverride: teams.tiebreakOverride })
    .from(teams)
    .where(eq(teams.id, teamId))
    .get()

  if (row === undefined) {
    throw new Error(`Expected team ${teamId} to exist`)
  }

  return row.tiebreakOverride
}

function setOverride(teamId: number, value: number | null): void {
  db.update(teams)
    .set({ tiebreakOverride: value })
    .where(eq(teams.id, teamId))
    .run()
}

function setMatchResult(
  matchId: number,
  homeGoals: number,
  awayGoals: number,
): void {
  db.update(matches)
    .set({ homeGoals, awayGoals })
    .where(eq(matches.id, matchId))
    .run()
}

function rowTeamIds(group: GroupStandingsDto): number[] {
  return group.rows.map((row) => row.team.id)
}

describe('chooseTieWinner', () => {
  it('decides a two-way tie and clears needsManualDecision', () => {
    const { tournamentId, groupId, teamIds } = createTwoWayTieFixture()
    markUpdatedAtOld(tournamentId)

    const before = readGroup(tournamentId)
    expect(before.complete).toBe(true)
    expect(before.unresolvedTies).toEqual([{ teamIds: [teamIds.a, teamIds.b] }])
    expect(before.needsManualDecision).toBe(true)

    const result = chooseTieWinner(db, tournamentId, groupId, teamIds.b)

    expect(result).toEqual({
      status: 'chosen',
      tiebreakOverride: 1,
      revision: 1,
    })
    expect(readRevision(tournamentId)).toBe(1)
    expect(readOverride(teamIds.a)).toBeNull()
    expect(readOverride(teamIds.b)).toBe(1)

    const after = readGroup(tournamentId)
    expect(rowTeamIds(after)).toEqual([teamIds.b, teamIds.a])
    expect(after.rows.map((row) => row.position)).toEqual([1, 2])
    expect(after.unresolvedTies).toEqual([])
    expect(after.rows.every((row) => !row.unresolvedTie)).toBe(true)
    expect(after.needsManualDecision).toBe(false)

    const tournament = db
      .select({ updatedAt: tournaments.updatedAt })
      .from(tournaments)
      .where(eq(tournaments.id, tournamentId))
      .get()
    expect(tournament?.updatedAt).not.toBe(OLD_UPDATED_AT)
  })

  it('repeats a three-way decision until every team is separated', () => {
    const { tournamentId, groupId, teamIds } = createThreeWayTieFixture()

    const initial = readGroup(tournamentId)
    expect(initial.unresolvedTies).toEqual([
      { teamIds: [teamIds.a, teamIds.b, teamIds.c] },
    ])
    expect(initial.needsManualDecision).toBe(true)

    expect(chooseTieWinner(db, tournamentId, groupId, teamIds.b)).toEqual({
      status: 'chosen',
      tiebreakOverride: 1,
      revision: 1,
    })

    const afterFirst = readGroup(tournamentId)
    expect(rowTeamIds(afterFirst)).toEqual([
      teamIds.b,
      teamIds.a,
      teamIds.c,
    ])
    expect(afterFirst.unresolvedTies).toEqual([
      { teamIds: [teamIds.a, teamIds.c] },
    ])
    expect(afterFirst.needsManualDecision).toBe(true)
    expect(readOverride(teamIds.b)).toBe(1)
    expect(readOverride(teamIds.a)).toBeNull()
    expect(readOverride(teamIds.c)).toBeNull()

    expect(chooseTieWinner(db, tournamentId, groupId, teamIds.a)).toEqual({
      status: 'chosen',
      tiebreakOverride: 2,
      revision: 2,
    })

    const afterSecond = readGroup(tournamentId)
    expect(rowTeamIds(afterSecond)).toEqual([
      teamIds.b,
      teamIds.a,
      teamIds.c,
    ])
    expect(afterSecond.unresolvedTies).toEqual([])
    expect(afterSecond.needsManualDecision).toBe(false)
    expect(readOverride(teamIds.b)).toBe(1)
    expect(readOverride(teamIds.a)).toBe(2)
    expect(readOverride(teamIds.c)).toBeNull()
  })

  it('allows choosing the bottom team first and numbers overrides monotonically', () => {
    const { tournamentId, groupId, teamIds } = createThreeWayTieFixture()

    expect(chooseTieWinner(db, tournamentId, groupId, teamIds.c)).toEqual({
      status: 'chosen',
      tiebreakOverride: 1,
      revision: 1,
    })
    expect(rowTeamIds(readGroup(tournamentId))).toEqual([
      teamIds.c,
      teamIds.a,
      teamIds.b,
    ])

    expect(chooseTieWinner(db, tournamentId, groupId, teamIds.b)).toEqual({
      status: 'chosen',
      tiebreakOverride: 2,
      revision: 2,
    })

    const group = readGroup(tournamentId)
    expect(rowTeamIds(group)).toEqual([teamIds.c, teamIds.b, teamIds.a])
    expect(group.unresolvedTies).toEqual([])
    expect(readOverride(teamIds.c)).toBe(1)
    expect(readOverride(teamIds.b)).toBe(2)
    expect(readOverride(teamIds.a)).toBeNull()
  })

  it('returns tournament_not_found and writes nothing', () => {
    const { tournamentId, groupId, teamIds } = createTwoWayTieFixture()
    setOverride(teamIds.a, 2)
    setOverride(teamIds.b, 2)
    markUpdatedAtOld(tournamentId)
    const before = readTournamentState(tournamentId)

    expect(chooseTieWinner(db, 999, groupId, teamIds.a)).toEqual({
      status: 'tournament_not_found',
    })
    expect(readTournamentState(tournamentId)).toEqual(before)
  })

  it('returns group_not_found for a missing group and for another tournament group', () => {
    const { tournamentId, teamIds } = createTwoWayTieFixture()
    setOverride(teamIds.a, 2)
    setOverride(teamIds.b, 2)

    const otherTournamentId = insertTournament({ name: 'Otro torneo' })
    const otherGroupId = insertGroupRow(otherTournamentId, 'Grupo A')
    const otherTeamId = insertTeamRow(
      otherTournamentId,
      'Epsilon',
      otherGroupId,
    )
    insertMatchRow(otherTournamentId, {
      groupId: otherGroupId,
      homeTeamId: otherTeamId,
      awayTeamId: insertTeamRow(
        otherTournamentId,
        'Zeta',
        otherGroupId,
      ),
      homeGoals: 1,
      awayGoals: 1,
    })

    markUpdatedAtOld(tournamentId)
    markUpdatedAtOld(otherTournamentId)
    const before = readTournamentState(tournamentId)
    const otherBefore = readTournamentState(otherTournamentId)

    expect(chooseTieWinner(db, tournamentId, 99999, teamIds.a)).toEqual({
      status: 'group_not_found',
    })
    expect(
      chooseTieWinner(db, tournamentId, otherGroupId, teamIds.a),
    ).toEqual({ status: 'group_not_found' })

    expect(readTournamentState(tournamentId)).toEqual(before)
    expect(readTournamentState(otherTournamentId)).toEqual(otherBefore)
    expect(readRevision(tournamentId)).toBe(0)
  })

  it('returns team_not_found for a missing team and for another tournament team', () => {
    const { tournamentId, groupId, teamIds } = createTwoWayTieFixture()
    setOverride(teamIds.a, 2)
    setOverride(teamIds.b, 2)

    const otherTournamentId = insertTournament({ name: 'Otro torneo' })
    const otherGroupId = insertGroupRow(otherTournamentId, 'Grupo A')
    const otherTeamId = insertTeamRow(
      otherTournamentId,
      'Epsilon',
      otherGroupId,
    )

    markUpdatedAtOld(tournamentId)
    markUpdatedAtOld(otherTournamentId)
    const before = readTournamentState(tournamentId)
    const otherBefore = readTournamentState(otherTournamentId)

    expect(chooseTieWinner(db, tournamentId, groupId, 99999)).toEqual({
      status: 'team_not_found',
    })
    expect(
      chooseTieWinner(db, tournamentId, groupId, otherTeamId),
    ).toEqual({ status: 'team_not_found' })

    expect(readTournamentState(tournamentId)).toEqual(before)
    expect(readTournamentState(otherTournamentId)).toEqual(otherBefore)
    expect(readRevision(tournamentId)).toBe(0)
  })

  it('returns team_not_in_group for unassigned teams and teams in another group', () => {
    const { tournamentId, groupId, teamIds } = createTwoWayTieFixture()
    setOverride(teamIds.a, 2)
    setOverride(teamIds.b, 2)

    const otherGroupId = insertGroupRow(tournamentId, 'Grupo B', 2)
    const inOtherGroup = insertTeamRow(
      tournamentId,
      'Gamma',
      otherGroupId,
    )
    const unassigned = insertTeamRow(tournamentId, 'Delta', null)

    markUpdatedAtOld(tournamentId)
    const before = readTournamentState(tournamentId)

    expect(
      chooseTieWinner(db, tournamentId, groupId, inOtherGroup),
    ).toEqual({ status: 'team_not_in_group' })
    expect(chooseTieWinner(db, tournamentId, groupId, unassigned)).toEqual({
      status: 'team_not_in_group',
    })

    expect(readTournamentState(tournamentId)).toEqual(before)
    expect(readRevision(tournamentId)).toBe(0)
  })

  it('returns group_not_complete for groups without matches or with pending matches', () => {
    const tournamentId = insertTournament()

    const noMatchesGroup = insertGroupRow(tournamentId, 'Sin partidos', 1)
    const n1 = insertTeamRow(tournamentId, 'N1', noMatchesGroup)
    insertTeamRow(tournamentId, 'N2', noMatchesGroup)

    const scheduledGroup = insertGroupRow(tournamentId, 'Programado', 2)
    const p1 = insertTeamRow(tournamentId, 'P1', scheduledGroup)
    const p2 = insertTeamRow(tournamentId, 'P2', scheduledGroup)
    insertMatchRow(tournamentId, {
      groupId: scheduledGroup,
      homeTeamId: p1,
      awayTeamId: p2,
      status: 'scheduled',
    })

    const liveGroup = insertGroupRow(tournamentId, 'En directo', 3)
    const l1 = insertTeamRow(tournamentId, 'L1', liveGroup)
    const l2 = insertTeamRow(tournamentId, 'L2', liveGroup)
    insertMatchRow(tournamentId, {
      groupId: liveGroup,
      homeTeamId: l1,
      awayTeamId: l2,
      status: 'live',
    })

    setOverride(n1, 2)
    markUpdatedAtOld(tournamentId)
    const before = readTournamentState(tournamentId)

    const cases = [
      { groupId: noMatchesGroup, teamId: n1 },
      { groupId: scheduledGroup, teamId: p1 },
      { groupId: liveGroup, teamId: l1 },
    ]

    for (const testCase of cases) {
      expect(
        chooseTieWinner(
          db,
          tournamentId,
          testCase.groupId,
          testCase.teamId,
        ),
      ).toEqual({ status: 'group_not_complete' })
      expect(readTournamentState(tournamentId)).toEqual(before)
    }

    expect(readRevision(tournamentId)).toBe(0)
  })

  it('returns no_unresolved_tie for a complete group without ties', () => {
    const tournamentId = insertTournament()
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    const a = insertTeamRow(tournamentId, 'Alfa', groupId)
    const b = insertTeamRow(tournamentId, 'Beta', groupId)
    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId: a,
      awayTeamId: b,
      homeGoals: 2,
      awayGoals: 0,
    })
    setOverride(b, 3)
    markUpdatedAtOld(tournamentId)
    const before = readTournamentState(tournamentId)

    expect(readGroup(tournamentId).unresolvedTies).toEqual([])
    expect(chooseTieWinner(db, tournamentId, groupId, a)).toEqual({
      status: 'no_unresolved_tie',
    })
    expect(readTournamentState(tournamentId)).toEqual(before)
    expect(readRevision(tournamentId)).toBe(0)
  })

  it('returns manual_tiebreak_not_configured when manual is missing', () => {
    const { tournamentId, groupId, teamIds } = createTwoWayTieFixture({
      tiebreakers: JSON.stringify(TIEBREAKERS_WITHOUT_MANUAL),
    })
    setOverride(teamIds.a, 2)
    setOverride(teamIds.b, 2)
    markUpdatedAtOld(tournamentId)
    const before = readTournamentState(tournamentId)

    expect(readGroup(tournamentId).unresolvedTies).toEqual([
      { teamIds: [teamIds.a, teamIds.b] },
    ])
    expect(chooseTieWinner(db, tournamentId, groupId, teamIds.a)).toEqual({
      status: 'manual_tiebreak_not_configured',
    })
    expect(readTournamentState(tournamentId)).toEqual(before)
    expect(readRevision(tournamentId)).toBe(0)
  })

  it('returns manual_tiebreak_not_configured when manual is not the last criterion', () => {
    const { tournamentId, groupId, teamIds } = createTwoWayTieFixture({
      tiebreakers: JSON.stringify(TIEBREAKERS_WITH_MANUAL_NOT_LAST),
    })
    setOverride(teamIds.a, 2)
    setOverride(teamIds.b, 2)
    markUpdatedAtOld(tournamentId)
    const before = readTournamentState(tournamentId)

    expect(readGroup(tournamentId).unresolvedTies).toEqual([
      { teamIds: [teamIds.a, teamIds.b] },
    ])
    expect(chooseTieWinner(db, tournamentId, groupId, teamIds.a)).toEqual({
      status: 'manual_tiebreak_not_configured',
    })
    expect(readTournamentState(tournamentId)).toEqual(before)
    expect(readRevision(tournamentId)).toBe(0)
  })

  it('rejects a provisional-only tie because the group is not complete', () => {
    const tournamentId = insertTournament({ qualifiersPerGroup: 1 })
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    const a = insertTeamRow(tournamentId, 'Alfa', groupId)
    const b = insertTeamRow(tournamentId, 'Beta', groupId)
    const c = insertTeamRow(tournamentId, 'Gamma', groupId)

    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId: a,
      awayTeamId: c,
      homeGoals: 2,
      awayGoals: 0,
    })
    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId: b,
      awayTeamId: c,
      status: 'live',
      homeGoals: 2,
      awayGoals: 0,
    })
    setOverride(c, 4)
    markUpdatedAtOld(tournamentId)
    const before = readTournamentState(tournamentId)

    const provisional = readGroup(tournamentId, 'Grupo A', true)
    expect(provisional.complete).toBe(false)
    expect(provisional.unresolvedTies).toEqual([
      { teamIds: [a, b] },
    ])

    const definitive = readGroup(tournamentId)
    expect(definitive.unresolvedTies).toEqual([])

    expect(chooseTieWinner(db, tournamentId, groupId, a)).toEqual({
      status: 'group_not_complete',
    })
    expect(readTournamentState(tournamentId)).toEqual(before)
    expect(readRevision(tournamentId)).toBe(0)
  })

  it('returns no_unresolved_tie when choosing the already decided team again', () => {
    const { tournamentId, groupId, teamIds } = createTwoWayTieFixture()

    expect(chooseTieWinner(db, tournamentId, groupId, teamIds.b)).toEqual({
      status: 'chosen',
      tiebreakOverride: 1,
      revision: 1,
    })

    const afterDecision = readTournamentState(tournamentId)

    expect(chooseTieWinner(db, tournamentId, groupId, teamIds.b)).toEqual({
      status: 'no_unresolved_tie',
    })
    expect(readTournamentState(tournamentId)).toEqual(afterDecision)
    expect(readRevision(tournamentId)).toBe(1)
    expect(readOverride(teamIds.b)).toBe(1)
  })

  it('clears stale equal overrides inside the tie before assigning a new one', () => {
    const { tournamentId, groupId, teamIds } = createTwoWayTieFixture()
    setOverride(teamIds.a, 1)
    setOverride(teamIds.b, 1)

    expect(readGroup(tournamentId).unresolvedTies).toEqual([
      { teamIds: [teamIds.a, teamIds.b] },
    ])

    expect(chooseTieWinner(db, tournamentId, groupId, teamIds.b)).toEqual({
      status: 'chosen',
      tiebreakOverride: 1,
      revision: 1,
    })

    const group = readGroup(tournamentId)
    expect(rowTeamIds(group)).toEqual([teamIds.b, teamIds.a])
    expect(group.unresolvedTies).toEqual([])
    expect(readOverride(teamIds.a)).toBeNull()
    expect(readOverride(teamIds.b)).toBe(1)
  })
})

describe('clearTiebreakDecisions', () => {
  it('restores a two-way tie and counts the cleared overrides', () => {
    const { tournamentId, groupId, teamIds } = createTwoWayTieFixture()

    expect(chooseTieWinner(db, tournamentId, groupId, teamIds.b)).toEqual({
      status: 'chosen',
      tiebreakOverride: 1,
      revision: 1,
    })

    expect(clearTiebreakDecisions(db, tournamentId, groupId)).toEqual({
      status: 'cleared',
      count: 1,
      revision: 2,
    })

    expect(readRevision(tournamentId)).toBe(2)
    expect(readOverride(teamIds.a)).toBeNull()
    expect(readOverride(teamIds.b)).toBeNull()

    const group = readGroup(tournamentId)
    expect(rowTeamIds(group)).toEqual([teamIds.a, teamIds.b])
    expect(group.unresolvedTies).toEqual([
      { teamIds: [teamIds.a, teamIds.b] },
    ])
    expect(group.needsManualDecision).toBe(true)
  })

  it('restores a three-way tie after repeated decisions', () => {
    const { tournamentId, groupId, teamIds } = createThreeWayTieFixture()

    expect(chooseTieWinner(db, tournamentId, groupId, teamIds.b)).toEqual({
      status: 'chosen',
      tiebreakOverride: 1,
      revision: 1,
    })
    expect(chooseTieWinner(db, tournamentId, groupId, teamIds.a)).toEqual({
      status: 'chosen',
      tiebreakOverride: 2,
      revision: 2,
    })

    expect(clearTiebreakDecisions(db, tournamentId, groupId)).toEqual({
      status: 'cleared',
      count: 2,
      revision: 3,
    })

    expect(readRevision(tournamentId)).toBe(3)
    expect(readOverride(teamIds.a)).toBeNull()
    expect(readOverride(teamIds.b)).toBeNull()
    expect(readOverride(teamIds.c)).toBeNull()

    const group = readGroup(tournamentId)
    expect(rowTeamIds(group)).toEqual([
      teamIds.a,
      teamIds.b,
      teamIds.c,
    ])
    expect(group.unresolvedTies).toEqual([
      { teamIds: [teamIds.a, teamIds.b, teamIds.c] },
    ])
    expect(group.needsManualDecision).toBe(true)
  })

  it('does not write or bump when there is nothing to clear', () => {
    const { tournamentId, groupId } = createTwoWayTieFixture()

    db.update(tournaments)
      .set({ revision: 7 })
      .where(eq(tournaments.id, tournamentId))
      .run()
    markUpdatedAtOld(tournamentId)
    const before = readTournamentState(tournamentId)

    expect(clearTiebreakDecisions(db, tournamentId, groupId)).toEqual({
      status: 'cleared',
      count: 0,
      revision: 7,
    })
    expect(readTournamentState(tournamentId)).toEqual(before)
  })

  it('only clears overrides of the requested group', () => {
    const tournamentId = insertTournament()
    const groupA = insertGroupRow(tournamentId, 'Grupo A', 1)
    const a = insertTeamRow(tournamentId, 'Alfa', groupA)
    const b = insertTeamRow(tournamentId, 'Beta', groupA)

    const groupB = insertGroupRow(tournamentId, 'Grupo B', 2)
    const c = insertTeamRow(tournamentId, 'Gamma', groupB)
    const d = insertTeamRow(tournamentId, 'Delta', groupB)

    const otherTournamentId = insertTournament({ name: 'Otro torneo' })
    const otherGroupId = insertGroupRow(otherTournamentId, 'Grupo A')
    const e = insertTeamRow(otherTournamentId, 'Epsilon', otherGroupId)

    setOverride(a, 1)
    setOverride(b, 2)
    setOverride(c, 3)
    setOverride(e, 4)
    markUpdatedAtOld(tournamentId)
    markUpdatedAtOld(otherTournamentId)
    const otherBefore = readTournamentState(otherTournamentId)

    expect(clearTiebreakDecisions(db, tournamentId, groupA)).toEqual({
      status: 'cleared',
      count: 2,
      revision: 1,
    })

    expect(readOverride(a)).toBeNull()
    expect(readOverride(b)).toBeNull()
    expect(readOverride(c)).toBe(3)
    expect(readOverride(d)).toBeNull()
    expect(readOverride(e)).toBe(4)
    expect(readRevision(tournamentId)).toBe(1)
    expect(readTournamentState(otherTournamentId)).toEqual(otherBefore)
    expect(readRevision(otherTournamentId)).toBe(0)
  })

  it('returns clear errors without writing or bumping', () => {
    const tournamentId = insertTournament()
    const groupA = insertGroupRow(tournamentId, 'Grupo A', 1)
    const a = insertTeamRow(tournamentId, 'Alfa', groupA)
    setOverride(a, 1)

    const otherTournamentId = insertTournament({ name: 'Otro torneo' })
    const otherGroupId = insertGroupRow(otherTournamentId, 'Grupo A')
    const otherTeamId = insertTeamRow(
      otherTournamentId,
      'Epsilon',
      otherGroupId,
    )
    setOverride(otherTeamId, 2)

    markUpdatedAtOld(tournamentId)
    markUpdatedAtOld(otherTournamentId)
    const before = readTournamentState(tournamentId)
    const otherBefore = readTournamentState(otherTournamentId)

    expect(clearTiebreakDecisions(db, 999, groupA)).toEqual({
      status: 'tournament_not_found',
    })
    expect(clearTiebreakDecisions(db, tournamentId, 99999)).toEqual({
      status: 'group_not_found',
    })
    expect(
      clearTiebreakDecisions(db, tournamentId, otherGroupId),
    ).toEqual({ status: 'group_not_found' })

    expect(readTournamentState(tournamentId)).toEqual(before)
    expect(readTournamentState(otherTournamentId)).toEqual(otherBefore)
    expect(readRevision(tournamentId)).toBe(0)
    expect(readRevision(otherTournamentId)).toBe(0)
  })

  it('bumps exactly once per successful change and never on errors or no-ops', () => {
    const { tournamentId, groupId, teamIds } = createTwoWayTieFixture()

    expect(chooseTieWinner(db, 999, groupId, teamIds.a)).toEqual({
      status: 'tournament_not_found',
    })
    expect(readRevision(tournamentId)).toBe(0)

    expect(chooseTieWinner(db, tournamentId, groupId, teamIds.a)).toEqual({
      status: 'chosen',
      tiebreakOverride: 1,
      revision: 1,
    })
    expect(readRevision(tournamentId)).toBe(1)

    expect(chooseTieWinner(db, tournamentId, groupId, teamIds.a)).toEqual({
      status: 'no_unresolved_tie',
    })
    expect(readRevision(tournamentId)).toBe(1)

    expect(clearTiebreakDecisions(db, tournamentId, groupId)).toEqual({
      status: 'cleared',
      count: 1,
      revision: 2,
    })
    expect(readRevision(tournamentId)).toBe(2)

    expect(clearTiebreakDecisions(db, tournamentId, groupId)).toEqual({
      status: 'cleared',
      count: 0,
      revision: 2,
    })
    expect(readRevision(tournamentId)).toBe(2)

    expect(clearTiebreakDecisions(db, tournamentId, 99999)).toEqual({
      status: 'group_not_found',
    })
    expect(readRevision(tournamentId)).toBe(2)
  })
})

describe('stale and adjacent overrides', () => {
  it('keeps a stale override until it is explicitly cleared', () => {
    const { tournamentId, groupId, matchId, teamIds } =
      createTwoWayTieFixture()

    expect(chooseTieWinner(db, tournamentId, groupId, teamIds.a)).toEqual({
      status: 'chosen',
      tiebreakOverride: 1,
      revision: 1,
    })
    expect(rowTeamIds(readGroup(tournamentId))).toEqual([
      teamIds.a,
      teamIds.b,
    ])

    setMatchResult(matchId, 0, 5)

    const afterComeback = readGroup(tournamentId)
    expect(rowTeamIds(afterComeback)).toEqual([teamIds.b, teamIds.a])
    expect(afterComeback.unresolvedTies).toEqual([])
    expect(afterComeback.needsManualDecision).toBe(false)
    expect(readOverride(teamIds.a)).toBe(1)
    expect(readRevision(tournamentId)).toBe(1)

    setMatchResult(matchId, 1, 1)

    const restored = readGroup(tournamentId)
    expect(rowTeamIds(restored)).toEqual([teamIds.a, teamIds.b])
    expect(restored.unresolvedTies).toEqual([])
    expect(restored.needsManualDecision).toBe(false)
    expect(readOverride(teamIds.a)).toBe(1)

    expect(clearTiebreakDecisions(db, tournamentId, groupId)).toEqual({
      status: 'cleared',
      count: 1,
      revision: 2,
    })

    const afterClear = readGroup(tournamentId)
    expect(afterClear.unresolvedTies).toEqual([
      { teamIds: [teamIds.a, teamIds.b] },
    ])
    expect(afterClear.needsManualDecision).toBe(true)
    expect(readOverride(teamIds.a)).toBeNull()
  })

  it('decides adjacent ties independently and clears both', () => {
    const { tournamentId, groupId, teamIds } = createAdjacentTiesFixture()

    const initial = readGroup(tournamentId)
    expect(initial.unresolvedTies).toEqual([
      { teamIds: [teamIds.a, teamIds.b] },
      { teamIds: [teamIds.c, teamIds.d] },
    ])

    expect(chooseTieWinner(db, tournamentId, groupId, teamIds.c)).toEqual({
      status: 'chosen',
      tiebreakOverride: 1,
      revision: 1,
    })

    const afterLower = readGroup(tournamentId)
    expect(afterLower.unresolvedTies).toEqual([
      { teamIds: [teamIds.a, teamIds.b] },
    ])
    expect(findRow(afterLower, teamIds.c).position).toBe(3)
    expect(readOverride(teamIds.c)).toBe(1)

    expect(chooseTieWinner(db, tournamentId, groupId, teamIds.a)).toEqual({
      status: 'chosen',
      tiebreakOverride: 2,
      revision: 2,
    })

    const afterUpper = readGroup(tournamentId)
    expect(rowTeamIds(afterUpper)).toEqual([
      teamIds.a,
      teamIds.b,
      teamIds.c,
      teamIds.d,
    ])
    expect(afterUpper.unresolvedTies).toEqual([])
    expect(readOverride(teamIds.a)).toBe(2)
    expect(readOverride(teamIds.b)).toBeNull()
    expect(readOverride(teamIds.c)).toBe(1)
    expect(readOverride(teamIds.d)).toBeNull()

    expect(clearTiebreakDecisions(db, tournamentId, groupId)).toEqual({
      status: 'cleared',
      count: 2,
      revision: 3,
    })

    const afterClear = readGroup(tournamentId)
    expect(afterClear.unresolvedTies).toEqual([
      { teamIds: [teamIds.a, teamIds.b] },
      { teamIds: [teamIds.c, teamIds.d] },
    ])
    expect(readOverride(teamIds.a)).toBeNull()
    expect(readOverride(teamIds.b)).toBeNull()
    expect(readOverride(teamIds.c)).toBeNull()
    expect(readOverride(teamIds.d)).toBeNull()
  })
})

describe('standings privacy', () => {
  it('does not expose tiebreak overrides, captain emails or cycles after deciding', () => {
    const { tournamentId, groupId, teamIds } = createTwoWayTieFixture(
      {},
      {
        a: {
          captainEmail: 'captain@example.com',
          cycle: 'DAW',
          badgePath: '/badges/alfa.png',
          shirtColor: '#DC2626',
        },
        b: {
          captainEmail: 'beta@example.com',
          cycle: 'ASIX',
        },
      },
    )

    expect(chooseTieWinner(db, tournamentId, groupId, teamIds.a)).toEqual({
      status: 'chosen',
      tiebreakOverride: 1,
      revision: 1,
    })

    const result = readStandings(tournamentId)
    const group = findGroup(result, 'Grupo A')

    expect(rowTeamIds(group)).toEqual([teamIds.a, teamIds.b])

    for (const row of group.rows) {
      expect(Object.keys(row.team).sort()).toEqual([
        'badgePath',
        'id',
        'name',
        'shirtColor',
      ])
      expect(row).not.toHaveProperty('tiebreakOverride')
      expect(row.team).not.toHaveProperty('captainEmail')
      expect(row.team).not.toHaveProperty('cycle')
      expect(row.team).not.toHaveProperty('tiebreakOverride')
    }

    const serialized = JSON.stringify(result)
    expect(serialized).not.toContain('tiebreakOverride')
    expect(serialized).not.toContain('captainEmail')
    expect(serialized).not.toContain('cycle')
    expect(serialized).not.toContain('captain@example.com')
    expect(serialized).not.toContain('beta@example.com')
  })
})
