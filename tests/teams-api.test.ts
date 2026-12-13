import { readdirSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { count, eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, createRouter, toNodeListener } from 'h3'
import loginHandler from '../server/api/admin/login.post'
import adminDeleteTeamHandler from '../server/api/admin/tournaments/[id]/teams/[teamId].delete'
import adminGetTeamHandler from '../server/api/admin/tournaments/[id]/teams/[teamId].get'
import adminPatchTeamHandler from '../server/api/admin/tournaments/[id]/teams/[teamId].patch'
import adminPutRosterHandler from '../server/api/admin/tournaments/[id]/teams/[teamId]/roster.put'
import adminListTeamsHandler from '../server/api/admin/tournaments/[id]/teams/index.get'
import adminCreateTeamHandler from '../server/api/admin/tournaments/[id]/teams/index.post'
import adminApplyTeamImportHandler from '../server/api/admin/tournaments/[id]/teams/import/index.post'
import adminPreviewTeamImportHandler from '../server/api/admin/tournaments/[id]/teams/import/preview.post'
import publicGetTeamHandler from '../server/api/tournaments/[id]/teams/[teamId].get'
import publicListTeamsHandler from '../server/api/tournaments/[id]/teams/index.get'
import publicListGroupsHandler from '../server/api/tournaments/[id]/groups/index.get'
import publicListTournamentsHandler from '../server/api/tournaments/index.get'
import {
  groups,
  matches,
  players,
  teams,
  tournaments,
} from '../server/database/schema'
import {
  createTeam,
  type TeamDto,
} from '../server/services/teams'
import { createTournament } from '../server/services/tournaments'
import { adminGuard } from '../server/utils/admin-guard'
import { hashPassword } from '../server/utils/password'
import { resetLoginRateLimiterForTests } from '../server/utils/rate-limit'
import {
  rosterSchema,
  teamCreateSchema,
} from '../server/validation/team'
import { tournamentCreateSchema } from '../server/validation/tournament'
import { MAX_TEAM_IMPORT_CSV_BYTES } from '../shared/team-import'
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

interface TeamPlayerBody {
  id: number
  name: string
  isCaptain: boolean
  sortOrder: number
}

interface TeamBody {
  id: number
  tournamentId: number
  name: string
  shirtColor: string | null
  cycle: string | null
  badgePath: string | null
  captainEmail: string | null
  groupId: number | null
  tiebreakOverride: number | null
  players: TeamPlayerBody[]
}

interface TeamSummaryBody {
  id: number
  tournamentId: number
  name: string
  shirtColor: string | null
  cycle: string | null
  badgePath: string | null
  groupId: number | null
  playerCount: number
}

interface TeamListBody {
  teams: TeamSummaryBody[]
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

function seedTournament(overrides: Record<string, unknown> = {}) {
  const input = tournamentCreateSchema.parse({
    name: 'Torneo de prueba',
    ...overrides,
  })

  return createTournament(testDatabase.db, input)
}

function seedTeam(
  tournamentId: number,
  overrides: Record<string, unknown> = {},
  rosterOverrides?: Record<string, unknown>,
): TeamDto {
  const input = teamCreateSchema.parse({ name: 'Equipo', ...overrides })
  const roster =
    rosterOverrides === undefined
      ? undefined
      : rosterSchema.parse(rosterOverrides)
  const result = createTeam(testDatabase.db, tournamentId, input, roster)

  if (result.status !== 'created') {
    throw new Error(`Expected the team to be created, got ${result.status}`)
  }

  return result.team
}

function insertMatch(
  tournamentId: number,
  homeTeamId: number,
  awayTeamId: number,
  matchOrder: number,
): number {
  const row = testDatabase.db
    .insert(matches)
    .values({
      tournamentId,
      stage: 'semifinal',
      matchOrder,
      homeTeamId,
      awayTeamId,
    })
    .returning({ id: matches.id })
    .get()

  if (row === undefined) {
    throw new Error('Expected the match to be inserted')
  }

  return row.id
}

function countPlayers(teamId: number): number {
  return (
    testDatabase.db
      .select({ value: count() })
      .from(players)
      .where(eq(players.teamId, teamId))
      .get()?.value ?? 0
  )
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

function expectNoStore(response: Response): void {
  expect(response.headers.get('cache-control')).toBe('no-store')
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
  router.get('/api/tournaments/:id/groups', publicListGroupsHandler)
  router.get('/api/tournaments/:id/teams', publicListTeamsHandler)
  router.get('/api/tournaments/:id/teams/:teamId', publicGetTeamHandler)
  router.get('/api/admin/tournaments/:id/teams', adminListTeamsHandler)
  router.post('/api/admin/tournaments/:id/teams', adminCreateTeamHandler)
  router.post('/api/admin/tournaments/:id/teams/import', adminApplyTeamImportHandler)
  router.post('/api/admin/tournaments/:id/teams/import/preview', adminPreviewTeamImportHandler)
  router.get('/api/admin/tournaments/:id/teams/:teamId', adminGetTeamHandler)
  router.patch('/api/admin/tournaments/:id/teams/:teamId', adminPatchTeamHandler)
  router.delete('/api/admin/tournaments/:id/teams/:teamId', adminDeleteTeamHandler)
  router.put(
    '/api/admin/tournaments/:id/teams/:teamId/roster',
    adminPutRosterHandler,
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

describe('admin CSV import', () => {
  const headers = [
    'Nombre del equipo', 'Curso', 'Color de la camiseta', 'Capitán (jugador 1)',
    ...Array.from({ length: 11 }, (_, i) => `Jugador ${i + 2}`), 'Correo del Capitán',
  ].join(',')

  function row(name: string, captain = 'Ada María', player = 'Luis', email = 'capitan@example.invalid') {
    return [name, '4 ESO', 'Azul', captain, player, ...Array<string>(10).fill(''), email].join(',')
  }

  function csv(...records: string[]) {
    return [headers, ...records].join('\n')
  }

  function path(id: number | string, mode: 'preview' | 'apply') {
    return `/api/admin/tournaments/${id}/teams/import${mode === 'preview' ? '/preview' : ''}`
  }

  function submit(id: number | string, mode: 'preview' | 'apply', text: string, firstWordOnly = false) {
    return adminRequest(path(id, mode), { method: 'POST', body: JSON.stringify({ csv: text, firstWordOnly }) })
  }

  function expectNoTeams() {
    expect(testDatabase.db.select().from(teams).all()).toEqual([])
    expect(testDatabase.db.select().from(players).all()).toEqual([])
  }

  it('previews without writes and applies the same CSV to a draft tournament', async () => {
    const tournament = seedTournament({ status: 'draft' })
    const text = csv(row('Equipo Prueba'))
    const filesBefore = readdirSync(testDatabase.tempDirectory)
    const preview = await submit(tournament.id, 'preview', text, true)
    expect(preview.status).toBe(200)
    expectNoStore(preview)
    expect(await preview.json()).toEqual({
      counts: { teams: 1, players: 2, errors: 0, warnings: 0, changes: 1 },
      teams: [{ row: 2, teamName: 'Equipo Prueba', playerCount: 2, hasCaptain: true }],
      errors: [],
      warnings: [],
      changes: [{ row: 2, teamName: 'Equipo Prueba', column: 'Capitán (jugador 1)', before: 'Ada María', after: 'Ada' }],
    })
    expectNoTeams()
    expect(readdirSync(testDatabase.tempDirectory)).toEqual(filesBefore)

    const apply = await submit(tournament.id, 'apply', text, true)
    expect(apply.status).toBe(201)
    expectNoStore(apply)
    expect(await apply.json()).toEqual({ importedTeamCount: 1, importedPlayerCount: 2 })
    expect(testDatabase.db.select().from(teams).all()).toMatchObject([
      { tournamentId: tournament.id, name: 'Equipo Prueba', shirtColor: '#2563EB', captainEmail: 'capitan@example.invalid', groupId: null },
    ])
    expect(testDatabase.db.select().from(players).orderBy(players.sortOrder).all()).toMatchObject([
      { name: 'Ada', isCaptain: 1 }, { name: 'Luis', isCaptain: 0 },
    ])
    expect(readdirSync(testDatabase.tempDirectory)).toEqual(filesBefore)
  })

  it('redacts addresses in preview names and changed cells and blocks invalid rows', async () => {
    const tournament = seedTournament()
    const text = csv(
      row('Equipo Prueba 1'),
      row('Equipo nombre@example.invalid', 'jugador@example.invalid Alias Largo', 'Nombre', 'correo-invalido-sentinel'),
    )
    const response = await submit(tournament.id, 'preview', text, true)
    expect(response.status).toBe(200)
    const body = await response.text()
    for (const sentinel of ['nombre@example.invalid', 'jugador@example.invalid', 'correo-invalido-sentinel', 'capitan@example.invalid']) {
      expect(body).not.toContain(sentinel)
    }
    expect(JSON.parse(body)).toMatchObject({
      counts: { teams: 2, errors: 1, warnings: 1 },
      errors: [{ code: 'invalid_captain_email', row: 3, teamName: 'Equipo [correo oculto]', column: 'Correo del Capitán' }],
      warnings: [{ code: 'review_player_name', row: 3, column: 'Capitán (jugador 1)' }],
      changes: [
        { row: 2, after: 'Ada' },
        { row: 3, before: '[correo oculto] Alias Largo', after: '[correo oculto]' },
      ],
    })
    const rejected = await submit(tournament.id, 'apply', text, true)
    expect(rejected.status).toBe(422)
    expect(await rejected.json()).toEqual({
      error: 'import_validation_failed',
      message: 'El CSV contiene errores o no tiene equipos para importar. Revisa la vista previa.',
    })
    expectNoTeams()
  })

  it('finds duplicates in the file and database and rechecks names at apply time', async () => {
    const tournament = seedTournament()
    const text = csv(row('Equipo Prueba 1'), row('Equipo Prueba 2'))
    const initialPreview = await submit(tournament.id, 'preview', text)
    expect(await initialPreview.json()).toMatchObject({ counts: { errors: 0 } })
    seedTeam(tournament.id, { name: 'EQUIPO PRUEBA 2' })
    const duplicateCsv = csv(row('Equipo Prueba 1'), row(' equipo prueba 1 '), row('Equipo Prueba 2'))
    const preview = await submit(tournament.id, 'preview', duplicateCsv)
    expect(await preview.json()).toMatchObject({
      errors: [
        { row: 3, code: 'duplicate_team_in_csv', column: 'Nombre del equipo' },
        { row: 4, code: 'duplicate_team_in_tournament', column: 'Nombre del equipo' },
      ],
    })
    const rejected = await submit(tournament.id, 'apply', duplicateCsv)
    expect(rejected.status).toBe(422)
    await rejected.json()
    const conflict = await submit(tournament.id, 'apply', text)
    expect(conflict.status).toBe(409)
    expect(await conflict.json()).toMatchObject({ error: 'duplicate_name' })
    expect(testDatabase.db.select().from(teams).all()).toMatchObject([{ name: 'EQUIPO PRUEBA 2' }])
    expect(testDatabase.db.select().from(players).all()).toEqual([])
  })

  it('rolls back earlier writes on a late roster insert failure without exposing the exception', async () => {
    const tournament = seedTournament()
    const marker = 'sql-private-sentinel@example.invalid'
    testDatabase.db.$client.exec(`
      CREATE TEMP TRIGGER reject_late_import BEFORE INSERT ON players
      WHEN NEW.name = 'Jugador Fallo'
        AND EXISTS (SELECT 1 FROM players WHERE name = 'Jugador Primero')
      BEGIN SELECT RAISE(ABORT, '${marker}'); END
    `)
    const logs = captureImportLogs()
    try {
      const response = await submit(tournament.id, 'apply', csv(
        row('Equipo Prueba 1', 'Jugador Primero'),
        row('Equipo Prueba 2', 'Jugador Fallo', 'Nombre', marker),
      ))
      expect(response.status).toBe(500)
      expectNoStore(response)
      expect(await response.json()).toEqual({ error: 'import_failed', message: 'No se pudo completar la importación.' })
      expectNoTeams()
      expect(logs.calls()).toEqual([])
    } finally {
      logs.restore()
      testDatabase.db.$client.exec('DROP TRIGGER reject_late_import')
    }
  })

  it.each(['preview', 'apply'] as const)('protects the %s route and returns no-store for guard and routing errors', async (mode) => {
    const body = JSON.stringify({ csv: csv(row('Equipo Prueba')), firstWordOnly: false })
    const missing = await submit(MISSING_ID, mode, headers)
    expect(missing.status).toBe(404)
    expectNoStore(missing)
    expect(await missing.json()).toMatchObject({ error: 'not_found' })

    const invalid = await submit('abc', mode, headers)
    expect(invalid.status).toBe(400)
    expectNoStore(invalid)
    expect(await invalid.json()).toMatchObject({ error: 'invalid_id' })

    const url = path(seedTournament().id, mode)
    const unauthorized = await request(url, { method: 'POST', body })
    expect(unauthorized.status).toBe(401)
    expectNoStore(unauthorized)
    expect(await unauthorized.json()).toEqual({ error: 'unauthorized' })

    const forbidden = await adminRequest(url, { method: 'POST', body, origin: 'https://other.example.invalid' })
    expect(forbidden.status).toBe(403)
    expectNoStore(forbidden)
    expect(await forbidden.json()).toEqual({ error: 'forbidden_origin' })
    expectNoTeams()
  })

  function captureImportLogs() {
    const spies = (['error', 'warn', 'info', 'log', 'debug'] as const)
      .map(method => vi.spyOn(console, method).mockImplementation(() => {}))
    return {
      calls: () => spies.flatMap(spy => spy.mock.calls),
      restore: () => spies.forEach(spy => spy.mockRestore()),
    }
  }

  it('returns fixed errors for malformed JSON and unknown keys without logging request content', async () => {
    const id = seedTournament().id
    const logs = captureImportLogs()
    try {
      const sentinel = 'body-private-sentinel@example.invalid'
      for (const body of [
        `{"csv":"${sentinel}"`,
        JSON.stringify({ csv: sentinel, firstWordOnly: false, [sentinel]: 'unknown-key-value' }),
        JSON.stringify({ csv: sentinel, firstWordOnly: 'false' }),
        JSON.stringify({ csv: sentinel }),
      ]) {
        const response = await adminRequest(path(id, 'apply'), { method: 'POST', body })
        expect(response.status).toBe(400)
        expectNoStore(response)
        expect(await response.json()).toEqual({
          error: 'invalid_request', message: 'No se pudo leer la solicitud de importación.',
        })
      }
      expectNoTeams()
      expect(logs.calls()).toEqual([])
    } finally {
      logs.restore()
    }
  })

  it('rejects oversized UTF-8 CSV and oversized JSON with 413', async () => {
    const id = seedTournament().id
    const oversizedCsv = 'é'.repeat(MAX_TEAM_IMPORT_CSV_BYTES / 2 + 1)
    for (const text of [oversizedCsv, '\0'.repeat(360_000)]) {
      const response = await submit(id, 'preview', text)
      expect(response.status).toBe(413)
      expectNoStore(response)
      expect(await response.json()).toEqual({ error: 'import_too_large', message: 'El CSV supera el límite de tamaño.' })
    }
    expectNoTeams()
  })

  it('enforces the 100-record limit and rejects an empty batch', async () => {
    const id = seedTournament().id
    const records = Array.from({ length: 100 }, (_, i) => row(`Equipo Prueba ${i + 1}`))
    const allowed = await submit(id, 'preview', csv(...records))
    expect(await allowed.json()).toMatchObject({ counts: { teams: 100, players: 200, errors: 0 } })
    const excess = csv(...records, row('Equipo Prueba 101'))
    const preview = await submit(id, 'preview', excess)
    expect(await preview.json()).toMatchObject({ errors: [{ row: 102, code: 'too_many_teams' }] })
    for (const text of [excess, headers]) {
      const response = await submit(id, 'apply', text)
      expect(response.status).toBe(422)
      expect(await response.json()).toMatchObject({ error: 'import_validation_failed' })
    }
    expectNoTeams()
  })

  it('accepts a UTF-8 BOM and rejects replacement characters with the encoding message', async () => {
    const id = seedTournament().id
    const valid = await submit(id, 'preview', `\uFEFF${csv(row('Equipo Prueba'))}`)
    expect(await valid.json()).toMatchObject({ counts: { teams: 1, errors: 0 } })
    const text = csv(row('Equipo \uFFFD'))
    const preview = await submit(id, 'preview', text)
    const message = 'Vuelve a exportar el archivo como CSV UTF-8.'
    expect(await preview.json()).toMatchObject({ errors: [{ code: 'invalid_encoding', message }] })
    const apply = await submit(id, 'apply', text)
    expect(apply.status).toBe(422)
    expect(await apply.json()).toEqual({ error: 'invalid_encoding', message })
    expectNoTeams()
  })
})

describe('admin team guard', () => {
  it('protects the six admin routes and serves the list with a valid session', async () => {
    const tournament = seedTournament()
    const team = seedTeam(tournament.id, { name: 'Equipo' })
    const teamsPath = `/api/admin/tournaments/${tournament.id}/teams`
    const teamPath = `${teamsPath}/${team.id}`

    const unauthorizedRequests: Array<{
      method: string
      path: string
      body?: string
    }> = [
      { method: 'GET', path: teamsPath },
      {
        method: 'POST',
        path: teamsPath,
        body: JSON.stringify({ name: 'Sin cookie' }),
      },
      { method: 'GET', path: teamPath },
      {
        method: 'PATCH',
        path: teamPath,
        body: JSON.stringify({ name: 'Sin cookie' }),
      },
      {
        method: 'PUT',
        path: `${teamPath}/roster`,
        body: JSON.stringify({ captain: null, players: [] }),
      },
      { method: 'DELETE', path: teamPath },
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

    const listResponse = await adminRequest(teamsPath)
    expect(listResponse.status).toBe(200)
    const list = (await listResponse.json()) as TeamListBody
    expect(list.teams.map((summary) => summary.id)).toContain(team.id)
  })
})

describe('origin checks', () => {
  it('rejects mutations from a foreign origin without changing the database', async () => {
    const tournament = seedTournament()
    const team = seedTeam(
      tournament.id,
      { name: 'Equipo' },
      { captain: 'Capitán', players: ['Jugador'] },
    )
    const teamsPath = `/api/admin/tournaments/${tournament.id}/teams`
    const teamPath = `${teamsPath}/${team.id}`
    const foreignOrigin = 'https://evil.example'

    const postResponse = await adminRequest(teamsPath, {
      method: 'POST',
      body: JSON.stringify({ name: 'Intruso' }),
      origin: foreignOrigin,
    })
    expect(postResponse.status).toBe(403)
    expect(await postResponse.json()).toEqual({ error: 'forbidden_origin' })

    const patchResponse = await adminRequest(teamPath, {
      method: 'PATCH',
      body: JSON.stringify({ name: 'Cambiado' }),
      origin: foreignOrigin,
    })
    expect(patchResponse.status).toBe(403)
    expect(await patchResponse.json()).toEqual({ error: 'forbidden_origin' })

    const putResponse = await adminRequest(`${teamPath}/roster`, {
      method: 'PUT',
      body: JSON.stringify({ captain: 'Otro', players: [] }),
      origin: foreignOrigin,
    })
    expect(putResponse.status).toBe(403)
    expect(await putResponse.json()).toEqual({ error: 'forbidden_origin' })

    const deleteResponse = await adminRequest(teamPath, {
      method: 'DELETE',
      origin: foreignOrigin,
    })
    expect(deleteResponse.status).toBe(403)
    expect(await deleteResponse.json()).toEqual({ error: 'forbidden_origin' })

    const list = (await (
      await adminRequest(teamsPath)
    ).json()) as TeamListBody
    expect(list.teams.map((summary) => summary.name)).toEqual(['Equipo'])

    const detailResponse = await adminRequest(teamPath)
    expect(detailResponse.status).toBe(200)
    const unchanged = (await detailResponse.json()) as TeamBody
    expect(unchanged.name).toBe('Equipo')
    expect(unchanged.players.map(({ name }) => name)).toEqual([
      'Capitán',
      'Jugador',
    ])
  })
})

describe('cache headers', () => {
  it('sets Cache-Control no-store on public and admin responses', async () => {
    const tournament = seedTournament({ status: 'in_progress' })
    const team = seedTeam(tournament.id, { name: 'Equipo' })

    const publicListResponse = await request(
      `/api/tournaments/${tournament.id}/teams`,
      { origin: null },
    )
    expect(publicListResponse.status).toBe(200)
    expectNoStore(publicListResponse)

    const publicDetailResponse = await request(
      `/api/tournaments/${tournament.id}/teams/${team.id}`,
      { origin: null },
    )
    expect(publicDetailResponse.status).toBe(200)
    expectNoStore(publicDetailResponse)

    const publicNotFoundResponse = await request(
      `/api/tournaments/${MISSING_ID}/teams`,
      { origin: null },
    )
    expect(publicNotFoundResponse.status).toBe(404)
    expectNoStore(publicNotFoundResponse)

    const publicInvalidIdResponse = await request(
      '/api/tournaments/abc/teams',
      { origin: null },
    )
    expect(publicInvalidIdResponse.status).toBe(400)
    expectNoStore(publicInvalidIdResponse)

    const adminListResponse = await adminRequest(
      `/api/admin/tournaments/${tournament.id}/teams`,
    )
    expect(adminListResponse.status).toBe(200)
    expectNoStore(adminListResponse)

    const adminCreateResponse = await adminRequest(
      `/api/admin/tournaments/${tournament.id}/teams`,
      { method: 'POST', body: JSON.stringify({ name: 'Otro equipo' }) },
    )
    expect(adminCreateResponse.status).toBe(201)
    expectNoStore(adminCreateResponse)

    const adminInvalidResponse = await adminRequest(
      `/api/admin/tournaments/${tournament.id}/teams`,
      { method: 'POST', body: JSON.stringify({ name: '' }) },
    )
    expect(adminInvalidResponse.status).toBe(400)
    expectNoStore(adminInvalidResponse)

    const unauthorizedResponse = await request(
      `/api/admin/tournaments/${tournament.id}/teams`,
    )
    expect(unauthorizedResponse.status).toBe(401)
    expectNoStore(unauthorizedResponse)

    const adminNotFoundResponse = await adminRequest(
      `/api/admin/tournaments/${tournament.id}/teams/${MISSING_ID}`,
    )
    expect(adminNotFoundResponse.status).toBe(404)
    expectNoStore(adminNotFoundResponse)
  })
})

describe('admin team creation', () => {
  it('creates a team without a roster in draft and finished tournaments', async () => {
    for (const status of ['draft', 'finished'] as const) {
      const tournament = seedTournament({ status })
      const teamsPath = `/api/admin/tournaments/${tournament.id}/teams`

      const createResponse = await adminRequest(teamsPath, {
        method: 'POST',
        body: JSON.stringify({
          name: '  Equipo A  ',
          shirtColor: ' #dc2626 ',
          cycle: '  Segundo ciclo  ',
          captainEmail: '  Capitan@Example.COM  ',
        }),
      })

      expect(createResponse.status).toBe(201)
      const created = (await createResponse.json()) as TeamBody

      expect(created).toMatchObject({
        tournamentId: tournament.id,
        name: 'Equipo A',
        shirtColor: '#DC2626',
        cycle: 'Segundo ciclo',
        captainEmail: 'Capitan@Example.COM',
        badgePath: null,
        groupId: null,
        tiebreakOverride: null,
        players: [],
      })

      const detailResponse = await adminRequest(`${teamsPath}/${created.id}`)
      expect(detailResponse.status).toBe(200)
      const detail = (await detailResponse.json()) as TeamBody
      expect(detail.captainEmail).toBe('Capitan@Example.COM')
      expect(detail.players).toEqual([])

      const listResponse = await adminRequest(teamsPath)
      expect(listResponse.status).toBe(200)
      const list = (await listResponse.json()) as TeamListBody
      const summary = list.teams.find((team) => team.id === created.id)

      expect(summary).toBeDefined()
      expect(summary?.playerCount).toBe(0)
      expect(summary).not.toHaveProperty('captainEmail')
      expect(summary).not.toHaveProperty('tiebreakOverride')
    }
  })

  it('creates a team with its roster in the same request', async () => {
    const tournament = seedTournament()
    const teamsPath = `/api/admin/tournaments/${tournament.id}/teams`

    const createResponse = await adminRequest(teamsPath, {
      method: 'POST',
      body: JSON.stringify({
        name: 'Con plantilla',
        roster: {
          captain: '  Capitán  ',
          players: [' Jugador 1 ', '  Jugador   2  '],
        },
      }),
    })

    expect(createResponse.status).toBe(201)
    const created = (await createResponse.json()) as TeamBody

    expect(created.players.map(({ name }) => name)).toEqual([
      'Capitán',
      'Jugador 1',
      'Jugador 2',
    ])
    expect(created.players.map(({ isCaptain }) => isCaptain)).toEqual([
      true,
      false,
      false,
    ])
    expect(created.players.map(({ sortOrder }) => sortOrder)).toEqual([0, 1, 2])

    const listResponse = await adminRequest(teamsPath)
    const list = (await listResponse.json()) as TeamListBody
    expect(list.teams.find((team) => team.id === created.id)?.playerCount).toBe(3)
  })

  it('rejects duplicate names in creation and updates but allows them in another tournament', async () => {
    const tournamentA = seedTournament({ name: 'Torneo A' })
    const tournamentB = seedTournament({ name: 'Torneo B' })
    const teamsPathA = `/api/admin/tournaments/${tournamentA.id}/teams`
    const teamsPathB = `/api/admin/tournaments/${tournamentB.id}/teams`

    seedTeam(tournamentA.id, { name: 'Equipo A' })
    const teamB = seedTeam(tournamentA.id, { name: 'Equipo B' })

    const duplicateCreateResponse = await adminRequest(teamsPathA, {
      method: 'POST',
      body: JSON.stringify({ name: '  equipo a ' }),
    })
    expect(duplicateCreateResponse.status).toBe(409)
    expect(await duplicateCreateResponse.json()).toEqual({
      error: 'duplicate_name',
    })

    const duplicatePatchResponse = await adminRequest(
      `${teamsPathA}/${teamB.id}`,
      { method: 'PATCH', body: JSON.stringify({ name: '  equipo a ' }) },
    )
    expect(duplicatePatchResponse.status).toBe(409)
    expect(await duplicatePatchResponse.json()).toEqual({
      error: 'duplicate_name',
    })

    const detailResponse = await adminRequest(`${teamsPathA}/${teamB.id}`)
    expect(((await detailResponse.json()) as TeamBody).name).toBe('Equipo B')

    const otherTournamentResponse = await adminRequest(teamsPathB, {
      method: 'POST',
      body: JSON.stringify({ name: 'Equipo A' }),
    })
    expect(otherTournamentResponse.status).toBe(201)
  })
})

describe('admin team updates', () => {
  it('applies partial updates and preserves the rest of the team and its roster', async () => {
    const tournament = seedTournament()
    const team = seedTeam(
      tournament.id,
      {
        name: 'Equipo Uno',
        shirtColor: '#DC2626',
        cycle: 'Ciclo',
        captainEmail: 'capitan@example.com',
      },
      { captain: 'Capitán', players: ['Jugador'] },
    )
    const teamPath = `/api/admin/tournaments/${tournament.id}/teams/${team.id}`

    const patchResponse = await adminRequest(teamPath, {
      method: 'PATCH',
      body: JSON.stringify({ shirtColor: ' #2563eb ' }),
    })
    expect(patchResponse.status).toBe(200)

    const updated = (await patchResponse.json()) as TeamBody
    expect(updated).toMatchObject({
      name: 'Equipo Uno',
      shirtColor: '#2563EB',
      cycle: 'Ciclo',
      captainEmail: 'capitan@example.com',
      players: team.players,
    })

    const clearResponse = await adminRequest(teamPath, {
      method: 'PATCH',
      body: JSON.stringify({ captainEmail: null, cycle: '' }),
    })
    expect(clearResponse.status).toBe(200)

    const cleared = (await clearResponse.json()) as TeamBody
    expect(cleared.captainEmail).toBeNull()
    expect(cleared.cycle).toBeNull()
    expect(cleared.name).toBe('Equipo Uno')
    expect(cleared.players).toEqual(team.players)

    const caseChangeResponse = await adminRequest(teamPath, {
      method: 'PATCH',
      body: JSON.stringify({ name: 'eQuIpO uNo' }),
    })
    expect(caseChangeResponse.status).toBe(200)
    expect(((await caseChangeResponse.json()) as TeamBody).name).toBe(
      'eQuIpO uNo',
    )
  })

  it('replaces the roster completely and empties it when requested', async () => {
    const tournament = seedTournament()
    const team = seedTeam(
      tournament.id,
      { name: 'Equipo' },
      { captain: 'Viejo Capitán', players: ['Viejo Jugador'] },
    )
    const rosterPath = `/api/admin/tournaments/${tournament.id}/teams/${team.id}/roster`
    const players11 = Array.from(
      { length: 11 },
      (_, index) => `Jugador ${index + 1}`,
    )

    const replaceResponse = await adminRequest(rosterPath, {
      method: 'PUT',
      body: JSON.stringify({ captain: 'Nuevo Capitán', players: players11 }),
    })
    expect(replaceResponse.status).toBe(200)

    const replaced = (await replaceResponse.json()) as TeamBody
    expect(replaced.players).toHaveLength(12)
    expect(replaced.players.map(({ name }) => name)).toEqual([
      'Nuevo Capitán',
      ...players11,
    ])
    expect(replaced.players.map(({ sortOrder }) => sortOrder)).toEqual([
      0,
      ...Array.from({ length: 11 }, (_, index) => index + 1),
    ])
    expect(replaced.players.some(({ name }) => name.startsWith('Viejo'))).toBe(
      false,
    )

    const emptyResponse = await adminRequest(rosterPath, {
      method: 'PUT',
      body: JSON.stringify({ captain: null, players: [] }),
    })
    expect(emptyResponse.status).toBe(200)
    expect(((await emptyResponse.json()) as TeamBody).players).toEqual([])
  })
})

describe('admin team deletion', () => {
  it('deletes a team without matches and cascades its players', async () => {
    const tournament = seedTournament()
    const team = seedTeam(
      tournament.id,
      { name: 'Equipo' },
      { captain: 'Capitán', players: ['Jugador 1', 'Jugador 2'] },
    )
    const teamPath = `/api/admin/tournaments/${tournament.id}/teams/${team.id}`

    const deleteResponse = await adminRequest(teamPath, { method: 'DELETE' })
    expect(deleteResponse.status).toBe(200)
    expect(await deleteResponse.json()).toEqual({ ok: true })
    expect(countPlayers(team.id)).toBe(0)

    const secondDeleteResponse = await adminRequest(teamPath, {
      method: 'DELETE',
    })
    expect(secondDeleteResponse.status).toBe(404)
    expect(await secondDeleteResponse.json()).toEqual({ error: 'not_found' })
  })

  it('rejects deleting a team that is home or away in a match and keeps it intact', async () => {
    const tournament = seedTournament()
    const team = seedTeam(
      tournament.id,
      { name: 'Equipo' },
      { captain: 'Capitán', players: ['Jugador'] },
    )
    const opponent = seedTeam(tournament.id, { name: 'Rival' })
    const teamPath = `/api/admin/tournaments/${tournament.id}/teams/${team.id}`
    const homeMatchId = insertMatch(tournament.id, team.id, opponent.id, 1)

    const homeDeleteResponse = await adminRequest(teamPath, {
      method: 'DELETE',
    })
    expect(homeDeleteResponse.status).toBe(409)
    expect(await homeDeleteResponse.json()).toEqual({
      error: 'team_has_matches',
    })

    testDatabase.db.delete(matches).where(eq(matches.id, homeMatchId)).run()
    insertMatch(tournament.id, opponent.id, team.id, 2)

    const awayDeleteResponse = await adminRequest(teamPath, {
      method: 'DELETE',
    })
    expect(awayDeleteResponse.status).toBe(409)
    expect(await awayDeleteResponse.json()).toEqual({
      error: 'team_has_matches',
    })

    const detailResponse = await adminRequest(teamPath)
    expect(detailResponse.status).toBe(200)
    const unchanged = (await detailResponse.json()) as TeamBody
    expect(unchanged.name).toBe('Equipo')
    expect(unchanged.players.map(({ name }) => name)).toEqual([
      'Capitán',
      'Jugador',
    ])
  })
})

describe('team tournament scoping', () => {
  it('returns not_found for a team from another tournament without changing it', async () => {
    const tournamentA = seedTournament({
      name: 'Torneo A',
      status: 'in_progress',
    })
    const tournamentB = seedTournament({
      name: 'Torneo B',
      status: 'in_progress',
    })
    const team = seedTeam(
      tournamentA.id,
      { name: 'Equipo' },
      { captain: 'Capitán', players: ['Jugador'] },
    )
    const adminTeamPathB = `/api/admin/tournaments/${tournamentB.id}/teams/${team.id}`

    const getResponse = await adminRequest(adminTeamPathB)
    expect(getResponse.status).toBe(404)
    expect(await getResponse.json()).toEqual({ error: 'not_found' })

    const patchResponse = await adminRequest(adminTeamPathB, {
      method: 'PATCH',
      body: JSON.stringify({ name: 'Cambiado' }),
    })
    expect(patchResponse.status).toBe(404)
    expect(await patchResponse.json()).toEqual({ error: 'not_found' })

    const putResponse = await adminRequest(`${adminTeamPathB}/roster`, {
      method: 'PUT',
      body: JSON.stringify({ captain: null, players: [] }),
    })
    expect(putResponse.status).toBe(404)
    expect(await putResponse.json()).toEqual({ error: 'not_found' })

    const deleteResponse = await adminRequest(adminTeamPathB, {
      method: 'DELETE',
    })
    expect(deleteResponse.status).toBe(404)
    expect(await deleteResponse.json()).toEqual({ error: 'not_found' })

    const publicResponse = await request(
      `/api/tournaments/${tournamentB.id}/teams/${team.id}`,
      { origin: null },
    )
    expect(publicResponse.status).toBe(404)
    expect(await publicResponse.json()).toEqual({ error: 'not_found' })

    const unchangedResponse = await adminRequest(
      `/api/admin/tournaments/${tournamentA.id}/teams/${team.id}`,
    )
    expect(unchangedResponse.status).toBe(200)
    const unchanged = (await unchangedResponse.json()) as TeamBody
    expect(unchanged.name).toBe('Equipo')
    expect(unchanged.players.map(({ name }) => name)).toEqual([
      'Capitán',
      'Jugador',
    ])
  })

  it('returns not_found when the tournament does not exist', async () => {
    const tournament = seedTournament()
    const team = seedTeam(tournament.id, { name: 'Equipo' })
    const missingTeamsPath = `/api/admin/tournaments/${MISSING_ID}/teams`
    const missingTeamPath = `${missingTeamsPath}/${team.id}`

    const listResponse = await adminRequest(missingTeamsPath)
    expect(listResponse.status).toBe(404)
    expect(await listResponse.json()).toEqual({ error: 'not_found' })

    const createResponse = await adminRequest(missingTeamsPath, {
      method: 'POST',
      body: JSON.stringify({ name: 'Equipo nuevo' }),
    })
    expect(createResponse.status).toBe(404)
    expect(await createResponse.json()).toEqual({ error: 'not_found' })

    const getResponse = await adminRequest(missingTeamPath)
    expect(getResponse.status).toBe(404)
    expect(await getResponse.json()).toEqual({ error: 'not_found' })

    const patchResponse = await adminRequest(missingTeamPath, {
      method: 'PATCH',
      body: JSON.stringify({ name: 'Cambiado' }),
    })
    expect(patchResponse.status).toBe(404)
    expect(await patchResponse.json()).toEqual({ error: 'not_found' })

    const putResponse = await adminRequest(`${missingTeamPath}/roster`, {
      method: 'PUT',
      body: JSON.stringify({ captain: null, players: [] }),
    })
    expect(putResponse.status).toBe(404)
    expect(await putResponse.json()).toEqual({ error: 'not_found' })

    const deleteResponse = await adminRequest(missingTeamPath, {
      method: 'DELETE',
    })
    expect(deleteResponse.status).toBe(404)
    expect(await deleteResponse.json()).toEqual({ error: 'not_found' })
  })
})

describe('team validation', () => {
  const twelvePlayers = Array.from(
    { length: 12 },
    (_, index) => `Jugador ${index + 1}`,
  )

  const invalidCreateCases: Array<{
    label: string
    body?: string
    expectedPath: string
  }> = [
    { label: 'a missing name', body: JSON.stringify({ shirtColor: null }), expectedPath: 'name' },
    { label: 'an empty name', body: JSON.stringify({ name: '   ' }), expectedPath: 'name' },
    {
      label: 'an invalid shirt color',
      body: JSON.stringify({ name: 'Equipo', shirtColor: '#123456' }),
      expectedPath: 'shirtColor',
    },
    {
      label: 'an invalid captain email',
      body: JSON.stringify({ name: 'Equipo', captainEmail: 'not-an-email' }),
      expectedPath: 'captainEmail',
    },
    {
      label: 'a groupId in the root',
      body: JSON.stringify({ name: 'Equipo', groupId: 1 }),
      expectedPath: 'groupId',
    },
    {
      label: 'an unknown key inside the roster',
      body: JSON.stringify({
        name: 'Equipo',
        roster: { captain: null, players: [], extra: true },
      }),
      expectedPath: 'roster.extra',
    },
    {
      label: '13 players including the captain',
      body: JSON.stringify({
        name: 'Equipo',
        roster: { captain: 'Capitán', players: twelvePlayers },
      }),
      expectedPath: 'roster.players',
    },
    {
      label: 'a player repeated from the captain',
      body: JSON.stringify({
        name: 'Equipo',
        roster: { captain: 'Juan', players: ['  juan  '] },
      }),
      expectedPath: 'roster.players.0',
    },
    {
      label: 'a null roster',
      body: JSON.stringify({ name: 'Equipo', roster: null }),
      expectedPath: 'roster',
    },
    {
      label: 'malformed JSON',
      body: '{"name":"Equipo",',
      expectedPath: '',
    },
    { label: 'an absent body', expectedPath: '' },
  ]

  for (const testCase of invalidCreateCases) {
    it(`rejects ${testCase.label}`, async () => {
      const tournament = seedTournament()
      const response = await adminRequest(
        `/api/admin/tournaments/${tournament.id}/teams`,
        {
          method: 'POST',
          body: testCase.body,
          contentType: testCase.body === undefined ? null : undefined,
        },
      )

      expect(response.status).toBe(400)
      expectNoStore(response)

      const body = (await response.json()) as { error: string }
      expect(body.error).toBe('invalid_request')

      const issues = expectIssues(body)
      expect(issues.some((issue) => issue.path === testCase.expectedPath)).toBe(
        true,
      )
    })
  }

  it('does not include the submitted values in validation issues', async () => {
    const tournament = seedTournament()
    const secretName = `secreto-nombre-${'x'.repeat(60)}`
    const secretColor = 'secreto-color-12345'
    const secretEmail = 'secreto-email-12345'
    const secretRootValue = 'secreto-raiz-12345'
    const secretPlayer = 'secreto-jugador-12345'

    const response = await adminRequest(
      `/api/admin/tournaments/${tournament.id}/teams`,
      {
        method: 'POST',
        body: JSON.stringify({
          name: secretName,
          shirtColor: secretColor,
          captainEmail: secretEmail,
          unknownRootKey: secretRootValue,
          roster: { captain: secretPlayer, players: [secretPlayer] },
        }),
      },
    )

    expect(response.status).toBe(400)
    const text = await response.text()

    for (const secret of [
      secretName,
      secretColor,
      secretEmail,
      secretRootValue,
      secretPlayer,
    ]) {
      expect(text).not.toContain(secret)
    }

    const malformedResponse = await adminRequest(
      `/api/admin/tournaments/${tournament.id}/teams`,
      { method: 'POST', body: `{"name":"${secretName}",` },
    )
    expect(malformedResponse.status).toBe(400)
    expect(await malformedResponse.text()).not.toContain(secretName)
  })

  it('rejects empty updates and reserved fields without changing the team', async () => {
    const tournament = seedTournament()
    const team = seedTeam(
      tournament.id,
      {
        name: 'Equipo',
        shirtColor: '#DC2626',
        cycle: 'Ciclo',
        captainEmail: 'capitan@example.com',
      },
      { captain: 'Capitán', players: ['Jugador'] },
    )
    const teamPath = `/api/admin/tournaments/${tournament.id}/teams/${team.id}`

    const emptyResponse = await adminRequest(teamPath, {
      method: 'PATCH',
      body: JSON.stringify({}),
    })
    expect(emptyResponse.status).toBe(400)
    const emptyBody = (await emptyResponse.json()) as { error: string }
    expect(emptyBody.error).toBe('invalid_request')
    expect(expectIssues(emptyBody)[0]?.path).toBe('')

    for (const [key, value] of [
      ['tiebreakOverride', 3],
      ['groupId', 1],
    ] as const) {
      const response = await adminRequest(teamPath, {
        method: 'PATCH',
        body: JSON.stringify({ [key]: value }),
      })
      expect(response.status).toBe(400)
      const body = (await response.json()) as { error: string }
      expect(body.error).toBe('invalid_request')
      expect(
        expectIssues(body).some((issue) => issue.path === key),
      ).toBe(true)
    }

    const detailResponse = await adminRequest(teamPath)
    const unchanged = (await detailResponse.json()) as TeamBody
    expect(unchanged).toMatchObject({
      name: 'Equipo',
      shirtColor: '#DC2626',
      cycle: 'Ciclo',
      captainEmail: 'capitan@example.com',
      players: team.players,
    })
  })

  it('rejects invalid roster replacements and keeps the previous roster', async () => {
    const tournament = seedTournament()
    const team = seedTeam(
      tournament.id,
      { name: 'Equipo' },
      { captain: 'Capitán original', players: ['Jugador original'] },
    )
    const rosterPath = `/api/admin/tournaments/${tournament.id}/teams/${team.id}/roster`

    const cases: Array<{
      label: string
      body: Record<string, unknown>
      expectedPaths: string[]
    }> = [
      {
        label: 'an empty body',
        body: {},
        expectedPaths: ['captain', 'players'],
      },
      {
        label: '13 players',
        body: { captain: 'Capitán', players: twelvePlayers },
        expectedPaths: ['players'],
      },
      {
        label: 'the captain repeated in the player list',
        body: { captain: 'Juan', players: ['  juan  '] },
        expectedPaths: ['players.0'],
      },
      {
        label: 'an unknown key',
        body: { captain: null, players: [], extra: true },
        expectedPaths: ['extra'],
      },
    ]

    for (const testCase of cases) {
      const response = await adminRequest(rosterPath, {
        method: 'PUT',
        body: JSON.stringify(testCase.body),
      })

      expect(response.status).toBe(400)
      const body = (await response.json()) as { error: string }
      expect(body.error).toBe('invalid_request')

      const paths = expectIssues(body).map((issue) => issue.path)
      for (const expectedPath of testCase.expectedPaths) {
        expect(paths).toContain(expectedPath)
      }

      const detailResponse = await adminRequest(
        `/api/admin/tournaments/${tournament.id}/teams/${team.id}`,
      )
      const unchanged = (await detailResponse.json()) as TeamBody
      expect(unchanged.players.map(({ name }) => name)).toEqual([
        'Capitán original',
        'Jugador original',
      ])
    }
  })
})

describe('public teams API', () => {
  it('only exposes published directory data and excludes private fields at every step', async () => {
    const notes = 'Nota privada de prueba'
    const email = 'capitan-privado@example.test'
    const draftName = 'Borrador privado de prueba'
    const published = seedTournament({ status: 'in_progress', notes })
    const draft = seedTournament({ name: draftName, status: 'draft', notes })
    const team = seedTeam(published.id, { captainEmail: email }, { captain: 'Prisma', players: ['Eco del Alba'] })
    const draftTeam = seedTeam(draft.id, { name: draftName, captainEmail: email }, { captain: draftName, players: [] })
    const group = testDatabase.db.insert(groups)
      .values({ tournamentId: published.id, name: 'Grupo A', sortOrder: 1 })
      .returning().get()
    testDatabase.db.update(teams).set({ groupId: group.id }).where(eq(teams.id, team.id)).run()

    const responses = await Promise.all([
      '/api/tournaments',
      `/api/tournaments/${published.id}/groups`,
      `/api/tournaments/${published.id}/teams`,
      `/api/tournaments/${published.id}/teams/${team.id}`,
    ].map(path => request(path, { origin: null })))
    const bodies = await Promise.all(responses.map(async (response) => {
      expect(response.status).toBe(200)
      const body = await response.text()
      for (const privateValue of ['"notes"', notes, '"captainEmail"', email, '"tiebreakOverride"', draftName]) {
        expect(body).not.toContain(privateValue)
      }
      return JSON.parse(body)
    }))
    expect(bodies[0]).toMatchObject({ current: published.id, tournaments: [expect.objectContaining({ id: published.id })] })
    expect(bodies[1]).toMatchObject({ groups: [{ teams: [{ id: team.id }] }] })
    expect(bodies[2]).toMatchObject({ teams: [{ id: team.id }] })
    expect(bodies[3]).toMatchObject({
      players: [{ name: 'Prisma', isCaptain: true }, { name: 'Eco del Alba', isCaptain: false }],
    })

    for (const endpoint of ['groups', 'teams', `teams/${draftTeam.id}`]) {
      const response = await request(`/api/tournaments/${draft.id}/${endpoint}`, { origin: null })
      expect(response.status).toBe(404)
      expect(await response.json()).toEqual({ error: 'not_found' })
    }
  })

  it('lists public summaries without private fields or other tournaments', async () => {
    const visible = seedTournament({
      name: 'Visible',
      status: 'in_progress',
    })
    const other = seedTournament({ name: 'Otro', status: 'in_progress' })
    const beta = seedTeam(
      visible.id,
      { name: 'Beta' },
      { captain: 'Capitán Beta', players: ['Jugador Beta'] },
    )
    const alfa = seedTeam(
      visible.id,
      { name: 'Alfa' },
      {
        captain: 'Capitán Alfa',
        players: ['Jugador Alfa 1', 'Jugador Alfa 2'],
      },
    )
    const foreign = seedTeam(other.id, { name: 'Alfa' })

    testDatabase.db
      .update(teams)
      .set({ captainEmail: 'privado@example.com', tiebreakOverride: 2 })
      .where(eq(teams.id, alfa.id))
      .run()

    const listResponse = await request(
      `/api/tournaments/${visible.id}/teams`,
      { origin: null },
    )
    expect(listResponse.status).toBe(200)
    expectNoStore(listResponse)

    const listText = await listResponse.text()
    expect(listText).not.toContain('privado@example.com')

    const list = JSON.parse(listText) as TeamListBody
    expect(list.teams.map(({ name }) => name)).toEqual(['Alfa', 'Beta'])
    expect(list.teams.map(({ id }) => id)).toEqual([alfa.id, beta.id])
    expect(list.teams.some(({ id }) => id === foreign.id)).toBe(false)
    expect(list.teams.map(({ playerCount }) => playerCount)).toEqual([3, 2])

    for (const summary of list.teams) {
      expect(summary).not.toHaveProperty('captainEmail')
      expect(summary).not.toHaveProperty('tiebreakOverride')
      expect(summary).not.toHaveProperty('players')
    }

    const detailResponse = await request(
      `/api/tournaments/${visible.id}/teams/${alfa.id}`,
      { origin: null },
    )
    expect(detailResponse.status).toBe(200)
    expectNoStore(detailResponse)

    const detailText = await detailResponse.text()
    expect(detailText).not.toContain('privado@example.com')

    const detail = JSON.parse(detailText) as TeamBody
    expect(detail.name).toBe('Alfa')
    expect(detail).not.toHaveProperty('captainEmail')
    expect(detail).not.toHaveProperty('tiebreakOverride')
    expect(detail.players.map(({ name }) => name)).toEqual([
      'Capitán Alfa',
      'Jugador Alfa 1',
      'Jugador Alfa 2',
    ])
    expect(detail.players.map(({ sortOrder }) => sortOrder)).toEqual([0, 1, 2])
  })

  it('hides draft tournaments exactly like missing tournaments', async () => {
    const draft = seedTournament({ status: 'draft' })
    const team = seedTeam(draft.id, { name: 'Equipo' })

    const draftListResponse = await request(
      `/api/tournaments/${draft.id}/teams`,
      { origin: null },
    )
    const missingListResponse = await request(
      `/api/tournaments/${MISSING_ID}/teams`,
      { origin: null },
    )

    expect(draftListResponse.status).toBe(404)
    expect(missingListResponse.status).toBe(404)
    expect(await draftListResponse.json()).toEqual({ error: 'not_found' })
    expect(await missingListResponse.json()).toEqual({ error: 'not_found' })
    expectNoStore(draftListResponse)
    expectNoStore(missingListResponse)

    const draftDetailResponse = await request(
      `/api/tournaments/${draft.id}/teams/${team.id}`,
      { origin: null },
    )
    const missingDetailResponse = await request(
      `/api/tournaments/${MISSING_ID}/teams/${team.id}`,
      { origin: null },
    )

    expect(draftDetailResponse.status).toBe(404)
    expect(missingDetailResponse.status).toBe(404)
    expect(await draftDetailResponse.json()).toEqual({ error: 'not_found' })
    expect(await missingDetailResponse.json()).toEqual({ error: 'not_found' })
    expectNoStore(draftDetailResponse)
    expectNoStore(missingDetailResponse)
  })

  it('serves finished tournaments and 404 for a missing team', async () => {
    const finished = seedTournament({ status: 'finished' })

    const emptyListResponse = await request(
      `/api/tournaments/${finished.id}/teams`,
      { origin: null },
    )
    expect(emptyListResponse.status).toBe(200)
    expect(await emptyListResponse.json()).toEqual({ teams: [] })

    const team = seedTeam(finished.id, { name: 'Equipo' })

    const detailResponse = await request(
      `/api/tournaments/${finished.id}/teams/${team.id}`,
      { origin: null },
    )
    expect(detailResponse.status).toBe(200)
    expect(((await detailResponse.json()) as TeamBody).name).toBe('Equipo')

    const missingResponse = await request(
      `/api/tournaments/${finished.id}/teams/${MISSING_ID}`,
      { origin: null },
    )
    expect(missingResponse.status).toBe(404)
    expect(await missingResponse.json()).toEqual({ error: 'not_found' })
  })
})

describe('team id validation', () => {
  it('returns invalid_id for invalid ids on every applicable route', async () => {
    const tournament = seedTournament()
    const team = seedTeam(tournament.id, { name: 'Equipo' })
    const teamsPath = `/api/admin/tournaments/${tournament.id}/teams`
    const publicTeamsPath = `/api/tournaments/${tournament.id}/teams`

    for (const invalidId of INVALID_IDS) {
      const requests: Array<{
        path: string
        options?: Omit<RequestOptions, 'cookie'>
        admin?: boolean
      }> = [
        { path: `/api/tournaments/${invalidId}/teams` },
        { path: `/api/tournaments/${invalidId}/teams/${team.id}` },
        { path: `${publicTeamsPath}/${invalidId}` },
        {
          path: `/api/admin/tournaments/${invalidId}/teams`,
          admin: true,
        },
        {
          path: `/api/admin/tournaments/${invalidId}/teams`,
          options: {
            method: 'POST',
            body: JSON.stringify({ name: 'Equipo nuevo' }),
          },
          admin: true,
        },
        {
          path: `/api/admin/tournaments/${invalidId}/teams/${team.id}`,
          admin: true,
        },
        {
          path: `/api/admin/tournaments/${invalidId}/teams/${team.id}`,
          options: {
            method: 'PATCH',
            body: JSON.stringify({ name: 'Cambiado' }),
          },
          admin: true,
        },
        {
          path: `/api/admin/tournaments/${invalidId}/teams/${team.id}/roster`,
          options: {
            method: 'PUT',
            body: JSON.stringify({ captain: null, players: [] }),
          },
          admin: true,
        },
        {
          path: `/api/admin/tournaments/${invalidId}/teams/${team.id}`,
          options: { method: 'DELETE' },
          admin: true,
        },
        {
          path: `${teamsPath}/${invalidId}`,
          admin: true,
        },
        {
          path: `${teamsPath}/${invalidId}`,
          options: {
            method: 'PATCH',
            body: JSON.stringify({ name: 'Cambiado' }),
          },
          admin: true,
        },
        {
          path: `${teamsPath}/${invalidId}/roster`,
          options: {
            method: 'PUT',
            body: JSON.stringify({ captain: null, players: [] }),
          },
          admin: true,
        },
        {
          path: `${teamsPath}/${invalidId}`,
          options: { method: 'DELETE' },
          admin: true,
        },
      ]

      for (const routeRequest of requests) {
        const response = routeRequest.admin
          ? await adminRequest(routeRequest.path, routeRequest.options)
          : await request(routeRequest.path, {
              ...routeRequest.options,
              origin: null,
            })

        expect(response.status).toBe(400)
        expect(await response.json()).toEqual({ error: 'invalid_id' })
        expectNoStore(response)
      }
    }
  })
})

describe('validation order', () => {
  it('checks ids before bodies and bodies before existence', async () => {
    const tournament = seedTournament()
    const team = seedTeam(tournament.id, { name: 'Equipo' })

    const invalidIdResponse = await adminRequest(
      `/api/admin/tournaments/abc/teams/${team.id}`,
      { method: 'PATCH', body: JSON.stringify({}) },
    )
    expect(invalidIdResponse.status).toBe(400)
    expect(await invalidIdResponse.json()).toEqual({ error: 'invalid_id' })

    const missingTeamPatchResponse = await adminRequest(
      `/api/admin/tournaments/${tournament.id}/teams/${MISSING_ID}`,
      { method: 'PATCH', body: JSON.stringify({}) },
    )
    expect(missingTeamPatchResponse.status).toBe(400)
    const missingTeamPatchBody =
      (await missingTeamPatchResponse.json()) as { error: string }
    expect(missingTeamPatchBody.error).toBe('invalid_request')

    const missingTeamPutResponse = await adminRequest(
      `/api/admin/tournaments/${tournament.id}/teams/${MISSING_ID}/roster`,
      { method: 'PUT', body: JSON.stringify({}) },
    )
    expect(missingTeamPutResponse.status).toBe(400)
    const missingTeamPutBody =
      (await missingTeamPutResponse.json()) as { error: string }
    expect(missingTeamPutBody.error).toBe('invalid_request')

    const missingTournamentInvalidBodyResponse = await adminRequest(
      `/api/admin/tournaments/${MISSING_ID}/teams`,
      { method: 'POST', body: JSON.stringify({}) },
    )
    expect(missingTournamentInvalidBodyResponse.status).toBe(400)
    const missingTournamentInvalidBody =
      (await missingTournamentInvalidBodyResponse.json()) as { error: string }
    expect(missingTournamentInvalidBody.error).toBe('invalid_request')

    const missingTournamentValidBodyResponse = await adminRequest(
      `/api/admin/tournaments/${MISSING_ID}/teams`,
      { method: 'POST', body: JSON.stringify({ name: 'Equipo' }) },
    )
    expect(missingTournamentValidBodyResponse.status).toBe(404)
    expect(await missingTournamentValidBodyResponse.json()).toEqual({
      error: 'not_found',
    })
  })
})
