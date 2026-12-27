import { createServer, type Server } from 'node:http'
import { eq, inArray } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp, createRouter, toNodeListener } from 'h3'
import loginHandler from '../server/api/admin/login.post'
import adminSetActiveTournamentHandler from '../server/api/admin/tournaments/active.put'
import adminDeleteTournamentHandler from '../server/api/admin/tournaments/[id].delete'
import adminGetTournamentHandler from '../server/api/admin/tournaments/[id].get'
import adminPatchTournamentHandler from '../server/api/admin/tournaments/[id].patch'
import adminListTournamentsHandler from '../server/api/admin/tournaments/index.get'
import adminCreateTournamentHandler from '../server/api/admin/tournaments/index.post'
import publicGetTournamentHandler from '../server/api/tournaments/[id].get'
import publicListGroupsHandler from '../server/api/tournaments/[id]/groups/index.get'
import publicLiveHandler from '../server/api/tournaments/[id]/live.get'
import publicListMatchesHandler from '../server/api/tournaments/[id]/matches/index.get'
import publicStandingsHandler from '../server/api/tournaments/[id]/standings.get'
import publicGetTeamHandler from '../server/api/tournaments/[id]/teams/[teamId].get'
import publicListTeamsHandler from '../server/api/tournaments/[id]/teams/index.get'
import publicListTournamentsHandler from '../server/api/tournaments/index.get'
import { groups, matches, teams, tournaments, tournamentSettings } from '../server/database/schema'
import { createTournament, type AdminTournamentListDto } from '../server/services/tournaments'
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
const OLD_TIMESTAMP = '2000-01-01T00:00:00.000Z'
const MISSING_ID = 9999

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

interface TournamentBody {
  id: number
  name: string
  status: string
  notes: string | null
  tiebreakers: string[]
  qualifiersPerGroup: number
  thirdPlaceMatch: boolean
  knockoutStart: string
  revision: number
  createdAt: string
  updatedAt: string
}

interface TournamentListBody {
  current: number | null
  tournaments: TournamentBody[]
}

