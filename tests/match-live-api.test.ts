import { createServer, type Server } from 'node:http'
import { asc, eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp, createRouter, toNodeListener } from 'h3'
import loginHandler from '../server/api/admin/login.post'
import adminAdjustCounterHandler from '../server/api/admin/tournaments/[id]/matches/[matchId]/counters.post'
import adminFinishMatchHandler from '../server/api/admin/tournaments/[id]/matches/[matchId]/finish.post'
import adminReopenMatchHandler from '../server/api/admin/tournaments/[id]/matches/[matchId]/reopen.post'
import adminStartMatchHandler from '../server/api/admin/tournaments/[id]/matches/[matchId]/start.post'
import adminUnstartMatchHandler from '../server/api/admin/tournaments/[id]/matches/[matchId]/unstart.post'
import publicLiveHandler from '../server/api/tournaments/[id]/live.get'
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

interface MatchTeamBody {
  id: number
  name: string
  shirtColor: string | null
  badgePath: string | null
}

interface MatchBody {
  id: number
  tournamentId: number
  stage: string
  groupId: number | null
  roundNumber: number | null
  matchOrder: number
  homeTeam: MatchTeamBody | null
  awayTeam: MatchTeamBody | null
  homeLabel: string | null
  awayLabel: string | null
  scheduledAt: string | null
  status: string
  homeGoals: number
  awayGoals: number
  homeFouls: number
  awayFouls: number
}

interface LiveStateBody {
  revision: number
  liveMatch: MatchBody | null
  upcomingMatches: MatchBody[]
  display: {
    mode: string
    panel: string
    showNextMatchPopup: boolean
  }
}

interface ApiErrorBody {
  error: string
  issues?: Array<{ path: string; code: string; message: string }>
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

interface LiveFixture {
  tournamentId: number
  groupId: number
  homeTeamId: number
  awayTeamId: number
  matchId: number
}

const MATCH_KEYS = [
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

const MATCH_TEAM_KEYS = ['badgePath', 'id', 'name', 'shirtColor']

const COUNTER_SIDES = [
  ['goals', 'home'],
  ['goals', 'away'],
  ['fouls', 'home'],
  ['fouls', 'away'],
] as const

const COUNTER_FIELD = {
  goals: { home: 'homeGoals', away: 'awayGoals' },
  fouls: { home: 'homeFouls', away: 'awayFouls' },
} as const

const LIFECYCLE_ROUTES = [
  { name: 'start', action: 'start', body: 'not-json' },
  { name: 'finish', action: 'finish', body: 'not-json' },
  { name: 'reopen', action: 'reopen', body: 'not-json' },
  { name: 'unstart', action: 'unstart', body: 'not-json' },
] as const

let passwordHash = ''
let testDatabase: TestDatabase
let server: Server | undefined
let baseUrl = ''
let adminCookie = ''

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
  options: MatchOptions = {},
): number {
  const row = testDatabase.db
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

function createLiveFixture(
  matchOverrides: MatchOptions = {},
  tournamentOverrides: Partial<NewTournament> = {},
): LiveFixture {
  const tournamentId = insertTournament(tournamentOverrides)
  const groupId = insertGroupRow(tournamentId)
  const homeTeamId = insertTeamRow(tournamentId, 'Alfa', groupId)
  const awayTeamId = insertTeamRow(tournamentId, 'Beta', groupId)
  const matchId = insertMatchRow(tournamentId, {
    groupId,
    roundNumber: 1,
    matchOrder: 1,
    homeTeamId,
    awayTeamId,
    ...matchOverrides,
  })

  return {
    tournamentId,
    groupId,
    homeTeamId,
    awayTeamId,
    matchId,
  }
}

function matchPath(tournamentId: number | string, matchId: number | string) {
  return `/api/admin/tournaments/${tournamentId}/matches/${matchId}`
}

function getMatchRow(matchId: number) {
  return testDatabase.db
    .select()
    .from(matches)
    .where(eq(matches.id, matchId))
    .get()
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

function expectMatchDto(match: MatchBody): void {
  expect(Object.keys(match).sort()).toEqual(MATCH_KEYS)
  expect(Object.keys(match)).not.toContain('startedAt')
  expect(Object.keys(match)).not.toContain('finishedAt')

  for (const team of [match.homeTeam, match.awayTeam]) {
    if (team !== null) {
      expect(Object.keys(team).sort()).toEqual(MATCH_TEAM_KEYS)
    }
  }
}

function expectUtcIsoTimestamp(value: string | null | undefined): void {
  expect(value).toBeTruthy()

  if (typeof value !== 'string') {
    throw new Error('Expected a UTC ISO timestamp')
  }

  expect(value).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
  expect(Number.isNaN(Date.parse(value))).toBe(false)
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
    '/api/admin/tournaments/:id/matches/:matchId/start',
    adminStartMatchHandler,
  )
  router.post(
    '/api/admin/tournaments/:id/matches/:matchId/finish',
    adminFinishMatchHandler,
  )
  router.post(
    '/api/admin/tournaments/:id/matches/:matchId/reopen',
    adminReopenMatchHandler,
  )
  router.post(
    '/api/admin/tournaments/:id/matches/:matchId/unstart',
    adminUnstartMatchHandler,
  )
  router.post(
    '/api/admin/tournaments/:id/matches/:matchId/counters',
    adminAdjustCounterHandler,
  )
  router.get('/api/tournaments/:id/live', publicLiveHandler)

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
})

describe('live control guard', () => {
  it('protects every admin route and serves them with a valid session', async () => {
    const fixture = createLiveFixture()
    const basePath = matchPath(fixture.tournamentId, fixture.matchId)
    const guardedRequests = [
      ...LIFECYCLE_ROUTES.map((route) => ({
        path: `${basePath}/${route.action}`,
        body: route.body,
      })),
      {
        path: `${basePath}/counters`,
        body: JSON.stringify({ counter: 'goals', side: 'home', delta: 1 }),
      },
    ]

    for (const guardedRequest of guardedRequests) {
      const response = await request(guardedRequest.path, {
        method: 'POST',
        body: guardedRequest.body,
      })

      expect(response.status).toBe(401)
      expect(await response.json()).toEqual({ error: 'unauthorized' })
      expectNoStore(response)
    }

    const before = databaseSnapshot(fixture.tournamentId)

    for (const guardedRequest of guardedRequests) {
      const response = await adminRequest(guardedRequest.path, {
        method: 'POST',
        body: guardedRequest.body,
        origin: FOREIGN_ORIGIN,
      })

      expect(response.status).toBe(403)
      expect(await response.json()).toEqual({ error: 'forbidden_origin' })
      expectNoStore(response)
    }

    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)

    const startResponse = await adminRequest(`${basePath}/start`, {
      method: 'POST',
      body: 'not-json',
    })
    expect(startResponse.status).toBe(200)
    expectNoStore(startResponse)
  })
})

