import { createServer, type Server } from 'node:http'
import { asc, eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp, createRouter, toNodeListener } from 'h3'
import loginHandler from '../server/api/admin/login.post'
import adminStandingsHandler from '../server/api/admin/tournaments/[id]/standings.get'
import adminChooseTieWinnerHandler from '../server/api/admin/tournaments/[id]/groups/[groupId]/tiebreak.post'
import adminClearTiebreakHandler from '../server/api/admin/tournaments/[id]/groups/[groupId]/tiebreak.delete'
import publicStandingsHandler from '../server/api/tournaments/[id]/standings.get'
import {
  groups,
  matches,
  teams,
  tournaments,
  type NewMatch,
  type NewTeam,
  type NewTournament,
} from '../server/database/schema'
import { adminGuard } from '../server/utils/admin-guard'
import { hashPassword } from '../server/utils/password'
import { resetLoginRateLimiterForTests } from '../server/utils/rate-limit'
import {
  createTestDatabase,
  destroyTestDatabase,
  type TestDatabase,
} from './helpers/database'

const TEST_PASSWORD = 'correct horse battery staple'
const TEST_SESSION_SECRET = 'a'.repeat(64)
const SESSION_COOKIE_NAME = 'puig_admin_session'
const MISSING_ID = 9999
const INVALID_IDS = ['abc', '0', '-1', '1.5', '01', '99999999999999999999']
const FOREIGN_ORIGIN = 'https://evil.example'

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

const originalEnv = {
  ADMIN_PASSWORD_HASH: process.env.ADMIN_PASSWORD_HASH,
  SESSION_SECRET: process.env.SESSION_SECRET,
  TRUST_PROXY: process.env.TRUST_PROXY,
  NODE_ENV: process.env.NODE_ENV,
  TOURNAMENT_TIMEZONE: process.env.TOURNAMENT_TIMEZONE,
}

interface RequestOptions {
  method?: string
  body?: string
  cookie?: string
  origin?: string | null
  headers?: Record<string, string>
  contentType?: string | null
}

interface StandingsRowBody {
  position: number
  team: { id: number }
  unresolvedTie: boolean
}

interface GroupStandingsBody {
  id: number
  rows: StandingsRowBody[]
  unresolvedTies: Array<{ teamIds: number[] }>
  complete: boolean
  needsManualDecision: boolean
}

interface StandingsBody {
  revision: number
  groups: GroupStandingsBody[]
}

interface ApiErrorBody {
  error: string
  issues?: Array<{ path: string; code: string; message: string }>
}

interface MatchOptions {
  groupId: number
  status?: NewMatch['status']
  homeTeamId: number
  awayTeamId: number
  homeGoals?: number
  awayGoals?: number
  matchOrder?: number
}

interface TwoWayFixture {
  tournamentId: number
  groupId: number
  teamIds: { a: number; b: number }
}

interface ThreeWayFixture {
  tournamentId: number
  groupId: number
  teamIds: { a: number; b: number; c: number }
}

let passwordHash = ''
let testDatabase: TestDatabase
let server: Server | undefined
let baseUrl = ''
let adminCookie = ''
let nextMatchOrder = 1

function restoreOriginalEnv(): void {
  for (const [key, value] of Object.entries(originalEnv)) {
    if (value === undefined) {
      delete process.env[key]
    } else {
      process.env[key] = value
    }
  }
}

