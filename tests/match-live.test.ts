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
import type { MatchDto } from '../server/services/calendar'
import { updateMatch } from '../server/services/match-editing'
import {
  adjustMatchCounter,
  finishMatch,
  getLiveState,
  reopenMatch,
  startMatch,
  unstartMatch,
  type AdjustMatchCounterResult,
  type FinishMatchResult,
  type MatchCounter,
  type MatchSide,
  type ReopenMatchResult,
  type StartMatchResult,
  type UnstartMatchResult,
} from '../server/services/match-live'
import {
  createTestDatabase,
  destroyTestDatabase,
  type TestDatabase,
} from './helpers/database'

let testDatabase: TestDatabase
let db: TestDatabase['db']

const OLD_UPDATED_AT = '2026-01-01T00:00:00.000Z'
const STARTED_AT = '2026-12-18T09:00:00.000Z'
const FINISHED_AT = '2026-12-18T10:30:00.000Z'

const MATCH_DTO_KEYS = [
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
]

const TEAM_DTO_KEYS = ['badgePath', 'id', 'name', 'shirtColor']

const COUNTER_SIDES = [
  ['goals', 'home'],
  ['goals', 'away'],
  ['fouls', 'home'],
  ['fouls', 'away'],
] as const satisfies readonly (readonly [MatchCounter, MatchSide])[]

const KNOCKOUT_STAGES = [
  'quarterfinal',
  'semifinal',
  'third_place',
  'final',
] as const

const COUNTER_FIELD = {
  goals: { home: 'homeGoals', away: 'awayGoals' },
  fouls: { home: 'homeFouls', away: 'awayFouls' },
} as const

beforeEach(() => {
  testDatabase = createTestDatabase()
  db = testDatabase.db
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

interface MatchOptions {
  stage?: NewMatch['stage']
  groupId?: number | null
  roundNumber?: number | null
  matchOrder?: number
  homeTeamId?: number | null
  awayTeamId?: number | null
  homeLabel?: string | null
  awayLabel?: string | null
  scheduledAt?: string | null
  startedAt?: string | null
  finishedAt?: string | null
  status?: NewMatch['status']
  homeGoals?: number
  awayGoals?: number
  homeFouls?: number
  awayFouls?: number
}

function insertMatchRow(
  tournamentId: number,
  options: MatchOptions = {},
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
      startedAt: options.startedAt ?? null,
      finishedAt: options.finishedAt ?? null,
      status: options.status ?? 'scheduled',
      homeGoals: options.homeGoals ?? 0,
      awayGoals: options.awayGoals ?? 0,
      homeFouls: options.homeFouls ?? 0,
      awayFouls: options.awayFouls ?? 0,
    })
    .returning({ id: matches.id })
    .get()

  if (row === undefined) {
    throw new Error('Expected the match to be inserted')
  }

  return row.id
}

interface MatchFixture {
  tournamentId: number
  groupId: number
  homeTeamId: number
  awayTeamId: number
  matchId: number
}

function createMatchFixture(
  matchOverrides: MatchOptions = {},
  tournamentOverrides: Partial<NewTournament> = {},
): MatchFixture {
  const tournamentId = insertTournament(tournamentOverrides)
  const groupId = insertGroupRow(tournamentId, 'Grupo A')
  const homeTeamId = insertTeamRow(tournamentId, 'Alfa', { groupId })
  const awayTeamId = insertTeamRow(tournamentId, 'Beta', { groupId })
  const matchId = insertMatchRow(tournamentId, {
    groupId,
    roundNumber: 1,
    matchOrder: 1,
    homeTeamId,
    awayTeamId,
    ...matchOverrides,
  })

  return { tournamentId, groupId, homeTeamId, awayTeamId, matchId }
}

function getMatchRow(matchId: number) {
  return db.select().from(matches).where(eq(matches.id, matchId)).get()
}