describe('live control ids', () => {
  it('rejects invalid tournament and match ids before reading the body or calling the service', async () => {
    const fixture = createLiveFixture()
    const before = databaseSnapshot(fixture.tournamentId)
    const routes = [
      ...LIFECYCLE_ROUTES.map((route) => ({
        action: route.action,
        body: '{"ignored":true}',
      })),
      {
        action: 'counters',
        body: '{"counter":"invalid"}',
      },
    ]

    for (const route of routes) {
      for (const invalidId of INVALID_IDS) {
        await expectInvalidId(
          await adminRequest(
            `${matchPath(invalidId, fixture.matchId)}/${route.action}`,
            { method: 'POST', body: route.body },
          ),
        )
        await expectInvalidId(
          await adminRequest(
            `${matchPath(fixture.tournamentId, invalidId)}/${route.action}`,
            { method: 'POST', body: route.body },
          ),
        )
      }
    }

    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
  })
})

describe('POST match counters', () => {
  it('rejects invalid bodies with the expected issue paths', async () => {
    const fixture = createLiveFixture({
      status: 'live',
      startedAt: '2026-12-18T09:00:00.000Z',
    })
    const path = `${matchPath(fixture.tournamentId, fixture.matchId)}/counters`
    const before = databaseSnapshot(fixture.tournamentId)
    const invalidBodies: Array<{ body: string; paths: string[] }> = [
      { body: '{}', paths: ['counter', 'side', 'delta'] },
      {
        body: JSON.stringify({ counter: 'cards', side: 'home', delta: 1 }),
        paths: ['counter'],
      },
      {
        body: JSON.stringify({ counter: 'goals', side: 'both', delta: 1 }),
        paths: ['side'],
      },
      {
        body: JSON.stringify({ counter: 'goals', side: 'home', delta: 0 }),
        paths: ['delta'],
      },
      {
        body: JSON.stringify({ counter: 'goals', side: 'home', delta: 2 }),
        paths: ['delta'],
      },
      {
        body: JSON.stringify({ counter: 'goals', side: 'home', delta: '1' }),
        paths: ['delta'],
      },
      {
        body: JSON.stringify({ counter: 'goals', side: 'home' }),
        paths: ['delta'],
      },
      {
        body: JSON.stringify({
          counter: 'goals',
          side: 'home',
          delta: 1,
          extra: true,
        }),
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
      body: '{"counter":',
    })
    expect(malformed.status).toBe(400)
    expectNoStore(malformed)
    const malformedBody = (await malformed.json()) as ApiErrorBody
    expect(malformedBody.error).toBe('invalid_request')
    expect(malformedBody.issues?.[0]?.code).toBe('invalid_json')

    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
    expect(requireTournamentRow(fixture.tournamentId).revision).toBe(0)
  })

  it('validates the body before checking the tournament or the match', async () => {
    const fixture = createLiveFixture({
      status: 'live',
      startedAt: '2026-12-18T09:00:00.000Z',
    })
    const before = databaseSnapshot(fixture.tournamentId)
    const paths = [
      `${matchPath(MISSING_ID, MISSING_ID)}/counters`,
      `${matchPath(fixture.tournamentId, MISSING_ID)}/counters`,
    ]

    for (const path of paths) {
      const response = await adminRequest(path, {
        method: 'POST',
        body: '{}',
      })
      expect(response.status).toBe(400)
      expectIssuePaths((await response.json()) as ApiErrorBody, [
        'counter',
        'side',
        'delta',
      ])
    }

    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
  })

  it.each(COUNTER_SIDES)(
    'increments %s on the %s side and only updates that field',
    async (counter, side) => {
      const fixture = createLiveFixture(
        { status: 'live', startedAt: '2026-12-18T09:00:00.000Z' },
        { revision: 4 },
      )
      const field = COUNTER_FIELD[counter][side]
      const response = await adminRequest(
        `${matchPath(fixture.tournamentId, fixture.matchId)}/counters`,
        {
          method: 'POST',
          body: JSON.stringify({ counter, side, delta: 1 }),
        },
      )
      expect(response.status).toBe(200)
      expectNoStore(response)

      const body = (await response.json()) as {
        match: MatchBody
        revision: number
        changed: boolean
      }

      expect(Object.keys(body).sort()).toEqual([
        'changed',
        'match',
        'revision',
      ])
      expect(body.changed).toBe(true)
      expect(body.revision).toBe(5)
      expectMatchDto(body.match)
      expect(body.match[field]).toBe(1)

      const row = getMatchRow(fixture.matchId)

      expect(row?.[field]).toBe(1)

      for (const [otherCounter, otherSide] of COUNTER_SIDES) {
        if (otherCounter === counter && otherSide === side) {
          continue
        }

        expect(row?.[COUNTER_FIELD[otherCounter][otherSide]]).toBe(0)
      }

      expect(requireTournamentRow(fixture.tournamentId).revision).toBe(5)
    },
  )

  it('treats a decrement at zero as a successful no-op and keeps the revision', async () => {
    const fixture = createLiveFixture(
      { status: 'live', startedAt: '2026-12-18T09:00:00.000Z' },
      { revision: 3 },
    )
    const before = databaseSnapshot(fixture.tournamentId)

    const response = await adminRequest(
      `${matchPath(fixture.tournamentId, fixture.matchId)}/counters`,
      {
        method: 'POST',
        body: JSON.stringify({
          counter: 'goals',
          side: 'home',
          delta: -1,
        }),
      },
    )
    expect(response.status).toBe(200)
    expectNoStore(response)

    const body = (await response.json()) as {
      match: MatchBody
      revision: number
      changed: boolean
    }

    expect(body.changed).toBe(false)
    expect(body.revision).toBe(3)
    expect(body.match.homeGoals).toBe(0)
    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
    expect(requireTournamentRow(fixture.tournamentId).revision).toBe(3)
  })

  it('decrements after an increment and bumps the revision twice', async () => {
    const fixture = createLiveFixture({
      status: 'live',
      startedAt: '2026-12-18T09:00:00.000Z',
    })
    const path = `${matchPath(fixture.tournamentId, fixture.matchId)}/counters`

    const increment = await adminRequest(path, {
      method: 'POST',
      body: JSON.stringify({
        counter: 'fouls',
        side: 'away',
        delta: 1,
      }),
    })
    expect(increment.status).toBe(200)
    const incrementBody = (await increment.json()) as {
      revision: number
      changed: boolean
    }
    expect(incrementBody).toMatchObject({ revision: 1, changed: true })

    const decrement = await adminRequest(path, {
      method: 'POST',
      body: JSON.stringify({
        counter: 'fouls',
        side: 'away',
        delta: -1,
      }),
    })
    expect(decrement.status).toBe(200)
    const decrementBody = (await decrement.json()) as {
      match: MatchBody
      revision: number
      changed: boolean
    }
    expect(decrementBody).toMatchObject({ revision: 2, changed: true })
    expect(decrementBody.match.awayFouls).toBe(0)
    expect(getMatchRow(fixture.matchId)?.awayFouls).toBe(0)
    expect(requireTournamentRow(fixture.tournamentId).revision).toBe(2)
  })

  it.each(['scheduled', 'finished'] as const)(
    'returns match_not_live for a %s match without changing anything',
    async (status) => {
      const fixture = createLiveFixture({
        status,
        startedAt: '2026-12-18T09:00:00.000Z',
        finishedAt:
          status === 'finished' ? '2026-12-18T10:30:00.000Z' : null,
      })
      const before = databaseSnapshot(fixture.tournamentId)

      const response = await adminRequest(
        `${matchPath(fixture.tournamentId, fixture.matchId)}/counters`,
        {
          method: 'POST',
          body: JSON.stringify({
            counter: 'goals',
            side: 'home',
            delta: 1,
          }),
        },
      )

      await expectApiError(response, 409, 'match_not_live')
      expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
    },
  )

  it('returns not_found for missing tournaments, matches and foreign matches', async () => {
    const fixture = createLiveFixture({
      status: 'live',
      startedAt: '2026-12-18T09:00:00.000Z',
    })
    const otherFixture = createLiveFixture({
      status: 'live',
      startedAt: '2026-12-18T09:00:00.000Z',
    })
    const body = JSON.stringify({
      counter: 'goals',
      side: 'home',
      delta: 1,
    })
    const before = databaseSnapshot(fixture.tournamentId)
    const otherBefore = databaseSnapshot(otherFixture.tournamentId)

    await expectApiError(
      await adminRequest(`${matchPath(MISSING_ID, fixture.matchId)}/counters`, {
        method: 'POST',
        body,
      }),
      404,
      'not_found',
    )
    await expectApiError(
      await adminRequest(
        `${matchPath(fixture.tournamentId, MISSING_ID)}/counters`,
        { method: 'POST', body },
      ),
      404,
      'not_found',
    )
    await expectApiError(
      await adminRequest(
        `${matchPath(fixture.tournamentId, otherFixture.matchId)}/counters`,
        { method: 'POST', body },
      ),
      404,
      'not_found',
    )

    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
    expect(databaseSnapshot(otherFixture.tournamentId)).toBe(otherBefore)
  })

  it('returns exactly the counter envelope without private data', async () => {
    const fixture = createLiveFixture({
      status: 'live',
      startedAt: '2026-12-18T09:00:00.000Z',
    })

    testDatabase.db
      .update(teams)
      .set({
        captainEmail: 'privado@example.com',
        cycle: 'ciclo-privado-12345',
        tiebreakOverride: 1,
      })
      .where(eq(teams.id, fixture.homeTeamId))
      .run()

    const response = await adminRequest(
      `${matchPath(fixture.tournamentId, fixture.matchId)}/counters`,
      {
        method: 'POST',
        body: JSON.stringify({
          counter: 'goals',
          side: 'home',
          delta: 1,
        }),
      },
    )
    expect(response.status).toBe(200)
    const text = await response.text()

    for (const privateValue of [
      'privado@example.com',
      'ciclo-privado-12345',
      'captainEmail',
      'tiebreakOverride',
      'cycle',
    ]) {
      expect(text).not.toContain(privateValue)
    }

    const body = JSON.parse(text) as { match: MatchBody }
    expectMatchDto(body.match)
  })
})