async function request(
  path: string,
  options: RequestOptions = {},
): Promise<Response> {
  const headers: Record<string, string> = { ...options.headers }

  if (options.origin !== null) {
    headers.origin = options.origin ?? baseUrl
  }

  if (options.body !== undefined && options.contentType !== null) {
    headers['content-type'] = options.contentType ?? 'application/json'
  }

  if (options.cookie !== undefined) {
    headers.cookie = options.cookie
  }

  return fetch(`${baseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body,
    redirect: 'manual',
  })
}

function adminRequest(
  path: string,
  options: Omit<RequestOptions, 'cookie'> = {},
): Promise<Response> {
  return request(path, { ...options, cookie: adminCookie })
}

function login(password: string): Promise<Response> {
  return request('/api/admin/login', {
    method: 'POST',
    body: JSON.stringify({ password }),
  })
}

function getSessionCookiePair(response: Response): string {
  const sessionCookie = response.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith(`${SESSION_COOKIE_NAME}=`))

  if (sessionCookie === undefined) {
    throw new Error('The session cookie was not set')
  }

  const [pair] = sessionCookie.split(';')

  if (pair === undefined) {
    throw new Error('The session cookie has an invalid format')
  }

  return pair
}

async function loginSuccessfully(): Promise<string> {
  const response = await login(TEST_PASSWORD)
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ ok: true })

  return getSessionCookiePair(response)
}

function insertTournament(
  overrides: Partial<NewTournament> = {},
): number {
  const row = testDatabase.db
    .insert(tournaments)
    .values({ name: 'Torneo', status: 'in_progress', ...overrides })
    .returning({ id: tournaments.id })
    .get()

  if (row === undefined) {
    throw new Error('Expected the tournament to be inserted')
  }

  return row.id
}

function insertGroupRow(
  tournamentId: number,
  name = 'Grupo A',
  sortOrder = 1,
): number {
  const row = testDatabase.db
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
  const row = testDatabase.db
    .insert(teams)
    .values({ tournamentId, name, groupId, ...overrides })
    .returning({ id: teams.id })
    .get()

  if (row === undefined) {
    throw new Error('Expected the team to be inserted')
  }

  return row.id
}

function insertMatchRow(
  tournamentId: number,
  options: MatchOptions,
): number {
  const row = testDatabase.db
    .insert(matches)
    .values({
      tournamentId,
      stage: 'group',
      groupId: options.groupId,
      matchOrder: options.matchOrder ?? nextMatchOrder,
      homeTeamId: options.homeTeamId,
      awayTeamId: options.awayTeamId,
      status: options.status ?? 'finished',
      homeGoals: options.homeGoals ?? 0,
      awayGoals: options.awayGoals ?? 0,
      homeFouls: 0,
      awayFouls: 0,
    })
    .returning({ id: matches.id })
    .get()

  nextMatchOrder += 1

  if (row === undefined) {
    throw new Error('Expected the match to be inserted')
  }

  return row.id
}

function createTwoWayTieFixture(
  tournamentOverrides: Partial<NewTournament> = {},
): TwoWayFixture {
  const tournamentId = insertTournament({
    qualifiersPerGroup: 1,
    ...tournamentOverrides,
  })
  const groupId = insertGroupRow(tournamentId)
  const a = insertTeamRow(tournamentId, 'Alfa', groupId)
  const b = insertTeamRow(tournamentId, 'Beta', groupId)

  insertMatchRow(tournamentId, {
    groupId,
    homeTeamId: a,
    awayTeamId: b,
    homeGoals: 1,
    awayGoals: 1,
  })

  return { tournamentId, groupId, teamIds: { a, b } }
}

function createThreeWayTieFixture(): ThreeWayFixture {
  const tournamentId = insertTournament({ qualifiersPerGroup: 2 })
  const groupId = insertGroupRow(tournamentId)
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

function tiebreakPath(
  tournamentId: number | string,
  groupId: number | string,
): string {
  return `/api/admin/tournaments/${tournamentId}/groups/${groupId}/tiebreak`
}

function getTournamentRow(tournamentId: number) {
  return testDatabase.db
    .select()
    .from(tournaments)
    .where(eq(tournaments.id, tournamentId))
    .get()
}

function requireTournamentRow(tournamentId: number) {
  const row = getTournamentRow(tournamentId)

  if (row === undefined) {
    throw new Error('Expected the tournament row to exist')
  }

  return row
}

function getTeamOverride(teamId: number): number | null {
  const row = testDatabase.db
    .select({ tiebreakOverride: teams.tiebreakOverride })
    .from(teams)
    .where(eq(teams.id, teamId))
    .get()

  if (row === undefined) {
    throw new Error('Expected the team row to exist')
  }

  return row.tiebreakOverride
}

function databaseSnapshot(tournamentId: number): string {
  return JSON.stringify({
    tournament: getTournamentRow(tournamentId),
    teams: testDatabase.db
      .select()
      .from(teams)
      .where(eq(teams.tournamentId, tournamentId))
      .orderBy(asc(teams.id))
      .all(),
    matches: testDatabase.db
      .select()
      .from(matches)
      .where(eq(matches.tournamentId, tournamentId))
      .orderBy(asc(matches.id))
      .all(),
  })
}

function expectNoStore(response: Response): void {
  expect(response.headers.get('cache-control')).toBe('no-store')
}

async function expectInvalidId(response: Response): Promise<void> {
  expect(response.status).toBe(400)
  expect(await response.json()).toEqual({ error: 'invalid_id' })
  expectNoStore(response)
}

async function expectApiError(
  response: Response,
  status: number,
  error: string,
): Promise<void> {
  expect(response.status).toBe(status)
  expect(await response.json()).toEqual({ error })
  expectNoStore(response)
}

function expectIssuePaths(
  body: ApiErrorBody,
  paths: readonly string[],
): void {
  expect(body.error).toBe('invalid_request')
  expect(body.issues?.map((issue) => issue.path).sort()).toEqual(
    [...paths].sort(),
  )
}

async function readAdminStandings(
  tournamentId: number,
): Promise<StandingsBody> {
  const response = await adminRequest(
    `/api/admin/tournaments/${tournamentId}/standings`,
  )
  expect(response.status).toBe(200)
  return (await response.json()) as StandingsBody
}

beforeAll(async () => {
  passwordHash = await hashPassword(TEST_PASSWORD)
  testDatabase = createTestDatabase()

  process.env.ADMIN_PASSWORD_HASH = passwordHash
  process.env.SESSION_SECRET = TEST_SESSION_SECRET
  process.env.TRUST_PROXY = 'false'
  process.env.NODE_ENV = 'test'
  process.env.TOURNAMENT_TIMEZONE = 'Europe/Madrid'
  resetLoginRateLimiterForTests()

  const app = createApp()
  const router = createRouter()

  router.post('/api/admin/login', loginHandler)
  router.post(
    '/api/admin/tournaments/:id/groups/:groupId/tiebreak',
    adminChooseTieWinnerHandler,
  )
  router.delete(
    '/api/admin/tournaments/:id/groups/:groupId/tiebreak',
    adminClearTiebreakHandler,
  )
  router.get(
    '/api/admin/tournaments/:id/standings',
    adminStandingsHandler,
  )
  router.get('/api/tournaments/:id/standings', publicStandingsHandler)

  app.use(adminGuard)
  app.use(router.handler)

  const httpServer = createServer(toNodeListener(app))
  server = httpServer

  await new Promise<void>((resolve, reject) => {
    httpServer.once('error', reject)
    httpServer.listen(0, '127.0.0.1', () => resolve())
  })

  const address = server.address()

  if (address === null || typeof address === 'string') {
    throw new Error('The test server did not expose a TCP port')
  }

  baseUrl = `http://127.0.0.1:${address.port}`
  adminCookie = await loginSuccessfully()
})

