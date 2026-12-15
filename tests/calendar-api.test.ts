import { createServer, type Server } from 'node:http'
import { asc, eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp, createRouter, toNodeListener } from 'h3'
import adminGenerateCalendarHandler from '../server/api/admin/tournaments/[id]/calendar/generate.post'
import adminPreviewRecalculationHandler from '../server/api/admin/tournaments/[id]/calendar/recalculate.get'
import adminRecalculateHandler from '../server/api/admin/tournaments/[id]/calendar/recalculate.post'
import adminDeleteCalendarHandler from '../server/api/admin/tournaments/[id]/calendar/index.delete'
import adminListMatchesHandler from '../server/api/admin/tournaments/[id]/matches/index.get'
import loginHandler from '../server/api/admin/login.post'
import publicListMatchesHandler from '../server/api/tournaments/[id]/matches/index.get'
import {
  matches,
  teams,
  tournaments,
} from '../server/database/schema'
import { createGroup } from '../server/services/groups'
import { createTeam } from '../server/services/teams'
import { createTournament } from '../server/services/tournaments'
import { adminGuard } from '../server/utils/admin-guard'
import { hashPassword } from '../server/utils/password'
import { resetLoginRateLimiterForTests } from '../server/utils/rate-limit'
import { groupCreateSchema } from '../server/validation/group'
import { teamCreateSchema } from '../server/validation/team'
import { tournamentCreateSchema } from '../server/validation/tournament'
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

interface MatchListBody {
  matches: MatchBody[]
}

interface MatchOptions {
  stage?: 'group' | 'quarterfinal' | 'semifinal' | 'third_place' | 'final'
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
  status?: 'scheduled' | 'live' | 'finished'
  homeGoals?: number
  awayGoals?: number
  homeFouls?: number
  awayFouls?: number
}