describe('POST match start', () => {
  it('starts a scheduled match with both teams and bumps the revision once', async () => {
    const fixture = createLiveFixture(
      {
        scheduledAt: '2026-12-18T09:00:00.000Z',
        homeGoals: 2,
        awayGoals: 1,
        homeFouls: 3,
        awayFouls: 4,
      },
      { revision: 3 },
    )

    const response = await adminRequest(
      `${matchPath(fixture.tournamentId, fixture.matchId)}/start`,
      { method: 'POST', body: 'not-json' },
    )
    expect(response.status).toBe(200)
    expectNoStore(response)

    const body = (await response.json()) as {
      match: MatchBody
      revision: number
    }
    expect(Object.keys(body).sort()).toEqual(['match', 'revision'])
    expect(body.revision).toBe(4)
    expectMatchDto(body.match)
    expect(body.match).toMatchObject({
      id: fixture.matchId,
      tournamentId: fixture.tournamentId,
      status: 'live',
      homeGoals: 2,
      awayGoals: 1,
      homeFouls: 3,
      awayFouls: 4,
    })

    const row = getMatchRow(fixture.matchId)
    expect(row?.status).toBe('live')
    expect(row?.finishedAt).toBeNull()
    expectUtcIsoTimestamp(row?.startedAt)
    expect(requireTournamentRow(fixture.tournamentId).revision).toBe(4)
  })

  it.each(['home', 'away'] as const)(
    'returns teams_missing when the %s team is missing',
    async (side) => {
      const fixture = createLiveFixture(
        side === 'home' ? { homeTeamId: null } : { awayTeamId: null },
      )
      const before = databaseSnapshot(fixture.tournamentId)

      const response = await adminRequest(
        `${matchPath(fixture.tournamentId, fixture.matchId)}/start`,
        { method: 'POST' },
      )

      await expectApiError(response, 409, 'teams_missing')
      expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
    },
  )

  it('returns another_match_live and leaves everything scheduled', async () => {
    const fixture = createLiveFixture()
    const liveMatchId = insertMatchRow(fixture.tournamentId, {
      groupId: fixture.groupId,
      roundNumber: 1,
      matchOrder: 2,
      homeTeamId: fixture.homeTeamId,
      awayTeamId: fixture.awayTeamId,
      status: 'live',
      startedAt: '2026-12-18T09:00:00.000Z',
    })
    const before = databaseSnapshot(fixture.tournamentId)

    const response = await adminRequest(
      `${matchPath(fixture.tournamentId, fixture.matchId)}/start`,
      { method: 'POST' },
    )

    await expectApiError(response, 409, 'another_match_live')
    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
    expect(getMatchRow(liveMatchId)?.status).toBe('live')
  })

  it.each(['live', 'finished'] as const)(
    'returns match_not_scheduled for a %s match',
    async (status) => {
      const fixture = createLiveFixture({
        status,
        startedAt: '2026-12-18T09:00:00.000Z',
        finishedAt:
          status === 'finished' ? '2026-12-18T10:30:00.000Z' : null,
      })
      const before = databaseSnapshot(fixture.tournamentId)

      const response = await adminRequest(
        `${matchPath(fixture.tournamentId, fixture.matchId)}/start`,
        { method: 'POST' },
      )

      await expectApiError(response, 409, 'match_not_scheduled')
      expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
    },
  )

  it('returns not_found for missing tournaments, matches and foreign matches', async () => {
    const fixture = createLiveFixture()
    const otherFixture = createLiveFixture()
    const before = databaseSnapshot(fixture.tournamentId)
    const otherBefore = databaseSnapshot(otherFixture.tournamentId)

    await expectApiError(
      await adminRequest(`${matchPath(MISSING_ID, fixture.matchId)}/start`, {
        method: 'POST',
      }),
      404,
      'not_found',
    )
    await expectApiError(
      await adminRequest(
        `${matchPath(fixture.tournamentId, MISSING_ID)}/start`,
        { method: 'POST' },
      ),
      404,
      'not_found',
    )
    await expectApiError(
      await adminRequest(
        `${matchPath(fixture.tournamentId, otherFixture.matchId)}/start`,
        { method: 'POST' },
      ),
      404,
      'not_found',
    )

    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
    expect(databaseSnapshot(otherFixture.tournamentId)).toBe(otherBefore)
  })
})