afterAll(async () => {
  if (server !== undefined) {
    await new Promise<void>((resolve) => {
      server?.close(() => resolve())
    })
  }

  destroyTestDatabase(testDatabase)
  restoreOriginalEnv()
  resetLoginRateLimiterForTests()
})

beforeEach(() => {
  testDatabase.db.delete(tournaments).run()
  nextMatchOrder = 1
})

describe('tie-break guard', () => {
  it('protects the choose and clear routes with no database changes', async () => {
    const fixture = createTwoWayTieFixture()
    const path = tiebreakPath(fixture.tournamentId, fixture.groupId)
    const requests = [
      {
        method: 'POST',
        body: JSON.stringify({ teamId: fixture.teamIds.b }),
      },
      { method: 'DELETE', body: 'not-json' },
    ]

    for (const guardedRequest of requests) {
      const response = await request(path, {
        method: guardedRequest.method,
        body: guardedRequest.body,
      })
      expect(response.status).toBe(401)
      expect(await response.json()).toEqual({ error: 'unauthorized' })
      expectNoStore(response)
    }

    const before = databaseSnapshot(fixture.tournamentId)

    for (const guardedRequest of requests) {
      const response = await adminRequest(path, {
        method: guardedRequest.method,
        body: guardedRequest.body,
        origin: FOREIGN_ORIGIN,
      })
      expect(response.status).toBe(403)
      expect(await response.json()).toEqual({ error: 'forbidden_origin' })
      expectNoStore(response)
    }

    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)

    const success = await adminRequest(path, {
      method: 'POST',
      body: JSON.stringify({ teamId: fixture.teamIds.b }),
    })
    expect(success.status).toBe(200)
    expectNoStore(success)
  })
})