interface Fixture {
  tournamentId: number
  groupIds: number[]
  teamsByGroup: number[][]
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

function seedTournament(overrides: Record<string, unknown> = {}) {
  const input = tournamentCreateSchema.parse({
    name: 'Torneo de prueba',
    ...overrides,
  })

  return createTournament(testDatabase.db, input)
}

function seedGroup(tournamentId: number, overrides: Record<string, unknown> = {}) {
  const input = groupCreateSchema.parse({ name: 'Grupo', ...overrides })
  const result = createGroup(testDatabase.db, tournamentId, input)

  if (result.status !== 'created') {
    throw new Error(`Expected the group to be created, got ${result.status}`)
  }

  return result.group
}

function seedTeam(tournamentId: number, overrides: Record<string, unknown> = {}) {
  const input = teamCreateSchema.parse({ name: 'Equipo', ...overrides })
  const result = createTeam(testDatabase.db, tournamentId, input)

  if (result.status !== 'created') {
    throw new Error(`Expected the team to be created, got ${result.status}`)
  }

  return result.team
}

function setTeamGroup(teamId: number, groupId: number | null): void {
  testDatabase.db
    .update(teams)
    .set({ groupId })
    .where(eq(teams.id, teamId))
    .run()
}

function seedFixture(
  groupSizes: readonly number[],
  tournamentOverrides: Record<string, unknown> = {},
  teamOverrides: Record<string, unknown> = {},
): Fixture {
  const tournament = seedTournament(tournamentOverrides)
  const groupIds: number[] = []
  const teamsByGroup: number[][] = []

  groupSizes.forEach((groupSize, groupIndex) => {
    const group = seedGroup(tournament.id, {
      name: `Grupo ${String.fromCharCode(65 + groupIndex)}`,
    })
    const groupTeamIds: number[] = []

    for (let teamIndex = 0; teamIndex < groupSize; teamIndex += 1) {
      const team = seedTeam(tournament.id, {
        name: `Equipo ${groupIndex + 1}-${teamIndex + 1}`,
        ...teamOverrides,
      })
      setTeamGroup(team.id, group.id)
      groupTeamIds.push(team.id)
    }

    groupIds.push(group.id)
    teamsByGroup.push(groupTeamIds)
  })

  return { tournamentId: tournament.id, groupIds, teamsByGroup }
}

function insertMatch(tournamentId: number, options: MatchOptions = {}): number {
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

function databaseSnapshot(tournamentId: number): string {
  const matchRows = testDatabase.db
    .select()
    .from(matches)
    .where(eq(matches.tournamentId, tournamentId))
    .orderBy(asc(matches.matchOrder), asc(matches.id))
    .all()
  const tournamentRow = testDatabase.db
    .select({
      revision: tournaments.revision,
      updatedAt: tournaments.updatedAt,
    })
    .from(tournaments)
    .where(eq(tournaments.id, tournamentId))
    .get()

  return JSON.stringify({ matchRows, tournamentRow })
}

function expectNoStore(response: Response): void {
  expect(response.headers.get('cache-control')).toBe('no-store')
}

async function expectInvalidId(response: Response): Promise<void> {
  expect(response.status).toBe(400)
  expect(await response.json()).toEqual({ error: 'invalid_id' })
  expectNoStore(response)
}

async function expectNotFound(response: Response): Promise<void> {
  expect(response.status).toBe(404)
  expect(await response.json()).toEqual({ error: 'not_found' })
  expectNoStore(response)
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
  router.get('/api/tournaments/:id/matches', publicListMatchesHandler)
  router.get('/api/admin/tournaments/:id/matches', adminListMatchesHandler)
  router.post(
    '/api/admin/tournaments/:id/calendar/generate',
    adminGenerateCalendarHandler,
  )
  router.get(
    '/api/admin/tournaments/:id/calendar/recalculate',
    adminPreviewRecalculationHandler,
  )
  router.post(
    '/api/admin/tournaments/:id/calendar/recalculate',
    adminRecalculateHandler,
  )
  router.delete(
    '/api/admin/tournaments/:id/calendar',
    adminDeleteCalendarHandler,
  )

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

describe('admin calendar guard', () => {
  it('protects the three admin routes and serves them with a valid session', async () => {
    const fixture = seedFixture([2, 2])
    const matchesPath = `/api/admin/tournaments/${fixture.tournamentId}/matches`
    const generatePath = `/api/admin/tournaments/${fixture.tournamentId}/calendar/generate`
    const calendarPath = `/api/admin/tournaments/${fixture.tournamentId}/calendar`

    const unauthorizedRequests: Array<{
      method: string
      path: string
      body?: string
    }> = [
      { method: 'GET', path: matchesPath },
      { method: 'POST', path: generatePath, body: JSON.stringify({}) },
      { method: 'DELETE', path: calendarPath },
    ]

    for (const unauthorizedRequest of unauthorizedRequests) {
      const response = await request(unauthorizedRequest.path, {
        method: unauthorizedRequest.method,
        body: unauthorizedRequest.body,
      })

      expect(response.status).toBe(401)
      expect(await response.json()).toEqual({ error: 'unauthorized' })
      expectNoStore(response)
    }

    const listResponse = await adminRequest(matchesPath)
    expect(listResponse.status).toBe(200)
    expect(await listResponse.json()).toEqual({ matches: [] })
    expectNoStore(listResponse)

    const generateResponse = await adminRequest(generatePath, {
      method: 'POST',
    })
    expect(generateResponse.status).toBe(200)
    expect(await generateResponse.json()).toEqual({ ok: true, matchCount: 2 })
    expectNoStore(generateResponse)

    const populatedListResponse = await adminRequest(matchesPath)
    expect(populatedListResponse.status).toBe(200)
    const populatedList =
      (await populatedListResponse.json()) as MatchListBody
    expect(populatedList.matches).toHaveLength(2)
    expectNoStore(populatedListResponse)

    const deleteResponse = await adminRequest(calendarPath, {
      method: 'DELETE',
    })
    expect(deleteResponse.status).toBe(200)
    expect(await deleteResponse.json()).toEqual({ ok: true, count: 2 })
    expectNoStore(deleteResponse)
  })
})

describe('origin checks', () => {
  it('rejects calendar mutations from a foreign origin without changing the database', async () => {
    const fixture = seedFixture([2, 2])
    const generatePath = `/api/admin/tournaments/${fixture.tournamentId}/calendar/generate`
    const calendarPath = `/api/admin/tournaments/${fixture.tournamentId}/calendar`

    const generateResponse = await adminRequest(generatePath, {
      method: 'POST',
    })
    expect(generateResponse.status).toBe(200)
    const before = databaseSnapshot(fixture.tournamentId)

    const foreignGenerate = await adminRequest(generatePath, {
      method: 'POST',
      origin: FOREIGN_ORIGIN,
    })
    expect(foreignGenerate.status).toBe(403)
    expect(await foreignGenerate.json()).toEqual({
      error: 'forbidden_origin',
    })
    expectNoStore(foreignGenerate)

    const foreignDelete = await adminRequest(calendarPath, {
      method: 'DELETE',
      origin: FOREIGN_ORIGIN,
    })
    expect(foreignDelete.status).toBe(403)
    expect(await foreignDelete.json()).toEqual({
      error: 'forbidden_origin',
    })
    expectNoStore(foreignDelete)

    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
  })
})

describe('cache headers', () => {
  it('sets Cache-Control no-store on public and admin responses', async () => {
    const fixture = seedFixture([2, 2], { status: 'in_progress' })
    const emptyTournament = seedTournament({ name: 'Sin grupos' })
    const publicPath = `/api/tournaments/${fixture.tournamentId}/matches`
    const adminPath = `/api/admin/tournaments/${fixture.tournamentId}/matches`

    const publicOk = await request(publicPath, { origin: null })
    expect(publicOk.status).toBe(200)
    expectNoStore(publicOk)

    const publicInvalidId = await request('/api/tournaments/abc/matches', {
      origin: null,
    })
    expect(publicInvalidId.status).toBe(400)
    expectNoStore(publicInvalidId)

    const publicMissing = await request(
      `/api/tournaments/${MISSING_ID}/matches`,
      { origin: null },
    )
    expect(publicMissing.status).toBe(404)
    expectNoStore(publicMissing)

    const adminOk = await adminRequest(adminPath)
    expect(adminOk.status).toBe(200)
    expectNoStore(adminOk)

    const adminInvalidId = await adminRequest('/api/admin/tournaments/abc/matches')
    expect(adminInvalidId.status).toBe(400)
    expectNoStore(adminInvalidId)

    const adminMissing = await adminRequest(
      `/api/admin/tournaments/${MISSING_ID}/matches`,
    )
    expect(adminMissing.status).toBe(404)
    expectNoStore(adminMissing)

    const adminConflict = await adminRequest(
      `/api/admin/tournaments/${emptyTournament.id}/calendar/generate`,
      { method: 'POST' },
    )
    expect(adminConflict.status).toBe(409)
    expectNoStore(adminConflict)

    const adminDelete = await adminRequest(
      `/api/admin/tournaments/${fixture.tournamentId}/calendar`,
      { method: 'DELETE' },
    )
    expect(adminDelete.status).toBe(200)
    expectNoStore(adminDelete)

    const adminUnauthorized = await request(adminPath)
    expect(adminUnauthorized.status).toBe(401)
    expectNoStore(adminUnauthorized)
  })
})

describe('calendar id validation', () => {
  it('returns invalid_id for invalid ids on every route', async () => {
    for (const invalidId of INVALID_IDS) {
      const publicResponse = await request(
        `/api/tournaments/${invalidId}/matches`,
        { origin: null },
      )
      await expectInvalidId(publicResponse)

      await expectInvalidId(
        await adminRequest(`/api/admin/tournaments/${invalidId}/matches`),
      )
      await expectInvalidId(
        await adminRequest(
          `/api/admin/tournaments/${invalidId}/calendar/generate`,
          { method: 'POST' },
        ),
      )
      await expectInvalidId(
        await adminRequest(
          `/api/admin/tournaments/${invalidId}/calendar`,
          { method: 'DELETE' },
        ),
      )
    }
  })
})

describe('missing tournaments', () => {
  it('returns not_found on every route', async () => {
    await expectNotFound(
      await request(`/api/tournaments/${MISSING_ID}/matches`, {
        origin: null,
      }),
    )
    await expectNotFound(
      await adminRequest(`/api/admin/tournaments/${MISSING_ID}/matches`),
    )
    await expectNotFound(
      await adminRequest(
        `/api/admin/tournaments/${MISSING_ID}/calendar/generate`,
        { method: 'POST' },
      ),
    )
    await expectNotFound(
      await adminRequest(`/api/admin/tournaments/${MISSING_ID}/calendar`, {
        method: 'DELETE',
      }),
    )
  })
})

describe('calendar generation', () => {
  it('generates 24 matches for 16 teams in 4 groups and lists them ordered', async () => {
    const fixture = seedFixture([4, 4, 4, 4], {
      status: 'in_progress',
      date: '2026-12-18',
      startTime: '09:00',
      durationGroupMin: 20,
      breakBetweenMin: 5,
    })
    const generatePath = `/api/admin/tournaments/${fixture.tournamentId}/calendar/generate`

    const generateResponse = await adminRequest(generatePath, {
      method: 'POST',
    })
    expect(generateResponse.status).toBe(200)
    expect(await generateResponse.json()).toEqual({
      ok: true,
      matchCount: 24,
    })
    expectNoStore(generateResponse)

    const adminListResponse = await adminRequest(
      `/api/admin/tournaments/${fixture.tournamentId}/matches`,
    )
    expect(adminListResponse.status).toBe(200)
    expectNoStore(adminListResponse)
    const adminList = (await adminListResponse.json()) as MatchListBody

    const publicListResponse = await request(
      `/api/tournaments/${fixture.tournamentId}/matches`,
      { origin: null },
    )
    expect(publicListResponse.status).toBe(200)
    expectNoStore(publicListResponse)
    const publicList = (await publicListResponse.json()) as MatchListBody

    for (const list of [adminList, publicList]) {
      expect(list.matches).toHaveLength(24)
      expect(list.matches.map((match) => match.matchOrder)).toEqual(
        Array.from({ length: 24 }, (_, index) => index + 1),
      )
      expect(list.matches[0]?.scheduledAt).toBe(
        '2026-12-18T08:00:00.000Z',
      )
      expect(
        list.matches.every(
          (match) => match.stage === 'group' && match.status === 'scheduled',
        ),
      ).toBe(true)
    }

    expect(new Set(adminList.matches.map((match) => match.id)).size).toBe(24)
  })

  it('regenerates the calendar replacing the previous matches without duplicates', async () => {
    const fixture = seedFixture([4, 4, 4, 4], {
      date: '2026-12-18',
      startTime: '09:00',
      durationGroupMin: 20,
      breakBetweenMin: 5,
    })
    const generatePath = `/api/admin/tournaments/${fixture.tournamentId}/calendar/generate`

    const firstResponse = await adminRequest(generatePath, { method: 'POST' })
    expect(firstResponse.status).toBe(200)
    expect(await firstResponse.json()).toEqual({ ok: true, matchCount: 24 })

    const secondResponse = await adminRequest(generatePath, { method: 'POST' })
    expect(secondResponse.status).toBe(200)
    expect(await secondResponse.json()).toEqual({ ok: true, matchCount: 24 })

    const listResponse = await adminRequest(
      `/api/admin/tournaments/${fixture.tournamentId}/matches`,
    )
    expect(listResponse.status).toBe(200)
    const list = (await listResponse.json()) as MatchListBody

    expect(list.matches).toHaveLength(24)
    expect(new Set(list.matches.map((match) => match.id)).size).toBe(24)
    expect(new Set(list.matches.map((match) => match.matchOrder)).size).toBe(24)
    expect(list.matches.map((match) => match.matchOrder)).toEqual(
      Array.from({ length: 24 }, (_, index) => index + 1),
    )
  })

  it('deletes the generated calendar and leaves the list empty', async () => {
    const fixture = seedFixture([4, 4, 4, 4], {
      status: 'in_progress',
      date: '2026-12-18',
      startTime: '09:00',
      durationGroupMin: 20,
      breakBetweenMin: 5,
    })
    const generatePath = `/api/admin/tournaments/${fixture.tournamentId}/calendar/generate`
    const calendarPath = `/api/admin/tournaments/${fixture.tournamentId}/calendar`

    const generateResponse = await adminRequest(generatePath, {
      method: 'POST',
    })
    expect(generateResponse.status).toBe(200)

    const deleteResponse = await adminRequest(calendarPath, {
      method: 'DELETE',
    })
    expect(deleteResponse.status).toBe(200)
    expect(await deleteResponse.json()).toEqual({ ok: true, count: 24 })
    expectNoStore(deleteResponse)

    const adminListResponse = await adminRequest(
      `/api/admin/tournaments/${fixture.tournamentId}/matches`,
    )
    expect(adminListResponse.status).toBe(200)
    expect(await adminListResponse.json()).toEqual({ matches: [] })

    const publicListResponse = await request(
      `/api/tournaments/${fixture.tournamentId}/matches`,
      { origin: null },
    )
    expect(publicListResponse.status).toBe(200)
    expect(await publicListResponse.json()).toEqual({ matches: [] })

    const secondDeleteResponse = await adminRequest(calendarPath, {
      method: 'DELETE',
    })
    expect(secondDeleteResponse.status).toBe(200)
    expect(await secondDeleteResponse.json()).toEqual({ ok: true, count: 0 })
  })

  it('generates matches with null scheduled times when the date or start time is missing', async () => {
    const fixture = seedFixture([2, 2])

    const response = await adminRequest(
      `/api/admin/tournaments/${fixture.tournamentId}/calendar/generate`,
      { method: 'POST' },
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true, matchCount: 2 })

    const listResponse = await adminRequest(
      `/api/admin/tournaments/${fixture.tournamentId}/matches`,
    )
    expect(listResponse.status).toBe(200)
    const list = (await listResponse.json()) as MatchListBody
    expect(list.matches).toHaveLength(2)
    expect(
      list.matches.every((match) => match.scheduledAt === null),
    ).toBe(true)
  })

  it('ignores the request body', async () => {
    const fixture = seedFixture([2, 2])

    const response = await adminRequest(
      `/api/admin/tournaments/${fixture.tournamentId}/calendar/generate`,
      {
        method: 'POST',
        body: 'this body must be ignored',
        contentType: 'application/json',
      },
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true, matchCount: 2 })
  })
})

describe('calendar preconditions', () => {
  it('returns no_groups without changing the database', async () => {
    const tournament = seedTournament()
    const before = databaseSnapshot(tournament.id)

    const response = await adminRequest(
      `/api/admin/tournaments/${tournament.id}/calendar/generate`,
      { method: 'POST' },
    )
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ error: 'no_groups' })
    expectNoStore(response)
    expect(databaseSnapshot(tournament.id)).toBe(before)
  })