describe('POST match finish', () => {
  it('finishes a group match even when drawn and bumps the revision', async () => {
    const fixture = createLiveFixture(
      {
        status: 'live',
        startedAt: '2026-12-18T09:00:00.000Z',
        homeGoals: 1,
        awayGoals: 1,
      },
      { revision: 2 },
    )

    const response = await adminRequest(
      `${matchPath(fixture.tournamentId, fixture.matchId)}/finish`,
      { method: 'POST', body: 'not-json' },
    )
    expect(response.status).toBe(200)
    expectNoStore(response)

    const body = (await response.json()) as {
      match: MatchBody
      revision: number
    }
    expect(Object.keys(body).sort()).toEqual(['match', 'revision'])
    expect(body.revision).toBe(3)
    expectMatchDto(body.match)
    expect(body.match.status).toBe('finished')
    expect(body.match.homeGoals).toBe(1)
    expect(body.match.awayGoals).toBe(1)

    const row = getMatchRow(fixture.matchId)
    expect(row?.status).toBe('finished')
    expectUtcIsoTimestamp(row?.finishedAt)
    expect(requireTournamentRow(fixture.tournamentId).revision).toBe(3)
  })

  it.each(['quarterfinal', 'semifinal', 'third_place', 'final'] as const)(
    'returns knockout_draw for a drawn %s match',
    async (stage) => {
      const fixture = createLiveFixture({
        stage,
        groupId: null,
        roundNumber: null,
        status: 'live',
        startedAt: '2026-12-18T09:00:00.000Z',
        homeGoals: 2,
        awayGoals: 2,
      })
      const before = databaseSnapshot(fixture.tournamentId)

      const response = await adminRequest(
        `${matchPath(fixture.tournamentId, fixture.matchId)}/finish`,
        { method: 'POST' },
      )

      await expectApiError(response, 409, 'knockout_draw')
      expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
    },
  )

  it('finishes a knockout match when it is not drawn', async () => {
    const fixture = createLiveFixture({
      stage: 'semifinal',
      groupId: null,
      roundNumber: null,
      status: 'live',
      startedAt: '2026-12-18T09:00:00.000Z',
      homeGoals: 2,
      awayGoals: 1,
    })

    const response = await adminRequest(
      `${matchPath(fixture.tournamentId, fixture.matchId)}/finish`,
      { method: 'POST' },
    )
    expect(response.status).toBe(200)

    const body = (await response.json()) as { match: MatchBody }
    expect(body.match).toMatchObject({
      stage: 'semifinal',
      status: 'finished',
      homeGoals: 2,
      awayGoals: 1,
    })
    expect(requireTournamentRow(fixture.tournamentId).revision).toBe(1)
  })

  it.each(['scheduled', 'finished'] as const)(
    'returns match_not_live for a %s match',
    async (status) => {
      const fixture = createLiveFixture({
        status,
        startedAt: '2026-12-18T09:00:00.000Z',
        finishedAt:
          status === 'finished' ? '2026-12-18T10:30:00.000Z' : null,
      })
      const before = databaseSnapshot(fixture.tournamentId)

      const response = await adminRequest(
        `${matchPath(fixture.tournamentId, fixture.matchId)}/finish`,
        { method: 'POST' },
      )

      await expectApiError(response, 409, 'match_not_live')
      expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
    },
  )

  it('returns not_found for a missing tournament or match', async () => {
    const fixture = createLiveFixture({
      status: 'live',
      startedAt: '2026-12-18T09:00:00.000Z',
    })
    const before = databaseSnapshot(fixture.tournamentId)

    await expectApiError(
      await adminRequest(`${matchPath(MISSING_ID, fixture.matchId)}/finish`, {
        method: 'POST',
      }),
      404,
      'not_found',
    )
    await expectApiError(
      await adminRequest(
        `${matchPath(fixture.tournamentId, MISSING_ID)}/finish`,
        { method: 'POST' },
      ),
      404,
      'not_found',
    )

    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
  })
})