describe('tie-break ids', () => {
  it('rejects invalid tournament and group ids before reading the body', async () => {
    const fixture = createTwoWayTieFixture()
    const before = databaseSnapshot(fixture.tournamentId)
    const routes = [
      {
        method: 'POST',
        body: '{"teamId":"invalid"}',
      },
      { method: 'DELETE', body: 'not-json' },
    ]

    for (const route of routes) {
      for (const invalidId of INVALID_IDS) {
        await expectInvalidId(
          await adminRequest(tiebreakPath(invalidId, fixture.groupId), {
            method: route.method,
            body: route.body,
          }),
        )
        await expectInvalidId(
          await adminRequest(tiebreakPath(fixture.tournamentId, invalidId), {
            method: route.method,
            body: route.body,
          }),
        )
      }
    }

    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
  })
})

describe('POST tie-break decision body', () => {
  it('rejects invalid bodies with the expected issue paths', async () => {
    const fixture = createTwoWayTieFixture()
    const path = tiebreakPath(fixture.tournamentId, fixture.groupId)
    const before = databaseSnapshot(fixture.tournamentId)
    const invalidBodies: Array<{ body: string; paths: string[] }> = [
      { body: '{}', paths: ['teamId'] },
      { body: JSON.stringify({ teamId: 0 }), paths: ['teamId'] },
      { body: JSON.stringify({ teamId: -1 }), paths: ['teamId'] },
      { body: JSON.stringify({ teamId: 1.5 }), paths: ['teamId'] },
      { body: JSON.stringify({ teamId: '1' }), paths: ['teamId'] },
      {
        body: JSON.stringify({ teamId: fixture.teamIds.a, extra: true }),
        paths: ['extra'],
      },
    ]

    for (const testCase of invalidBodies) {
      const response = await adminRequest(path, {
        method: 'POST',
        body: testCase.body,
      })
      expect(response.status).toBe(400)
      expectNoStore(response)
      expectIssuePaths(
        (await response.json()) as ApiErrorBody,
        testCase.paths,
      )
    }

    const malformed = await adminRequest(path, {
      method: 'POST',
      body: '{"teamId":',
    })
    expect(malformed.status).toBe(400)
    expectNoStore(malformed)
    const malformedBody = (await malformed.json()) as ApiErrorBody
    expect(malformedBody.error).toBe('invalid_request')
    expect(malformedBody.issues?.[0]?.code).toBe('invalid_json')

    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
  })

  it('validates the body before checking the tournament or the group', async () => {
    const fixture = createTwoWayTieFixture()

    for (const path of [
      tiebreakPath(MISSING_ID, MISSING_ID),
      tiebreakPath(fixture.tournamentId, MISSING_ID),
    ]) {
      const response = await adminRequest(path, {
        method: 'POST',
        body: '{}',
      })
      expect(response.status).toBe(400)
      expectIssuePaths((await response.json()) as ApiErrorBody, ['teamId'])
    }
  })
})

