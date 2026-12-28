import { createServer, type Server } from 'node:http'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp, createRouter, toNodeListener } from 'h3'
import loginHandler from '../server/api/admin/login.post'
import adminGetDisplayHandler from '../server/api/admin/tournaments/[id]/display.get'
import adminPutDisplayHandler from '../server/api/admin/tournaments/[id]/display.put'
import adminGetTournamentHandler from '../server/api/admin/tournaments/[id].get'
import adminListTournamentsHandler from '../server/api/admin/tournaments/index.get'
import publicGetTournamentHandler from '../server/api/tournaments/[id].get'
import publicLiveHandler from '../server/api/tournaments/[id]/live.get'
import publicListTournamentsHandler from '../server/api/tournaments/index.get'
import {
  tournaments,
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
const OLD_UPDATED_AT = '2026-01-01T00:00:00.000Z'

const DEFAULT_DISPLAY = {
  mode: 'full',
  panel: 'standings',
  showNextMatchPopup: false,
}

const UPDATED_DISPLAY = {
  mode: 'split',
  panel: 'upcoming',
  showNextMatchPopup: true,
}

const CHAMPION_DISPLAY = {
  mode: 'champion',
  panel: 'standings',
  showNextMatchPopup: false,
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

interface DisplayStateBody {
  mode: string
  panel: string
  showNextMatchPopup: boolean
}

interface DisplayBody {
  display: DisplayStateBody
  revision: number
}

interface LiveStateBody {
  revision: number
  liveMatch: unknown
  upcomingMatches: unknown[]
  display: DisplayStateBody
}

interface ApiErrorBody {
  error: string
  issues?: Array<{ path: string; code: string; message: string }>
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
  return JSON.stringify(requireTournamentRow(tournamentId))
}

function displayPath(tournamentId: number | string): string {
  return `/api/admin/tournaments/${tournamentId}/display`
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

function putDisplay(
  tournamentId: number | string,
  display: unknown,
): Promise<Response> {
  return adminRequest(displayPath(tournamentId), {
    method: 'PUT',
    body: JSON.stringify(display),
  })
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
  router.get('/api/admin/tournaments/:id/display', adminGetDisplayHandler)
  router.put('/api/admin/tournaments/:id/display', adminPutDisplayHandler)
  router.get('/api/admin/tournaments/:id', adminGetTournamentHandler)
  router.get('/api/admin/tournaments', adminListTournamentsHandler)
  router.get('/api/tournaments/:id/live', publicLiveHandler)
  router.get('/api/tournaments/:id', publicGetTournamentHandler)
  router.get('/api/tournaments', publicListTournamentsHandler)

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

describe('display admin guard', () => {
  it('requires a session and rejects a foreign origin without writing', async () => {
    const tournamentId = insertTournament({ revision: 2 })
    const before = databaseSnapshot(tournamentId)

    await expectApiError(
      await request(displayPath(tournamentId)),
      401,
      'unauthorized',
    )
    for (const display of [UPDATED_DISPLAY, CHAMPION_DISPLAY]) {
      await expectApiError(
        await request(displayPath(tournamentId), {
          method: 'PUT',
          body: JSON.stringify(display),
        }),
        401,
        'unauthorized',
      )
      await expectApiError(
        await adminRequest(displayPath(tournamentId), {
          method: 'PUT',
          body: JSON.stringify(display),
          origin: FOREIGN_ORIGIN,
        }),
        403,
        'forbidden_origin',
      )
    }

    expect(databaseSnapshot(tournamentId)).toBe(before)

    const response = await adminRequest(displayPath(tournamentId))
    expect(response.status).toBe(200)
    expectNoStore(response)
  })
})

describe('GET admin display', () => {
  it('returns the default display for a draft tournament', async () => {
    const tournamentId = insertTournament({ status: 'draft', revision: 3 })
    const response = await adminRequest(displayPath(tournamentId))

    expect(response.status).toBe(200)
    expectNoStore(response)

    const body = (await response.json()) as DisplayBody

    expect(Object.keys(body).sort()).toEqual(['display', 'revision'])
    expect(body).toEqual({ display: DEFAULT_DISPLAY, revision: 3 })
    expect(Object.keys(body.display).sort()).toEqual([
      'mode',
      'panel',
      'showNextMatchPopup',
    ])
  })

  it('rejects invalid ids and returns not_found for a missing tournament', async () => {
    for (const invalidId of INVALID_IDS) {
      await expectInvalidId(
        await adminRequest(displayPath(invalidId)),
      )
    }

    await expectApiError(
      await adminRequest(displayPath(MISSING_ID)),
      404,
      'not_found',
    )
  })
})

describe('PUT admin display', () => {
  it('replaces the full state and bumps the revision once', async () => {
    const tournamentId = insertTournament({ revision: 0, updatedAt: OLD_UPDATED_AT })
    const response = await putDisplay(tournamentId, UPDATED_DISPLAY)

    expect(response.status).toBe(200)
    expectNoStore(response)
    expect(await response.json()).toEqual({
      display: UPDATED_DISPLAY,
      revision: 1,
    })

    const getResponse = await adminRequest(displayPath(tournamentId))
    expect(getResponse.status).toBe(200)
    expectNoStore(getResponse)
    expect(await getResponse.json()).toEqual({
      display: UPDATED_DISPLAY,
      revision: 1,
    })

    const row = requireTournamentRow(tournamentId)

    expect(row.tvDisplayState).toBe(JSON.stringify(UPDATED_DISPLAY))
    expect(row.revision).toBe(1)
    expect(row.updatedAt).not.toBe(OLD_UPDATED_AT)
  })

  it('accepts and returns a champion display', async () => {
    const tournamentId = insertTournament({ revision: 0, updatedAt: OLD_UPDATED_AT })
    const response = await putDisplay(tournamentId, CHAMPION_DISPLAY)

    expect(response.status).toBe(200)
    expectNoStore(response)
    expect(await response.json()).toEqual({
      display: CHAMPION_DISPLAY,
      revision: 1,
    })

    const row = requireTournamentRow(tournamentId)

    expect(row.tvDisplayState).toBe(JSON.stringify(CHAMPION_DISPLAY))
    expect(row.revision).toBe(1)
  })

  it('keeps the revision and updatedAt when the state is identical', async () => {
    const tournamentId = insertTournament({
      revision: 6,
      updatedAt: OLD_UPDATED_AT,
      tvDisplayState: JSON.stringify(UPDATED_DISPLAY),
    })
    const before = databaseSnapshot(tournamentId)

    const response = await putDisplay(tournamentId, UPDATED_DISPLAY)

    expect(response.status).toBe(200)
    expectNoStore(response)
    expect(await response.json()).toEqual({
      display: UPDATED_DISPLAY,
      revision: 6,
    })
    expect(databaseSnapshot(tournamentId)).toBe(before)
    expect(requireTournamentRow(tournamentId).updatedAt).toBe(OLD_UPDATED_AT)
  })

  it('rejects invalid bodies with exact issue paths and writes nothing', async () => {
    const tournamentId = insertTournament({ revision: 2 })
    const before = databaseSnapshot(tournamentId)
    const invalidBodies: Array<{ body: unknown; paths: string[] }> = [
      {
        body: {},
        paths: ['mode', 'panel', 'showNextMatchPopup'],
      },
      {
        body: { mode: 'wide', panel: 'standings', showNextMatchPopup: false },
        paths: ['mode'],
      },
      {
        body: { mode: 'full', panel: 'none', showNextMatchPopup: false },
        paths: ['panel'],
      },
      {
        body: { mode: 'full', panel: 'standings', showNextMatchPopup: 'true' },
        paths: ['showNextMatchPopup'],
      },
      {
        body: { mode: 'full', panel: 'standings' },
        paths: ['showNextMatchPopup'],
      },
      {
        body: { mode: 'champion', showNextMatchPopup: false },
        paths: ['panel'],
      },
      {
        body: { mode: 'champion', panel: 'standings' },
        paths: ['showNextMatchPopup'],
      },
      {
        body: {
          mode: 'podium',
          panel: 'standings',
          showNextMatchPopup: false,
        },
        paths: ['mode'],
      },
      {
        body: {
          mode: 'full',
          panel: 'standings',
          showNextMatchPopup: false,
          extra: true,
        },
        paths: ['extra'],
      },
    ]

    for (const testCase of invalidBodies) {
      const response = await putDisplay(tournamentId, testCase.body)

      expect(response.status).toBe(400)
      expectNoStore(response)
      expectIssuePaths((await response.json()) as ApiErrorBody, testCase.paths)
    }

    const malformed = await adminRequest(displayPath(tournamentId), {
      method: 'PUT',
      body: '{"mode":',
    })

    expect(malformed.status).toBe(400)
    expectNoStore(malformed)
    const malformedBody = (await malformed.json()) as ApiErrorBody
    expect(malformedBody.error).toBe('invalid_request')
    expect(malformedBody.issues?.[0]?.code).toBe('invalid_json')

    expect(databaseSnapshot(tournamentId)).toBe(before)
  })

  it('checks the id before the body and the body before existence', async () => {
    const tournamentId = insertTournament({ revision: 2 })
    const before = databaseSnapshot(tournamentId)

    for (const invalidId of INVALID_IDS) {
      await expectInvalidId(
        await adminRequest(displayPath(invalidId), {
          method: 'PUT',
          body: '{}',
        }),
      )
    }

    const invalidBody = await adminRequest(displayPath(MISSING_ID), {
      method: 'PUT',
      body: '{}',
    })

    expect(invalidBody.status).toBe(400)
    expectNoStore(invalidBody)
    expectIssuePaths((await invalidBody.json()) as ApiErrorBody, [
      'mode',
      'panel',
      'showNextMatchPopup',
    ])

    const missing = await putDisplay(MISSING_ID, UPDATED_DISPLAY)
    await expectApiError(missing, 404, 'not_found')

    expect(databaseSnapshot(tournamentId)).toBe(before)
  })
})

describe('public live display', () => {
  it('includes the default display with exactly the public keys and no private data', async () => {
    const tournamentId = insertTournament({
      status: 'in_progress',
      revision: 5,
    })
    const response = await request(`/api/tournaments/${tournamentId}/live`)

    expect(response.status).toBe(200)
    expectNoStore(response)

    const text = await response.text()

    for (const privateValue of [
      'tvDisplayState',
      'tv_display_state',
      'tiebreakers',
      'notes',
      'createdAt',
      'updatedAt',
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
    expect(Object.keys(body.display).sort()).toEqual([
      'mode',
      'panel',
      'showNextMatchPopup',
    ])
    expect(body).toEqual({
      display: DEFAULT_DISPLAY,
      revision: 5,
      liveMatch: null,
      upcomingMatches: [],
    })
  })

  it('reflects a display change and matches the PUT revision while polling', async () => {
    const tournamentId = insertTournament({
      status: 'in_progress',
      revision: 5,
    })

    const putResponse = await putDisplay(tournamentId, UPDATED_DISPLAY)
    expect(putResponse.status).toBe(200)
    const putBody = (await putResponse.json()) as DisplayBody
    expect(putBody).toEqual({ display: UPDATED_DISPLAY, revision: 6 })

    const fullResponse = await request(
      `/api/tournaments/${tournamentId}/live`,
    )
    expect(fullResponse.status).toBe(200)
    expectNoStore(fullResponse)
    const fullBody = (await fullResponse.json()) as LiveStateBody
    expect(fullBody.revision).toBe(putBody.revision)
    expect(fullBody.display).toEqual(UPDATED_DISPLAY)

    const staleResponse = await request(
      `/api/tournaments/${tournamentId}/live?since=5`,
    )
    expect(staleResponse.status).toBe(200)
    expectNoStore(staleResponse)
    const staleBody = (await staleResponse.json()) as LiveStateBody
    expect(staleBody.revision).toBe(6)
    expect(staleBody.display).toEqual(UPDATED_DISPLAY)
    expect(staleBody.liveMatch).toBeNull()
    expect(staleBody.upcomingMatches).toEqual([])

    const currentResponse = await request(
      `/api/tournaments/${tournamentId}/live?since=6`,
    )
    expect(currentResponse.status).toBe(200)
    expectNoStore(currentResponse)
    expect(await currentResponse.json()).toEqual({ changed: false })
  })

  it('exposes a champion display through the public live endpoint', async () => {
    const tournamentId = insertTournament({
      status: 'in_progress',
      revision: 4,
    })

    const putResponse = await putDisplay(tournamentId, CHAMPION_DISPLAY)
    expect(putResponse.status).toBe(200)

    const response = await request(`/api/tournaments/${tournamentId}/live`)
    expect(response.status).toBe(200)
    expectNoStore(response)

    const body = (await response.json()) as LiveStateBody

    expect(body.display).toEqual(CHAMPION_DISPLAY)
    expect(body.display.mode).toBe('champion')
    expect(body.revision).toBe(5)
  })

  it('hides draft tournaments with the same 404 as a missing tournament', async () => {
    const draftId = insertTournament({
      status: 'draft',
      revision: 2,
    })
    const draftResponse = await request(`/api/tournaments/${draftId}/live`)
    const missingResponse = await request(
      `/api/tournaments/${MISSING_ID}/live`,
    )

    expect(draftResponse.status).toBe(404)
    expect(missingResponse.status).toBe(404)
    expectNoStore(draftResponse)
    expectNoStore(missingResponse)

    const draftText = await draftResponse.text()
    const missingText = await missingResponse.text()

    expect(draftText).toBe(missingText)
    expect(JSON.parse(draftText)).toEqual({ error: 'not_found' })
  })
})

describe('tournament DTO tv display privacy', () => {
  it('does not expose tvDisplayState in admin or public tournament endpoints', async () => {
    const tournamentId = insertTournament({
      status: 'in_progress',
      revision: 1,
    })

    const putResponse = await putDisplay(tournamentId, UPDATED_DISPLAY)
    expect(putResponse.status).toBe(200)

    const endpoints = [
      `/api/admin/tournaments/${tournamentId}`,
      '/api/admin/tournaments',
      `/api/tournaments/${tournamentId}`,
      '/api/tournaments',
    ]

    for (const path of endpoints) {
      const useAdmin = path.startsWith('/api/admin/')
      const response = useAdmin
        ? await adminRequest(path)
        : await request(path, { origin: null })

      expect(response.status).toBe(200)
      const text = await response.text()

      expect(text).not.toContain('tvDisplayState')
      expect(text).not.toContain('tv_display_state')
      expect(text).not.toContain('showNextMatchPopup')
    }

    const adminResponse = await adminRequest(
      `/api/admin/tournaments/${tournamentId}`,
    )
    const adminTournament = (await adminResponse.json()) as Record<
      string,
      unknown
    >
    expect(adminTournament).not.toHaveProperty('tvDisplayState')

    const publicResponse = await request(
      `/api/tournaments/${tournamentId}`,
      { origin: null },
    )
    const publicTournament = (await publicResponse.json()) as Record<
      string,
      unknown
    >
    expect(publicTournament).not.toHaveProperty('tvDisplayState')
  })
})