describe('POST match reopen', () => {
  it('reopens a finished match and bumps the revision', async () => {
    const fixture = createLiveFixture(
      {
        status: 'finished',
        startedAt: '2026-12-18T09:00:00.000Z',
        finishedAt: '2026-12-18T10:30:00.000Z',
        homeGoals: 3,
        awayGoals: 1,
      },
      { revision: 4 },
    )

    const response = await adminRequest(
      `${matchPath(fixture.tournamentId, fixture.matchId)}/reopen`,
      { method: 'POST', body: 'not-json' },
    )
    expect(response.status).toBe(200)
    expectNoStore(response)

    const body = (await response.json()) as {
      match: MatchBody
      revision: number
    }
    expect(Object.keys(body).sort()).toEqual(['match', 'revision'])
    expect(body.revision).toBe(5)
    expectMatchDto(body.match)
    expect(body.match).toMatchObject({
      status: 'live',
      homeGoals: 3,
      awayGoals: 1,
    })

    const row = getMatchRow(fixture.matchId)
    expect(row?.status).toBe('live')
    expect(row?.finishedAt).toBeNull()
    expect(row?.startedAt).toBe('2026-12-18T09:00:00.000Z')
    expect(requireTournamentRow(fixture.tournamentId).revision).toBe(5)
  })

  it('returns another_match_live when another match is live', async () => {
    const fixture = createLiveFixture({
      status: 'finished',
      startedAt: '2026-12-18T09:00:00.000Z',
      finishedAt: '2026-12-18T10:30:00.000Z',
    })
    insertMatchRow(fixture.tournamentId, {
      groupId: fixture.groupId,
      roundNumber: 1,
      matchOrder: 2,
      homeTeamId: fixture.homeTeamId,
      awayTeamId: fixture.awayTeamId,
      status: 'live',
      startedAt: '2026-12-18T09:00:00.000Z',
    })
    const before = databaseSnapshot(fixture.tournamentId)

    const response = await adminRequest(
      `${matchPath(fixture.tournamentId, fixture.matchId)}/reopen`,
      { method: 'POST' },
    )

    await expectApiError(response, 409, 'another_match_live')
    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
  })

  it.each(['scheduled', 'live'] as const)(
    'returns match_not_finished for a %s match',
    async (status) => {
      const fixture = createLiveFixture({
        status,
        startedAt:
          status === 'live' ? '2026-12-18T09:00:00.000Z' : null,
      })
      const before = databaseSnapshot(fixture.tournamentId)

      const response = await adminRequest(
        `${matchPath(fixture.tournamentId, fixture.matchId)}/reopen`,
        { method: 'POST' },
      )

      await expectApiError(response, 409, 'match_not_finished')
      expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
    },
  )

  it('returns not_found for a missing tournament or match', async () => {
    const fixture = createLiveFixture({
      status: 'finished',
      startedAt: '2026-12-18T09:00:00.000Z',
      finishedAt: '2026-12-18T10:30:00.000Z',
    })
    const before = databaseSnapshot(fixture.tournamentId)

    await expectApiError(
      await adminRequest(`${matchPath(MISSING_ID, fixture.matchId)}/reopen`, {
        method: 'POST',
      }),
      404,
      'not_found',
    )
    await expectApiError(
      await adminRequest(
        `${matchPath(fixture.tournamentId, MISSING_ID)}/reopen`,
        { method: 'POST' },
      ),
      404,
      'not_found',
    )

    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
  })
})