describe('POST tie-break status mapping', () => {
  it('returns not_found for a missing tournament', async () => {
    const fixture = createTwoWayTieFixture()
    const before = databaseSnapshot(fixture.tournamentId)

    await expectApiError(
      await adminRequest(tiebreakPath(MISSING_ID, fixture.groupId), {
        method: 'POST',
        body: JSON.stringify({ teamId: fixture.teamIds.a }),
      }),
      404,
      'not_found',
    )
    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
  })

  it('returns group_not_found for missing and foreign groups', async () => {
    const fixture = createTwoWayTieFixture()
    const otherFixture = createTwoWayTieFixture()
    const before = databaseSnapshot(fixture.tournamentId)
    const otherBefore = databaseSnapshot(otherFixture.tournamentId)

    await expectApiError(
      await adminRequest(tiebreakPath(fixture.tournamentId, MISSING_ID), {
        method: 'POST',
        body: JSON.stringify({ teamId: fixture.teamIds.a }),
      }),
      404,
      'group_not_found',
    )
    await expectApiError(
      await adminRequest(
        tiebreakPath(fixture.tournamentId, otherFixture.groupId),
        {
          method: 'POST',
          body: JSON.stringify({ teamId: fixture.teamIds.a }),
        },
      ),
      404,
      'group_not_found',
    )

    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
    expect(databaseSnapshot(otherFixture.tournamentId)).toBe(otherBefore)
  })

  it('returns team_not_found for missing and foreign teams', async () => {
    const fixture = createTwoWayTieFixture()
    const otherFixture = createTwoWayTieFixture()
    const before = databaseSnapshot(fixture.tournamentId)
    const otherBefore = databaseSnapshot(otherFixture.tournamentId)

    await expectApiError(
      await adminRequest(tiebreakPath(fixture.tournamentId, fixture.groupId), {
        method: 'POST',
        body: JSON.stringify({ teamId: MISSING_ID }),
      }),
      404,
      'team_not_found',
    )
    await expectApiError(
      await adminRequest(tiebreakPath(fixture.tournamentId, fixture.groupId), {
        method: 'POST',
        body: JSON.stringify({ teamId: otherFixture.teamIds.a }),
      }),
      404,
      'team_not_found',
    )

    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
    expect(databaseSnapshot(otherFixture.tournamentId)).toBe(otherBefore)
  })

  it('returns team_not_in_group when the team belongs to another group', async () => {
    const tournamentId = insertTournament({ qualifiersPerGroup: 1 })
    const groupAId = insertGroupRow(tournamentId, 'Grupo A', 1)
    const groupBId = insertGroupRow(tournamentId, 'Grupo B', 2)
    const a = insertTeamRow(tournamentId, 'Alfa', groupAId)
    const b = insertTeamRow(tournamentId, 'Beta', groupAId)
    const foreignTeam = insertTeamRow(tournamentId, 'Gamma', groupBId)

    insertMatchRow(tournamentId, {
      groupId: groupAId,
      homeTeamId: a,
      awayTeamId: b,
      homeGoals: 1,
      awayGoals: 1,
    })
    const before = databaseSnapshot(tournamentId)

    await expectApiError(
      await adminRequest(tiebreakPath(tournamentId, groupAId), {
        method: 'POST',
        body: JSON.stringify({ teamId: foreignTeam }),
      }),
      409,
      'team_not_in_group',
    )

    expect(databaseSnapshot(tournamentId)).toBe(before)
    expect(requireTournamentRow(tournamentId).revision).toBe(0)
  })

  it('returns group_not_complete for an unfinished group', async () => {
    const tournamentId = insertTournament({ qualifiersPerGroup: 1 })
    const groupId = insertGroupRow(tournamentId)
    const a = insertTeamRow(tournamentId, 'Alfa', groupId)
    const b = insertTeamRow(tournamentId, 'Beta', groupId)

    insertMatchRow(tournamentId, {
      groupId,
      status: 'scheduled',
      homeTeamId: a,
      awayTeamId: b,
      homeGoals: 1,
      awayGoals: 1,
    })
    const before = databaseSnapshot(tournamentId)

    await expectApiError(
      await adminRequest(tiebreakPath(tournamentId, groupId), {
        method: 'POST',
        body: JSON.stringify({ teamId: a }),
      }),
      409,
      'group_not_complete',
    )

    expect(databaseSnapshot(tournamentId)).toBe(before)
  })

  it('returns no_unresolved_tie for a complete group without a tie', async () => {
    const tournamentId = insertTournament({ qualifiersPerGroup: 1 })
    const groupId = insertGroupRow(tournamentId)
    const a = insertTeamRow(tournamentId, 'Alfa', groupId)
    const b = insertTeamRow(tournamentId, 'Beta', groupId)

    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId: a,
      awayTeamId: b,
      homeGoals: 2,
      awayGoals: 0,
    })
    const before = databaseSnapshot(tournamentId)

    await expectApiError(
      await adminRequest(tiebreakPath(tournamentId, groupId), {
        method: 'POST',
        body: JSON.stringify({ teamId: a }),
      }),
      409,
      'no_unresolved_tie',
    )

    expect(databaseSnapshot(tournamentId)).toBe(before)
  })

  it.each([
    ['without manual', TIEBREAKERS_WITHOUT_MANUAL],
    ['with manual not last', TIEBREAKERS_WITH_MANUAL_NOT_LAST],
  ])(
    'returns manual_tiebreak_not_configured %s',
    async (_label, tiebreakers) => {
      const fixture = createTwoWayTieFixture({
        tiebreakers: JSON.stringify(tiebreakers),
      })
      const before = databaseSnapshot(fixture.tournamentId)

      await expectApiError(
        await adminRequest(
          tiebreakPath(fixture.tournamentId, fixture.groupId),
          {
            method: 'POST',
            body: JSON.stringify({ teamId: fixture.teamIds.a }),
          },
        ),
        409,
        'manual_tiebreak_not_configured',
      )

      expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
    },
  )
})