interface Issue {
  path: string
  code: string
  message: string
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

async function request(path: string, options: RequestOptions = {}): Promise<Response> {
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

function activateTournament(tournamentId: number | null): Promise<Response> {
  return adminRequest('/api/admin/tournaments/active', {
    method: 'PUT',
    body: JSON.stringify({ tournamentId }),
  })
}

async function expectTournamentSelection(defaultTournamentId: number | null, publicCurrentId: number | null) {
  const [admin, publicList] = await Promise.all([
    adminRequest('/api/admin/tournaments'),
    request('/api/tournaments', { origin: null }),
  ])
  expect(admin.status).toBe(200)
  expect(publicList.status).toBe(200)
  expect(await admin.json()).toMatchObject({ defaultTournamentId, publicCurrentId })
  expect(await publicList.json()).toMatchObject({ current: publicCurrentId })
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

function seedTournamentWithKnockout(overrides: Record<string, unknown> = {}) {
  const tournament = seedTournament(overrides)

  testDatabase.db
    .insert(matches)
    .values({
      tournamentId: tournament.id,
      stage: 'semifinal',
      matchOrder: 1,
    })
    .run()

  return tournament
}

function readTournamentRow(id: number) {
  return testDatabase.db
    .select()
    .from(tournaments)
    .where(eq(tournaments.id, id))
    .get()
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
  router.get('/api/tournaments/:id/groups', publicListGroupsHandler)
  router.get('/api/tournaments/:id/live', publicLiveHandler)
  router.get('/api/tournaments/:id/matches', publicListMatchesHandler)
  router.get('/api/tournaments/:id/standings', publicStandingsHandler)
  router.get('/api/tournaments/:id/teams', publicListTeamsHandler)
  router.get('/api/tournaments/:id/teams/:teamId', publicGetTeamHandler)
  router.get('/api/admin/tournaments', adminListTournamentsHandler)
  router.post('/api/admin/tournaments', adminCreateTournamentHandler)
  router.put('/api/admin/tournaments/active', adminSetActiveTournamentHandler)
  router.get('/api/admin/tournaments/:id', adminGetTournamentHandler)
  router.patch('/api/admin/tournaments/:id', adminPatchTournamentHandler)
  router.delete('/api/admin/tournaments/:id', adminDeleteTournamentHandler)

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

describe('admin tournament guard', () => {
  it('protects the five admin routes and serves them with a valid session', async () => {
    const createResponse = await adminRequest('/api/admin/tournaments', {
      method: 'POST',
      body: JSON.stringify({ name: 'Torneo protegido' }),
    })
    expect(createResponse.status).toBe(201)
    const created = (await createResponse.json()) as TournamentBody

    const unauthorizedRequests: Array<{
      method: string
      path: string
      body?: string
    }> = [
      { method: 'GET', path: '/api/admin/tournaments' },
      {
        method: 'POST',
        path: '/api/admin/tournaments',
        body: JSON.stringify({ name: 'Sin cookie' }),
      },
      { method: 'GET', path: `/api/admin/tournaments/${created.id}` },
      {
        method: 'PATCH',
        path: `/api/admin/tournaments/${created.id}`,
        body: JSON.stringify({ name: 'Sin cookie' }),
      },
      {
        method: 'DELETE',
        path: `/api/admin/tournaments/${created.id}`,
        body: JSON.stringify({ confirmName: 'Torneo protegido' }),
      },
    ]

    for (const unauthorizedRequest of unauthorizedRequests) {
      const response = await request(unauthorizedRequest.path, {
        method: unauthorizedRequest.method,
        body: unauthorizedRequest.body,
      })

      expect(response.status).toBe(401)
      expect(await response.json()).toEqual({ error: 'unauthorized' })
      expect(response.headers.get('cache-control')).toBe('no-store')
    }

    const listResponse = await adminRequest('/api/admin/tournaments')
    expect(listResponse.status).toBe(200)
    const list = (await listResponse.json()) as AdminTournamentListDto
    expect(list.tournaments.some((tournament) => tournament.id === created.id)).toBe(true)

    const getResponse = await adminRequest(`/api/admin/tournaments/${created.id}`)
    expect(getResponse.status).toBe(200)
    expect(((await getResponse.json()) as TournamentBody).name).toBe('Torneo protegido')

    const patchResponse = await adminRequest(`/api/admin/tournaments/${created.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ name: 'Torneo editado' }),
    })
    expect(patchResponse.status).toBe(200)
    expect(((await patchResponse.json()) as TournamentBody).name).toBe('Torneo editado')

    const createAnotherResponse = await adminRequest('/api/admin/tournaments', {
      method: 'POST',
      body: JSON.stringify({ name: 'Otro torneo' }),
    })
    expect(createAnotherResponse.status).toBe(201)

    const deleteResponse = await adminRequest(`/api/admin/tournaments/${created.id}`, {
      method: 'DELETE',
      body: JSON.stringify({ confirmName: 'Torneo editado' }),
    })
    expect(deleteResponse.status).toBe(200)
    expect(await deleteResponse.json()).toEqual({ ok: true })
  })
})

describe('active tournament API', () => {
  it('uses the existing guard, with no-store and origin checked before the session', async () => {
    const body = JSON.stringify({ tournamentId: null })
    for (const origin of [null, 'https://other.example']) {
      const response = await adminRequest('/api/admin/tournaments/active', { method: 'PUT', body, origin })
      expect(response.status).toBe(403)
      expect(response.headers.get('cache-control')).toBe('no-store')
      expect(await response.json()).toEqual({ error: 'forbidden_origin' })
    }

    const response = await request('/api/admin/tournaments/active', { method: 'PUT', body })
    expect(response.status).toBe(401)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toEqual({ error: 'unauthorized' })
  })

  it.each([
    undefined, '{', '{}', 'null', '[]', '{"tournamentId":"1"}', '{"tournamentId":0}',
    '{"tournamentId":-1}', '{"tournamentId":1.5}', '{"tournamentId":9007199254740992}',
    '{"tournamentId":null,"isActive":true}',
  ])('rejects invalid activation body %s without creating a setting', async (body) => {
    const response = await adminRequest('/api/admin/tournaments/active', { method: 'PUT', body })
    expect(response.status).toBe(400)
    expect(response.headers.get('cache-control')).toBe('no-store')
    const result: unknown = await response.json()
    expect(result).toMatchObject({ error: 'invalid_request' })
    expect(expectIssues(result)).not.toHaveLength(0)
    expect(testDatabase.db.select().from(tournamentSettings).all()).toEqual([])
  })

  it('prefers an explicitly marked published edition and preserves it when a new one is created', async () => {
    const finished = seedTournament({ status: 'finished' })
    const running = seedTournament({ status: 'in_progress' })
    const result = await activateTournament(finished.id)

    expect(result.status).toBe(200)
    expect(result.headers.get('cache-control')).toBe('no-store')
    expect(await result.json()).toEqual({ activeTournamentId: finished.id })
    await expectTournamentSelection(finished.id, finished.id)

    const created = await adminRequest('/api/admin/tournaments', {
      method: 'POST',
      body: JSON.stringify({ name: 'Otro borrador' }),
    })
    expect(created.status).toBe(201)
    await expectTournamentSelection(finished.id, finished.id)

    expect((await activateTournament(running.id)).status).toBe(200)
    await expectTournamentSelection(running.id, running.id)
  })

  it('keeps a selected draft private across all public routes, then uses it once published', async () => {
    const draft = seedTournament({ status: 'draft', notes: 'Notas de prueba' })
    const finished = seedTournament({ status: 'finished', date: '2027-01-01' })
    const running = seedTournament({ status: 'in_progress', date: '2026-01-01' })
    const { id: teamId } = testDatabase.db.insert(teams)
      .values({ tournamentId: draft.id, name: 'Equipo ficticio' }).returning({ id: teams.id }).get()
    expect((await activateTournament(draft.id)).status).toBe(200)
    await expectTournamentSelection(draft.id, running.id)

    const listResponse = await request('/api/tournaments', { origin: null })
    const list = (await listResponse.json()) as TournamentListBody
    expect(Object.keys(list).sort()).toEqual(['current', 'tournaments'])
    expect(list.tournaments.map(({ id }) => id)).toEqual([finished.id, running.id])
    for (const tournament of list.tournaments) {
      for (const field of ['notes', 'isActive', 'teamCount', 'groupCount']) {
        expect(tournament).not.toHaveProperty(field)
      }
    }

    for (const suffix of ['', '/groups', '/live?since=0', '/matches', '/standings', '/teams', `/teams/${teamId}`]) {
      const response = await request(`/api/tournaments/${draft.id}${suffix}`, { origin: null })
      expect(response.status, suffix).toBe(404)
      expect(response.headers.get('cache-control'), suffix).toBe('no-store')
      expect(await response.json(), suffix).toEqual({ error: 'not_found' })
    }

    testDatabase.db.delete(tournaments).where(eq(tournaments.id, running.id)).run()
    await expectTournamentSelection(draft.id, finished.id)
    testDatabase.db.delete(tournaments).where(eq(tournaments.id, finished.id)).run()
    await expectTournamentSelection(draft.id, null)

    const published = await adminRequest(`/api/admin/tournaments/${draft.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'in_progress' }),
    })
    expect(published.status).toBe(200)
    await expectTournamentSelection(draft.id, draft.id)
  })

  it('uses creation time and then id in automatic mode without changing list order', async () => {
    await expectTournamentSelection(null, null)
    const running = seedTournament({ status: 'in_progress', date: '2026-05-01' })
    const firstFinished = seedTournament({ status: 'finished', date: '2026-04-01' })
    const lastFinished = seedTournament({ status: 'finished', date: null })
    const draft = seedTournament({ status: 'draft', date: '2026-03-01' })
    testDatabase.db.update(tournaments).set({ createdAt: OLD_TIMESTAMP }).run()
    testDatabase.db.update(tournaments).set({ createdAt: '2026-06-01T10:00:00.000Z' })
      .where(inArray(tournaments.id, [firstFinished.id, lastFinished.id])).run()

    await expectTournamentSelection(lastFinished.id, lastFinished.id)
    const adminResponse = await adminRequest('/api/admin/tournaments')
    const admin = (await adminResponse.json()) as AdminTournamentListDto
    expect(admin.tournaments.map(({ id }) => id)).toEqual([running.id, firstFinished.id, draft.id, lastFinished.id])
    expect(admin.tournaments.some(({ isActive }) => isActive)).toBe(false)

    testDatabase.db.update(tournaments).set({ createdAt: '2026-06-02T10:00:00.000Z' })
      .where(eq(tournaments.id, draft.id)).run()
    await expectTournamentSelection(draft.id, running.id)
  })

  it('counts groups and teams per edition, including empty groups and unassigned teams', async () => {
    const empty = seedTournament({ date: '2026-02-01' })
    const populated = seedTournament({ date: '2026-01-01' })
    const db = testDatabase.db
    const { id: groupId } = db.insert(groups)
      .values({ tournamentId: populated.id, name: 'Grupo A', sortOrder: 1 })
      .returning({ id: groups.id }).get()
    db.insert(groups).values({ tournamentId: populated.id, name: 'Grupo B', sortOrder: 2 }).run()
    db.insert(teams).values([
      { tournamentId: populated.id, name: 'Equipo A', groupId },
      { tournamentId: populated.id, name: 'Equipo B' },
      { tournamentId: populated.id, name: 'Equipo C' },
    ]).run()
    expect((await activateTournament(populated.id)).status).toBe(200)

    const response = await adminRequest('/api/admin/tournaments')
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toMatchObject({
      defaultTournamentId: populated.id,
      publicCurrentId: null,
      tournaments: [
        { id: empty.id, isActive: false, groupCount: 0, teamCount: 0 },
        { id: populated.id, isActive: true, groupCount: 2, teamCount: 3 },
      ],
    })
    const detail = await adminRequest(`/api/admin/tournaments/${populated.id}`)
    const detailBody: unknown = await detail.json()
    for (const field of ['isActive', 'teamCount', 'groupCount']) {
      expect(detailBody).not.toHaveProperty(field)
    }
  })

  it('is idempotent, resets to automatic on null, and leaves tournament revisions unchanged', async () => {
    const marked = seedTournament({ status: 'in_progress' })
    const latest = seedTournament({ status: 'finished' })
    const db = testDatabase.db
    db.update(tournaments).set({ revision: 12, updatedAt: OLD_TIMESTAMP }).run()
    const before = db.select().from(tournaments).all()
    const changes = db.$client.prepare('SELECT total_changes()').pluck()

    const initialChanges = changes.get()
    expect((await activateTournament(null)).status).toBe(200)
    expect(changes.get()).toBe(initialChanges)
    expect((await activateTournament(marked.id)).status).toBe(200)
    const afterActivation = changes.get()
    expect((await activateTournament(marked.id)).status).toBe(200)
    expect(changes.get()).toBe(afterActivation)

    const missing = await activateTournament(MISSING_ID)
    expect(missing.status).toBe(404)
    expect(await missing.json()).toEqual({ error: 'not_found' })
    expect(changes.get()).toBe(afterActivation)
    await expectTournamentSelection(marked.id, marked.id)

    const reset = await activateTournament(null)
    expect(reset.status).toBe(200)
    expect(await reset.json()).toEqual({ activeTournamentId: null })
    await expectTournamentSelection(latest.id, latest.id)
    expect(db.select().from(tournaments).all()).toEqual(before)
    const afterReset = changes.get()
    expect((await activateTournament(null)).status).toBe(200)
    expect(changes.get()).toBe(afterReset)
  })

  it('clears the stored pointer when deleting the active tournament', async () => {
    const marked = seedTournament({ status: 'in_progress' })
    const latest = seedTournament({ status: 'finished' })
    expect((await activateTournament(marked.id)).status).toBe(200)

    const deletion = await adminRequest(`/api/admin/tournaments/${marked.id}`, {
      method: 'DELETE', body: JSON.stringify({ confirmName: marked.name }),
    })
    expect(deletion.status).toBe(200)
    expect(testDatabase.db.select().from(tournamentSettings).all()).toEqual([
      { id: 1, activeTournamentId: null },
    ])
    await expectTournamentSelection(latest.id, latest.id)
  })

  it('uses the published fallback for an active draft and switches both defaults when it is deleted', async () => {
    const running = seedTournament({ status: 'in_progress', date: '2026-02-01' })
    const latestPublished = seedTournament({ status: 'finished', date: '2025-01-01' })
    const draft = seedTournament({ status: 'draft' })
    expect((await activateTournament(draft.id)).status).toBe(200)
    await expectTournamentSelection(draft.id, running.id)

    const deletion = await adminRequest(`/api/admin/tournaments/${draft.id}`, {
      method: 'DELETE', body: JSON.stringify({ confirmName: draft.name }),
    })
    expect(deletion.status).toBe(200)
    await expectTournamentSelection(latestPublished.id, latestPublished.id)
  })

  it('serializes overlapping activations and never leaves a deleted target active', async () => {
    const first = seedTournament()
    const second = seedTournament({ status: 'finished' })
    const results = await Promise.all([activateTournament(first.id), activateTournament(second.id)])
    expect(results.map(({ status }) => status)).toEqual([200, 200])
    const activeRows = testDatabase.db.select().from(tournamentSettings).all()
    expect(activeRows).toHaveLength(1)
    expect([first.id, second.id]).toContain(activeRows[0]?.activeTournamentId)

    expect((await activateTournament(second.id)).status).toBe(200)
    const [activation, deletion] = await Promise.all([
      activateTournament(first.id),
      adminRequest(`/api/admin/tournaments/${first.id}`, {
        method: 'DELETE', body: JSON.stringify({ confirmName: first.name }),
      }),
    ])
    expect(deletion.status).toBe(200)
    const stored = testDatabase.db.select().from(tournamentSettings).get()?.activeTournamentId
    if (activation.status === 200) expect(stored).toBeNull()
    else {
      expect(activation.status).toBe(404)
      expect(stored).toBe(second.id)
    }
    await expectTournamentSelection(second.id, second.id)
  })
})

describe('public tournaments API', () => {
  it('uses the in-progress fallback when the last-created tournament is a draft', async () => {
    const inProgress = seedTournament({
      name: 'En curso',
      date: '2026-02-01',
      status: 'in_progress',
    })
    const finished = seedTournament({
      name: 'Terminado',
      date: '2026-03-01',
      status: 'finished',
    })
    const draft = seedTournament({
      name: 'Borrador',
      date: '2026-05-01',
      status: 'draft',
      notes: 'Notas privadas',
    })

    const response = await request('/api/tournaments', { origin: null })

    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')

    const body = (await response.json()) as TournamentListBody
    const ids = body.tournaments.map((tournament) => tournament.id)

    expect(body.current).toBe(inProgress.id)
    expect(ids).toContain(inProgress.id)
    expect(ids).toContain(finished.id)
    expect(ids).not.toContain(draft.id)

    for (const tournament of body.tournaments) {
      expect(tournament).not.toHaveProperty('notes')
    }
  })

  it('returns a null current when there are no visible tournaments', async () => {
    const emptyResponse = await request('/api/tournaments', { origin: null })
    expect(emptyResponse.status).toBe(200)
    expect(await emptyResponse.json()).toEqual({ current: null, tournaments: [] })

    seedTournament({ status: 'draft', date: '2026-05-01' })

    const draftsResponse = await request('/api/tournaments', { origin: null })
    expect(draftsResponse.status).toBe(200)
    expect(await draftsResponse.json()).toEqual({ current: null, tournaments: [] })
  })

  it('falls back to the most recent finished tournament when nothing is in progress', async () => {
    const oldFinished = seedTournament({
      name: 'Terminado antiguo',
      status: 'finished',
      date: '2025-01-01',
    })
    const newFinished = seedTournament({
      name: 'Terminado reciente',
      status: 'finished',
      date: '2026-03-01',
    })
    seedTournament({
      name: 'Borrador más reciente',
      status: 'draft',
      date: '2026-04-01',
    })

    const response = await request('/api/tournaments', { origin: null })
    expect(response.status).toBe(200)

    const body = (await response.json()) as TournamentListBody

    expect(body.current).toBe(newFinished.id)
    expect(body.tournaments.map((tournament) => tournament.id)).toEqual([
      newFinished.id,
      oldFinished.id,
    ])
  })

  it('hides draft details with the same 404 as a missing tournament', async () => {
    const draft = seedTournament({
      name: 'Borrador',
      status: 'draft',
      notes: 'Notas privadas',
    })

    const draftResponse = await request(`/api/tournaments/${draft.id}`, { origin: null })
    const missingResponse = await request(`/api/tournaments/${MISSING_ID}`, { origin: null })

    expect(draftResponse.status).toBe(404)
    expect(missingResponse.status).toBe(404)
    expect(await draftResponse.json()).toEqual({ error: 'not_found' })
    expect(await missingResponse.json()).toEqual({ error: 'not_found' })
    expect(draftResponse.headers.get('cache-control')).toBe('no-store')
    expect(missingResponse.headers.get('cache-control')).toBe('no-store')
  })

  it('serves public details without notes and admin details with notes', async () => {
    const tournament = seedTournament({
      name: 'Visible',
      status: 'in_progress',
      notes: 'Notas privadas',
    })

    const publicResponse = await request(`/api/tournaments/${tournament.id}`, {
      origin: null,
    })
    expect(publicResponse.status).toBe(200)
    expect(publicResponse.headers.get('cache-control')).toBe('no-store')

    const publicTournament = (await publicResponse.json()) as TournamentBody
    expect(publicTournament.name).toBe('Visible')
    expect(publicTournament).not.toHaveProperty('notes')

    const adminResponse = await adminRequest(`/api/admin/tournaments/${tournament.id}`)
    expect(adminResponse.status).toBe(200)

    const adminTournament = (await adminResponse.json()) as TournamentBody
    expect(adminTournament.name).toBe('Visible')
    expect(adminTournament.notes).toBe('Notas privadas')
  })
})

describe('admin tournaments CRUD flow', () => {
  it('creates, reads, updates, lists and deletes a tournament', async () => {
    const createResponse = await adminRequest('/api/admin/tournaments', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Torneo Flujo',
        notes: 'Notas del flujo',
        status: 'in_progress',
        date: '2026-12-18',
      }),
    })

    expect(createResponse.status).toBe(201)
    const created = (await createResponse.json()) as TournamentBody
    expect(created.id).toBeGreaterThan(0)
    expect(created.name).toBe('Torneo Flujo')
    expect(created.notes).toBe('Notas del flujo')
    expect(created.status).toBe('in_progress')

    const getResponse = await adminRequest(`/api/admin/tournaments/${created.id}`)
    expect(getResponse.status).toBe(200)
    expect(((await getResponse.json()) as TournamentBody).id).toBe(created.id)

    testDatabase.db
      .update(tournaments)
      .set({ updatedAt: OLD_TIMESTAMP })
      .where(eq(tournaments.id, created.id))
      .run()

    const patchResponse = await adminRequest(`/api/admin/tournaments/${created.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ name: 'Torneo Flujo editado' }),
    })

    expect(patchResponse.status).toBe(200)
    const updated = (await patchResponse.json()) as TournamentBody
    expect(updated.name).toBe('Torneo Flujo editado')
    expect(updated.notes).toBe('Notas del flujo')
    expect(updated.createdAt).toBe(created.createdAt)
    expect(updated.updatedAt).not.toBe(OLD_TIMESTAMP)
    expect(new Date(updated.updatedAt).getTime()).toBeGreaterThan(
      new Date(OLD_TIMESTAMP).getTime(),
    )

    const listResponse = await adminRequest('/api/admin/tournaments')
    expect(listResponse.status).toBe(200)
    const list = (await listResponse.json()) as AdminTournamentListDto
    expect(list.tournaments.map((tournament) => tournament.id)).toContain(created.id)

    const wrongNameResponse = await adminRequest(
      `/api/admin/tournaments/${created.id}`,
      {
        method: 'DELETE',
        body: JSON.stringify({ confirmName: 'Nombre incorrecto' }),
      },
    )
    expect(wrongNameResponse.status).toBe(409)
    expect(await wrongNameResponse.json()).toEqual({ error: 'name_mismatch' })

    const stillExistsResponse = await adminRequest(`/api/admin/tournaments/${created.id}`)
    expect(stillExistsResponse.status).toBe(200)

    const deleteResponse = await adminRequest(`/api/admin/tournaments/${created.id}`, {
      method: 'DELETE',
      body: JSON.stringify({ confirmName: '  Torneo Flujo editado  ' }),
    })
    expect(deleteResponse.status).toBe(200)
    expect(await deleteResponse.json()).toEqual({ ok: true })

    const afterDeleteResponse = await adminRequest(`/api/admin/tournaments/${created.id}`)
    expect(afterDeleteResponse.status).toBe(404)
    expect(await afterDeleteResponse.json()).toEqual({ error: 'not_found' })
  })

  it('returns the updated tournament with the new revision after a standings configuration change', async () => {
    const createResponse = await adminRequest('/api/admin/tournaments', {
      method: 'POST',
      body: JSON.stringify({ name: 'Torneo con revisión' }),
    })
    expect(createResponse.status).toBe(201)
    const created = (await createResponse.json()) as TournamentBody
    expect(created.revision).toBe(0)

    const pointsResponse = await adminRequest(
      `/api/admin/tournaments/${created.id}`,
      { method: 'PATCH', body: JSON.stringify({ pointsWin: 4 }) },
    )
    expect(pointsResponse.status).toBe(200)
    const pointsUpdated = (await pointsResponse.json()) as TournamentBody
    expect(pointsUpdated.revision).toBe(1)

    const tiebreakersResponse = await adminRequest(
      `/api/admin/tournaments/${created.id}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ tiebreakers: ['points', 'manual'] }),
      },
    )
    expect(tiebreakersResponse.status).toBe(200)
    const tiebreakersUpdated = (await tiebreakersResponse.json()) as TournamentBody
    expect(tiebreakersUpdated.revision).toBe(2)
    expect(tiebreakersUpdated.tiebreakers).toEqual(['points', 'manual'])

    const notesResponse = await adminRequest(
      `/api/admin/tournaments/${created.id}`,
      { method: 'PATCH', body: JSON.stringify({ notes: 'Notas nuevas' }) },
    )
    expect(notesResponse.status).toBe(200)
    const notesUpdated = (await notesResponse.json()) as TournamentBody
    expect(notesUpdated.revision).toBe(2)
    expect(notesUpdated.notes).toBe('Notas nuevas')
  })

  it('rejects an API patch whose manual tiebreaker is not last', async () => {
    const tournament = seedTournament()

    const response = await adminRequest(`/api/admin/tournaments/${tournament.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ tiebreakers: ['manual', 'points'] }),
    })

    expect(response.status).toBe(400)
    const body = (await response.json()) as { error: string }
    expect(body.error).toBe('invalid_request')
    expect(
      expectIssues(body).some((issue) => issue.path === 'tiebreakers'),
    ).toBe(true)
  })

  it('includes drafts and notes in the admin list', async () => {
    const draft = seedTournament({
      name: 'Borrador de administración',
      status: 'draft',
      notes: 'Notas de administración',
    })

    const response = await adminRequest('/api/admin/tournaments')
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')

    const body = (await response.json()) as AdminTournamentListDto
    const listedDraft = body.tournaments.find(
      (tournament) => tournament.id === draft.id,
    )

    expect(listedDraft).toBeDefined()
    expect(listedDraft?.notes).toBe('Notas de administración')
  })

  it('allows editing a finished tournament', async () => {
    const createResponse = await adminRequest('/api/admin/tournaments', {
      method: 'POST',
      body: JSON.stringify({ name: 'Torneo terminado', status: 'finished' }),
    })
    expect(createResponse.status).toBe(201)
    const created = (await createResponse.json()) as TournamentBody

    const patchResponse = await adminRequest(`/api/admin/tournaments/${created.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ name: 'Torneo terminado corregido' }),
    })

    expect(patchResponse.status).toBe(200)
    const updated = (await patchResponse.json()) as TournamentBody
    expect(updated.name).toBe('Torneo terminado corregido')
    expect(updated.status).toBe('finished')
  })

  it('closes and reopens an in-progress tournament with the existing patch and keeps it listed publicly', async () => {
    const running = seedTournament({
      name: 'Torneo por cerrar',
      status: 'in_progress',
      date: '2026-12-18',
    })

    const patchResponse = await adminRequest(`/api/admin/tournaments/${running.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'finished' }),
    })

    expect(patchResponse.status).toBe(200)
    expect(((await patchResponse.json()) as TournamentBody).status).toBe('finished')
    expect(readTournamentRow(running.id)?.status).toBe('finished')

    const publicResponse = await request('/api/tournaments', { origin: null })
    expect(publicResponse.status).toBe(200)
    const publicList = (await publicResponse.json()) as TournamentListBody
    expect(publicList.current).toBe(running.id)
    expect(
      publicList.tournaments.find((tournament) => tournament.id === running.id)?.status,
    ).toBe('finished')

    const reopenResponse = await adminRequest(`/api/admin/tournaments/${running.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'in_progress' }),
    })

    expect(reopenResponse.status).toBe(200)
    expect(((await reopenResponse.json()) as TournamentBody).status).toBe('in_progress')
    expect(readTournamentRow(running.id)?.status).toBe('in_progress')

    const afterReopenResponse = await request('/api/tournaments', { origin: null })
    expect(afterReopenResponse.status).toBe(200)
    const afterReopen = (await afterReopenResponse.json()) as TournamentListBody
    expect(afterReopen.current).toBe(running.id)
    expect(
      afterReopen.tournaments.find((tournament) => tournament.id === running.id)?.status,
    ).toBe('in_progress')
  })
})