describe('POST match unstart', () => {
  it('resets counters and both timestamps and bumps the revision', async () => {
    const fixture = createLiveFixture(
      {
        status: 'live',
        startedAt: '2026-12-18T09:00:00.000Z',
        finishedAt: '2026-12-18T10:00:00.000Z',
        homeGoals: 2,
        awayGoals: 1,
        homeFouls: 3,
        awayFouls: 4,
      },
      { revision: 6 },
    )

    const response = await adminRequest(
      `${matchPath(fixture.tournamentId, fixture.matchId)}/unstart`,
      { method: 'POST', body: 'not-json' },
    )
    expect(response.status).toBe(200)
    expectNoStore(response)

    const body = (await response.json()) as {
      match: MatchBody
      revision: number
    }
    expect(Object.keys(body).sort()).toEqual(['match', 'revision'])
    expect(body.revision).toBe(7)
    expectMatchDto(body.match)
    expect(body.match).toMatchObject({
      status: 'scheduled',
      homeGoals: 0,
      awayGoals: 0,
      homeFouls: 0,
      awayFouls: 0,
    })

    const row = getMatchRow(fixture.matchId)
    expect(row).toMatchObject({
      status: 'scheduled',
      startedAt: null,
      finishedAt: null,
      homeGoals: 0,
      awayGoals: 0,
      homeFouls: 0,
      awayFouls: 0,
    })
    expect(requireTournamentRow(fixture.tournamentId).revision).toBe(7)
  })

  it.each(['scheduled', 'finished'] as const)(
    'returns match_not_live for a %s match',
    async (status) => {
      const fixture = createLiveFixture({
        status,
        startedAt: '2026-12-18T09:00:00.000Z',
        finishedAt:
          status === 'finished' ? '2026-12-18T10:30:00.000Z' : null,
      })
      const before = databaseSnapshot(fixture.tournamentId)

      const response = await adminRequest(
        `${matchPath(fixture.tournamentId, fixture.matchId)}/unstart`,
        { method: 'POST' },
      )

      await expectApiError(response, 409, 'match_not_live')
      expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
    },
  )

  it('returns not_found for a missing tournament or match', async () => {
    const fixture = createLiveFixture({
      status: 'live',
      startedAt: '2026-12-18T09:00:00.000Z',
    })
    const before = databaseSnapshot(fixture.tournamentId)

    await expectApiError(
      await adminRequest(`${matchPath(MISSING_ID, fixture.matchId)}/unstart`, {
        method: 'POST',
      }),
      404,
      'not_found',
    )
    await expectApiError(
      await adminRequest(
        `${matchPath(fixture.tournamentId, MISSING_ID)}/unstart`,
        { method: 'POST' },
      ),
      404,
      'not_found',
    )

    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
  })
})

