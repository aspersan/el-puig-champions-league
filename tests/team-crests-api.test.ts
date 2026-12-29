import { createServer, request as httpRequest, type IncomingHttpHeaders, type Server } from 'node:http'
import { and, eq } from 'drizzle-orm'
import sharp from 'sharp'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp, createRouter, toNodeListener } from 'h3'
import loginHandler from '../server/api/admin/login.post'
import adminDeleteTeamHandler from '../server/api/admin/tournaments/[id]/teams/[teamId].delete'
import adminDeleteCrestHandler from '../server/api/admin/tournaments/[id]/teams/[teamId]/crest.delete'
import adminPutCrestHandler from '../server/api/admin/tournaments/[id]/teams/[teamId]/crest.put'
import adminDeleteTournamentHandler from '../server/api/admin/tournaments/[id].delete'
import publicGetTeamHandler from '../server/api/tournaments/[id]/teams/[teamId].get'
import publicListTeamsHandler from '../server/api/tournaments/[id]/teams/index.get'
import publicGetCrestHandler from '../server/api/tournaments/[id]/crests/[file].get'
import { teamCrests, teams, tournaments } from '../server/database/schema'
import { createTeam, type TeamDto } from '../server/services/teams'
import { createTournament } from '../server/services/tournaments'
import { adminGuard } from '../server/utils/admin-guard'
import { hashPassword } from '../server/utils/password'
import { resetLoginRateLimiterForTests } from '../server/utils/rate-limit'
import { CREST_MAX_INPUT_BYTES } from '../server/utils/team-crest'
import { rosterSchema, teamCreateSchema } from '../server/validation/team'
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
const CREST_CACHE_CONTROL = 'public, max-age=31536000, immutable'
const CREST_CSP = "default-src 'none'; sandbox"

const originalEnv = {
  ADMIN_PASSWORD_HASH: process.env.ADMIN_PASSWORD_HASH,
  SESSION_SECRET: process.env.SESSION_SECRET,
  TRUST_PROXY: process.env.TRUST_PROXY,
  NODE_ENV: process.env.NODE_ENV,
}

interface RequestOptions {
  method?: string
  body?: string | Uint8Array
  cookie?: string
  origin?: string | null
  headers?: Record<string, string>
  contentType?: string | null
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
  players: { id: number; name: string; isCaptain: boolean; sortOrder: number }[]
}

interface TeamListBody {
  teams: {
    id: number
    tournamentId: number
    name: string
    badgePath: string | null
  }[]
}

interface RawRequestOptions {
  method?: string
  body?: string | Uint8Array
  headers?: Record<string, string>
}

interface RawResponse {
  status: number
  headers: IncomingHttpHeaders
  body: Buffer
}

interface ImageColor {
  r: number
  g: number
  b: number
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

function rawRequest(
  path: string,
  options: RawRequestOptions = {},
  origin = baseUrl,
): Promise<RawResponse> {
  const { port } = new URL(origin)

  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port: Number(port),
        path,
        method: options.method ?? 'GET',
        headers: options.headers,
      },
      (response) => {
        const chunks: Buffer[] = []

        response.on('data', (chunk: Buffer) => {
          chunks.push(chunk)
        })
        response.on('end', () => {
          resolve({
            status: response.statusCode ?? 0,
            headers: response.headers,
            body: Buffer.concat(chunks),
          })
        })
      },
    )

    req.on('error', reject)

    if (options.body !== undefined) {
      req.write(options.body)
    }

    req.end()
  })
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

function expectNoStore(response: Response): void {
  expect(response.headers.get('cache-control')).toBe('no-store')
}

function expectRawNoStore(response: RawResponse): void {
  expect(response.headers['cache-control']).toBe('no-store')
}

function crestAdminPath(tournamentId: number | string, teamId: number | string): string {
  return `/api/admin/tournaments/${tournamentId}/teams/${teamId}/crest`
}