  it('returns unassigned_teams without changing the database', async () => {
    const fixture = seedFixture([2])
    seedTeam(fixture.tournamentId, { name: 'Sin grupo' })
    const before = databaseSnapshot(fixture.tournamentId)

    const response = await adminRequest(
      `/api/admin/tournaments/${fixture.tournamentId}/calendar/generate`,
      { method: 'POST' },
    )
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ error: 'unassigned_teams' })
    expectNoStore(response)
    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
  })

  it('returns group_too_small without changing the database', async () => {
    const fixture = seedFixture([2, 1])
    const before = databaseSnapshot(fixture.tournamentId)

    const response = await adminRequest(
      `/api/admin/tournaments/${fixture.tournamentId}/calendar/generate`,
      { method: 'POST' },
    )
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ error: 'group_too_small' })
    expectNoStore(response)
    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
  })

  it('returns matches_started for generation when a group match is live', async () => {
    const fixture = seedFixture([2, 2])
    insertMatch(fixture.tournamentId, {
      groupId: fixture.groupIds[0]!,
      homeTeamId: fixture.teamsByGroup[0]![0]!,
      awayTeamId: fixture.teamsByGroup[0]![1]!,
      status: 'live',
    })
    const before = databaseSnapshot(fixture.tournamentId)

    const response = await adminRequest(
      `/api/admin/tournaments/${fixture.tournamentId}/calendar/generate`,
      { method: 'POST' },
    )
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ error: 'matches_started' })
    expectNoStore(response)
    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
  })

  it('returns matches_started for deletion when a group match is finished', async () => {
    const fixture = seedFixture([2, 2])
    insertMatch(fixture.tournamentId, {
      groupId: fixture.groupIds[0]!,
      homeTeamId: fixture.teamsByGroup[0]![0]!,
      awayTeamId: fixture.teamsByGroup[0]![1]!,
      status: 'finished',
    })
    const before = databaseSnapshot(fixture.tournamentId)

    const response = await adminRequest(
      `/api/admin/tournaments/${fixture.tournamentId}/calendar`,
      { method: 'DELETE' },
    )
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ error: 'matches_started' })
    expectNoStore(response)
    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
  })

  it('returns knockout_matches_exist without changing the database', async () => {
    const fixture = seedFixture([2, 2])
    insertMatch(fixture.tournamentId, {
      stage: 'semifinal',
      homeTeamId: fixture.teamsByGroup[0]![0]!,
      awayTeamId: fixture.teamsByGroup[1]![0]!,
    })
    const before = databaseSnapshot(fixture.tournamentId)

    const response = await adminRequest(
      `/api/admin/tournaments/${fixture.tournamentId}/calendar/generate`,
      { method: 'POST' },
    )
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({
      error: 'knockout_matches_exist',
    })
    expectNoStore(response)
    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
  })
})