describe('live lifecycle revision sequence', () => {
  it('bumps the revision exactly once per start, finish, reopen and unstart', async () => {
    const fixture = createLiveFixture({
      homeGoals: 1,
      awayGoals: 0,
    })
    const path = matchPath(fixture.tournamentId, fixture.matchId)
    const expectations = [
      { action: 'start', revision: 1, status: 'live' },
      { action: 'finish', revision: 2, status: 'finished' },
      { action: 'reopen', revision: 3, status: 'live' },
      { action: 'unstart', revision: 4, status: 'scheduled' },
    ]

    for (const expectation of expectations) {
      const response = await adminRequest(`${path}/${expectation.action}`, {
        method: 'POST',
      })
      expect(response.status).toBe(200)
      const body = (await response.json()) as {
        match: MatchBody
        revision: number
      }
      expect(body.revision).toBe(expectation.revision)
      expect(body.match.status).toBe(expectation.status)
      expect(requireTournamentRow(fixture.tournamentId).revision).toBe(
        expectation.revision,
      )
    }

    expect(getMatchRow(fixture.matchId)).toMatchObject({
      status: 'scheduled',
      startedAt: null,
      finishedAt: null,
      homeGoals: 0,
      awayGoals: 0,
      homeFouls: 0,
      awayFouls: 0,
    })
  })
})