function uploadCrest(
  tournamentId: number | string,
  teamId: number | string,
  bytes: Uint8Array,
  contentType: string | null = 'image/png',
  options: Omit<RequestOptions, 'method' | 'body' | 'contentType'> = {},
): Promise<Response> {
  return adminRequest(crestAdminPath(tournamentId, teamId), {
    ...options,
    method: 'PUT',
    body: bytes,
    contentType,
  })
}

async function createPng(
  width = 64,
  height = 64,
  color: ImageColor = { r: 20, g: 120, b: 200 },
): Promise<Buffer> {
  return sharp({
    create: {
      width,
      height,
      channels: 4,
      background: { ...color, alpha: 1 },
    },
  })
    .png()
    .toBuffer()
}

async function createJpeg(
  width = 64,
  height = 64,
  color: ImageColor = { r: 20, g: 120, b: 200 },
): Promise<Buffer> {
  return sharp({
    create: {
      width,
      height,
      channels: 4,
      background: { ...color, alpha: 1 },
    },
  })
    .jpeg()
    .toBuffer()
}

function badgePathOf(team: TeamBody): string {
  if (team.badgePath === null) {
    throw new Error('Expected the team to have a badge path')
  }

  return team.badgePath
}

function revisionOf(tournamentId: number): number {
  const row = testDatabase.db
    .select({ revision: tournaments.revision })
    .from(tournaments)
    .where(eq(tournaments.id, tournamentId))
    .get()

  return row?.revision ?? -1
}

function crestRow(tournamentId: number, teamId: number) {
  return testDatabase.db
    .select()
    .from(teamCrests)
    .where(
      and(
        eq(teamCrests.tournamentId, tournamentId),
        eq(teamCrests.teamId, teamId),
      ),
    )
    .get()
}

function teamBadgePath(teamId: number): string | null | undefined {
  return testDatabase.db
    .select({ badgePath: teams.badgePath })
    .from(teams)
    .where(eq(teams.id, teamId))
    .get()?.badgePath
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
  router.get('/api/tournaments/:id/teams', publicListTeamsHandler)
  router.get('/api/tournaments/:id/teams/:teamId', publicGetTeamHandler)
  router.get('/api/tournaments/:id/crests/:file', publicGetCrestHandler)
  router.put(
    '/api/admin/tournaments/:id/teams/:teamId/crest',
    adminPutCrestHandler,
  )
  router.delete(
    '/api/admin/tournaments/:id/teams/:teamId/crest',
    adminDeleteCrestHandler,
  )
  router.delete(
    '/api/admin/tournaments/:id/teams/:teamId',
    adminDeleteTeamHandler,
  )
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
  testDatabase.db.delete(tournaments).run()
})