describe('knockout configuration guard', () => {
  const knockoutChanges: ReadonlyArray<{
    label: string
    patch: Record<string, unknown>
    bumpsRevision: boolean
  }> = [
    {
      label: 'knockoutStart',
      patch: { knockoutStart: 'quarterfinal' },
      bumpsRevision: false,
    },
    {
      label: 'thirdPlaceMatch',
      patch: { thirdPlaceMatch: true },
      bumpsRevision: false,
    },
    {
      label: 'qualifiersPerGroup',
      patch: { qualifiersPerGroup: 2 },
      bumpsRevision: true,
    },
  ]

  for (const change of knockoutChanges) {
    it(`rejects changing ${change.label} while a bracket exists without writing anything`, async () => {
      const tournament = seedTournamentWithKnockout()
      testDatabase.db
        .update(tournaments)
        .set({ updatedAt: OLD_TIMESTAMP })
        .where(eq(tournaments.id, tournament.id))
        .run()
      const before = readTournamentRow(tournament.id)
      expect(before?.updatedAt).toBe(OLD_TIMESTAMP)

      const response = await adminRequest(`/api/admin/tournaments/${tournament.id}`, {
        method: 'PATCH',
        body: JSON.stringify(change.patch),
      })

      expect(response.status).toBe(409)
      expect(response.headers.get('cache-control')).toBe('no-store')
      expect(await response.json()).toEqual({ error: 'knockout_matches_exist' })
      expect(readTournamentRow(tournament.id)).toEqual(before)
      expect(readTournamentRow(tournament.id)?.revision).toBe(0)
    })
  }

  it('rejects a mixed patch with a knockout change and writes none of the other fields', async () => {
    const tournament = seedTournamentWithKnockout()
    const before = readTournamentRow(tournament.id)

    const response = await adminRequest(`/api/admin/tournaments/${tournament.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        name: 'Nombre nuevo',
        notes: 'Notas nuevas',
        knockoutStart: 'quarterfinal',
      }),
    })

    expect(response.status).toBe(409)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toEqual({ error: 'knockout_matches_exist' })
    expect(readTournamentRow(tournament.id)).toEqual(before)
  })

  it('allows sending the same knockout values while a bracket exists', async () => {
    const tournament = seedTournamentWithKnockout()
    testDatabase.db
      .update(tournaments)
      .set({ updatedAt: OLD_TIMESTAMP })
      .where(eq(tournaments.id, tournament.id))
      .run()

    const response = await adminRequest(`/api/admin/tournaments/${tournament.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        knockoutStart: 'semifinal',
        thirdPlaceMatch: false,
        qualifiersPerGroup: 1,
      }),
    })

    expect(response.status).toBe(200)
    const updated = (await response.json()) as TournamentBody
    expect(updated.knockoutStart).toBe('semifinal')
    expect(updated.thirdPlaceMatch).toBe(false)
    expect(updated.qualifiersPerGroup).toBe(1)
    expect(updated.revision).toBe(0)
    expect(updated.updatedAt).not.toBe(OLD_TIMESTAMP)
  })

  it('allows unrelated fields while a bracket exists', async () => {
    const tournament = seedTournamentWithKnockout()
    testDatabase.db
      .update(tournaments)
      .set({ updatedAt: OLD_TIMESTAMP })
      .where(eq(tournaments.id, tournament.id))
      .run()

    const response = await adminRequest(`/api/admin/tournaments/${tournament.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ name: 'Torneo renombrado' }),
    })

    expect(response.status).toBe(200)
    const updated = (await response.json()) as TournamentBody
    expect(updated.name).toBe('Torneo renombrado')
    expect(updated.revision).toBe(0)
    expect(updated.updatedAt).not.toBe(OLD_TIMESTAMP)
  })

  for (const change of knockoutChanges) {
    it(`allows changing ${change.label} when no bracket exists`, async () => {
      const tournament = seedTournament()

      const response = await adminRequest(`/api/admin/tournaments/${tournament.id}`, {
        method: 'PATCH',
        body: JSON.stringify(change.patch),
      })

      expect(response.status).toBe(200)
      const updated = (await response.json()) as TournamentBody
      expect(updated.revision).toBe(change.bumpsRevision ? 1 : 0)

      if (change.label === 'knockoutStart') {
        expect(updated.knockoutStart).toBe('quarterfinal')
      }

      if (change.label === 'thirdPlaceMatch') {
        expect(updated.thirdPlaceMatch).toBe(true)
      }

      if (change.label === 'qualifiersPerGroup') {
        expect(updated.qualifiersPerGroup).toBe(2)
      }
    })
  }

  it('allows the change after the bracket is deleted', async () => {
    const tournament = seedTournamentWithKnockout()

    testDatabase.db
      .delete(matches)
      .where(eq(matches.tournamentId, tournament.id))
      .run()

    const response = await adminRequest(`/api/admin/tournaments/${tournament.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ knockoutStart: 'quarterfinal' }),
    })

    expect(response.status).toBe(200)
    expect(((await response.json()) as TournamentBody).knockoutStart).toBe(
      'quarterfinal',
    )
  })

  it('checks the id, the body and the existence before the knockout guard', async () => {
    const tournament = seedTournamentWithKnockout()
    const before = readTournamentRow(tournament.id)

    const invalidIdResponse = await adminRequest(
      '/api/admin/tournaments/abc',
      {
        method: 'PATCH',
        body: JSON.stringify({ knockoutStart: 'quarterfinal' }),
      },
    )
    expect(invalidIdResponse.status).toBe(400)
    expect(await invalidIdResponse.json()).toEqual({ error: 'invalid_id' })

    const invalidBodyResponse = await adminRequest(
      `/api/admin/tournaments/${tournament.id}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ qualifiersPerGroup: 0 }),
      },
    )
    expect(invalidBodyResponse.status).toBe(400)
    const invalidBody = (await invalidBodyResponse.json()) as { error: string }
    expect(invalidBody.error).toBe('invalid_request')
    expect(
      expectIssues(invalidBody).some(
        (issue) => issue.path === 'qualifiersPerGroup',
      ),
    ).toBe(true)
    expect(readTournamentRow(tournament.id)).toEqual(before)

    const missingResponse = await adminRequest(
      `/api/admin/tournaments/${MISSING_ID}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ knockoutStart: 'quarterfinal' }),
      },
    )
    expect(missingResponse.status).toBe(404)
    expect(await missingResponse.json()).toEqual({ error: 'not_found' })

    const missingWithInvalidBodyResponse = await adminRequest(
      `/api/admin/tournaments/${MISSING_ID}`,
      { method: 'PATCH', body: JSON.stringify({}) },
    )
    expect(missingWithInvalidBodyResponse.status).toBe(400)
  })
})