describe('GET public live', () => {
  function createPublicLiveFixture(): LiveFixture {
    const fixture = createLiveFixture(
      {
        status: 'live',
        startedAt: '2026-12-18T09:00:00.000Z',
        homeGoals: 2,
        awayGoals: 1,
      },
      { status: 'in_progress', revision: 5 },
    )

    insertMatchRow(fixture.tournamentId, {
      groupId: fixture.groupId,
      roundNumber: 1,
      matchOrder: 2,
      homeTeamId: fixture.homeTeamId,
      awayTeamId: fixture.awayTeamId,
      scheduledAt: '2026-12-18T10:00:00.000Z',
    })
    insertMatchRow(fixture.tournamentId, {
      groupId: fixture.groupId,
      roundNumber: 1,
      matchOrder: 3,
      homeTeamId: fixture.awayTeamId,
      awayTeamId: fixture.homeTeamId,
      scheduledAt: '2026-12-18T11:00:00.000Z',
    })
    insertMatchRow(fixture.tournamentId, {
      groupId: fixture.groupId,
      roundNumber: 1,
      matchOrder: 4,
      homeTeamId: fixture.homeTeamId,
      awayTeamId: fixture.awayTeamId,
      scheduledAt: '2026-12-18T12:00:00.000Z',
    })

    testDatabase.db
      .update(teams)
      .set({
        captainEmail: 'privado@example.com',
        cycle: 'ciclo-privado-12345',
        tiebreakOverride: 1,
        shirtColor: '#DC2626',
      })
      .where(eq(teams.id, fixture.homeTeamId))
      .run()

    return fixture
  }

  it('returns the full state with exactly the public keys', async () => {
    const fixture = createPublicLiveFixture()
    const response = await request(
      `/api/tournaments/${fixture.tournamentId}/live`,
    )
    expect(response.status).toBe(200)
    expectNoStore(response)

    const text = await response.text()

    for (const privateValue of [
      'privado@example.com',
      'ciclo-privado-12345',
      'captainEmail',
      'tiebreakOverride',
      'cycle',
      'startedAt',
      'finishedAt',
    ]) {
      expect(text).not.toContain(privateValue)
    }

    const body = JSON.parse(text) as LiveStateBody
    expect(Object.keys(body).sort()).toEqual([
      'display',
      'liveMatch',
      'revision',
      'upcomingMatches',
    ])
    expect(body.revision).toBe(5)
    expect(body.liveMatch?.id).toBe(fixture.matchId)
    expectMatchDto(body.liveMatch as MatchBody)
    expect(body.upcomingMatches).toHaveLength(2)
    expect(body.upcomingMatches.map((match) => match.matchOrder)).toEqual([
      2, 3,
    ])
    expect(body.upcomingMatches.map((match) => match.status)).toEqual([
      'scheduled',
      'scheduled',
    ])
  })

  it('returns only changed:false when since equals the current revision', async () => {
    const fixture = createPublicLiveFixture()
    const response = await request(
      `/api/tournaments/${fixture.tournamentId}/live?since=5`,
    )
    expect(response.status).toBe(200)
    expectNoStore(response)
    expect(await response.json()).toEqual({ changed: false })
  })

  it.each([0, 1, 4, 6, 999])(
    'returns the full state when since is %s',
    async (since) => {
      const fixture = createPublicLiveFixture()
      const response = await request(
        `/api/tournaments/${fixture.tournamentId}/live?since=${since}`,
      )
      expect(response.status).toBe(200)
      expectNoStore(response)

      const body = (await response.json()) as LiveStateBody
      expect(body.revision).toBe(5)
      expect(body.liveMatch?.id).toBe(fixture.matchId)
      expect(body.upcomingMatches).toHaveLength(2)
    },
  )

  it('ignores unknown query parameters', async () => {
    const fixture = createPublicLiveFixture()
    const response = await request(
      `/api/tournaments/${fixture.tournamentId}/live?foo=bar`,
    )
    expect(response.status).toBe(200)
    expectNoStore(response)
    const body = (await response.json()) as LiveStateBody
    expect(body.revision).toBe(5)
  })

  it.each([
    'since=',
    'since=abc',
    'since=-1',
    'since=1.5',
    'since=01',
    'since=00',
    'since=99999999999999999999',
    'since=1&since=2',
  ])('rejects the invalid query %s', async (query) => {
    const fixture = createPublicLiveFixture()
    const before = databaseSnapshot(fixture.tournamentId)
    const response = await request(
      `/api/tournaments/${fixture.tournamentId}/live?${query}`,
    )
    expect(response.status).toBe(400)
    expectNoStore(response)
    expectIssuePaths((await response.json()) as ApiErrorBody, ['since'])
    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
  })

  it('validates the query before checking whether the tournament exists', async () => {
    const response = await request(
      `/api/tournaments/${MISSING_ID}/live?since=abc`,
    )
    expect(response.status).toBe(400)
    expectIssuePaths((await response.json()) as ApiErrorBody, ['since'])
  })

  it('returns invalid_id before validating the query', async () => {
    for (const invalidId of INVALID_IDS) {
      await expectInvalidId(
        await request(`/api/tournaments/${invalidId}/live?since=abc`),
      )
    }
  })

  it('hides nonexistent and draft tournaments with the same 404 body', async () => {
    const draftId = insertTournament({
      name: 'Borrador',
      status: 'draft',
      revision: 2,
    })
    const missingResponse = await request(
      `/api/tournaments/${MISSING_ID}/live`,
    )
    const draftResponse = await request(`/api/tournaments/${draftId}/live`)

    expect(missingResponse.status).toBe(404)
    expect(draftResponse.status).toBe(404)
    expectNoStore(missingResponse)
    expectNoStore(draftResponse)

    const missingText = await missingResponse.text()
    const draftText = await draftResponse.text()

    expect(missingText).toBe(draftText)
    expect(JSON.parse(missingText)).toEqual({ error: 'not_found' })

    const draftSinceResponse = await request(
      `/api/tournaments/${draftId}/live?since=2`,
    )
    expect(draftSinceResponse.status).toBe(404)
    expect(await draftSinceResponse.json()).toEqual({ error: 'not_found' })
  })
})
