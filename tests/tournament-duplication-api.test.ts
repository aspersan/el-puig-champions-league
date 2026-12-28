import { createServer, type Server } from 'node:http'
import { count } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp, createRouter, toNodeListener } from 'h3'
import loginHandler from '../server/api/admin/login.post'
import adminGetTournamentHandler from '../server/api/admin/tournaments/[id].get'
import adminDuplicateTournamentHandler from '../server/api/admin/tournaments/[id]/duplicate.post'
import adminListTournamentsHandler from '../server/api/admin/tournaments/index.get'
import publicGetTournamentHandler from '../server/api/tournaments/[id].get'
import publicListTournamentsHandler from '../server/api/tournaments/index.get'
import {
  groups,
  tournamentSettings,
  tournaments,
} from '../server/database/schema'
import {
  createTournament,
  type AdminTournamentListDto,
} from '../server/services/tournaments'
import { adminGuard } from '../server/utils/admin-guard'
import { hashPassword } from '../server/utils/password'
import { resetLoginRateLimiterForTests } from '../server/utils/rate-limit'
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

const SOURCE_CONFIG: Record<string, unknown> = {
  name: 'IX Edición',
  editionLabel: 'IX Edición',
  year: 2026,
  date: '2026-12-18',
  startTime: '09:30',
  location: 'Patio del instituto',
  notes: 'Notas originales',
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
}

const originalEnv = {
  ADMIN_PASSWORD_HASH: process.env.ADMIN_PASSWORD_HASH,
  SESSION_SECRET: process.env.SESSION_SECRET,
  TRUST_PROXY: process.env.TRUST_PROXY,
  NODE_ENV: process.env.NODE_ENV,
}

interface RequestOptions {
  method?: string
  body?: string
  cookie?: string
  origin?: string | null
  headers?: Record<string, string>
  contentType?: string | null
}

interface Issue {
  path: string
  code: string
  message: string
}

interface TournamentBody {
  id: number
  name: string
  editionLabel: string | null
  year: number | null
  date: string | null
  startTime: string | null
  location: string | null
  notes: string | null
  coverImagePath: string | null
  articleUrl: string | null
  status: string
  completeness: string
  championName: string | null
  runnerUpName: string | null
  pointsWin: number
  pointsDraw: number
  pointsLoss: number
  tiebreakers: string[]
  qualifiersPerGroup: number
  thirdPlaceMatch: boolean
  knockoutStart: string
  durationGroupMin: number | null
  durationQuarterfinalMin: number | null
  durationSemifinalMin: number | null
  durationThirdPlaceMin: number | null
  durationFinalMin: number | null
  breakBetweenMin: number
  revision: number
  createdAt: string
  updatedAt: string
}

interface TournamentListBody {
  current: number | null
  tournaments: TournamentBody[]
}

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

function duplicatePath(tournamentId: number | string): string {
  return `/api/admin/tournaments/${tournamentId}/duplicate`
}

function seedTournament(overrides: Record<string, unknown> = {}) {
  const input = tournamentCreateSchema.parse({
    ...SOURCE_CONFIG,
    ...overrides,
  })

  return createTournament(testDatabase.db, input)
}

function insertSourceGroup(
  tournamentId: number,
  name = 'Grupo A',
  sortOrder = 1,
): number {
  const result = testDatabase.db
    .insert(groups)
    .values({ tournamentId, name, sortOrder })
    .run()

  return Number(result.lastInsertRowid)
}

function countTournaments(): number {
  return testDatabase.db.select({ value: count() }).from(tournaments).get()?.value ?? 0
}

function expectIssues(body: unknown): Issue[] {
  if (
    typeof body !== 'object'
    || body === null
    || !('issues' in body)
    || !Array.isArray(body.issues)
  ) {
    throw new Error('Expected a response body with an issues array')
  }

  const issues: Issue[] = []

  for (const issue of body.issues) {
    if (typeof issue !== 'object' || issue === null) {
      throw new Error('Expected every issue to be an object')
    }

    const record = issue as Record<string, unknown>
    const { path, code, message } = record

    if (
      typeof path !== 'string'
      || typeof code !== 'string'
      || typeof message !== 'string'
    ) {
      throw new Error('Expected every issue to have path, code and message strings')
    }

    expect(Object.keys(record).sort()).toEqual(['code', 'message', 'path'])
    issues.push({ path, code, message })
  }

  return issues
}

async function expectApiError(
  response: Response,
  status: number,
  code: string,
): Promise<void> {
  expect(response.status).toBe(status)
  expect(response.headers.get('cache-control')).toBe('no-store')
  expect(await response.json()).toEqual({ error: code })
}