describe('tournament validation', () => {
  const invalidCreateCases: Array<{
    label: string
    body: Record<string, unknown>
    expectedPath: string
  }> = [
    { label: 'an empty name', body: { name: '   ' }, expectedPath: 'name' },
    { label: 'an unknown id key', body: { name: 'Torneo', id: 1 }, expectedPath: 'id' },
    {
      label: 'an unknown revision key',
      body: { name: 'Torneo', revision: 1 },
      expectedPath: 'revision',
    },
    {
      label: 'an unknown createdAt key',
      body: { name: 'Torneo', createdAt: '2026-01-01T00:00:00.000Z' },
      expectedPath: 'createdAt',
    },
    {
      label: 'an unknown coverImagePath key',
      body: { name: 'Torneo', coverImagePath: 'covers/tournament.webp' },
      expectedPath: 'coverImagePath',
    },
    {
      label: 'an unknown tiebreaker criterion',
      body: { name: 'Torneo', tiebreakers: ['unknown'] },
      expectedPath: 'tiebreakers.0',
    },
    {
      label: 'tiebreakers without the manual criterion',
      body: { name: 'Torneo', tiebreakers: ['points'] },
      expectedPath: 'tiebreakers',
    },
    {
      label: 'the manual tiebreaker in a non-final position',
      body: { name: 'Torneo', tiebreakers: ['manual', 'points'] },
      expectedPath: 'tiebreakers',
    },
    {
      label: 'an out-of-range points value',
      body: { name: 'Torneo', pointsWin: 999 },
      expectedPath: 'pointsWin',
    },
  ]

  for (const testCase of invalidCreateCases) {
    it(`rejects ${testCase.label} with its field path`, async () => {
      const response = await adminRequest('/api/admin/tournaments', {
        method: 'POST',
        body: JSON.stringify(testCase.body),
      })

      expect(response.status).toBe(400)
      expect(response.headers.get('cache-control')).toBe('no-store')

      const body = (await response.json()) as { error: string }
      expect(body.error).toBe('invalid_request')
      const issues = expectIssues(body)
      expect(issues.some((issue) => issue.path === testCase.expectedPath)).toBe(true)
    })
  }

  it('truncates unknown key names in issue paths to 64 characters', async () => {
    const longKey = 'k'.repeat(500)
    const response = await adminRequest('/api/admin/tournaments', {
      method: 'POST',
      body: JSON.stringify({ name: 'Torneo', [longKey]: 'valor' }),
    })

    expect(response.status).toBe(400)
    const body = (await response.json()) as { error: string }
    expect(body.error).toBe('invalid_request')

    const issues = expectIssues(body)
    expect(issues).toHaveLength(1)
    expect(issues[0]?.path).toBe(longKey.slice(0, 64))
    expect(issues[0]?.path.length).toBeLessThanOrEqual(64)
  })

  it('rejects an empty update with a root issue', async () => {
    const tournament = seedTournament()
    const response = await adminRequest(`/api/admin/tournaments/${tournament.id}`, {
      method: 'PATCH',
      body: JSON.stringify({}),
    })

    expect(response.status).toBe(400)
    const body = (await response.json()) as { error: string }
    expect(body.error).toBe('invalid_request')

    const issues = expectIssues(body)
    expect(issues.length).toBeGreaterThan(0)
    expect(issues[0]?.path).toBe('')
  })

  it('rejects invalid delete bodies with the confirmName path', async () => {
    const tournament = seedTournament({ name: 'No borrar' })

    const missingResponse = await adminRequest(
      `/api/admin/tournaments/${tournament.id}`,
      { method: 'DELETE', body: JSON.stringify({}) },
    )
    expect(missingResponse.status).toBe(400)
    const missingBody = (await missingResponse.json()) as { error: string }
    expect(missingBody.error).toBe('invalid_request')
    expect(expectIssues(missingBody)[0]?.path).toBe('confirmName')

    const wrongTypeResponse = await adminRequest(
      `/api/admin/tournaments/${tournament.id}`,
      { method: 'DELETE', body: JSON.stringify({ confirmName: 123 }) },
    )
    expect(wrongTypeResponse.status).toBe(400)
    const wrongTypeBody = (await wrongTypeResponse.json()) as { error: string }
    expect(wrongTypeBody.error).toBe('invalid_request')
    expect(expectIssues(wrongTypeBody)[0]?.path).toBe('confirmName')

    const stillExistsResponse = await adminRequest(`/api/admin/tournaments/${tournament.id}`)
    expect(stillExistsResponse.status).toBe(200)
  })

  it('rejects malformed and absent JSON bodies', async () => {
    const malformedResponse = await adminRequest('/api/admin/tournaments', {
      method: 'POST',
      body: '{"name":"secreto",',
    })
    expect(malformedResponse.status).toBe(400)
    const malformedBody = (await malformedResponse.json()) as { error: string }
    expect(malformedBody.error).toBe('invalid_request')
    expect(expectIssues(malformedBody)[0]?.path).toBe('')

    const absentResponse = await adminRequest('/api/admin/tournaments', {
      method: 'POST',
    })
    expect(absentResponse.status).toBe(400)
    const absentBody = (await absentResponse.json()) as { error: string }
    expect(absentBody.error).toBe('invalid_request')
    expect(expectIssues(absentBody)[0]?.path).toBe('')

    const tournament = seedTournament()

    const absentPatchResponse = await adminRequest(
      `/api/admin/tournaments/${tournament.id}`,
      { method: 'PATCH' },
    )
    expect(absentPatchResponse.status).toBe(400)

    const absentDeleteResponse = await adminRequest(
      `/api/admin/tournaments/${tournament.id}`,
      { method: 'DELETE' },
    )
    expect(absentDeleteResponse.status).toBe(400)
  })

  it('does not include submitted values in validation issues', async () => {
    const secretValue = 'valor-secreto-12345'

    const invalidUrlResponse = await adminRequest('/api/admin/tournaments', {
      method: 'POST',
      body: JSON.stringify({ name: 'Torneo', articleUrl: secretValue }),
    })
    expect(invalidUrlResponse.status).toBe(400)
    const invalidUrlText = await invalidUrlResponse.text()
    expect(invalidUrlText).not.toContain(secretValue)
    expect(
      expectIssues(JSON.parse(invalidUrlText)).some(
        (issue) => issue.path === 'articleUrl',
      ),
    ).toBe(true)

    const malformedResponse = await adminRequest('/api/admin/tournaments', {
      method: 'POST',
      body: `{"name":"${secretValue}",`,
    })
    expect(malformedResponse.status).toBe(400)
    const malformedText = await malformedResponse.text()
    expect(malformedText).not.toContain(secretValue)
    expect(expectIssues(JSON.parse(malformedText)).length).toBeGreaterThan(0)
  })

  it('checks the id before the body and the body before existence', async () => {
    const invalidIdResponse = await adminRequest('/api/admin/tournaments/abc', {
      method: 'PATCH',
      body: JSON.stringify({}),
    })
    expect(invalidIdResponse.status).toBe(400)
    expect(await invalidIdResponse.json()).toEqual({ error: 'invalid_id' })

    const missingWithInvalidBodyResponse = await adminRequest(
      `/api/admin/tournaments/${MISSING_ID}`,
      { method: 'PATCH', body: JSON.stringify({}) },
    )
    expect(missingWithInvalidBodyResponse.status).toBe(400)
    const missingWithInvalidBody = (await missingWithInvalidBodyResponse.json()) as {
      error: string
    }
    expect(missingWithInvalidBody.error).toBe('invalid_request')

    const missingDeleteWithInvalidBodyResponse = await adminRequest(
      `/api/admin/tournaments/${MISSING_ID}`,
      { method: 'DELETE', body: JSON.stringify({}) },
    )
    expect(missingDeleteWithInvalidBodyResponse.status).toBe(400)
    const missingDeleteWithInvalidBody =
      (await missingDeleteWithInvalidBodyResponse.json()) as { error: string }
    expect(missingDeleteWithInvalidBody.error).toBe('invalid_request')
  })
})