describe('public matches API', () => {
  it('returns matches with exactly the public DTO shape and no private fields', async () => {
    const tournament = seedTournament({ status: 'in_progress' })
    const group = seedGroup(tournament.id, { name: 'Grupo A' })
    const alfa = seedTeam(tournament.id, {
      name: 'Alfa',
      shirtColor: '#2563EB',
      cycle: 'ciclo-privado-12345',
      captainEmail: 'privado@example.com',
    })
    const zeta = seedTeam(tournament.id, {
      name: 'Zeta',
      cycle: 'otro-ciclo-privado',
      captainEmail: 'otro@example.com',
    })
    setTeamGroup(alfa.id, group.id)
    setTeamGroup(zeta.id, group.id)
    testDatabase.db
      .update(teams)
      .set({ badgePath: 'badges/alfa.png', tiebreakOverride: 3 })
      .where(eq(teams.id, alfa.id))
      .run()
    insertMatch(tournament.id, {
      groupId: group.id,
      roundNumber: 2,
      homeTeamId: alfa.id,
      awayTeamId: zeta.id,
      scheduledAt: '2026-12-18T08:00:00.000Z',
      status: 'finished',
      homeGoals: 3,
      awayGoals: 2,
      homeFouls: 4,
      awayFouls: 1,
    })

    const response = await request(`/api/tournaments/${tournament.id}/matches`, {
      origin: null,
    })
    expect(response.status).toBe(200)
    expectNoStore(response)

    const text = await response.text()
    for (const privateValue of [
      'privado@example.com',
      'otro@example.com',
      'ciclo-privado-12345',
      'otro-ciclo-privado',
      'captainEmail',
      'tiebreakOverride',
      '"cycle"',
    ]) {
      expect(text).not.toContain(privateValue)
    }

    const list = JSON.parse(text) as MatchListBody
    expect(Object.keys(list).sort()).toEqual(['matches'])
    expect(list.matches).toHaveLength(1)

    const match = list.matches[0]!
    expect(Object.keys(match).sort()).toEqual(MATCH_KEYS)
    expect(match).toMatchObject({
      tournamentId: tournament.id,
      stage: 'group',
      groupId: group.id,
      roundNumber: 2,
      matchOrder: 1,
      homeLabel: null,
      awayLabel: null,
      scheduledAt: '2026-12-18T08:00:00.000Z',
      status: 'finished',
      homeGoals: 3,
      awayGoals: 2,
      homeFouls: 4,
      awayFouls: 1,
    })

    expect(Object.keys(match.homeTeam!).sort()).toEqual(MATCH_TEAM_KEYS)
    expect(Object.keys(match.awayTeam!).sort()).toEqual(MATCH_TEAM_KEYS)
    expect(match.homeTeam).toEqual({
      id: alfa.id,
      name: 'Alfa',
      shirtColor: '#2563EB',
      badgePath: 'badges/alfa.png',
    })
    expect(match.awayTeam).toEqual({
      id: zeta.id,
      name: 'Zeta',
      shirtColor: null,
      badgePath: null,
    })
  })

  it('hides draft tournaments exactly like missing tournaments', async () => {
    const draft = seedTournament({ name: 'Borrador', status: 'draft' })
    const group = seedGroup(draft.id, { name: 'Grupo secreto' })
    const team = seedTeam(draft.id, {
      name: 'Equipo secreto',
      captainEmail: 'secreto@example.com',
    })
    setTeamGroup(team.id, group.id)
    insertMatch(draft.id, {
      groupId: group.id,
      homeTeamId: team.id,
    })

    const draftResponse = await request(
      `/api/tournaments/${draft.id}/matches`,
      { origin: null },
    )
    const missingResponse = await request(
      `/api/tournaments/${MISSING_ID}/matches`,
      { origin: null },
    )

    expect(draftResponse.status).toBe(404)
    expect(missingResponse.status).toBe(404)
    const draftText = await draftResponse.text()
    const missingText = await missingResponse.text()
    expect(draftText).toBe(missingText)
    expect(draftText).toBe('{"error":"not_found"}')
    expectNoStore(draftResponse)
    expectNoStore(missingResponse)
    expect(draftText).not.toContain('secreto')
    expect(draftText).not.toContain('Grupo secreto')
    expect(draftText).not.toContain('Equipo secreto')
  })

  it('serves finished tournaments and returns an empty list when there are no matches', async () => {
    const finished = seedTournament({
      name: 'Terminado',
      status: 'finished',
    })
    insertMatch(finished.id, {
      stage: 'semifinal',
      matchOrder: 1,
      homeLabel: 'Ganador A',
      awayLabel: 'Ganador B',
      status: 'finished',
      homeGoals: 1,
      awayGoals: 0,
    })

    const finishedResponse = await request(
      `/api/tournaments/${finished.id}/matches`,
      { origin: null },
    )
    expect(finishedResponse.status).toBe(200)
    expectNoStore(finishedResponse)
    const finishedList =
      (await finishedResponse.json()) as MatchListBody
    expect(finishedList.matches).toHaveLength(1)
    expect(finishedList.matches[0]).toMatchObject({
      stage: 'semifinal',
      groupId: null,
      homeTeam: null,
      awayTeam: null,
      homeLabel: 'Ganador A',
      awayLabel: 'Ganador B',
      status: 'finished',
      homeGoals: 1,
      awayGoals: 0,
    })

    const empty = seedTournament({
      name: 'Terminado vacÃ­o',
      status: 'finished',
    })
    const emptyResponse = await request(
      `/api/tournaments/${empty.id}/matches`,
      { origin: null },
    )
    expect(emptyResponse.status).toBe(200)
    expectNoStore(emptyResponse)
    expect(await emptyResponse.json()).toEqual({ matches: [] })
  })
})

