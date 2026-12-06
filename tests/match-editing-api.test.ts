import { createServer, type Server } from 'node:http'
import { asc, eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp, createRouter, toNodeListener } from 'h3'
import loginHandler from '../server/api/admin/login.post'
import adminUpdateMatchHandler from '../server/api/admin/tournaments/[id]/matches/[matchId].patch'
import adminReorderMatchesHandler from '../server/api/admin/tournaments/[id]/matches/order.put'
import adminShiftMatchesHandler from '../server/api/admin/tournaments/[id]/matches/shift.post'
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

interface ApiErrorBody {
  error: string
  issues?: Array<{ path: string; code: string; message: string }>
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

function seedGroup(
  tournamentId: number,
  overrides: Record<string, unknown> = {},
) {
  const input = groupCreateSchema.parse({ name: 'Grupo', ...overrides })
  const result = createGroup(testDatabase.db, tournamentId, input)

  if (result.status !== 'created') {
    throw new Error(`Expected the group to be created, got ${result.status}`)
  }

  return result.group
}

function seedTeam(
  tournamentId: number,
  overrides: Record<string, unknown> = {},
) {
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

function getMatchRow(matchId: number) {
  return testDatabase.db
    .select()
    .from(matches)
    .where(eq(matches.id, matchId))
    .get()
}

function getMatchRows(tournamentId: number) {
  return testDatabase.db
    .select()
    .from(matches)
    .where(eq(matches.tournamentId, tournamentId))
    .orderBy(asc(matches.matchOrder), asc(matches.id))
    .all()
}

function getTournamentRow(tournamentId: number) {
  return testDatabase.db
    .select({
      revision: tournaments.revision,
      updatedAt: tournaments.updatedAt,
    })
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
    matchRows: getMatchRows(tournamentId),
    tournamentRow: getTournamentRow(tournamentId),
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
  router.patch(
    '/api/admin/tournaments/:id/matches/:matchId',
    adminUpdateMatchHandler,
  )
  router.put(
    '/api/admin/tournaments/:id/matches/order',
    adminReorderMatchesHandler,
  )
  router.post(
    '/api/admin/tournaments/:id/matches/shift',
    adminShiftMatchesHandler,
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

describe('admin match editing guard', () => {
  it('protects the three admin routes and serves them with a valid session', async () => {
    const tournament = seedTournament()
    const matchId = insertMatch(tournament.id, {
      stage: 'semifinal',
      matchOrder: 1,
      scheduledAt: '2026-12-18T09:00:00.000Z',
    })
    const basePath = `/api/admin/tournaments/${tournament.id}/matches`
    const updatePath = `${basePath}/${matchId}`
    const orderPath = `${basePath}/order`
    const shiftPath = `${basePath}/shift`

    const guardedRequests: Array<{
      method: string
      path: string
      body: string
    }> = [
      {
        method: 'PATCH',
        path: updatePath,
        body: JSON.stringify({ homeLabel: 'Nuevo' }),
      },
      {
        method: 'PUT',
        path: orderPath,
        body: JSON.stringify({ matchIds: [matchId] }),
      },
      {
        method: 'POST',
        path: shiftPath,
        body: JSON.stringify({
          fromMatchId: matchId,
          deltaMinutes: 10,
        }),
      },
    ]

    for (const guardedRequest of guardedRequests) {
      const response = await request(guardedRequest.path, {
        method: guardedRequest.method,
        body: guardedRequest.body,
      })

      expect(response.status).toBe(401)
      expect(await response.json()).toEqual({ error: 'unauthorized' })
      expectNoStore(response)
    }

    const before = databaseSnapshot(tournament.id)

    for (const guardedRequest of guardedRequests) {
      const response = await adminRequest(guardedRequest.path, {
        method: guardedRequest.method,
        body: guardedRequest.body,
        origin: FOREIGN_ORIGIN,
      })

      expect(response.status).toBe(403)
      expect(await response.json()).toEqual({ error: 'forbidden_origin' })
      expectNoStore(response)
    }

    expect(databaseSnapshot(tournament.id)).toBe(before)

    const updateResponse = await adminRequest(updatePath, {
      method: 'PATCH',
      body: JSON.stringify({ homeLabel: 'Nuevo' }),
    })
    expect(updateResponse.status).toBe(200)
    expectNoStore(updateResponse)

    const orderResponse = await adminRequest(orderPath, {
      method: 'PUT',
      body: JSON.stringify({ matchIds: [matchId] }),
    })
    expect(orderResponse.status).toBe(200)
    expect(await orderResponse.json()).toEqual({ ok: true })
    expectNoStore(orderResponse)

    const shiftResponse = await adminRequest(shiftPath, {
      method: 'POST',
      body: JSON.stringify({ fromMatchId: matchId, deltaMinutes: 10 }),
    })
    expect(shiftResponse.status).toBe(200)
    expect(await shiftResponse.json()).toEqual({ ok: true, shiftedCount: 1 })
    expectNoStore(shiftResponse)
  })
})

describe('PATCH match', () => {
  it('updates a scheduled match and returns exactly the MatchDto shape', async () => {
    const fixture = seedFixture([2])
    const homeTeamId = fixture.teamsByGroup[0]![0]!
    const awayTeamId = fixture.teamsByGroup[0]![1]!

    testDatabase.db
      .update(teams)
      .set({
        shirtColor: '#DC2626',
        badgePath: 'badges/local.png',
        cycle: 'ciclo-privado-12345',
        captainEmail: 'privado@example.com',
      })
      .where(eq(teams.id, homeTeamId))
      .run()
    testDatabase.db
      .update(teams)
      .set({
        shirtColor: '#2563EB',
        cycle: 'otro-ciclo-privado',
        captainEmail: 'otro@example.com',
      })
      .where(eq(teams.id, awayTeamId))
      .run()

    const matchId = insertMatch(fixture.tournamentId, {
      groupId: fixture.groupIds[0],
      roundNumber: 1,
      matchOrder: 1,
      homeTeamId,
      awayTeamId,
      homeLabel: 'Local',
      awayLabel: 'Visitante',
      scheduledAt: '2026-12-18T09:00:00.000Z',
      homeGoals: 2,
      awayGoals: 1,
    })
    const revisionBefore = requireTournamentRow(fixture.tournamentId).revision

    const response = await adminRequest(
      `/api/admin/tournaments/${fixture.tournamentId}/matches/${matchId}`,
      {
        method: 'PATCH',
        body: JSON.stringify({
          scheduledAt: '2026-12-19T10:30:00.000Z',
          homeLabel: '  Nuevo   local ',
          awayLabel: '   ',
        }),
      },
    )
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

    const match = JSON.parse(text) as MatchBody

    expect(Object.keys(match).sort()).toEqual(MATCH_KEYS)
    expect(match).toMatchObject({
      id: matchId,
      tournamentId: fixture.tournamentId,
      stage: 'group',
      groupId: fixture.groupIds[0],
      roundNumber: 1,
      matchOrder: 1,
      homeLabel: 'Nuevo local',
      awayLabel: null,
      scheduledAt: '2026-12-19T10:30:00.000Z',
      status: 'scheduled',
      homeGoals: 2,
      awayGoals: 1,
    })
    expect(Object.keys(match.homeTeam ?? {}).sort()).toEqual(MATCH_TEAM_KEYS)
    expect(Object.keys(match.awayTeam ?? {}).sort()).toEqual(MATCH_TEAM_KEYS)
    expect(match.homeTeam).toEqual({
      id: homeTeamId,
      name: 'Equipo 1-1',
      shirtColor: '#DC2626',
      badgePath: 'badges/local.png',
    })
    expect(match.awayTeam).toEqual({
      id: awayTeamId,
      name: 'Equipo 1-2',
      shirtColor: '#2563EB',
      badgePath: null,
    })

    expect(getMatchRow(matchId)).toMatchObject({
      scheduledAt: '2026-12-19T10:30:00.000Z',
      homeLabel: 'Nuevo local',
      awayLabel: null,
    })
    expect(requireTournamentRow(fixture.tournamentId).revision).toBe(
      revisionBefore + 1,
    )
  })

  it('returns invalid_id before validating the body', async () => {
    const fixture = seedFixture([2])
    const matchId = insertMatch(fixture.tournamentId, {
      groupId: fixture.groupIds[0],
      homeTeamId: fixture.teamsByGroup[0]![0],
      awayTeamId: fixture.teamsByGroup[0]![1],
    })
    const before = databaseSnapshot(fixture.tournamentId)

    for (const invalidId of INVALID_IDS) {
      await expectInvalidId(
        await adminRequest(
          `/api/admin/tournaments/${invalidId}/matches/${matchId}`,
          { method: 'PATCH', body: JSON.stringify({}) },
        ),
      )
      await expectInvalidId(
        await adminRequest(
          `/api/admin/tournaments/${fixture.tournamentId}/matches/${invalidId}`,
          { method: 'PATCH', body: JSON.stringify({}) },
        ),
      )
    }

    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
  })

  it('rejects invalid bodies with issues and never echoes submitted values', async () => {
    const fixture = seedFixture([2])
    const matchId = insertMatch(fixture.tournamentId, {
      groupId: fixture.groupIds[0],
      homeTeamId: fixture.teamsByGroup[0]![0],
      awayTeamId: fixture.teamsByGroup[0]![1],
    })
    const path = `/api/admin/tournaments/${fixture.tournamentId}/matches/${matchId}`
    const before = databaseSnapshot(fixture.tournamentId)
    const longLabel = 'x'.repeat(41)

    const invalidBodies: Array<{
      body: string
      expectedPath: string
    }> = [
      { body: '{}', expectedPath: '' },
      {
        body: JSON.stringify({ scheduledAt: '2026-12-18T09:00:00Z' }),
        expectedPath: 'scheduledAt',
      },
      {
        body: JSON.stringify({ scheduledAt: 'not-a-date' }),
        expectedPath: 'scheduledAt',
      },
      {
        body: JSON.stringify({ homeTeamId: 0 }),
        expectedPath: 'homeTeamId',
      },
      {
        body: JSON.stringify({ homeTeamId: '1' }),
        expectedPath: 'homeTeamId',
      },
      {
        body: JSON.stringify({ awayTeamId: -1 }),
        expectedPath: 'awayTeamId',
      },
      {
        body: JSON.stringify({ homeLabel: longLabel }),
        expectedPath: 'homeLabel',
      },
      {
        body: JSON.stringify({ awayLabel: 123 }),
        expectedPath: 'awayLabel',
      },
      {
        body: JSON.stringify({ homeLabel: 'Válida', extra: true }),
        expectedPath: 'extra',
      },
    ]

    for (const testCase of invalidBodies) {
      const response = await adminRequest(path, {
        method: 'PATCH',
        body: testCase.body,
      })
      expect(response.status).toBe(400)
      expectNoStore(response)
      const body = (await response.json()) as ApiErrorBody
      expectIssuePaths(body, [testCase.expectedPath])
    }

    const malformed = await adminRequest(path, {
      method: 'PATCH',
      body: '{"scheduledAt":',
    })
    expect(malformed.status).toBe(400)
    expectNoStore(malformed)
    const malformedBody = (await malformed.json()) as ApiErrorBody
    expect(malformedBody.error).toBe('invalid_request')
    expect(malformedBody.issues?.[0]?.code).toBe('invalid_json')

    const secret = `secreto-${'x'.repeat(50)}`
    const echoed = await adminRequest(path, {
      method: 'PATCH',
      body: JSON.stringify({ homeLabel: secret, awayLabel: secret }),
    })
    expect(echoed.status).toBe(400)
    const echoedText = await echoed.text()
    expect(echoedText).not.toContain(secret)

    const missingTournament = await adminRequest(
      `/api/admin/tournaments/${MISSING_ID}/matches/${matchId}`,
      { method: 'PATCH', body: JSON.stringify({}) },
    )
    expect(missingTournament.status).toBe(400)
    const missingTournamentBody =
      (await missingTournament.json()) as ApiErrorBody
    expect(missingTournamentBody.error).toBe('invalid_request')
    expect(missingTournamentBody.issues?.length).toBeGreaterThan(0)

    const missingMatch = await adminRequest(
      `/api/admin/tournaments/${fixture.tournamentId}/matches/${MISSING_ID}`,
      { method: 'PATCH', body: JSON.stringify({}) },
    )
    expect(missingMatch.status).toBe(400)
    const missingMatchBody = (await missingMatch.json()) as ApiErrorBody
    expect(missingMatchBody.error).toBe('invalid_request')
    expect(missingMatchBody.issues?.length).toBeGreaterThan(0)

    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
  })

  it('returns not_found for missing tournaments and missing or foreign matches', async () => {
    const fixture = seedFixture([2])
    const matchId = insertMatch(fixture.tournamentId, {
      groupId: fixture.groupIds[0],
      homeTeamId: fixture.teamsByGroup[0]![0],
      awayTeamId: fixture.teamsByGroup[0]![1],
    })
    const otherTournament = seedTournament({ name: 'Otro torneo' })
    const foreignMatchId = insertMatch(otherTournament.id, {
      stage: 'semifinal',
      matchOrder: 1,
    })
    const before = databaseSnapshot(fixture.tournamentId)
    const foreignBefore = databaseSnapshot(otherTournament.id)
    const body = JSON.stringify({ homeLabel: 'Nuevo' })

    await expectApiError(
      await adminRequest(
        `/api/admin/tournaments/${MISSING_ID}/matches/${matchId}`,
        { method: 'PATCH', body },
      ),
      404,
      'not_found',
    )
    await expectApiError(
      await adminRequest(
        `/api/admin/tournaments/${fixture.tournamentId}/matches/${MISSING_ID}`,
        { method: 'PATCH', body },
      ),
      404,
      'not_found',
    )
    await expectApiError(
      await adminRequest(
        `/api/admin/tournaments/${fixture.tournamentId}/matches/${foreignMatchId}`,
        { method: 'PATCH', body },
      ),
      404,
      'not_found',
    )

    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
    expect(databaseSnapshot(otherTournament.id)).toBe(foreignBefore)
  })

  it.each(['live', 'finished'] as const)(
    'returns match_not_editable for a %s match without changing the database',
    async (status) => {
      const fixture = seedFixture([2])
      const matchId = insertMatch(fixture.tournamentId, {
        groupId: fixture.groupIds[0],
        homeTeamId: fixture.teamsByGroup[0]![0],
        awayTeamId: fixture.teamsByGroup[0]![1],
        scheduledAt: '2026-12-18T09:00:00.000Z',
        status,
      })
      const before = databaseSnapshot(fixture.tournamentId)

      const response = await adminRequest(
        `/api/admin/tournaments/${fixture.tournamentId}/matches/${matchId}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            scheduledAt: '2026-12-19T09:00:00.000Z',
          }),
        },
      )

      await expectApiError(response, 409, 'match_not_editable')
      expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
    },
  )

  it('returns the team editing errors without changing the database', async () => {
    const fixture = seedFixture([2, 2])
    const groupAId = fixture.groupIds[0]!
    const homeTeamId = fixture.teamsByGroup[0]![0]!
    const awayTeamId = fixture.teamsByGroup[0]![1]!
    const otherGroupTeamId = fixture.teamsByGroup[1]![0]!
    const unassignedTeam = seedTeam(fixture.tournamentId, {
      name: 'Sin grupo',
    })
    const otherTournament = seedTournament({ name: 'Otro torneo' })
    const foreignTeam = seedTeam(otherTournament.id, { name: 'Ajeno' })
    const matchId = insertMatch(fixture.tournamentId, {
      groupId: groupAId,
      matchOrder: 1,
      homeTeamId,
      awayTeamId,
    })
    const before = databaseSnapshot(fixture.tournamentId)
    const path = `/api/admin/tournaments/${fixture.tournamentId}/matches/${matchId}`

    const cases: Array<{
      body: Record<string, unknown>
      error: string
    }> = [
      { body: { homeTeamId: MISSING_ID }, error: 'team_not_found' },
      { body: { awayTeamId: foreignTeam.id }, error: 'team_not_found' },
      { body: { homeTeamId: otherGroupTeamId }, error: 'team_not_in_group' },
      { body: { awayTeamId: unassignedTeam.id }, error: 'team_not_in_group' },
      { body: { homeTeamId: awayTeamId }, error: 'same_team' },
      { body: { homeTeamId: null }, error: 'teams_required' },
    ]

    for (const testCase of cases) {
      const response = await adminRequest(path, {
        method: 'PATCH',
        body: JSON.stringify(testCase.body),
      })

      await expectApiError(response, 400, testCase.error)
      expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
    }

    expect(requireTournamentRow(fixture.tournamentId).revision).toBe(0)
  })
})

describe('PUT match order', () => {
  it('reorders every match and numbers them 1..N', async () => {
    const tournament = seedTournament()
    const matchIds = [1, 2, 3].map((index) =>
      insertMatch(tournament.id, {
        stage: 'semifinal',
        matchOrder: index,
        homeLabel: `Local ${index}`,
        awayLabel: `Visitante ${index}`,
        scheduledAt: `2026-12-18T${String(8 + index).padStart(2, '0')}:00:00.000Z`,
      }),
    )
    const reversedIds = [...matchIds].reverse()
    const beforeById = new Map(
      getMatchRows(tournament.id).map((row) => [row.id, row]),
    )

    const response = await adminRequest(
      `/api/admin/tournaments/${tournament.id}/matches/order`,
      {
        method: 'PUT',
        body: JSON.stringify({ matchIds: reversedIds }),
      },
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true })
    expectNoStore(response)

    const rows = getMatchRows(tournament.id)

    expect(rows.map((row) => row.id)).toEqual(reversedIds)
    expect(rows.map((row) => row.matchOrder)).toEqual([1, 2, 3])

    for (const row of rows) {
      const original = beforeById.get(row.id)

      if (original === undefined) {
        throw new Error('Expected the original match row')
      }

      expect(row).toEqual({ ...original, matchOrder: row.matchOrder })
    }

    expect(requireTournamentRow(tournament.id).revision).toBe(1)
  })

  it('rejects invalid ids and bodies before checking the tournament', async () => {
    const tournament = seedTournament()
    const matchId = insertMatch(tournament.id, {
      stage: 'semifinal',
      matchOrder: 1,
    })
    const path = `/api/admin/tournaments/${tournament.id}/matches/order`
    const before = databaseSnapshot(tournament.id)

    await expectInvalidId(
      await adminRequest('/api/admin/tournaments/abc/matches/order', {
        method: 'PUT',
        body: JSON.stringify({}),
      }),
    )

    const invalidBodies = [
      '{}',
      '{"matchIds":[]}',
      `{"matchIds":[${matchId},${matchId}]}`,
      `{"matchIds":[${matchId}],"extra":true}`,
      '{"matchIds":[0]}',
      '{"matchIds":[-1]}',
      '{"matchIds":[1.5]}',
      '{"matchIds":["1"]}',
      '{"matchIds":null}',
      '{"matchIds":[',
    ]

    for (const body of invalidBodies) {
      const response = await adminRequest(path, {
        method: 'PUT',
        body,
      })
      expect(response.status).toBe(400)
      expectNoStore(response)
      const errorBody = (await response.json()) as ApiErrorBody
      expect(errorBody.error).toBe('invalid_request')
      expect(errorBody.issues?.length).toBeGreaterThan(0)
    }

    const missingTournament = await adminRequest(
      `/api/admin/tournaments/${MISSING_ID}/matches/order`,
      { method: 'PUT', body: JSON.stringify({}) },
    )
    expect(missingTournament.status).toBe(400)
    const missingTournamentBody =
      (await missingTournament.json()) as ApiErrorBody
    expect(missingTournamentBody.error).toBe('invalid_request')

    expect(databaseSnapshot(tournament.id)).toBe(before)
  })

  it('returns not_found for a missing tournament with a valid order', async () => {
    await expectApiError(
      await adminRequest(
        `/api/admin/tournaments/${MISSING_ID}/matches/order`,
        {
          method: 'PUT',
          body: JSON.stringify({ matchIds: [1] }),
        },
      ),
      404,
      'not_found',
    )
  })

  it('returns ids_mismatch for missing, extra and foreign ids', async () => {
    const tournament = seedTournament()
    const matchIds = [1, 2, 3].map((index) =>
      insertMatch(tournament.id, {
        stage: 'semifinal',
        matchOrder: index,
      }),
    )
    const otherTournament = seedTournament({ name: 'Otro torneo' })
    const foreignMatchId = insertMatch(otherTournament.id, {
      stage: 'semifinal',
      matchOrder: 1,
    })
    const before = databaseSnapshot(tournament.id)
    const foreignBefore = databaseSnapshot(otherTournament.id)
    const path = `/api/admin/tournaments/${tournament.id}/matches/order`
    const invalidLists = [
      [matchIds[0], matchIds[1]],
      [matchIds[0], matchIds[1], MISSING_ID],
      [...matchIds, foreignMatchId],
      [matchIds[0], matchIds[1], foreignMatchId],
    ]

    for (const matchIdsInput of invalidLists) {
      const response = await adminRequest(path, {
        method: 'PUT',
        body: JSON.stringify({ matchIds: matchIdsInput }),
      })

      await expectApiError(response, 400, 'ids_mismatch')
      expect(databaseSnapshot(tournament.id)).toBe(before)
      expect(databaseSnapshot(otherTournament.id)).toBe(foreignBefore)
    }

    expect(requireTournamentRow(tournament.id).revision).toBe(0)
  })

  it.each(['live', 'finished'] as const)(
    'returns started_match_moved when a %s match is moved',
    async (status) => {
      const tournament = seedTournament()
      const matchIds = [1, 2, 3].map((index) =>
        insertMatch(tournament.id, {
          stage: 'semifinal',
          matchOrder: index,
          status: index === 2 ? status : 'scheduled',
        }),
      )
      const before = databaseSnapshot(tournament.id)

      const response = await adminRequest(
        `/api/admin/tournaments/${tournament.id}/matches/order`,
        {
          method: 'PUT',
          body: JSON.stringify({
            matchIds: [matchIds[0], matchIds[2], matchIds[1]],
          }),
        },
      )

      await expectApiError(response, 409, 'started_match_moved')
      expect(databaseSnapshot(tournament.id)).toBe(before)
    },
  )
})

describe('POST match shift', () => {
  it('shifts scheduled times from the pivot with exact timestamps', async () => {
    const tournament = seedTournament()
    const scheduledTimes = [
      '2026-12-18T09:00:00.000Z',
      '2026-12-18T09:30:00.000Z',
      '2026-12-18T10:00:00.000Z',
      '2026-12-18T10:30:00.000Z',
    ]
    const matchIds = scheduledTimes.map((scheduledAt, index) =>
      insertMatch(tournament.id, {
        stage: 'semifinal',
        matchOrder: index + 1,
        scheduledAt,
      }),
    )

    const response = await adminRequest(
      `/api/admin/tournaments/${tournament.id}/matches/shift`,
      {
        method: 'POST',
        body: JSON.stringify({
          fromMatchId: matchIds[0],
          deltaMinutes: 30,
        }),
      },
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true, shiftedCount: 4 })
    expectNoStore(response)

    expect(getMatchRows(tournament.id).map((row) => row.scheduledAt)).toEqual([
      '2026-12-18T09:30:00.000Z',
      '2026-12-18T10:00:00.000Z',
      '2026-12-18T10:30:00.000Z',
      '2026-12-18T11:00:00.000Z',
    ])
    expect(requireTournamentRow(tournament.id).revision).toBe(1)
  })

  it('rejects invalid ids and bodies before checking the tournament', async () => {
    const tournament = seedTournament()
    const matchId = insertMatch(tournament.id, {
      stage: 'semifinal',
      matchOrder: 1,
      scheduledAt: '2026-12-18T09:00:00.000Z',
    })
    const path = `/api/admin/tournaments/${tournament.id}/matches/shift`
    const before = databaseSnapshot(tournament.id)

    await expectInvalidId(
      await adminRequest('/api/admin/tournaments/abc/matches/shift', {
        method: 'POST',
        body: JSON.stringify({}),
      }),
    )

    const invalidBodies = [
      '{}',
      JSON.stringify({ fromMatchId: matchId }),
      JSON.stringify({ fromMatchId: matchId, deltaMinutes: 0 }),
      JSON.stringify({ fromMatchId: matchId, deltaMinutes: 721 }),
      JSON.stringify({ fromMatchId: matchId, deltaMinutes: -721 }),
      JSON.stringify({ fromMatchId: matchId, deltaMinutes: 1.5 }),
      JSON.stringify({ fromMatchId: matchId, deltaMinutes: '10' }),
      JSON.stringify({ fromMatchId: 0, deltaMinutes: 10 }),
      JSON.stringify({ fromMatchId: '1', deltaMinutes: 10 }),
      JSON.stringify({
        fromMatchId: matchId,
        deltaMinutes: 10,
        extra: true,
      }),
      '{"fromMatchId":',
    ]

    for (const body of invalidBodies) {
      const response = await adminRequest(path, {
        method: 'POST',
        body,
      })
      expect(response.status).toBe(400)
      expectNoStore(response)
      const errorBody = (await response.json()) as ApiErrorBody
      expect(errorBody.error).toBe('invalid_request')
      expect(errorBody.issues?.length).toBeGreaterThan(0)
    }

    const missingTournament = await adminRequest(
      `/api/admin/tournaments/${MISSING_ID}/matches/shift`,
      { method: 'POST', body: JSON.stringify({}) },
    )
    expect(missingTournament.status).toBe(400)
    const missingTournamentBody =
      (await missingTournament.json()) as ApiErrorBody
    expect(missingTournamentBody.error).toBe('invalid_request')

    expect(databaseSnapshot(tournament.id)).toBe(before)
  })

  it('returns not_found for a missing tournament and match_not_found for missing or foreign pivots', async () => {
    const tournament = seedTournament()
    const matchId = insertMatch(tournament.id, {
      stage: 'semifinal',
      matchOrder: 1,
      scheduledAt: '2026-12-18T09:00:00.000Z',
    })
    const otherTournament = seedTournament({ name: 'Otro torneo' })
    const foreignMatchId = insertMatch(otherTournament.id, {
      stage: 'semifinal',
      matchOrder: 1,
      scheduledAt: '2026-12-18T09:00:00.000Z',
    })
    const before = databaseSnapshot(tournament.id)
    const foreignBefore = databaseSnapshot(otherTournament.id)
    const path = `/api/admin/tournaments/${tournament.id}/matches/shift`

    await expectApiError(
      await adminRequest(
        `/api/admin/tournaments/${MISSING_ID}/matches/shift`,
        {
          method: 'POST',
          body: JSON.stringify({ fromMatchId: matchId, deltaMinutes: 15 }),
        },
      ),
      404,
      'not_found',
    )
    await expectApiError(
      await adminRequest(path, {
        method: 'POST',
        body: JSON.stringify({ fromMatchId: MISSING_ID, deltaMinutes: 15 }),
      }),
      400,
      'match_not_found',
    )
    await expectApiError(
      await adminRequest(path, {
        method: 'POST',
        body: JSON.stringify({
          fromMatchId: foreignMatchId,
          deltaMinutes: 15,
        }),
      }),
      400,
      'match_not_found',
    )

    expect(databaseSnapshot(tournament.id)).toBe(before)
    expect(databaseSnapshot(otherTournament.id)).toBe(foreignBefore)
  })

  it('returns zero shifted matches and still bumps the revision', async () => {
    const tournament = seedTournament()
    const pivotId = insertMatch(tournament.id, {
      stage: 'semifinal',
      matchOrder: 1,
      scheduledAt: null,
    })
    const nullTimeId = insertMatch(tournament.id, {
      stage: 'semifinal',
      matchOrder: 2,
      scheduledAt: null,
    })
    const liveId = insertMatch(tournament.id, {
      stage: 'semifinal',
      matchOrder: 3,
      scheduledAt: '2026-12-18T10:00:00.000Z',
      status: 'live',
    })

    const response = await adminRequest(
      `/api/admin/tournaments/${tournament.id}/matches/shift`,
      {
        method: 'POST',
        body: JSON.stringify({ fromMatchId: pivotId, deltaMinutes: 15 }),
      },
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true, shiftedCount: 0 })
    expectNoStore(response)

    expect(getMatchRow(pivotId)?.scheduledAt).toBeNull()
    expect(getMatchRow(nullTimeId)?.scheduledAt).toBeNull()
    expect(getMatchRow(liveId)?.scheduledAt).toBe(
      '2026-12-18T10:00:00.000Z',
    )
    expect(requireTournamentRow(tournament.id).revision).toBe(1)
  })
})

describe('match editing routing', () => {
  it('routes static order and shift segments before the match id parameter', async () => {
    const tournament = seedTournament()
    const matchIds = [1, 2].map((index) =>
      insertMatch(tournament.id, {
        stage: 'semifinal',
        matchOrder: index,
        scheduledAt: `2026-12-18T${String(8 + index).padStart(2, '0')}:00:00.000Z`,
      }),
    )
    const basePath = `/api/admin/tournaments/${tournament.id}/matches`

    const patchOrder = await adminRequest(`${basePath}/order`, {
      method: 'PATCH',
      body: JSON.stringify({ matchIds }),
    })
    await expectApiError(patchOrder, 400, 'invalid_id')

    const patchShift = await adminRequest(`${basePath}/shift`, {
      method: 'PATCH',
      body: JSON.stringify({
        fromMatchId: matchIds[0],
        deltaMinutes: 10,
      }),
    })
    await expectApiError(patchShift, 400, 'invalid_id')

    const shiftResponse = await adminRequest(`${basePath}/shift`, {
      method: 'POST',
      body: JSON.stringify({
        fromMatchId: matchIds[0],
        deltaMinutes: 10,
      }),
    })
    expect(shiftResponse.status).toBe(200)
    expect(await shiftResponse.json()).toEqual({
      ok: true,
      shiftedCount: 2,
    })

    const orderResponse = await adminRequest(`${basePath}/order`, {
      method: 'PUT',
      body: JSON.stringify({ matchIds: [...matchIds].reverse() }),
    })
    expect(orderResponse.status).toBe(200)
    expect(await orderResponse.json()).toEqual({ ok: true })

    const putMatchId = await adminRequest(`${basePath}/${matchIds[0]}`, {
      method: 'PUT',
      body: JSON.stringify({}),
    })
    expect(putMatchId.status).toBe(404)
    expectNoStore(putMatchId)
  })
})