describe('tournament id validation', () => {
  const invalidIds = ['abc', '0', '-1', '1.5', '99999999999999999999']

  it('returns invalid_id for invalid ids on every :id route', async () => {
    for (const invalidId of invalidIds) {
      const publicResponse = await request(`/api/tournaments/${invalidId}`, {
        origin: null,
      })
      expect(publicResponse.status).toBe(400)
      expect(await publicResponse.json()).toEqual({ error: 'invalid_id' })
      expect(publicResponse.headers.get('cache-control')).toBe('no-store')

      const adminGetResponse = await adminRequest(`/api/admin/tournaments/${invalidId}`)
      expect(adminGetResponse.status).toBe(400)
      expect(await adminGetResponse.json()).toEqual({ error: 'invalid_id' })

      const adminPatchResponse = await adminRequest(
        `/api/admin/tournaments/${invalidId}`,
        { method: 'PATCH', body: JSON.stringify({ name: 'Torneo' }) },
      )
      expect(adminPatchResponse.status).toBe(400)
      expect(await adminPatchResponse.json()).toEqual({ error: 'invalid_id' })

      const adminDeleteResponse = await adminRequest(
        `/api/admin/tournaments/${invalidId}`,
        { method: 'DELETE', body: JSON.stringify({ confirmName: 'Torneo' }) },
      )
      expect(adminDeleteResponse.status).toBe(400)
      expect(await adminDeleteResponse.json()).toEqual({ error: 'invalid_id' })
    }
  })

  it('returns not_found for a valid id that does not exist', async () => {
    const publicResponse = await request(`/api/tournaments/${MISSING_ID}`, {
      origin: null,
    })
    expect(publicResponse.status).toBe(404)
    expect(await publicResponse.json()).toEqual({ error: 'not_found' })

    const adminGetResponse = await adminRequest(`/api/admin/tournaments/${MISSING_ID}`)
    expect(adminGetResponse.status).toBe(404)
    expect(await adminGetResponse.json()).toEqual({ error: 'not_found' })

    const adminPatchResponse = await adminRequest(
      `/api/admin/tournaments/${MISSING_ID}`,
      { method: 'PATCH', body: JSON.stringify({ name: 'Torneo' }) },
    )
    expect(adminPatchResponse.status).toBe(404)
    expect(await adminPatchResponse.json()).toEqual({ error: 'not_found' })

    const adminDeleteResponse = await adminRequest(
      `/api/admin/tournaments/${MISSING_ID}`,
      { method: 'DELETE', body: JSON.stringify({ confirmName: 'Torneo' }) },
    )
    expect(adminDeleteResponse.status).toBe(404)
    expect(await adminDeleteResponse.json()).toEqual({ error: 'not_found' })
  })
})