describe('admin crest upload and delivery', () => {
  it('uploads a PNG crest, serves exact WebP bytes and supports conditional requests', async () => {
    const tournament = seedTournament({ status: 'draft' })
    const team = seedTeam(tournament.id, { name: 'Equipo' })
    const png = await createPng(64, 64)
    const revisionBefore = revisionOf(tournament.id)

    const uploadResponse = await uploadCrest(
      tournament.id,
      team.id,
      png,
      'IMAGE/PNG; charset=binary',
    )

    expect(uploadResponse.status).toBe(200)
    expectNoStore(uploadResponse)

    const uploaded = (await uploadResponse.json()) as TeamBody
    const row = crestRow(tournament.id, team.id)

    if (row === undefined) {
      throw new Error('Expected the crest to be stored')
    }

    const expectedPath = `/api/tournaments/${tournament.id}/crests/${team.id}-${row.contentHash}.webp`

    expect(row.contentHash).toMatch(/^[0-9a-f]{16}$/)
    expect(uploaded).toMatchObject({
      id: team.id,
      tournamentId: tournament.id,
      name: 'Equipo',
      badgePath: expectedPath,
      players: [],
    })
    expect(teamBadgePath(team.id)).toBe(expectedPath)
    expect(revisionOf(tournament.id)).toBe(revisionBefore + 1)

    const publicTeam = await request(
      `/api/tournaments/${tournament.id}/teams/${team.id}`,
      { origin: null },
    )
    expect(publicTeam.status).toBe(404)

    const crestResponse = await request(expectedPath, { origin: null })
    expect(crestResponse.status).toBe(200)
    expect(crestResponse.headers.get('content-type')).toBe('image/webp')
    expect(crestResponse.headers.get('content-length')).toBe(
      String(row.data.byteLength),
    )
    expect(crestResponse.headers.get('x-content-type-options')).toBe('nosniff')
    expect(crestResponse.headers.get('content-security-policy')).toBe(CREST_CSP)
    expect(crestResponse.headers.get('cache-control')).toBe(CREST_CACHE_CONTROL)
    expect(crestResponse.headers.get('etag')).toBe(`"${row.contentHash}"`)

    const served = Buffer.from(await crestResponse.arrayBuffer())
    expect(served.equals(row.data)).toBe(true)
    expect(served.subarray(0, 4).toString('ascii')).toBe('RIFF')
    expect(served.subarray(8, 12).toString('ascii')).toBe('WEBP')

    const matchingEtag = await request(expectedPath, {
      origin: null,
      headers: { 'if-none-match': `"${row.contentHash}"` },
    })
    expect(matchingEtag.status).toBe(304)
    expect(matchingEtag.headers.get('etag')).toBe(`"${row.contentHash}"`)
    expect(matchingEtag.headers.get('cache-control')).toBe(CREST_CACHE_CONTROL)
    expect((await matchingEtag.arrayBuffer()).byteLength).toBe(0)

    const weakListEtag = await request(expectedPath, {
      origin: null,
      headers: { 'if-none-match': `W/"${row.contentHash}", "other"` },
    })
    expect(weakListEtag.status).toBe(304)

    const nonMatchingEtag = await request(expectedPath, {
      origin: null,
      headers: { 'if-none-match': '"other"' },
    })
    expect(nonMatchingEtag.status).toBe(200)
  })

  it('passes the uploaded badgePath unchanged through public team DTOs', async () => {
    const tournament = seedTournament({ status: 'in_progress' })
    const team = seedTeam(tournament.id, { name: 'Equipo' })
    const png = await createPng(48, 48)

    const uploadResponse = await uploadCrest(tournament.id, team.id, png)
    expect(uploadResponse.status).toBe(200)
    const uploaded = (await uploadResponse.json()) as TeamBody
    const expectedPath = badgePathOf(uploaded)

    const detailResponse = await request(
      `/api/tournaments/${tournament.id}/teams/${team.id}`,
      { origin: null },
    )
    expect(detailResponse.status).toBe(200)
    const detail = (await detailResponse.json()) as TeamBody
    expect(detail.badgePath).toBe(expectedPath)

    const listResponse = await request(
      `/api/tournaments/${tournament.id}/teams`,
      { origin: null },
    )
    expect(listResponse.status).toBe(200)
    const list = (await listResponse.json()) as TeamListBody
    expect(list.teams.find((item) => item.id === team.id)?.badgePath).toBe(
      expectedPath,
    )
  })

  it('replaces a crest with a new hash and invalidates the old URL', async () => {
    const tournament = seedTournament()
    const team = seedTeam(tournament.id, { name: 'Equipo' })
    const pngA = await createPng(64, 64, { r: 20, g: 120, b: 200 })
    const pngB = await createPng(64, 64, { r: 220, g: 40, b: 40 })

    const firstResponse = await uploadCrest(tournament.id, team.id, pngA)
    expect(firstResponse.status).toBe(200)
    const first = (await firstResponse.json()) as TeamBody
    const firstPath = badgePathOf(first)
    const firstRow = crestRow(tournament.id, team.id)

    if (firstRow === undefined) {
      throw new Error('Expected the first crest to be stored')
    }

    const revisionAfterFirst = revisionOf(tournament.id)
    const secondResponse = await uploadCrest(tournament.id, team.id, pngB)
    expect(secondResponse.status).toBe(200)

    const second = (await secondResponse.json()) as TeamBody
    const secondPath = badgePathOf(second)
    const secondRow = crestRow(tournament.id, team.id)

    if (secondRow === undefined) {
      throw new Error('Expected the replacement crest to be stored')
    }

    expect(secondRow.contentHash).not.toBe(firstRow.contentHash)
    expect(secondPath).not.toBe(firstPath)
    expect(secondPath).toBe(
      `/api/tournaments/${tournament.id}/crests/${team.id}-${secondRow.contentHash}.webp`,
    )
    expect(revisionOf(tournament.id)).toBe(revisionAfterFirst + 1)

    const newResponse = await request(secondPath, { origin: null })
    expect(newResponse.status).toBe(200)
    expect(Buffer.from(await newResponse.arrayBuffer()).equals(secondRow.data)).toBe(true)

    const oldResponse = await request(firstPath, { origin: null })
    expect(oldResponse.status).toBe(404)
    expectNoStore(oldResponse)
    expect(await oldResponse.json()).toEqual({ error: 'not_found' })
  })

  it('treats an identical re-upload as a no-op', async () => {
    const tournament = seedTournament()
    const team = seedTeam(tournament.id, { name: 'Equipo' })
    const png = await createPng(40, 40)

    const firstResponse = await uploadCrest(tournament.id, team.id, png)
    expect(firstResponse.status).toBe(200)
    const first = (await firstResponse.json()) as TeamBody
    const firstRow = crestRow(tournament.id, team.id)

    if (firstRow === undefined) {
      throw new Error('Expected the crest to be stored')
    }

    const revision = revisionOf(tournament.id)
    const updatedAt = firstRow.updatedAt

    const secondResponse = await uploadCrest(tournament.id, team.id, png)
    expect(secondResponse.status).toBe(200)
    const second = (await secondResponse.json()) as TeamBody

    expect(second.badgePath).toBe(first.badgePath)
    expect(revisionOf(tournament.id)).toBe(revision)
    expect(crestRow(tournament.id, team.id)?.updatedAt).toBe(updatedAt)
  })

  it('rejects unsupported, mismatched and SVG content with 415', async () => {
    const tournament = seedTournament()
    const team = seedTeam(tournament.id, { name: 'Equipo' })
    const png = await createPng(40, 40)
    const jpeg = await createJpeg(40, 40)
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>',
    )
    const revision = revisionOf(tournament.id)

    const cases: { bytes: Uint8Array; contentType: string | null }[] = [
      { bytes: png, contentType: 'image/gif' },
      { bytes: png, contentType: 'text/plain' },
      { bytes: png, contentType: null },
      { bytes: png, contentType: 'image/jpeg' },
      { bytes: jpeg, contentType: 'image/png' },
      { bytes: svg, contentType: 'image/svg+xml' },
      { bytes: svg, contentType: 'image/png' },
    ]

    for (const testCase of cases) {
      const response = await uploadCrest(
        tournament.id,
        team.id,
        testCase.bytes,
        testCase.contentType,
      )
      expect(response.status).toBe(415)
      expectNoStore(response)
      expect(await response.json()).toEqual({
        error: 'unsupported_image_type',
      })
    }

    expect(crestRow(tournament.id, team.id)).toBeUndefined()
    expect(teamBadgePath(team.id)).toBeNull()
    expect(revisionOf(tournament.id)).toBe(revision)
  })

  it('rejects corrupt, animated and oversized-dimension images with 400', async () => {
    const tournament = seedTournament()
    const team = seedTeam(tournament.id, { name: 'Equipo' })
    const validPng = await createPng(40, 40)
    const corrupt = Buffer.concat([
      validPng.subarray(0, 8),
      Buffer.from('not a png body'),
    ])
    const frameA = await createPng(20, 10)
    const frameB = await createPng(20, 10, { r: 255, g: 0, b: 0 })
    const animated = await sharp([frameA, frameB], {
      join: { animated: true },
    })
      .webp()
      .toBuffer()
    const wide = await createPng(4097, 8)
    const revision = revisionOf(tournament.id)

    const cases: { bytes: Uint8Array; contentType: string }[] = [
      { bytes: corrupt, contentType: 'image/png' },
      { bytes: animated, contentType: 'image/webp' },
      { bytes: wide, contentType: 'image/png' },
    ]

    for (const testCase of cases) {
      const response = await uploadCrest(
        tournament.id,
        team.id,
        testCase.bytes,
        testCase.contentType,
      )
      expect(response.status).toBe(400)
      expectNoStore(response)
      expect(await response.json()).toEqual({ error: 'invalid_image' })
    }

    expect(crestRow(tournament.id, team.id)).toBeUndefined()
    expect(teamBadgePath(team.id)).toBeNull()
    expect(revisionOf(tournament.id)).toBe(revision)
  })

  it('rejects missing and oversized Content-Length before reading with 413', async () => {
    const tournament = seedTournament()
    const team = seedTeam(tournament.id, { name: 'Equipo' })
    const path = crestAdminPath(tournament.id, team.id)
    const revision = revisionOf(tournament.id)

    const missingLength = await rawRequest(path, {
      method: 'PUT',
      body: await createPng(24, 24),
      headers: {
        origin: baseUrl,
        cookie: adminCookie,
        'content-type': 'image/png',
        connection: 'close',
      },
    })
    expect(missingLength.status).toBe(413)
    expectRawNoStore(missingLength)
    expect(JSON.parse(missingLength.body.toString('utf8'))).toEqual({
      error: 'image_too_large',
    })

    const oversizedLength = await rawRequest(path, {
      method: 'PUT',
      headers: {
        origin: baseUrl,
        cookie: adminCookie,
        'content-type': 'image/png',
        'content-length': String(CREST_MAX_INPUT_BYTES + 1),
        connection: 'close',
      },
    })
    expect(oversizedLength.status).toBe(413)
    expectRawNoStore(oversizedLength)
    expect(JSON.parse(oversizedLength.body.toString('utf8'))).toEqual({
      error: 'image_too_large',
    })

    expect(crestRow(tournament.id, team.id)).toBeUndefined()
    expect(revisionOf(tournament.id)).toBe(revision)
  })

  it('rejects a body larger than the declared length after reading with 413', async () => {
    const tournament = seedTournament()
    const team = seedTeam(tournament.id, { name: 'Equipo' })
    const overflowApp = createApp()
    const overflowRouter = createRouter()

    overflowRouter.put(
      '/api/admin/tournaments/:id/teams/:teamId/crest',
      adminPutCrestHandler,
    )
    overflowApp.use(adminGuard)
    overflowApp.use(async (event) => {
      event._requestBody = new Uint8Array(CREST_MAX_INPUT_BYTES + 1)
    })
    overflowApp.use(overflowRouter.handler)

    const overflowServer = createServer(toNodeListener(overflowApp))

    await new Promise<void>((resolve, reject) => {
      overflowServer.once('error', reject)
      overflowServer.listen(0, '127.0.0.1', () => resolve())
    })

    try {
      const address = overflowServer.address()

      if (address === null || typeof address === 'string') {
        throw new Error('The overflow test server did not expose a TCP port')
      }

      const overflowOrigin = `http://127.0.0.1:${address.port}`

      const response = await rawRequest(
        crestAdminPath(tournament.id, team.id),
        {
          method: 'PUT',
          headers: {
            origin: overflowOrigin,
            cookie: adminCookie,
            'content-type': 'image/png',
            'content-length': '0',
            connection: 'close',
          },
        },
        overflowOrigin,
      )

      expect(response.status).toBe(413)
      expectRawNoStore(response)
      expect(JSON.parse(response.body.toString('utf8'))).toEqual({
        error: 'image_too_large',
      })
    } finally {
      await new Promise<void>((resolve) => {
        overflowServer.close(() => resolve())
      })
    }

    expect(crestRow(tournament.id, team.id)).toBeUndefined()
  })

  it('rejects teams from another tournament on PUT, DELETE and GET without touching them', async () => {
    const tournamentA = seedTournament({ name: 'Torneo A', status: 'in_progress' })
    const tournamentB = seedTournament({ name: 'Torneo B', status: 'in_progress' })
    const teamA = seedTeam(tournamentA.id, { name: 'Equipo A' })
    const png = await createPng(40, 40)
    const revisionA = revisionOf(tournamentA.id)
    const revisionB = revisionOf(tournamentB.id)

    const putCross = await uploadCrest(tournamentB.id, teamA.id, png)
    expect(putCross.status).toBe(404)
    expectNoStore(putCross)
    expect(await putCross.json()).toEqual({ error: 'not_found' })

    const deleteCross = await adminRequest(
      crestAdminPath(tournamentB.id, teamA.id),
      { method: 'DELETE' },
    )
    expect(deleteCross.status).toBe(404)
    expectNoStore(deleteCross)
    expect(await deleteCross.json()).toEqual({ error: 'not_found' })

    expect(crestRow(tournamentA.id, teamA.id)).toBeUndefined()
    expect(crestRow(tournamentB.id, teamA.id)).toBeUndefined()
    expect(teamBadgePath(teamA.id)).toBeNull()
    expect(revisionOf(tournamentA.id)).toBe(revisionA)
    expect(revisionOf(tournamentB.id)).toBe(revisionB)

    const validResponse = await uploadCrest(tournamentA.id, teamA.id, png)
    expect(validResponse.status).toBe(200)
    const valid = (await validResponse.json()) as TeamBody
    const validPath = badgePathOf(valid)
    const row = crestRow(tournamentA.id, teamA.id)

    if (row === undefined) {
      throw new Error('Expected the crest to be stored')
    }

    const getCross = await request(
      `/api/tournaments/${tournamentB.id}/crests/${teamA.id}-${row.contentHash}.webp`,
      { origin: null },
    )
    expect(getCross.status).toBe(404)
    expectNoStore(getCross)
    expect(await getCross.json()).toEqual({ error: 'not_found' })

    const deleteCrossAfterUpload = await adminRequest(
      crestAdminPath(tournamentB.id, teamA.id),
      { method: 'DELETE' },
    )
    expect(deleteCrossAfterUpload.status).toBe(404)
    expect(crestRow(tournamentA.id, teamA.id)).toBeDefined()

    const stillServed = await request(validPath, { origin: null })
    expect(stillServed.status).toBe(200)
  })

  it('returns 404 for invented, uppercase and traversal-shaped file names', async () => {
    const tournament = seedTournament()
    const team = seedTeam(tournament.id, { name: 'Equipo' })
    const png = await createPng(40, 40)
    const uploadResponse = await uploadCrest(tournament.id, team.id, png)
    expect(uploadResponse.status).toBe(200)
    const row = crestRow(tournament.id, team.id)

    if (row === undefined) {
      throw new Error('Expected the crest to be stored')
    }

    const hash = row.contentHash
    const invented = hash === 'ffffffffffffffff' ? '0000000000000000' : 'ffffffffffffffff'
    const base = `/api/tournaments/${tournament.id}/crests`
    const variants = [
      `${base}/${team.id}-${invented}.webp`,
      `${base}/${team.id}-${hash.toUpperCase()}.webp`,
      `${base}/${team.id}-${hash}.WEBP`,
      `${base}/0${team.id}-${hash}.webp`,
      `${base}/${team.id}-${hash}.webp%2F..`,
      `${base}/..%2F${team.id}-${hash}.webp`,
      `${base}/${team.id}-${hash}.webp..`,
      `${base}/${team.id}-${hash}`,
      `${base}/${team.id}-${hash}-extra.webp`,
    ]

    for (const path of variants) {
      const response = await request(path, { origin: null })
      expect(response.status).toBe(404)
      expectNoStore(response)
      expect(await response.json()).toEqual({ error: 'not_found' })
    }
  })

  it('deletes a crest idempotently and leaves legacy badge paths untouched', async () => {
    const tournament = seedTournament()
    const team = seedTeam(tournament.id, { name: 'Equipo' })
    const png = await createPng(40, 40)
    const uploadResponse = await uploadCrest(tournament.id, team.id, png)
    expect(uploadResponse.status).toBe(200)
    const uploaded = (await uploadResponse.json()) as TeamBody
    const crestPath = badgePathOf(uploaded)
    const revisionAfterUpload = revisionOf(tournament.id)

    const deleteResponse = await adminRequest(
      crestAdminPath(tournament.id, team.id),
      { method: 'DELETE' },
    )
    expect(deleteResponse.status).toBe(200)
    expectNoStore(deleteResponse)
    const removed = (await deleteResponse.json()) as TeamBody
    expect(removed.badgePath).toBeNull()
    expect(crestRow(tournament.id, team.id)).toBeUndefined()
    expect(revisionOf(tournament.id)).toBe(revisionAfterUpload + 1)

    const missingResponse = await request(crestPath, { origin: null })
    expect(missingResponse.status).toBe(404)
    expectNoStore(missingResponse)

    const revisionAfterDelete = revisionOf(tournament.id)
    const secondDelete = await adminRequest(
      crestAdminPath(tournament.id, team.id),
      { method: 'DELETE' },
    )
    expect(secondDelete.status).toBe(200)
    expectNoStore(secondDelete)
    const unchanged = (await secondDelete.json()) as TeamBody
    expect(unchanged.badgePath).toBeNull()
    expect(revisionOf(tournament.id)).toBe(revisionAfterDelete)

    const legacyTeam = seedTeam(tournament.id, { name: 'Equipo legado' })
    testDatabase.db
      .update(teams)
      .set({ badgePath: '/escudos/equipo.webp' })
      .where(eq(teams.id, legacyTeam.id))
      .run()
    const legacyRevision = revisionOf(tournament.id)

    const legacyDelete = await adminRequest(
      crestAdminPath(tournament.id, legacyTeam.id),
      { method: 'DELETE' },
    )
    expect(legacyDelete.status).toBe(200)
    expectNoStore(legacyDelete)
    const legacyBody = (await legacyDelete.json()) as TeamBody
    expect(legacyBody.badgePath).toBe('/escudos/equipo.webp')
    expect(teamBadgePath(legacyTeam.id)).toBe('/escudos/equipo.webp')
    expect(revisionOf(tournament.id)).toBe(legacyRevision)
  })

  it('applies origin checks before session checks and marks admin responses no-store', async () => {
    const tournament = seedTournament()
    const team = seedTeam(tournament.id, { name: 'Equipo' })
    const path = crestAdminPath(tournament.id, team.id)
    const png = await createPng(24, 24)

    for (const method of ['PUT', 'DELETE'] as const) {
      const body = method === 'PUT' ? png : undefined
      const contentType = method === 'PUT' ? 'image/png' : undefined

      const forbidden = await request(path, {
        method,
        body,
        contentType,
        origin: 'https://other.example.invalid',
      })
      expect(forbidden.status).toBe(403)
      expectNoStore(forbidden)
      expect(await forbidden.json()).toEqual({ error: 'forbidden_origin' })

      const unauthorized = await request(path, {
        method,
        body,
        contentType,
      })
      expect(unauthorized.status).toBe(401)
      expectNoStore(unauthorized)
      expect(await unauthorized.json()).toEqual({ error: 'unauthorized' })
    }

    const foreignWithSession = await adminRequest(path, {
      method: 'DELETE',
      origin: 'https://other.example.invalid',
    })
    expect(foreignWithSession.status).toBe(403)
    expectNoStore(foreignWithSession)
    expect(await foreignWithSession.json()).toEqual({
      error: 'forbidden_origin',
    })
  })

  it('returns 404 once the team or tournament is deleted', async () => {
    const teamTournament = seedTournament({ name: 'Con equipo' })
    const team = seedTeam(teamTournament.id, { name: 'Equipo' })
    const png = await createPng(32, 32)

    const uploadTeamResponse = await uploadCrest(teamTournament.id, team.id, png)
    expect(uploadTeamResponse.status).toBe(200)
    const uploadedTeam = (await uploadTeamResponse.json()) as TeamBody
    const teamCrestPath = badgePathOf(uploadedTeam)

    const deleteTeamResponse = await adminRequest(
      `/api/admin/tournaments/${teamTournament.id}/teams/${team.id}`,
      { method: 'DELETE' },
    )
    expect(deleteTeamResponse.status).toBe(200)
    expectNoStore(deleteTeamResponse)

    const afterTeamDelete = await request(teamCrestPath, { origin: null })
    expect(afterTeamDelete.status).toBe(404)
    expectNoStore(afterTeamDelete)
    expect(await afterTeamDelete.json()).toEqual({ error: 'not_found' })

    const tournament = seedTournament({ name: 'Con torneo' })
    const tournamentTeam = seedTeam(tournament.id, { name: 'Equipo' })
    const uploadTournamentResponse = await uploadCrest(
      tournament.id,
      tournamentTeam.id,
      png,
    )
    expect(uploadTournamentResponse.status).toBe(200)
    const uploadedTournamentTeam = (await uploadTournamentResponse.json()) as TeamBody
    const tournamentCrestPath = badgePathOf(uploadedTournamentTeam)

    const deleteTournamentResponse = await adminRequest(
      `/api/admin/tournaments/${tournament.id}`,
      {
        method: 'DELETE',
        body: JSON.stringify({ confirmName: tournament.name }),
      },
    )
    expect(deleteTournamentResponse.status).toBe(200)
    expectNoStore(deleteTournamentResponse)

    const afterTournamentDelete = await request(tournamentCrestPath, {
      origin: null,
    })
    expect(afterTournamentDelete.status).toBe(404)
    expectNoStore(afterTournamentDelete)
    expect(await afterTournamentDelete.json()).toEqual({ error: 'not_found' })
  })

  it('returns invalid_id for non-positive route ids and 404 for missing teams', async () => {
    const tournament = seedTournament()
    const team = seedTeam(tournament.id, { name: 'Equipo' })
    const png = await createPng(24, 24)

    const invalidTargets: [number | string, number | string][] = [
      ['abc', team.id],
      [tournament.id, '0'],
    ]

    for (const [tournamentId, teamId] of invalidTargets) {
      const putResponse = await uploadCrest(tournamentId, teamId, png)
      expect(putResponse.status).toBe(400)
      expectNoStore(putResponse)
      expect(await putResponse.json()).toEqual({ error: 'invalid_id' })

      const deleteResponse = await adminRequest(
        crestAdminPath(tournamentId, teamId),
        { method: 'DELETE' },
      )
      expect(deleteResponse.status).toBe(400)
      expectNoStore(deleteResponse)
      expect(await deleteResponse.json()).toEqual({ error: 'invalid_id' })
    }

    const missingTeamPut = await uploadCrest(tournament.id, MISSING_ID, png)
    expect(missingTeamPut.status).toBe(404)
    expectNoStore(missingTeamPut)
    expect(await missingTeamPut.json()).toEqual({ error: 'not_found' })

    const missingTournamentPut = await uploadCrest(MISSING_ID, team.id, png)
    expect(missingTournamentPut.status).toBe(404)
    expectNoStore(missingTournamentPut)
    expect(await missingTournamentPut.json()).toEqual({ error: 'not_found' })
  })
})