const RECALCULATION_TIMING = {
  date: '2026-12-18',
  startTime: '09:00',
  durationGroupMin: 20,
  breakBetweenMin: 5,
  durationQuarterfinalMin: 25,
  durationSemifinalMin: 30,
  durationThirdPlaceMin: 15,
  durationFinalMin: 40,
}

function getMatchRows(tournamentId: number) {
  return testDatabase.db
    .select()
    .from(matches)
    .where(eq(matches.tournamentId, tournamentId))
    .orderBy(asc(matches.matchOrder), asc(matches.id))
    .all()
}

describe('calendar time recalculation', () => {
  it('requires a session on the preview and apply routes', async () => {
    const fixture = seedFixture([2, 2], RECALCULATION_TIMING)
    const path = `/api/admin/tournaments/${fixture.tournamentId}/calendar/recalculate`

    const previewResponse = await request(path, { origin: null })
    expect(previewResponse.status).toBe(401)
    expect(await previewResponse.json()).toEqual({ error: 'unauthorized' })
    expectNoStore(previewResponse)

    const applyResponse = await request(path, {
      method: 'POST',
      body: JSON.stringify({}),
    })
    expect(applyResponse.status).toBe(401)
    expect(await applyResponse.json()).toEqual({ error: 'unauthorized' })
    expectNoStore(applyResponse)
  })

  it('rejects a foreign origin on apply without changing the database', async () => {
    const fixture = seedFixture([2, 2], RECALCULATION_TIMING)
    const path = `/api/admin/tournaments/${fixture.tournamentId}/calendar/recalculate`
    insertMatch(fixture.tournamentId, {
      matchOrder: 1,
      scheduledAt: '2026-12-18T06:00:00.000Z',
    })
    const before = databaseSnapshot(fixture.tournamentId)

    const response = await adminRequest(path, {
      method: 'POST',
      origin: FOREIGN_ORIGIN,
    })
    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ error: 'forbidden_origin' })
    expectNoStore(response)
    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
  })

  it('returns invalid_id for invalid ids on both routes', async () => {
    for (const invalidId of INVALID_IDS) {
      const path = `/api/admin/tournaments/${invalidId}/calendar/recalculate`

      await expectInvalidId(await adminRequest(path))
      await expectInvalidId(
        await adminRequest(path, { method: 'POST', body: JSON.stringify({}) }),
      )
    }
  })

  it('returns not_found on both routes', async () => {
    const path = `/api/admin/tournaments/${MISSING_ID}/calendar/recalculate`

    await expectNotFound(await adminRequest(path))
    await expectNotFound(
      await adminRequest(path, { method: 'POST', body: '{}' }),
    )
  })

  it('returns no_calendar on both routes without changing the database', async () => {
    const tournament = seedTournament(RECALCULATION_TIMING)
    const path = `/api/admin/tournaments/${tournament.id}/calendar/recalculate`
    const before = databaseSnapshot(tournament.id)

    for (const response of [
      await adminRequest(path),
      await adminRequest(path, { method: 'POST' }),
    ]) {
      expect(response.status).toBe(409)
      expect(await response.json()).toEqual({ error: 'no_calendar' })
      expectNoStore(response)
      expect(databaseSnapshot(tournament.id)).toBe(before)
    }
  })

  it('returns timing_incomplete on both routes without changing the database', async () => {
    const tournament = seedTournament({
      ...RECALCULATION_TIMING,
      startTime: null,
    })
    insertMatch(tournament.id, {
      matchOrder: 1,
      scheduledAt: '2026-12-18T06:00:00.000Z',
    })
    const path = `/api/admin/tournaments/${tournament.id}/calendar/recalculate`
    const before = databaseSnapshot(tournament.id)

    for (const response of [
      await adminRequest(path),
      await adminRequest(path, { method: 'POST', body: '{}' }),
    ]) {
      expect(response.status).toBe(409)
      expect(await response.json()).toEqual({ error: 'timing_incomplete' })
      expectNoStore(response)
      expect(databaseSnapshot(tournament.id)).toBe(before)
    }
  })

  it('previews counts and the revision without writing', async () => {
    const fixture = seedFixture([2, 2], RECALCULATION_TIMING)
    insertMatch(fixture.tournamentId, {
      matchOrder: 1,
      scheduledAt: '2026-12-18T06:00:00.000Z',
    })
    insertMatch(fixture.tournamentId, {
      matchOrder: 2,
      scheduledAt: '2026-12-18T06:30:00.000Z',
    })
    insertMatch(fixture.tournamentId, {
      stage: 'semifinal',
      matchOrder: 3,
      homeLabel: '1.º Grupo A',
      awayLabel: '2.º Grupo B',
      scheduledAt: null,
    })
    insertMatch(fixture.tournamentId, {
      stage: 'final',
      matchOrder: 4,
      homeLabel: 'Ganador semifinal 1',
      awayLabel: 'Ganador semifinal 2',
      scheduledAt: null,
    })
    const before = databaseSnapshot(fixture.tournamentId)

    const response = await adminRequest(
      `/api/admin/tournaments/${fixture.tournamentId}/calendar/recalculate`,
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      matchCount: 4,
      scheduledCount: 4,
      changedCount: 4,
      clearedCount: 0,
      revision: 0,
    })
    expectNoStore(response)
    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
  })

  it('applies only scheduled times and bumps the revision once', async () => {
    const fixture = seedFixture([2, 2], RECALCULATION_TIMING)
    const scheduledId = insertMatch(fixture.tournamentId, {
      matchOrder: 1,
      scheduledAt: '2026-12-18T06:00:00.000Z',
    })
    const finishedId = insertMatch(fixture.tournamentId, {
      matchOrder: 2,
      scheduledAt: '2026-12-18T09:10:00.000Z',
      startedAt: '2026-12-18T09:12:00.000Z',
      finishedAt: '2026-12-18T09:40:00.000Z',
      status: 'finished',
      homeGoals: 3,
      awayGoals: 1,
      homeFouls: 2,
      awayFouls: 4,
    })
    const beforeRows = getMatchRows(fixture.tournamentId)

    const response = await adminRequest(
      `/api/admin/tournaments/${fixture.tournamentId}/calendar/recalculate`,
      { method: 'POST' },
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      ok: true,
      matchCount: 2,
      scheduledCount: 1,
      changedCount: 1,
      clearedCount: 0,
      revision: 1,
    })
    expectNoStore(response)

    const afterRows = getMatchRows(fixture.tournamentId)
    const previousById = new Map(beforeRows.map((row) => [row.id, row]))

    expect(afterRows.find((row) => row.id === scheduledId)?.scheduledAt).toBe(
      '2026-12-18T08:00:00.000Z',
    )
    expect(afterRows.find((row) => row.id === finishedId)).toEqual(
      previousById.get(finishedId),
    )
    expect(afterRows.find((row) => row.id === finishedId)).toMatchObject({
      status: 'finished',
      scheduledAt: '2026-12-18T09:10:00.000Z',
      startedAt: '2026-12-18T09:12:00.000Z',
      finishedAt: '2026-12-18T09:40:00.000Z',
      homeGoals: 3,
      awayGoals: 1,
      homeFouls: 2,
      awayFouls: 4,
    })
  })

  it('ignores any request body, including invalid JSON', async () => {
    const fixture = seedFixture([2, 2], RECALCULATION_TIMING)
    insertMatch(fixture.tournamentId, { matchOrder: 1 })

    const response = await adminRequest(
      `/api/admin/tournaments/${fixture.tournamentId}/calendar/recalculate`,
      {
        method: 'POST',
        body: '{not valid json',
        contentType: 'application/json',
      },
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      ok: true,
      matchCount: 1,
      scheduledCount: 1,
      changedCount: 1,
      clearedCount: 0,
      revision: 1,
    })
    expectNoStore(response)
  })
})