describe('origin checks', () => {
  it('requires Origin for mutations but not for public reads', async () => {
    const createResponse = await adminRequest('/api/admin/tournaments', {
      method: 'POST',
      body: JSON.stringify({ name: 'Torneo con origen' }),
    })
    expect(createResponse.status).toBe(201)
    const created = (await createResponse.json()) as TournamentBody

    const postWithoutOrigin = await adminRequest('/api/admin/tournaments', {
      method: 'POST',
      body: JSON.stringify({ name: 'Sin origen' }),
      origin: null,
    })
    expect(postWithoutOrigin.status).toBe(403)
    expect(await postWithoutOrigin.json()).toEqual({ error: 'forbidden_origin' })

    const patchWithoutOrigin = await adminRequest(
      `/api/admin/tournaments/${created.id}`,
      { method: 'PATCH', body: JSON.stringify({ name: 'Sin origen' }), origin: null },
    )
    expect(patchWithoutOrigin.status).toBe(403)
    expect(await patchWithoutOrigin.json()).toEqual({ error: 'forbidden_origin' })

    const deleteWithoutOrigin = await adminRequest(
      `/api/admin/tournaments/${created.id}`,
      {
        method: 'DELETE',
        body: JSON.stringify({ confirmName: 'Torneo con origen' }),
        origin: null,
      },
    )
    expect(deleteWithoutOrigin.status).toBe(403)
    expect(await deleteWithoutOrigin.json()).toEqual({ error: 'forbidden_origin' })

    const stillExistsResponse = await adminRequest(`/api/admin/tournaments/${created.id}`)
    expect(stillExistsResponse.status).toBe(200)
    expect(((await stillExistsResponse.json()) as TournamentBody).name).toBe(
      'Torneo con origen',
    )

    const publicResponse = await request('/api/tournaments', { origin: null })
    expect(publicResponse.status).toBe(200)
  })
})