describe('POST tie-break decisions', () => {
  it('chooses a two-way tie winner and reorders the standings', async () => {
    const fixture = createTwoWayTieFixture()
    const path = tiebreakPath(fixture.tournamentId, fixture.groupId)

    const response = await adminRequest(path, {
      method: 'POST',
      body: JSON.stringify({ teamId: fixture.teamIds.b }),
    })
    expect(response.status).toBe(200)
    expectNoStore(response)

    const body = (await response.json()) as {
      ok: boolean
      tiebreakOverride: number
      revision: number
    }
    expect(Object.keys(body).sort()).toEqual([
      'ok',
      'revision',
      'tiebreakOverride',
    ])
    expect(body).toEqual({
      ok: true,
      tiebreakOverride: 1,
      revision: 1,
    })
    expect(getTeamOverride(fixture.teamIds.a)).toBeNull()
    expect(getTeamOverride(fixture.teamIds.b)).toBe(1)
    expect(requireTournamentRow(fixture.tournamentId).revision).toBe(1)

    const standings = await readAdminStandings(fixture.tournamentId)
    const group = standings.groups[0] as GroupStandingsBody

    expect(standings.revision).toBe(1)
    expect(group.rows.map((row) => row.team.id)).toEqual([
      fixture.teamIds.b,
      fixture.teamIds.a,
    ])
    expect(group.rows.map((row) => row.position)).toEqual([1, 2])
    expect(group.unresolvedTies).toEqual([])
    expect(group.rows.map((row) => row.unresolvedTie)).toEqual([
      false,
      false,
    ])
  })

  it('resolves a three-way tie with two consecutive choices', async () => {
    const fixture = createThreeWayTieFixture()
    const path = tiebreakPath(fixture.tournamentId, fixture.groupId)

    const first = await adminRequest(path, {
      method: 'POST',
      body: JSON.stringify({ teamId: fixture.teamIds.b }),
    })
    expect(first.status).toBe(200)
    expect(await first.json()).toEqual({
      ok: true,
      tiebreakOverride: 1,
      revision: 1,
    })

    const second = await adminRequest(path, {
      method: 'POST',
      body: JSON.stringify({ teamId: fixture.teamIds.a }),
    })
    expect(second.status).toBe(200)
    expect(await second.json()).toEqual({
      ok: true,
      tiebreakOverride: 2,
      revision: 2,
    })

    expect(getTeamOverride(fixture.teamIds.a)).toBe(2)
    expect(getTeamOverride(fixture.teamIds.b)).toBe(1)
    expect(getTeamOverride(fixture.teamIds.c)).toBeNull()
    expect(requireTournamentRow(fixture.tournamentId).revision).toBe(2)

    const standings = await readAdminStandings(fixture.tournamentId)
    const group = standings.groups[0] as GroupStandingsBody

    expect(group.rows.map((row) => row.team.id)).toEqual([
      fixture.teamIds.b,
      fixture.teamIds.a,
      fixture.teamIds.c,
    ])
    expect(group.unresolvedTies).toEqual([])

    const cleared = await adminRequest(path, { method: 'DELETE' })
    expect(cleared.status).toBe(200)
    expect(await cleared.json()).toEqual({
      ok: true,
      count: 2,
      revision: 3,
    })

    for (const teamId of [
      fixture.teamIds.a,
      fixture.teamIds.b,
      fixture.teamIds.c,
    ]) {
      expect(getTeamOverride(teamId)).toBeNull()
    }
  })
})