function requireMatchRow(matchId: number) {
  const row = getMatchRow(matchId)

  if (row === undefined) {
    throw new Error('Expected the match row to exist')
  }

  return row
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

function requireTournamentRow(
  tournamentId: number,
): { revision: number; updatedAt: string } {
  const row = getTournamentRow(tournamentId)

  if (row === undefined) {
    throw new Error('Expected the tournament row to exist')
  }

  return row
}

function readState(tournamentId: number, matchId: number) {
  return {
    match: requireMatchRow(matchId),
    tournament: requireTournamentRow(tournamentId),
  }
}

function expectUtcIsoTimestamp(value: string | null): void {
  expect(value).not.toBeNull()

  if (value === null) {
    throw new Error('Expected a UTC ISO timestamp')
  }

  expect(value).toMatch(
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
  )
  expect(Number.isNaN(Date.parse(value))).toBe(false)
}

function expectPublicMatch(match: MatchDto): void {
  expect(Object.keys(match).sort()).toEqual(MATCH_DTO_KEYS)
  expect(Object.keys(match)).not.toContain('startedAt')
  expect(Object.keys(match)).not.toContain('finishedAt')

  for (const team of [match.homeTeam, match.awayTeam]) {
    if (team === null) {
      continue
    }

    expect(Object.keys(team).sort()).toEqual(TEAM_DTO_KEYS)
  }
}

function expectStarted(result: StartMatchResult): MatchDto {
  expect(result.status).toBe('started')

  if (result.status !== 'started') {
    throw new Error(`Expected a started match, got ${result.status}`)
  }

  return result.match
}

function expectAdjusted(
  result: AdjustMatchCounterResult,
): { match: MatchDto; changed: boolean } {
  expect(result.status).toBe('adjusted')

  if (result.status !== 'adjusted') {
    throw new Error(`Expected an adjusted match, got ${result.status}`)
  }

  return { match: result.match, changed: result.changed }
}

function expectFinished(result: FinishMatchResult): MatchDto {
  expect(result.status).toBe('finished')

  if (result.status !== 'finished') {
    throw new Error(`Expected a finished match, got ${result.status}`)
  }

  return result.match
}

function expectReopened(result: ReopenMatchResult): MatchDto {
  expect(result.status).toBe('reopened')

  if (result.status !== 'reopened') {
    throw new Error(`Expected a reopened match, got ${result.status}`)
  }

  return result.match
}

function expectUnstarted(result: UnstartMatchResult): MatchDto {
  expect(result.status).toBe('unstarted')

  if (result.status !== 'unstarted') {
    throw new Error(`Expected an unstarted match, got ${result.status}`)
  }

  return result.match
}

describe('startMatch', () => {
  it('starts a scheduled group match and preserves its counters', () => {
    const fixture = createMatchFixture(
      {
        scheduledAt: '2026-12-18T09:00:00.000Z',
        startedAt: '2020-01-01T00:00:00.000Z',
        finishedAt: '2020-01-01T00:00:00.000Z',
        homeGoals: 2,
        awayGoals: 1,
        homeFouls: 3,
        awayFouls: 4,
      },
      { updatedAt: OLD_UPDATED_AT },
    )

    const match = expectStarted(
      startMatch(db, fixture.tournamentId, fixture.matchId),
    )

    expect(match).toMatchObject({
      id: fixture.matchId,
      tournamentId: fixture.tournamentId,
      stage: 'group',
      groupId: fixture.groupId,
      status: 'live',
      scheduledAt: '2026-12-18T09:00:00.000Z',
      homeGoals: 2,
      awayGoals: 1,
      homeFouls: 3,
      awayFouls: 4,
    })

    const row = requireMatchRow(fixture.matchId)

    expect(row.status).toBe('live')
    expectUtcIsoTimestamp(row.startedAt)
    expect(row.startedAt).not.toBe('2020-01-01T00:00:00.000Z')
    expect(row.finishedAt).toBeNull()
    expect(row).toMatchObject({
      scheduledAt: '2026-12-18T09:00:00.000Z',
      homeGoals: 2,
      awayGoals: 1,
      homeFouls: 3,
      awayFouls: 4,
    })

    const tournament = requireTournamentRow(fixture.tournamentId)

    expect(tournament.revision).toBe(1)
    expect(tournament.updatedAt).not.toBe(OLD_UPDATED_AT)
  })

  it('starts a scheduled knockout match when both teams are known', () => {
    const fixture = createMatchFixture({
      stage: 'semifinal',
      groupId: null,
      roundNumber: null,
      homeLabel: null,
      awayLabel: null,
    })

    const match = expectStarted(
      startMatch(db, fixture.tournamentId, fixture.matchId),
    )

    expect(match).toMatchObject({
      stage: 'semifinal',
      status: 'live',
      homeTeam: { id: fixture.homeTeamId },
      awayTeam: { id: fixture.awayTeamId },
    })
    expect(requireMatchRow(fixture.matchId).status).toBe('live')
    expect(requireTournamentRow(fixture.tournamentId).revision).toBe(1)
  })

  it('returns tournament_not_found and changes nothing', () => {
    const fixture = createMatchFixture()
    const before = readState(fixture.tournamentId, fixture.matchId)

    expect(startMatch(db, 9999, fixture.matchId)).toEqual({
      status: 'tournament_not_found',
    })
    expect(readState(fixture.tournamentId, fixture.matchId)).toEqual(before)
  })

  it('returns match_not_found for a missing and a foreign match', () => {
    const fixture = createMatchFixture()
    const otherFixture = createMatchFixture()
    const before = readState(fixture.tournamentId, fixture.matchId)
    const otherBefore = readState(
      otherFixture.tournamentId,
      otherFixture.matchId,
    )

    expect(startMatch(db, fixture.tournamentId, 9999)).toEqual({
      status: 'match_not_found',
    })
    expect(
      startMatch(db, fixture.tournamentId, otherFixture.matchId),
    ).toEqual({ status: 'match_not_found' })

    expect(readState(fixture.tournamentId, fixture.matchId)).toEqual(before)
    expect(
      readState(otherFixture.tournamentId, otherFixture.matchId),
    ).toEqual(otherBefore)
  })

  it.each(['live', 'finished'] as const)(
    'returns match_not_scheduled for a %s match and changes nothing',
    (status) => {
      const fixture = createMatchFixture({
        status,
        startedAt: STARTED_AT,
        finishedAt: status === 'finished' ? FINISHED_AT : null,
      })
      const before = readState(fixture.tournamentId, fixture.matchId)

      expect(
        startMatch(db, fixture.tournamentId, fixture.matchId),
      ).toEqual({ status: 'match_not_scheduled' })
      expect(readState(fixture.tournamentId, fixture.matchId)).toEqual(
        before,
      )
    },
  )

  it.each(['home', 'away'] as const)(
    'returns teams_missing when the %s team is missing',
    (side) => {
      const fixture = createMatchFixture(
        side === 'home' ? { homeTeamId: null } : { awayTeamId: null },
      )
      const before = readState(fixture.tournamentId, fixture.matchId)

      expect(
        startMatch(db, fixture.tournamentId, fixture.matchId),
      ).toEqual({ status: 'teams_missing' })
      expect(readState(fixture.tournamentId, fixture.matchId)).toEqual(
        before,
      )
    },
  )

  it('returns another_match_live and leaves the target scheduled', () => {
    const fixture = createMatchFixture({}, { updatedAt: OLD_UPDATED_AT })
    const liveMatchId = insertMatchRow(fixture.tournamentId, {
      groupId: fixture.groupId,
      roundNumber: 1,
      matchOrder: 2,
      homeTeamId: fixture.homeTeamId,
      awayTeamId: fixture.awayTeamId,
      status: 'live',
      startedAt: STARTED_AT,
    })
    const before = readState(fixture.tournamentId, fixture.matchId)
    const liveBefore = readState(fixture.tournamentId, liveMatchId)

    expect(
      startMatch(db, fixture.tournamentId, fixture.matchId),
    ).toEqual({ status: 'another_match_live' })

    expect(readState(fixture.tournamentId, fixture.matchId)).toEqual(before)
    expect(readState(fixture.tournamentId, liveMatchId)).toEqual(liveBefore)
    expect(requireTournamentRow(fixture.tournamentId).updatedAt).toBe(
      OLD_UPDATED_AT,
    )
  })

  it('does not let a live match in another tournament block the start', () => {
    const fixture = createMatchFixture(
      {},
      { revision: 2, updatedAt: OLD_UPDATED_AT },
    )
    const otherFixture = createMatchFixture({
      status: 'live',
      startedAt: STARTED_AT,
    })
    const otherBefore = readState(
      otherFixture.tournamentId,
      otherFixture.matchId,
    )

    expectStarted(startMatch(db, fixture.tournamentId, fixture.matchId))

    expect(requireTournamentRow(fixture.tournamentId).revision).toBe(3)
    expect(requireMatchRow(fixture.matchId).status).toBe('live')
    expect(
      readState(otherFixture.tournamentId, otherFixture.matchId),
    ).toEqual(otherBefore)
  })

  it('maps a UNIQUE live race to another_match_live with rollback', () => {
    const fixture = createMatchFixture({}, { updatedAt: OLD_UPDATED_AT })
    const otherMatchId = insertMatchRow(fixture.tournamentId, {
      groupId: fixture.groupId,
      roundNumber: 1,
      matchOrder: 2,
      homeTeamId: fixture.homeTeamId,
      awayTeamId: fixture.awayTeamId,
      status: 'scheduled',
    })
    const before = readState(fixture.tournamentId, fixture.matchId)
    const otherBefore = readState(fixture.tournamentId, otherMatchId)

    db.$client.exec(`
      CREATE TRIGGER matches_live_start_race
      BEFORE UPDATE OF status ON matches
      WHEN NEW.id = ${fixture.matchId} AND NEW.status = 'live'
      BEGIN
        UPDATE matches
        SET status = 'live'
        WHERE id = ${otherMatchId};
      END;
    `)

    expect(
      startMatch(db, fixture.tournamentId, fixture.matchId),
    ).toEqual({ status: 'another_match_live' })

    expect(readState(fixture.tournamentId, fixture.matchId)).toEqual(before)
    expect(readState(fixture.tournamentId, otherMatchId)).toEqual(
      otherBefore,
    )
  })

  it('returns exactly the MatchDto fields and public team keys', () => {
    const fixture = createMatchFixture()
    db.update(teams)
      .set({
        shirtColor: '#DC2626',
        badgePath: 'badges/alfa.png',
        cycle: 'Ciclo A',
        captainEmail: 'alfa@example.com',
        tiebreakOverride: 1,
      })
      .where(eq(teams.id, fixture.homeTeamId))
      .run()

    const match = expectStarted(
      startMatch(db, fixture.tournamentId, fixture.matchId),
    )

    expectPublicMatch(match)
    expect(Object.keys(match.homeTeam ?? {})).not.toContain(
      'captainEmail',
    )
    expect(Object.keys(match.homeTeam ?? {})).not.toContain('cycle')
    expect(Object.keys(match.homeTeam ?? {})).not.toContain(
      'tiebreakOverride',
    )
  })
})

describe('adjustMatchCounter', () => {
  it.each(COUNTER_SIDES)(
    'increments %s on the %s side from zero',
    (counter, side) => {
      const fixture = createMatchFixture({
        status: 'live',
        startedAt: STARTED_AT,
      })
      const field = COUNTER_FIELD[counter][side]

      const { match, changed } = expectAdjusted(
        adjustMatchCounter(db, fixture.tournamentId, fixture.matchId, {
          counter,
          side,
          delta: 1,
        }),
      )

      expect(changed).toBe(true)
      expect(match[field]).toBe(1)
      expect(requireMatchRow(fixture.matchId)[field]).toBe(1)
      expect(requireTournamentRow(fixture.tournamentId).revision).toBe(1)
    },
  )

  it('accumulates consecutive increments across sides and counters', () => {
    const fixture = createMatchFixture({
      status: 'live',
      startedAt: STARTED_AT,
    })
    const sequence = [
      { counter: 'goals', side: 'home', delta: 1 },
      { counter: 'goals', side: 'away', delta: 1 },
      { counter: 'fouls', side: 'home', delta: 1 },
      { counter: 'fouls', side: 'away', delta: 1 },
      { counter: 'goals', side: 'home', delta: 1 },
    ] as const

    for (const adjustment of sequence) {
      const { changed } = expectAdjusted(
        adjustMatchCounter(
          db,
          fixture.tournamentId,
          fixture.matchId,
          adjustment,
        ),
      )

      expect(changed).toBe(true)
    }

    expect(requireMatchRow(fixture.matchId)).toMatchObject({
      homeGoals: 2,
      awayGoals: 1,
      homeFouls: 1,
      awayFouls: 1,
    })
    expect(requireTournamentRow(fixture.tournamentId).revision).toBe(5)
  })

  it.each(COUNTER_SIDES)(
    'decrements %s on the %s side when it is above zero',
    (counter, side) => {
      const fixture = createMatchFixture({
        status: 'live',
        startedAt: STARTED_AT,
        homeGoals: 1,
        awayGoals: 1,
        homeFouls: 1,
        awayFouls: 1,
      })
      const field = COUNTER_FIELD[counter][side]

      const { match, changed } = expectAdjusted(
        adjustMatchCounter(db, fixture.tournamentId, fixture.matchId, {
          counter,
          side,
          delta: -1,
        }),
      )

      expect(changed).toBe(true)
      expect(match[field]).toBe(0)
      expect(requireMatchRow(fixture.matchId)[field]).toBe(0)
      expect(requireTournamentRow(fixture.tournamentId).revision).toBe(1)
    },
  )

  it.each(COUNTER_SIDES)(
    'clamps %s on the %s side at zero without bumping',
    (counter, side) => {
      const fixture = createMatchFixture(
        { status: 'live', startedAt: STARTED_AT },
        { revision: 4, updatedAt: OLD_UPDATED_AT },
      )
      const field = COUNTER_FIELD[counter][side]
      const before = readState(fixture.tournamentId, fixture.matchId)

      const { match, changed } = expectAdjusted(
        adjustMatchCounter(db, fixture.tournamentId, fixture.matchId, {
          counter,
          side,
          delta: -1,
        }),
      )

      expect(changed).toBe(false)
      expect(match[field]).toBe(0)
      expect(readState(fixture.tournamentId, fixture.matchId)).toEqual(
        before,
      )
    },
  )

  it('bumps exactly once after a clamped decrement followed by an increment', () => {
    const fixture = createMatchFixture({
      status: 'live',
      startedAt: STARTED_AT,
    })

    const clamped = expectAdjusted(
      adjustMatchCounter(db, fixture.tournamentId, fixture.matchId, {
        counter: 'goals',
        side: 'home',
        delta: -1,
      }),
    )
    const incremented = expectAdjusted(
      adjustMatchCounter(db, fixture.tournamentId, fixture.matchId, {
        counter: 'goals',
        side: 'home',
        delta: 1,
      }),
    )

    expect(clamped.changed).toBe(false)
    expect(incremented.changed).toBe(true)
    expect(incremented.match.homeGoals).toBe(1)
    expect(requireMatchRow(fixture.matchId).homeGoals).toBe(1)
    expect(requireTournamentRow(fixture.tournamentId).revision).toBe(1)
  })

  it.each(['scheduled', 'finished'] as const)(
    'returns match_not_live for a %s match and changes nothing',
    (status) => {
      const fixture = createMatchFixture({
        status,
        startedAt: status === 'finished' ? STARTED_AT : null,
        finishedAt: status === 'finished' ? FINISHED_AT : null,
      })
      const before = readState(fixture.tournamentId, fixture.matchId)

      expect(
        adjustMatchCounter(db, fixture.tournamentId, fixture.matchId, {
          counter: 'goals',
          side: 'home',
          delta: 1,
        }),
      ).toEqual({ status: 'match_not_live' })
      expect(readState(fixture.tournamentId, fixture.matchId)).toEqual(
        before,
      )
    },
  )

  it('returns tournament_not_found and match_not_found without changes', () => {
    const fixture = createMatchFixture({
      status: 'live',
      startedAt: STARTED_AT,
    })
    const otherFixture = createMatchFixture({
      status: 'live',
      startedAt: STARTED_AT,
    })
    const before = readState(fixture.tournamentId, fixture.matchId)
    const otherBefore = readState(
      otherFixture.tournamentId,
      otherFixture.matchId,
    )
    const adjustment = {
      counter: 'fouls',
      side: 'away',
      delta: 1,
    } as const

    expect(
      adjustMatchCounter(db, 9999, fixture.matchId, adjustment),
    ).toEqual({ status: 'tournament_not_found' })
    expect(
      adjustMatchCounter(db, fixture.tournamentId, 9999, adjustment),
    ).toEqual({ status: 'match_not_found' })
    expect(
      adjustMatchCounter(
        db,
        fixture.tournamentId,
        otherFixture.matchId,
        adjustment,
      ),
    ).toEqual({ status: 'match_not_found' })

    expect(readState(fixture.tournamentId, fixture.matchId)).toEqual(before)
    expect(
      readState(otherFixture.tournamentId, otherFixture.matchId),
    ).toEqual(otherBefore)
  })

  it('rolls back the counter when the revision bump fails', () => {
    const fixture = createMatchFixture(
      { status: 'live', startedAt: STARTED_AT },
      { updatedAt: OLD_UPDATED_AT },
    )
    const before = readState(fixture.tournamentId, fixture.matchId)

    db.$client.exec(`
      CREATE TRIGGER tournaments_live_adjust_failure
      BEFORE UPDATE OF revision ON tournaments
      BEGIN
        SELECT RAISE(ABORT, 'revision failure');
      END;
    `)

    expect(() =>
      adjustMatchCounter(db, fixture.tournamentId, fixture.matchId, {
        counter: 'goals',
        side: 'home',
        delta: 1,
      }),
    ).toThrow(/revision failure/)

    expect(readState(fixture.tournamentId, fixture.matchId)).toEqual(before)
  })

  it('returns exactly the MatchDto fields and public team keys', () => {
    const fixture = createMatchFixture({
      status: 'live',
      startedAt: STARTED_AT,
    })

    const { match } = expectAdjusted(
      adjustMatchCounter(db, fixture.tournamentId, fixture.matchId, {
        counter: 'goals',
        side: 'away',
        delta: 1,
      }),
    )

    expectPublicMatch(match)
  })
})

describe('finishMatch', () => {
  it('finishes a live group match with a draw and preserves its state', () => {
    const fixture = createMatchFixture(
      {
        status: 'live',
        startedAt: STARTED_AT,
        finishedAt: null,
        scheduledAt: '2026-12-18T09:00:00.000Z',
        homeGoals: 1,
        awayGoals: 1,
        homeFouls: 2,
        awayFouls: 3,
      },
      { updatedAt: OLD_UPDATED_AT },
    )

    const match = expectFinished(
      finishMatch(db, fixture.tournamentId, fixture.matchId),
    )

    expect(match).toMatchObject({
      status: 'finished',
      homeGoals: 1,
      awayGoals: 1,
      homeFouls: 2,
      awayFouls: 3,
    })

    const row = requireMatchRow(fixture.matchId)

    expectUtcIsoTimestamp(row.finishedAt)
    expect(row).toMatchObject({
      status: 'finished',
      startedAt: STARTED_AT,
      scheduledAt: '2026-12-18T09:00:00.000Z',
      homeGoals: 1,
      awayGoals: 1,
      homeFouls: 2,
      awayFouls: 3,
    })

    const tournament = requireTournamentRow(fixture.tournamentId)

    expect(tournament.revision).toBe(1)
    expect(tournament.updatedAt).not.toBe(OLD_UPDATED_AT)
  })

  it('finishes a live group match with a winner', () => {
    const fixture = createMatchFixture({
      status: 'live',
      startedAt: STARTED_AT,
      homeGoals: 2,
      awayGoals: 1,
    })

    const match = expectFinished(
      finishMatch(db, fixture.tournamentId, fixture.matchId),
    )

    expect(match.status).toBe('finished')
    expect(requireMatchRow(fixture.matchId)).toMatchObject({
      status: 'finished',
      startedAt: STARTED_AT,
      homeGoals: 2,
      awayGoals: 1,
    })
    expect(requireTournamentRow(fixture.tournamentId).revision).toBe(1)
  })

  it.each(KNOCKOUT_STAGES)(
    'finishes a %s match with a winner',
    (stage) => {
      const fixture = createMatchFixture({
        stage,
        groupId: null,
        roundNumber: null,
        status: 'live',
        startedAt: STARTED_AT,
        homeGoals: 2,
        awayGoals: 1,
      })

      const match = expectFinished(
        finishMatch(db, fixture.tournamentId, fixture.matchId),
      )

      expect(match).toMatchObject({
        stage,
        status: 'finished',
        homeGoals: 2,
        awayGoals: 1,
      })
      expectUtcIsoTimestamp(
        requireMatchRow(fixture.matchId).finishedAt,
      )
      expect(requireTournamentRow(fixture.tournamentId).revision).toBe(1)
    },
  )

  it.each(KNOCKOUT_STAGES)(
    'returns knockout_draw for a %s match with equal goals',
    (stage) => {
      const fixture = createMatchFixture(
        {
          stage,
          groupId: null,
          roundNumber: null,
          status: 'live',
          startedAt: STARTED_AT,
          finishedAt: null,
          homeGoals: 1,
          awayGoals: 1,
        },
        { revision: 3, updatedAt: OLD_UPDATED_AT },
      )
      const before = readState(fixture.tournamentId, fixture.matchId)

      expect(
        finishMatch(db, fixture.tournamentId, fixture.matchId),
      ).toEqual({ status: 'knockout_draw' })

      expect(readState(fixture.tournamentId, fixture.matchId)).toEqual(
        before,
      )
      expect(requireMatchRow(fixture.matchId)).toMatchObject({
        status: 'live',
        finishedAt: null,
      })
    },
  )

  it.each(['scheduled', 'finished'] as const)(
    'returns match_not_live for a %s match and changes nothing',
    (status) => {
      const fixture = createMatchFixture({
        status,
        startedAt: status === 'finished' ? STARTED_AT : null,
        finishedAt: status === 'finished' ? FINISHED_AT : null,
      })
      const before = readState(fixture.tournamentId, fixture.matchId)

      expect(
        finishMatch(db, fixture.tournamentId, fixture.matchId),
      ).toEqual({ status: 'match_not_live' })
      expect(readState(fixture.tournamentId, fixture.matchId)).toEqual(
        before,
      )
    },
  )

  it('returns tournament_not_found and match_not_found without changes', () => {
    const fixture = createMatchFixture({
      status: 'live',
      startedAt: STARTED_AT,
    })
    const otherFixture = createMatchFixture({
      status: 'finished',
      startedAt: STARTED_AT,
      finishedAt: FINISHED_AT,
    })
    const before = readState(fixture.tournamentId, fixture.matchId)
    const otherBefore = readState(
      otherFixture.tournamentId,
      otherFixture.matchId,
    )

    expect(
      finishMatch(db, 9999, fixture.matchId),
    ).toEqual({ status: 'tournament_not_found' })
    expect(
      finishMatch(db, fixture.tournamentId, 9999),
    ).toEqual({ status: 'match_not_found' })
    expect(
      finishMatch(
        db,
        fixture.tournamentId,
        otherFixture.matchId,
      ),
    ).toEqual({ status: 'match_not_found' })

    expect(readState(fixture.tournamentId, fixture.matchId)).toEqual(before)
    expect(
      readState(otherFixture.tournamentId, otherFixture.matchId),
    ).toEqual(otherBefore)
  })

  it('supports the knockout draw correction flow', () => {
    const fixture = createMatchFixture({
      stage: 'semifinal',
      groupId: null,
      roundNumber: null,
    })

    expectStarted(startMatch(db, fixture.tournamentId, fixture.matchId))
    expectAdjusted(
      adjustMatchCounter(db, fixture.tournamentId, fixture.matchId, {
        counter: 'goals',
        side: 'home',
        delta: 1,
      }),
    )
    expectAdjusted(
      adjustMatchCounter(db, fixture.tournamentId, fixture.matchId, {
        counter: 'goals',
        side: 'home',
        delta: 1,
      }),
    )
    expectAdjusted(
      adjustMatchCounter(db, fixture.tournamentId, fixture.matchId, {
        counter: 'goals',
        side: 'away',
        delta: 1,
      }),
    )

    expectFinished(finishMatch(db, fixture.tournamentId, fixture.matchId))
    expect(requireMatchRow(fixture.matchId)).toMatchObject({
      status: 'finished',
      homeGoals: 2,
      awayGoals: 1,
    })

    expectReopened(reopenMatch(db, fixture.tournamentId, fixture.matchId))
    expectAdjusted(
      adjustMatchCounter(db, fixture.tournamentId, fixture.matchId, {
        counter: 'goals',
        side: 'away',
        delta: 1,
      }),
    )

    expect(
      finishMatch(db, fixture.tournamentId, fixture.matchId),
    ).toEqual({ status: 'knockout_draw' })
    expect(requireMatchRow(fixture.matchId)).toMatchObject({
      status: 'live',
      homeGoals: 2,
      awayGoals: 2,
    })

    const revisionBeforeFinalAdjust = requireTournamentRow(
      fixture.tournamentId,
    ).revision
    const { changed } = expectAdjusted(
      adjustMatchCounter(db, fixture.tournamentId, fixture.matchId, {
        counter: 'goals',
        side: 'away',
        delta: 1,
      }),
    )

    expect(changed).toBe(true)
    expect(requireTournamentRow(fixture.tournamentId).revision).toBe(
      revisionBeforeFinalAdjust + 1,
    )

    expectFinished(finishMatch(db, fixture.tournamentId, fixture.matchId))
    expect(requireMatchRow(fixture.matchId)).toMatchObject({
      status: 'finished',
      homeGoals: 2,
      awayGoals: 3,
    })
  })
})

describe('reopenMatch', () => {
  it('reopens a finished match and preserves its startedAt and counters', () => {
    const fixture = createMatchFixture(
      {
        status: 'finished',
        startedAt: STARTED_AT,
        finishedAt: FINISHED_AT,
        scheduledAt: '2026-12-18T09:00:00.000Z',
        homeGoals: 3,
        awayGoals: 2,
        homeFouls: 4,
        awayFouls: 5,
      },
      { revision: 2, updatedAt: OLD_UPDATED_AT },
    )

    const match = expectReopened(
      reopenMatch(db, fixture.tournamentId, fixture.matchId),
    )

    expect(match).toMatchObject({
      status: 'live',
      homeGoals: 3,
      awayGoals: 2,
      homeFouls: 4,
      awayFouls: 5,
    })

    const row = requireMatchRow(fixture.matchId)

    expect(row).toMatchObject({
      status: 'live',
      startedAt: STARTED_AT,
      finishedAt: null,
      scheduledAt: '2026-12-18T09:00:00.000Z',
      homeGoals: 3,
      awayGoals: 2,
      homeFouls: 4,
      awayFouls: 5,
    })

    const tournament = requireTournamentRow(fixture.tournamentId)

    expect(tournament.revision).toBe(3)
    expect(tournament.updatedAt).not.toBe(OLD_UPDATED_AT)
  })

  it.each(['scheduled', 'live'] as const)(
    'returns match_not_finished for a %s match and changes nothing',
    (status) => {
      const fixture = createMatchFixture({
        status,
        startedAt: status === 'live' ? STARTED_AT : null,
        finishedAt: null,
      })
      const before = readState(fixture.tournamentId, fixture.matchId)

      expect(
        reopenMatch(db, fixture.tournamentId, fixture.matchId),
      ).toEqual({ status: 'match_not_finished' })
      expect(readState(fixture.tournamentId, fixture.matchId)).toEqual(
        before,
      )
    },
  )

  it('returns another_match_live and leaves the target finished', () => {
    const fixture = createMatchFixture({
      status: 'finished',
      startedAt: STARTED_AT,
      finishedAt: FINISHED_AT,
    })
    const liveMatchId = insertMatchRow(fixture.tournamentId, {
      groupId: fixture.groupId,
      roundNumber: 1,
      matchOrder: 2,
      homeTeamId: fixture.homeTeamId,
      awayTeamId: fixture.awayTeamId,
      status: 'live',
      startedAt: STARTED_AT,
    })
    const before = readState(fixture.tournamentId, fixture.matchId)
    const liveBefore = readState(fixture.tournamentId, liveMatchId)

    expect(
      reopenMatch(db, fixture.tournamentId, fixture.matchId),
    ).toEqual({ status: 'another_match_live' })

    expect(readState(fixture.tournamentId, fixture.matchId)).toEqual(before)
    expect(readState(fixture.tournamentId, liveMatchId)).toEqual(liveBefore)
  })

  it('does not let a live match in another tournament block reopening', () => {
    const fixture = createMatchFixture(
      {
        status: 'finished',
        startedAt: STARTED_AT,
        finishedAt: FINISHED_AT,
      },
      { revision: 4, updatedAt: OLD_UPDATED_AT },
    )
    const otherFixture = createMatchFixture({
      status: 'live',
      startedAt: STARTED_AT,
    })
    const otherBefore = readState(
      otherFixture.tournamentId,
      otherFixture.matchId,
    )

    expectReopened(reopenMatch(db, fixture.tournamentId, fixture.matchId))

    expect(requireTournamentRow(fixture.tournamentId).revision).toBe(5)
    expect(requireMatchRow(fixture.matchId).status).toBe('live')
    expect(
      readState(otherFixture.tournamentId, otherFixture.matchId),
    ).toEqual(otherBefore)
  })

  it('maps a UNIQUE live race to another_match_live with rollback', () => {
    const fixture = createMatchFixture({
      status: 'finished',
      startedAt: STARTED_AT,
      finishedAt: FINISHED_AT,
    })
    const otherMatchId = insertMatchRow(fixture.tournamentId, {
      groupId: fixture.groupId,
      roundNumber: 1,
      matchOrder: 2,
      homeTeamId: fixture.homeTeamId,
      awayTeamId: fixture.awayTeamId,
      status: 'scheduled',
    })
    const before = readState(fixture.tournamentId, fixture.matchId)
    const otherBefore = readState(fixture.tournamentId, otherMatchId)

    db.$client.exec(`
      CREATE TRIGGER matches_live_reopen_race
      BEFORE UPDATE OF status ON matches
      WHEN NEW.id = ${fixture.matchId} AND NEW.status = 'live'
      BEGIN
        UPDATE matches
        SET status = 'live'
        WHERE id = ${otherMatchId};
      END;
    `)

    expect(
      reopenMatch(db, fixture.tournamentId, fixture.matchId),
    ).toEqual({ status: 'another_match_live' })

    expect(readState(fixture.tournamentId, fixture.matchId)).toEqual(before)
    expect(readState(fixture.tournamentId, otherMatchId)).toEqual(
      otherBefore,
    )
  })

  it('returns tournament_not_found and match_not_found without changes', () => {
    const fixture = createMatchFixture({
      status: 'finished',
      startedAt: STARTED_AT,
      finishedAt: FINISHED_AT,
    })
    const otherFixture = createMatchFixture({
      status: 'finished',
      startedAt: STARTED_AT,
      finishedAt: FINISHED_AT,
    })
    const before = readState(fixture.tournamentId, fixture.matchId)
    const otherBefore = readState(
      otherFixture.tournamentId,
      otherFixture.matchId,
    )

    expect(
      reopenMatch(db, 9999, fixture.matchId),
    ).toEqual({ status: 'tournament_not_found' })
    expect(
      reopenMatch(db, fixture.tournamentId, 9999),
    ).toEqual({ status: 'match_not_found' })
    expect(
      reopenMatch(
        db,
        fixture.tournamentId,
        otherFixture.matchId,
      ),
    ).toEqual({ status: 'match_not_found' })

    expect(readState(fixture.tournamentId, fixture.matchId)).toEqual(before)
    expect(
      readState(otherFixture.tournamentId, otherFixture.matchId),
    ).toEqual(otherBefore)
  })

  it('keeps a null startedAt when reopening', () => {
    const fixture = createMatchFixture({
      status: 'finished',
      startedAt: null,
      finishedAt: FINISHED_AT,
    })

    expectReopened(reopenMatch(db, fixture.tournamentId, fixture.matchId))

    expect(requireMatchRow(fixture.matchId)).toMatchObject({
      status: 'live',
      startedAt: null,
      finishedAt: null,
    })
  })
})

describe('unstartMatch', () => {
  it('unstarts a live match and clears times and counters', () => {
    const fixture = createMatchFixture(
      {
        status: 'live',
        startedAt: STARTED_AT,
        finishedAt: FINISHED_AT,
        scheduledAt: '2026-12-18T09:00:00.000Z',
        homeGoals: 2,
        awayGoals: 1,
        homeFouls: 3,
        awayFouls: 4,
      },
      { revision: 2, updatedAt: OLD_UPDATED_AT },
    )

    const match = expectUnstarted(
      unstartMatch(db, fixture.tournamentId, fixture.matchId),
    )

    expect(match).toMatchObject({
      status: 'scheduled',
      homeGoals: 0,
      awayGoals: 0,
      homeFouls: 0,
      awayFouls: 0,
    })

    const row = requireMatchRow(fixture.matchId)

    expect(row).toMatchObject({
      status: 'scheduled',
      startedAt: null,
      finishedAt: null,
      scheduledAt: '2026-12-18T09:00:00.000Z',
      homeGoals: 0,
      awayGoals: 0,
      homeFouls: 0,
      awayFouls: 0,
    })

    const tournament = requireTournamentRow(fixture.tournamentId)

    expect(tournament.revision).toBe(3)
    expect(tournament.updatedAt).not.toBe(OLD_UPDATED_AT)
  })

  it.each(['scheduled', 'finished'] as const)(
    'returns match_not_live for a %s match and changes nothing',
    (status) => {
      const fixture = createMatchFixture({
        status,
        startedAt: status === 'finished' ? STARTED_AT : null,
        finishedAt: status === 'finished' ? FINISHED_AT : null,
      })
      const before = readState(fixture.tournamentId, fixture.matchId)

      expect(
        unstartMatch(db, fixture.tournamentId, fixture.matchId),
      ).toEqual({ status: 'match_not_live' })
      expect(readState(fixture.tournamentId, fixture.matchId)).toEqual(
        before,
      )
    },
  )

  it('returns tournament_not_found and match_not_found without changes', () => {
    const fixture = createMatchFixture({
      status: 'live',
      startedAt: STARTED_AT,
    })
    const otherFixture = createMatchFixture({
      status: 'live',
      startedAt: STARTED_AT,
    })
    const before = readState(fixture.tournamentId, fixture.matchId)
    const otherBefore = readState(
      otherFixture.tournamentId,
      otherFixture.matchId,
    )

    expect(
      unstartMatch(db, 9999, fixture.matchId),
    ).toEqual({ status: 'tournament_not_found' })
    expect(
      unstartMatch(db, fixture.tournamentId, 9999),
    ).toEqual({ status: 'match_not_found' })
    expect(
      unstartMatch(
        db,
        fixture.tournamentId,
        otherFixture.matchId,
      ),
    ).toEqual({ status: 'match_not_found' })

    expect(readState(fixture.tournamentId, fixture.matchId)).toEqual(before)
    expect(
      readState(otherFixture.tournamentId, otherFixture.matchId),
    ).toEqual(otherBefore)
  })

  it('allows starting again with zeroed counters and a fresh startedAt', () => {
    const fixture = createMatchFixture({
      status: 'live',
      startedAt: '2020-01-01T00:00:00.000Z',
      homeGoals: 2,
      awayGoals: 1,
      homeFouls: 3,
      awayFouls: 4,
    })

    expectUnstarted(unstartMatch(db, fixture.tournamentId, fixture.matchId))
    expect(requireTournamentRow(fixture.tournamentId).revision).toBe(1)

    const match = expectStarted(
      startMatch(db, fixture.tournamentId, fixture.matchId),
    )
    const row = requireMatchRow(fixture.matchId)

    expect(match).toMatchObject({
      status: 'live',
      homeGoals: 0,
      awayGoals: 0,
      homeFouls: 0,
      awayFouls: 0,
    })
    expectUtcIsoTimestamp(row.startedAt)
    expect(row.startedAt).not.toBe('2020-01-01T00:00:00.000Z')
    expect(row.finishedAt).toBeNull()
    expect(requireTournamentRow(fixture.tournamentId).revision).toBe(2)
  })
})

describe('getLiveState', () => {
  function createMatchList(
    statuses: readonly NewMatch['status'][],
    tournamentOverrides: Partial<NewTournament> = {},
  ): { tournamentId: number; matchIds: number[] } {
    const tournamentId = insertTournament(tournamentOverrides)
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    const homeTeamId = insertTeamRow(tournamentId, 'Alfa', { groupId })
    const awayTeamId = insertTeamRow(tournamentId, 'Beta', { groupId })
    const matchIds = statuses.map((status, index) =>
      insertMatchRow(tournamentId, {
        groupId,
        roundNumber: 1,
        matchOrder: index + 1,
        homeTeamId,
        awayTeamId,
        status,
        startedAt: status === 'scheduled' ? null : STARTED_AT,
        finishedAt: status === 'finished' ? FINISHED_AT : null,
      }),
    )

    return { tournamentId, matchIds }
  }

  function requireLiveState(tournamentId: number) {
    const state = getLiveState(db, tournamentId)

    if (state === null) {
      throw new Error('Expected a live state')
    }

    return state
  }

  it('returns the live match and the next two scheduled matches', () => {
    const fixture = createMatchList([
      'finished',
      'live',
      'scheduled',
      'finished',
      'scheduled',
      'scheduled',
    ])
    const [
      finishedId,
      liveId,
      firstUpcomingId,
      secondFinishedId,
      secondUpcomingId,
      thirdUpcomingId,
    ] = fixture.matchIds

    if (
      finishedId === undefined ||
      liveId === undefined ||
      firstUpcomingId === undefined ||
      secondFinishedId === undefined ||
      secondUpcomingId === undefined ||
      thirdUpcomingId === undefined
    ) {
      throw new Error('Expected six matches')
    }

    const state = requireLiveState(fixture.tournamentId)

    expect(state.revision).toBe(0)
    expect(state.liveMatch?.id).toBe(liveId)
    expect(state.liveMatch?.status).toBe('live')
    expect(state.upcomingMatches.map((match) => match.id)).toEqual([
      firstUpcomingId,
      secondUpcomingId,
    ])
    expect(state.upcomingMatches.map((match) => match.matchOrder)).toEqual([
      3, 5,
    ])
    expect(state.upcomingMatches.map((match) => match.id)).not.toContain(
      finishedId,
    )
    expect(state.upcomingMatches.map((match) => match.id)).not.toContain(
      secondFinishedId,
    )
    expect(state.upcomingMatches.map((match) => match.id)).not.toContain(
      thirdUpcomingId,
    )
  })

  it('returns a null live match and the first two scheduled matches', () => {
    const fixture = createMatchList([
      'scheduled',
      'finished',
      'scheduled',
      'scheduled',
    ])
    const [firstId, , thirdId] = fixture.matchIds

    const state = requireLiveState(fixture.tournamentId)

    expect(state.liveMatch).toBeNull()
    expect(state.upcomingMatches.map((match) => match.id)).toEqual([
      firstId,
      thirdId,
    ])
  })

  it('returns an empty upcoming list when nothing is scheduled', () => {
    const fixture = createMatchList(['live', 'finished'])

    const state = requireLiveState(fixture.tournamentId)

    expect(state.liveMatch?.id).toBe(fixture.matchIds[0])
    expect(state.upcomingMatches).toEqual([])
  })

  it('returns an empty state for a tournament without matches', () => {
    const tournamentId = insertTournament({
      revision: 7,
      updatedAt: OLD_UPDATED_AT,
    })

    expect(getLiveState(db, tournamentId)).toEqual({
      revision: 7,
      liveMatch: null,
      upcomingMatches: [],
      display: {
        mode: 'full',
        panel: 'standings',
        showNextMatchPopup: false,
      },
    })
    expect(requireTournamentRow(tournamentId)).toEqual({
      revision: 7,
      updatedAt: OLD_UPDATED_AT,
    })
  })

  it('returns null for a nonexistent tournament', () => {
    expect(getLiveState(db, 9999)).toBeNull()
  })

  it('excludes finished matches and other tournaments', () => {
    const fixture = createMatchList(['scheduled', 'live', 'finished'])
    const otherFixture = createMatchList(['scheduled'])

    const state = requireLiveState(fixture.tournamentId)

    expect(state.liveMatch?.id).toBe(fixture.matchIds[1])
    expect(state.upcomingMatches.map((match) => match.id)).toEqual([
      fixture.matchIds[0],
    ])
    expect(state.upcomingMatches.map((match) => match.id)).not.toContain(
      otherFixture.matchIds[0],
    )
  })

  it('returns only public MatchDto keys', () => {
    const fixture = createMatchList(['live', 'scheduled'])

    const state = requireLiveState(fixture.tournamentId)

    if (state.liveMatch === null) {
      throw new Error('Expected a live match')
    }

    expectPublicMatch(state.liveMatch)

    for (const match of state.upcomingMatches) {
      expectPublicMatch(match)
    }
  })

  it('keeps scheduled knockout labels and null teams intact', () => {
    const tournamentId = insertTournament()
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    const homeTeamId = insertTeamRow(tournamentId, 'Alfa', { groupId })
    const awayTeamId = insertTeamRow(tournamentId, 'Beta', { groupId })
    const liveId = insertMatchRow(tournamentId, {
      groupId,
      roundNumber: 1,
      matchOrder: 1,
      homeTeamId,
      awayTeamId,
      status: 'live',
      startedAt: STARTED_AT,
    })
    const semifinalId = insertMatchRow(tournamentId, {
      stage: 'semifinal',
      matchOrder: 2,
      homeLabel: '1.º Grupo A',
      awayLabel: '2.º Grupo B',
      status: 'scheduled',
    })
    const finalId = insertMatchRow(tournamentId, {
      stage: 'final',
      matchOrder: 3,
      homeLabel: 'Ganador semifinal 1',
      awayLabel: 'Ganador semifinal 2',
      status: 'scheduled',
    })

    const state = requireLiveState(tournamentId)

    expect(state.liveMatch?.id).toBe(liveId)
    expect(state.upcomingMatches).toHaveLength(2)
    expect(state.upcomingMatches[0]).toMatchObject({
      id: semifinalId,
      stage: 'semifinal',
      homeTeam: null,
      awayTeam: null,
      homeLabel: '1.º Grupo A',
      awayLabel: '2.º Grupo B',
    })
    expect(state.upcomingMatches[1]).toMatchObject({
      id: finalId,
      stage: 'final',
      homeTeam: null,
      awayTeam: null,
      homeLabel: 'Ganador semifinal 1',
      awayLabel: 'Ganador semifinal 2',
    })
  })

  it('reflects state after start, finish, reopen and unstart', () => {
    const fixture = createMatchList(['scheduled', 'scheduled'])
    const [firstMatchId, secondMatchId] = fixture.matchIds

    if (firstMatchId === undefined || secondMatchId === undefined) {
      throw new Error('Expected two matches')
    }

    let state = requireLiveState(fixture.tournamentId)

    expect(state.revision).toBe(0)
    expect(state.liveMatch).toBeNull()
    expect(state.upcomingMatches.map((match) => match.id)).toEqual([
      firstMatchId,
      secondMatchId,
    ])

    expectStarted(startMatch(db, fixture.tournamentId, firstMatchId))
    state = requireLiveState(fixture.tournamentId)

    expect(state.revision).toBe(1)
    expect(state.liveMatch?.id).toBe(firstMatchId)
    expect(state.upcomingMatches.map((match) => match.id)).toEqual([
      secondMatchId,
    ])

    expectFinished(finishMatch(db, fixture.tournamentId, firstMatchId))
    state = requireLiveState(fixture.tournamentId)

    expect(state.revision).toBe(2)
    expect(state.liveMatch).toBeNull()
    expect(state.upcomingMatches.map((match) => match.id)).toEqual([
      secondMatchId,
    ])

    expectReopened(reopenMatch(db, fixture.tournamentId, firstMatchId))
    state = requireLiveState(fixture.tournamentId)

    expect(state.revision).toBe(3)
    expect(state.liveMatch?.id).toBe(firstMatchId)
    expect(state.upcomingMatches.map((match) => match.id)).toEqual([
      secondMatchId,
    ])

    expectUnstarted(unstartMatch(db, fixture.tournamentId, firstMatchId))
    state = requireLiveState(fixture.tournamentId)

    expect(state.revision).toBe(4)
    expect(state.liveMatch).toBeNull()
    expect(state.upcomingMatches.map((match) => match.id)).toEqual([
      firstMatchId,
      secondMatchId,
    ])
  })
})

describe('live lifecycle regressions', () => {
  it('bumps only on real state changes in the full sequence', () => {
    const fixture = createMatchFixture(
      { scheduledAt: '2026-12-18T09:00:00.000Z' },
      { updatedAt: OLD_UPDATED_AT },
    )

    expect(requireTournamentRow(fixture.tournamentId).revision).toBe(0)

    expectStarted(startMatch(db, fixture.tournamentId, fixture.matchId))
    expect(requireTournamentRow(fixture.tournamentId).revision).toBe(1)

    expectAdjusted(
      adjustMatchCounter(db, fixture.tournamentId, fixture.matchId, {
        counter: 'goals',
        side: 'home',
        delta: 1,
      }),
    )
    expect(requireTournamentRow(fixture.tournamentId).revision).toBe(2)

    expectAdjusted(
      adjustMatchCounter(db, fixture.tournamentId, fixture.matchId, {
        counter: 'goals',
        side: 'home',
        delta: -1,
      }),
    )
    expect(requireTournamentRow(fixture.tournamentId).revision).toBe(3)

    const noOp = expectAdjusted(
      adjustMatchCounter(db, fixture.tournamentId, fixture.matchId, {
        counter: 'goals',
        side: 'home',
        delta: -1,
      }),
    )

    expect(noOp.changed).toBe(false)
    expect(requireTournamentRow(fixture.tournamentId).revision).toBe(3)

    expectFinished(finishMatch(db, fixture.tournamentId, fixture.matchId))
    expect(requireTournamentRow(fixture.tournamentId).revision).toBe(4)

    expectReopened(reopenMatch(db, fixture.tournamentId, fixture.matchId))
    expect(requireTournamentRow(fixture.tournamentId).revision).toBe(5)

    expectUnstarted(unstartMatch(db, fixture.tournamentId, fixture.matchId))
    expect(requireTournamentRow(fixture.tournamentId).revision).toBe(6)

    expectStarted(startMatch(db, fixture.tournamentId, fixture.matchId))
    expect(requireTournamentRow(fixture.tournamentId).revision).toBe(7)
  })

  it('keeps Phase 8 updates blocked after start and after finish', () => {
    const fixture = createMatchFixture({
      scheduledAt: '2026-12-18T09:00:00.000Z',
    })

    expectStarted(startMatch(db, fixture.tournamentId, fixture.matchId))
    const afterStart = readState(fixture.tournamentId, fixture.matchId)

    expect(
      updateMatch(db, fixture.tournamentId, fixture.matchId, {
        homeLabel: 'Nuevo',
      }),
    ).toEqual({ status: 'match_not_editable' })
    expect(readState(fixture.tournamentId, fixture.matchId)).toEqual(
      afterStart,
    )

    expectFinished(finishMatch(db, fixture.tournamentId, fixture.matchId))
    const afterFinish = readState(fixture.tournamentId, fixture.matchId)

    expect(
      updateMatch(db, fixture.tournamentId, fixture.matchId, {
        scheduledAt: '2026-12-19T09:00:00.000Z',
      }),
    ).toEqual({ status: 'match_not_editable' })
    expect(readState(fixture.tournamentId, fixture.matchId)).toEqual(
      afterFinish,
    )
  })

  it('covers every status of every result union', () => {
    const startStatuses: Record<StartMatchResult['status'], true> = {
      started: true,
      tournament_not_found: true,
      match_not_found: true,
      match_not_scheduled: true,
      teams_missing: true,
      another_match_live: true,
    }
    const adjustStatuses: Record<
      AdjustMatchCounterResult['status'],
      true
    > = {
      adjusted: true,
      tournament_not_found: true,
      match_not_found: true,
      match_not_live: true,
    }
    const finishStatuses: Record<FinishMatchResult['status'], true> = {
      finished: true,
      tournament_not_found: true,
      match_not_found: true,
      match_not_live: true,
      knockout_draw: true,
    }
    const reopenStatuses: Record<ReopenMatchResult['status'], true> = {
      reopened: true,
      tournament_not_found: true,
      match_not_found: true,
      match_not_finished: true,
      another_match_live: true,
    }
    const unstartStatuses: Record<UnstartMatchResult['status'], true> = {
      unstarted: true,
      tournament_not_found: true,
      match_not_found: true,
      match_not_live: true,
    }

    expect(Object.keys(startStatuses).sort()).toEqual([
      'another_match_live',
      'match_not_found',
      'match_not_scheduled',
      'started',
      'teams_missing',
      'tournament_not_found',
    ])
    expect(Object.keys(adjustStatuses).sort()).toEqual([
      'adjusted',
      'match_not_found',
      'match_not_live',
      'tournament_not_found',
    ])
    expect(Object.keys(finishStatuses).sort()).toEqual([
      'finished',
      'knockout_draw',
      'match_not_found',
      'match_not_live',
      'tournament_not_found',
    ])
    expect(Object.keys(reopenStatuses).sort()).toEqual([
      'another_match_live',
      'match_not_finished',
      'match_not_found',
      'reopened',
      'tournament_not_found',
    ])
    expect(Object.keys(unstartStatuses).sort()).toEqual([
      'match_not_found',
      'match_not_live',
      'tournament_not_found',
      'unstarted',
    ])
  })
})