describe('cache headers', () => {
  it('sets Cache-Control no-store on public and admin responses', async () => {
    const tournament = seedTournament({ status: 'in_progress' })

    const publicListResponse = await request('/api/tournaments', { origin: null })
    expect(publicListResponse.status).toBe(200)
    expect(publicListResponse.headers.get('cache-control')).toBe('no-store')

    const publicDetailResponse = await request(`/api/tournaments/${tournament.id}`, {
      origin: null,
    })
    expect(publicDetailResponse.status).toBe(200)
    expect(publicDetailResponse.headers.get('cache-control')).toBe('no-store')

    const publicNotFoundResponse = await request(`/api/tournaments/${MISSING_ID}`, {
      origin: null,
    })
    expect(publicNotFoundResponse.status).toBe(404)
    expect(publicNotFoundResponse.headers.get('cache-control')).toBe('no-store')

    const adminListResponse = await adminRequest('/api/admin/tournaments')
    expect(adminListResponse.status).toBe(200)
    expect(adminListResponse.headers.get('cache-control')).toBe('no-store')

    const adminDetailResponse = await adminRequest(
      `/api/admin/tournaments/${tournament.id}`,
    )
    expect(adminDetailResponse.status).toBe(200)
    expect(adminDetailResponse.headers.get('cache-control')).toBe('no-store')

    const unauthorizedResponse = await request('/api/admin/tournaments')
    expect(unauthorizedResponse.status).toBe(401)
    expect(unauthorizedResponse.headers.get('cache-control')).toBe('no-store')
  })
})