beforeAll(async () => {
  passwordHash = await hashPassword(TEST_PASSWORD)
  testDatabase = createTestDatabase()

  process.env.ADMIN_PASSWORD_HASH = passwordHash
  process.env.SESSION_SECRET = TEST_SESSION_SECRET
  process.env.TRUST_PROXY = 'false'
  process.env.NODE_ENV = 'test'
  resetLoginRateLimiterForTests()

  const app = createApp()
  const router = createRouter()

  router.post('/api/admin/login', loginHandler)
  router.get('/api/tournaments', publicListTournamentsHandler)
  router.get('/api/tournaments/:id', publicGetTournamentHandler)
  router.get('/api/admin/tournaments', adminListTournamentsHandler)
  router.get('/api/admin/tournaments/:id', adminGetTournamentHandler)
  router.post(
    '/api/admin/tournaments/:id/duplicate',
    adminDuplicateTournamentHandler,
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
  testDatabase.db.delete(tournamentSettings).run()
  testDatabase.db.delete(tournaments).run()
})

describe('admin tournament duplicate API guard', () => {
  it('uses the existing guard: no-store, 403 for a bad origin and 401 without session', async () => {
    const source = seedTournament()
    const body = JSON.stringify({ name: 'Copia' })

    for (const origin of [null, FOREIGN_ORIGIN]) {
      const response = await adminRequest(duplicatePath(source.id), {
        method: 'POST',
        body,
        origin,
      })
      await expectApiError(response, 403, 'forbidden_origin')
    }

    const unauthorized = await request(duplicatePath(source.id), {
      method: 'POST',
      body,
    })
    await expectApiError(unauthorized, 401, 'unauthorized')
    expect(countTournaments()).toBe(1)
  })
})

describe('admin tournament duplicate API', () => {
  it('returns 201 with a TournamentDto, hidden publicly and listed in admin', async () => {
    const source = seedTournament({
      name: 'Edición original',
      status: 'finished',
      date: '2026-12-18',
    })
    insertSourceGroup(source.id)

    const response = await adminRequest(duplicatePath(source.id), {
      method: 'POST',
      body: JSON.stringify({ name: '  X Edición  ', date: '2027-12-17' }),
    })

    expect(response.status).toBe(201)
    expect(response.headers.get('cache-control')).toBe('no-store')
    const created = (await response.json()) as TournamentBody

    expect(created.id).not.toBe(source.id)
    expect(created).toMatchObject({
      name: 'X Edición',
      editionLabel: null,
      year: 2027,
      date: '2027-12-17',
      startTime: '09:30',
      location: 'Patio del instituto',
      notes: null,
      coverImagePath: null,
      articleUrl: null,
      status: 'draft',
      completeness: 'complete',
      championName: null,
      runnerUpName: null,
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
      revision: 0,
    })
    expect(typeof created.thirdPlaceMatch).toBe('boolean')
    expect(created).not.toHaveProperty('tvDisplayState')
    expect(created.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    expect(created.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)

    const publicListResponse = await request('/api/tournaments', { origin: null })
    expect(publicListResponse.status).toBe(200)
    const publicList = (await publicListResponse.json()) as TournamentListBody
    expect(publicList.current).toBe(source.id)
    expect(publicList.tournaments.map(({ id }) => id)).toContain(source.id)
    expect(publicList.tournaments.map(({ id }) => id)).not.toContain(created.id)

    const publicDetailResponse = await request(`/api/tournaments/${created.id}`, {
      origin: null,
    })
    expect(publicDetailResponse.status).toBe(404)
    expect(publicDetailResponse.headers.get('cache-control')).toBe('no-store')
    expect(await publicDetailResponse.json()).toEqual({ error: 'not_found' })

    const adminListResponse = await adminRequest('/api/admin/tournaments')
    expect(adminListResponse.status).toBe(200)
    const adminList = (await adminListResponse.json()) as AdminTournamentListDto
    expect(adminList.tournaments.find(({ id }) => id === created.id)).toMatchObject({
      id: created.id,
      name: 'X Edición',
      status: 'draft',
      isActive: false,
      teamCount: 0,
      groupCount: 1,
    })

    const adminDetailResponse = await adminRequest(`/api/admin/tournaments/${created.id}`)
    expect(adminDetailResponse.status).toBe(200)
    expect(await adminDetailResponse.json()).toMatchObject({ id: created.id })

    expect(testDatabase.db.select().from(tournamentSettings).all()).toEqual([])
  })

  it('accepts draft, in_progress and finished sources', async () => {
    for (const status of ['draft', 'in_progress', 'finished'] as const) {
      const source = seedTournament({ status })
      const response = await adminRequest(duplicatePath(source.id), {
        method: 'POST',
        body: JSON.stringify({ name: `Copia de ${status}` }),
      })

      expect(response.status, status).toBe(201)
      const created = (await response.json()) as TournamentBody
      expect(created.status, status).toBe('draft')
    }
  })

  it('leaves date and year null when the date is omitted', async () => {
    const source = seedTournament()

    const response = await adminRequest(duplicatePath(source.id), {
      method: 'POST',
      body: JSON.stringify({ name: 'Sin fecha' }),
    })

    expect(response.status).toBe(201)
    const created = (await response.json()) as TournamentBody
    expect(created.date).toBeNull()
    expect(created.year).toBeNull()
  })

  it('returns 404 not_found when the source tournament does not exist', async () => {
    const response = await adminRequest(duplicatePath(MISSING_ID), {
      method: 'POST',
      body: JSON.stringify({ name: 'Copia' }),
    })
    await expectApiError(response, 404, 'not_found')
    expect(countTournaments()).toBe(0)
  })

  it('checks the id before the body and the body before source existence', async () => {
    for (const invalidId of INVALID_IDS) {
      for (const body of ['{}', '{', '{"name":"Copia"}']) {
        const response = await adminRequest(duplicatePath(invalidId), {
          method: 'POST',
          body,
        })
        await expectApiError(response, 400, 'invalid_id')
      }
    }

    for (const body of ['{}', '{', '{"name":"Copia","status":"in_progress"}']) {
      const response = await adminRequest(duplicatePath(MISSING_ID), {
        method: 'POST',
        body,
      })
      expect(response.status).toBe(400)
      expect(response.headers.get('cache-control')).toBe('no-store')
      const parsed = (await response.json()) as { error: string }
      expect(parsed.error).toBe('invalid_request')
      expect(expectIssues(parsed)).not.toHaveLength(0)
    }

    const source = seedTournament()

    const invalidBodyResponse = await adminRequest(duplicatePath(source.id), {
      method: 'POST',
      body: JSON.stringify({ name: 'Copia', status: 'in_progress' }),
    })
    expect(invalidBodyResponse.status).toBe(400)
    expect(invalidBodyResponse.headers.get('cache-control')).toBe('no-store')
    const invalidBody = (await invalidBodyResponse.json()) as { error: string }
    expect(invalidBody.error).toBe('invalid_request')
    expect(
      expectIssues(invalidBody).some((issue) => issue.path === 'status'),
    ).toBe(true)
    expect(countTournaments()).toBe(1)

    const missingResponse = await adminRequest(duplicatePath(MISSING_ID), {
      method: 'POST',
      body: JSON.stringify({ name: 'Copia' }),
    })
    await expectApiError(missingResponse, 404, 'not_found')
  })

  it('rejects malformed JSON and invalid bodies with issues', async () => {
    const source = seedTournament()

    const malformedResponse = await adminRequest(duplicatePath(source.id), {
      method: 'POST',
      body: '{"name":"Copia",',
    })
    expect(malformedResponse.status).toBe(400)
    expect(malformedResponse.headers.get('cache-control')).toBe('no-store')
    const malformedBody = (await malformedResponse.json()) as { error: string }
    expect(malformedBody.error).toBe('invalid_request')
    expect(expectIssues(malformedBody)[0]?.path).toBe('')

    const absentResponse = await adminRequest(duplicatePath(source.id), {
      method: 'POST',
    })
    expect(absentResponse.status).toBe(400)
    expect(absentResponse.headers.get('cache-control')).toBe('no-store')
    const absentBody = (await absentResponse.json()) as { error: string }
    expect(absentBody.error).toBe('invalid_request')
    expect(expectIssues(absentBody)[0]?.path).toBe('')

    const invalidCases: Array<{
      body: Record<string, unknown>
      expectedPath: string
    }> = [
      { body: { name: '   ' }, expectedPath: 'name' },
      { body: { name: 'a'.repeat(101) }, expectedPath: 'name' },
      { body: {}, expectedPath: 'name' },
      { body: { name: 'Copia', date: '2026-02-30' }, expectedPath: 'date' },
      { body: { name: 'Copia', status: 'in_progress' }, expectedPath: 'status' },
      { body: { name: 'Copia', id: 1 }, expectedPath: 'id' },
      { body: { name: 'Copia', pointsWin: 3 }, expectedPath: 'pointsWin' },
      { body: { name: 'Copia', groups: [] }, expectedPath: 'groups' },
      { body: { name: 'Copia', teams: [] }, expectedPath: 'teams' },
    ]

    for (const testCase of invalidCases) {
      const response = await adminRequest(duplicatePath(source.id), {
        method: 'POST',
        body: JSON.stringify(testCase.body),
      })
      expect(response.status, testCase.expectedPath).toBe(400)
      expect(response.headers.get('cache-control')).toBe('no-store')
      const body = (await response.json()) as { error: string }
      expect(body.error, testCase.expectedPath).toBe('invalid_request')
      expect(
        expectIssues(body).some((issue) => issue.path === testCase.expectedPath),
        testCase.expectedPath,
      ).toBe(true)
    }

    expect(countTournaments()).toBe(1)
  })
})