describe('DELETE tie-break decisions', () => {
  it('clears a two-way decision, restores the tie and bumps the revision', async () => {
    const fixture = createTwoWayTieFixture()
    const path = tiebreakPath(fixture.tournamentId, fixture.groupId)

    const chosen = await adminRequest(path, {
      method: 'POST',
      body: JSON.stringify({ teamId: fixture.teamIds.b }),
    })
    expect(chosen.status).toBe(200)

    const response = await adminRequest(path, {
      method: 'DELETE',
      body: 'not-json',
    })
    expect(response.status).toBe(200)
    expectNoStore(response)

    const body = (await response.json()) as {
      ok: boolean
      count: number
      revision: number
    }
    expect(Object.keys(body).sort()).toEqual(['count', 'ok', 'revision'])
    expect(body).toEqual({ ok: true, count: 1, revision: 2 })
    expect(getTeamOverride(fixture.teamIds.a)).toBeNull()
    expect(getTeamOverride(fixture.teamIds.b)).toBeNull()
    expect(requireTournamentRow(fixture.tournamentId).revision).toBe(2)

    const standings = await readAdminStandings(fixture.tournamentId)
    const group = standings.groups[0] as GroupStandingsBody

    expect(group.rows.map((row) => row.team.id)).toEqual([
      fixture.teamIds.a,
      fixture.teamIds.b,
    ])
    expect(group.unresolvedTies).toEqual([
      { teamIds: [fixture.teamIds.a, fixture.teamIds.b] },
    ])
    expect(group.rows.map((row) => row.unresolvedTie)).toEqual([true, true])
  })

  it('returns count 0 and keeps the revision when there is nothing to clear', async () => {
    const fixture = createTwoWayTieFixture()
    const path = tiebreakPath(fixture.tournamentId, fixture.groupId)

    testDatabase.db
      .update(tournaments)
      .set({ revision: 5 })
      .where(eq(tournaments.id, fixture.tournamentId))
      .run()
    const before = databaseSnapshot(fixture.tournamentId)

    const response = await adminRequest(path, { method: 'DELETE' })
    expect(response.status).toBe(200)
    expectNoStore(response)
    expect(await response.json()).toEqual({
      ok: true,
      count: 0,
      revision: 5,
    })
    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
    expect(requireTournamentRow(fixture.tournamentId).revision).toBe(5)
  })

  it('returns not_found for a missing tournament and group_not_found for a missing group', async () => {
    const fixture = createTwoWayTieFixture()
    const before = databaseSnapshot(fixture.tournamentId)

    await expectApiError(
      await adminRequest(tiebreakPath(MISSING_ID, fixture.groupId), {
        method: 'DELETE',
      }),
      404,
      'not_found',
    )
    await expectApiError(
      await adminRequest(tiebreakPath(fixture.tournamentId, MISSING_ID), {
        method: 'DELETE',
      }),
      404,
      'group_not_found',
    )

    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
  })

  it('leaves a stale override in the database after the results change', async () => {
    const fixture = createTwoWayTieFixture()
    const path = tiebreakPath(fixture.tournamentId, fixture.groupId)

    const chosen = await adminRequest(path, {
      method: 'POST',
      body: JSON.stringify({ teamId: fixture.teamIds.b }),
    })
    expect(chosen.status).toBe(200)

    testDatabase.db
      .update(matches)
      .set({ homeGoals: 3, awayGoals: 0 })
      .where(eq(matches.tournamentId, fixture.tournamentId))
      .run()

    const standings = await readAdminStandings(fixture.tournamentId)
    const group = standings.groups[0] as GroupStandingsBody

    expect(group.rows.map((row) => row.team.id)).toEqual([
      fixture.teamIds.a,
      fixture.teamIds.b,
    ])
    expect(group.unresolvedTies).toEqual([])
    expect(getTeamOverride(fixture.teamIds.b)).toBe(1)

    const cleared = await adminRequest(path, { method: 'DELETE' })
    expect(cleared.status).toBe(200)
    expect(await cleared.json()).toEqual({
      ok: true,
      count: 1,
      revision: 2,
    })
    expect(getTeamOverride(fixture.teamIds.b)).toBeNull()
  })
})

describe('tie-break draft tournaments', () => {
  it('allows the admin to resolve a draft tournament tie', async () => {
    const fixture = createTwoWayTieFixture({ status: 'draft' })
    const path = tiebreakPath(fixture.tournamentId, fixture.groupId)

    const publicResponse = await request(
      `/api/tournaments/${fixture.tournamentId}/standings`,
    )
    expect(publicResponse.status).toBe(404)

    const response = await adminRequest(path, {
      method: 'POST',
      body: JSON.stringify({ teamId: fixture.teamIds.b }),
    })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      ok: true,
      tiebreakOverride: 1,
      revision: 1,
    })

    const standings = await readAdminStandings(fixture.tournamentId)
    const group = standings.groups[0] as GroupStandingsBody

    expect(standings.revision).toBe(1)
    expect(group.rows.map((row) => row.team.id)).toEqual([
      fixture.teamIds.b,
      fixture.teamIds.a,
    ])
    expect(getTeamOverride(fixture.teamIds.b)).toBe(1)
  })
})
