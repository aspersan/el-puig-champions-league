import { createServer, type Server } from 'node:http'
import { count, eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp, createRouter, toNodeListener } from 'h3'
import loginHandler from '../server/api/admin/login.post'
import adminDeleteGroupHandler from '../server/api/admin/tournaments/[id]/groups/[groupId].delete'
import adminPatchGroupHandler from '../server/api/admin/tournaments/[id]/groups/[groupId].patch'
import adminPreviewDrawHandler from '../server/api/admin/tournaments/[id]/groups/draw/preview.post'
import adminApplyDrawHandler from '../server/api/admin/tournaments/[id]/groups/draw/index.post'
import adminListGroupsHandler from '../server/api/admin/tournaments/[id]/groups/index.get'
import adminCreateGroupHandler from '../server/api/admin/tournaments/[id]/groups/index.post'
import adminPutTeamGroupHandler from '../server/api/admin/tournaments/[id]/teams/[teamId]/group.put'
import publicListGroupsHandler from '../server/api/tournaments/[id]/groups/index.get'
import {
  groups,
  matches,
  teams,
  tournaments,
} from '../server/database/schema'
import {
  createGroup,
  listGroups,
  type GroupDto,
  type GroupListDto,
} from '../server/services/groups'
import { createTeam, type TeamDto } from '../server/services/teams'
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

interface GroupTeamBody {
  id: number
  name: string
  shirtColor: string | null
  badgePath: string | null
}

interface GroupBody {
  id: number
  tournamentId: number
  name: string
  sortOrder: number
  teams: GroupTeamBody[]
}

interface GroupListBody {
  groups: GroupBody[]
  unassignedTeams: GroupTeamBody[]
}

interface DrawAssignmentBody {
  groupId: number
  teamIds: number[]
}

interface DrawPreviewBody {
  assignments: DrawAssignmentBody[]
}

interface MatchOptions {
  stage?: 'group' | 'quarterfinal' | 'semifinal' | 'third_place' | 'final'
  groupId?: number | null
  roundNumber?: number | null
  homeTeamId?: number | null
  awayTeamId?: number | null
  matchOrder?: number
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

function seedGroup(
  tournamentId: number,
  overrides: Record<string, unknown> = {},
): GroupDto {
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
): TeamDto {
  const input = teamCreateSchema.parse({ name: 'Equipo', ...overrides })
  const result = createTeam(testDatabase.db, tournamentId, input)

  if (result.status !== 'created') {
    throw new Error(`Expected the team to be created, got ${result.status}`)
  }

  return result.team
}

function insertMatch(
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
    })
    .returning({ id: matches.id })
    .get()

  if (row === undefined) {
    throw new Error('Expected the match to be inserted')
  }

  return row.id
}

function setTeamGroup(teamId: number, groupId: number | null): void {
  testDatabase.db
    .update(teams)
    .set({ groupId })
    .where(eq(teams.id, teamId))
    .run()
}

function getTeamGroupId(teamId: number): number | null {
  const row = testDatabase.db
    .select({ groupId: teams.groupId })
    .from(teams)
    .where(eq(teams.id, teamId))
    .get()

  return row?.groupId ?? null
}

function countGroups(): number {
  return (
    testDatabase.db
      .select({ value: count() })
      .from(groups)
      .get()?.value ?? 0
  )
}

function countMatches(tournamentId: number): number {
  return (
    testDatabase.db
      .select({ value: count() })
      .from(matches)
      .where(eq(matches.tournamentId, tournamentId))
      .get()?.value ?? 0
  )
}

function groupSnapshot(tournamentId: number): GroupListDto {
  return listGroups(testDatabase.db, tournamentId)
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

function expectIssuePaths(body: unknown, expectedPaths: string[]): void {
  const paths = expectIssues(body).map((issue) => issue.path)

  for (const expectedPath of expectedPaths) {
    expect(paths).toContain(expectedPath)
  }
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
  router.get('/api/tournaments/:id/groups', publicListGroupsHandler)
  router.get('/api/admin/tournaments/:id/groups', adminListGroupsHandler)
  router.post('/api/admin/tournaments/:id/groups', adminCreateGroupHandler)
  // Dynamic group routes are registered before the static draw routes on purpose.
  router.patch(
    '/api/admin/tournaments/:id/groups/:groupId',
    adminPatchGroupHandler,
  )
  router.delete(
    '/api/admin/tournaments/:id/groups/:groupId',
    adminDeleteGroupHandler,
  )
  router.post(
    '/api/admin/tournaments/:id/groups/draw/preview',
    adminPreviewDrawHandler,
  )
  router.post(
    '/api/admin/tournaments/:id/groups/draw',
    adminApplyDrawHandler,
  )
  router.put(
    '/api/admin/tournaments/:id/teams/:teamId/group',
    adminPutTeamGroupHandler,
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

describe('admin group guard', () => {
  it('protects the seven admin routes and serves the list with a valid session', async () => {
    const tournament = seedTournament()
    const group = seedGroup(tournament.id, { name: 'Grupo A' })
    const team = seedTeam(tournament.id, { name: 'Equipo' })
    const groupsPath = `/api/admin/tournaments/${tournament.id}/groups`

    const unauthorizedRequests: Array<{
      method: string
      path: string
      body?: string
    }> = [
      { method: 'GET', path: groupsPath },
      {
        method: 'POST',
        path: groupsPath,
        body: JSON.stringify({ name: 'Sin cookie' }),
      },
      {
        method: 'PATCH',
        path: `${groupsPath}/${group.id}`,
        body: JSON.stringify({ name: 'Sin cookie' }),
      },
      { method: 'DELETE', path: `${groupsPath}/${group.id}` },
      {
        method: 'PUT',
        path: `/api/admin/tournaments/${tournament.id}/teams/${team.id}/group`,
        body: JSON.stringify({ groupId: group.id }),
      },
      { method: 'POST', path: `${groupsPath}/draw/preview` },
      {
        method: 'POST',
        path: `${groupsPath}/draw`,
        body: JSON.stringify({ assignments: [] }),
      },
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

    const listResponse = await adminRequest(groupsPath)
    expect(listResponse.status).toBe(200)
    const list = (await listResponse.json()) as GroupListBody
    expect(list.groups.map((entry) => entry.id)).toContain(group.id)
  })
})

describe('origin checks', () => {
  it('rejects group and draw mutations from a foreign origin without changing the database', async () => {
    const tournament = seedTournament()
    const groupA = seedGroup(tournament.id, { name: 'Grupo A' })
    const groupB = seedGroup(tournament.id, { name: 'Grupo B' })
    const teamA = seedTeam(tournament.id, { name: 'Equipo A' })
    const teamB = seedTeam(tournament.id, { name: 'Equipo B' })
    setTeamGroup(teamA.id, groupA.id)
    setTeamGroup(teamB.id, groupB.id)

    const groupsPath = `/api/admin/tournaments/${tournament.id}/groups`
    const before = groupSnapshot(tournament.id)
    const swappingAssignments = [
      { groupId: groupA.id, teamIds: [teamB.id] },
      { groupId: groupB.id, teamIds: [teamA.id] },
    ]

    const responses = [
      await adminRequest(groupsPath, {
        method: 'POST',
        body: JSON.stringify({ name: 'Intruso' }),
        origin: FOREIGN_ORIGIN,
      }),
      await adminRequest(`${groupsPath}/${groupA.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: 'Cambiado' }),
        origin: FOREIGN_ORIGIN,
      }),
      await adminRequest(`${groupsPath}/${groupA.id}`, {
        method: 'DELETE',
        origin: FOREIGN_ORIGIN,
      }),
      await adminRequest(
        `/api/admin/tournaments/${tournament.id}/teams/${teamA.id}/group`,
        {
          method: 'PUT',
          body: JSON.stringify({ groupId: groupB.id }),
          origin: FOREIGN_ORIGIN,
        },
      ),
      await adminRequest(`${groupsPath}/draw/preview`, {
        method: 'POST',
        origin: FOREIGN_ORIGIN,
      }),
      await adminRequest(`${groupsPath}/draw`, {
        method: 'POST',
        body: JSON.stringify({ assignments: swappingAssignments }),
        origin: FOREIGN_ORIGIN,
      }),
    ]

    for (const response of responses) {
      expect(response.status).toBe(403)
      expect(await response.json()).toEqual({ error: 'forbidden_origin' })
      expectNoStore(response)
    }

    expect(groupSnapshot(tournament.id)).toEqual(before)
    expect(getTeamGroupId(teamA.id)).toBe(groupA.id)
    expect(getTeamGroupId(teamB.id)).toBe(groupB.id)
  })
})

describe('cache headers', () => {
  it('sets Cache-Control no-store on public and admin responses', async () => {
    const tournament = seedTournament({ status: 'in_progress' })
    const group = seedGroup(tournament.id, { name: 'Grupo A' })
    const team = seedTeam(tournament.id, { name: 'Equipo' })
    const draft = seedTournament({ name: 'Borrador', status: 'draft' })
    seedGroup(draft.id, { name: 'Grupo oculto' })
    const groupsPath = `/api/admin/tournaments/${tournament.id}/groups`

    const publicOk = await request(
      `/api/tournaments/${tournament.id}/groups`,
      { origin: null },
    )
    expect(publicOk.status).toBe(200)
    expectNoStore(publicOk)

    const publicMissing = await request(
      `/api/tournaments/${MISSING_ID}/groups`,
      { origin: null },
    )
    expect(publicMissing.status).toBe(404)
    expectNoStore(publicMissing)

    const publicDraft = await request(
      `/api/tournaments/${draft.id}/groups`,
      { origin: null },
    )
    expect(publicDraft.status).toBe(404)
    expectNoStore(publicDraft)

    const publicInvalidId = await request('/api/tournaments/abc/groups', {
      origin: null,
    })
    expect(publicInvalidId.status).toBe(400)
    expectNoStore(publicInvalidId)

    const adminList = await adminRequest(groupsPath)
    expect(adminList.status).toBe(200)
    expectNoStore(adminList)

    const adminCreate = await adminRequest(groupsPath, {
      method: 'POST',
      body: JSON.stringify({ name: 'Grupo B' }),
    })
    expect(adminCreate.status).toBe(201)
    expectNoStore(adminCreate)

    const adminRename = await adminRequest(`${groupsPath}/${group.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ name: 'Grupo A2' }),
    })
    expect(adminRename.status).toBe(200)
    expectNoStore(adminRename)

    const adminAssign = await adminRequest(
      `/api/admin/tournaments/${tournament.id}/teams/${team.id}/group`,
      { method: 'PUT', body: JSON.stringify({ groupId: group.id }) },
    )
    expect(adminAssign.status).toBe(200)
    expectNoStore(adminAssign)

    const adminDuplicate = await adminRequest(groupsPath, {
      method: 'POST',
      body: JSON.stringify({ name: 'Grupo A2' }),
    })
    expect(adminDuplicate.status).toBe(409)
    expectNoStore(adminDuplicate)

    const adminInvalidBody = await adminRequest(groupsPath, {
      method: 'POST',
      body: JSON.stringify({ name: '' }),
    })
    expect(adminInvalidBody.status).toBe(400)
    expectNoStore(adminInvalidBody)

    const adminMissing = await adminRequest(
      `/api/admin/tournaments/${MISSING_ID}/groups`,
    )
    expect(adminMissing.status).toBe(404)
    expectNoStore(adminMissing)

    const adminUnauthorized = await request(groupsPath)
    expect(adminUnauthorized.status).toBe(401)
    expectNoStore(adminUnauthorized)
  })
})

describe('admin group listing', () => {
  it('lists draft groups ordered by sort order and unassigned teams by name', async () => {
    const tournament = seedTournament({ status: 'draft' })
    const firstGroup = seedGroup(tournament.id, { name: 'Grupo Alfa' })
    const secondGroup = seedGroup(tournament.id, { name: 'Grupo Beta' })
    const thirdGroup = seedGroup(tournament.id, { name: 'Grupo Gamma' })

    testDatabase.db
      .update(groups)
      .set({ sortOrder: 2 })
      .where(eq(groups.id, firstGroup.id))
      .run()
    testDatabase.db
      .update(groups)
      .set({ sortOrder: 1 })
      .where(eq(groups.id, secondGroup.id))
      .run()
    testDatabase.db
      .update(groups)
      .set({ sortOrder: 1 })
      .where(eq(groups.id, thirdGroup.id))
      .run()

    const zeta = seedTeam(tournament.id, { name: 'Zeta' })
    const alfa = seedTeam(tournament.id, { name: 'Alfa' })
    const beta = seedTeam(tournament.id, { name: 'Beta' })
    const mu = seedTeam(tournament.id, { name: 'Mu' })
    const omega = seedTeam(tournament.id, { name: 'Omega' })
    setTeamGroup(zeta.id, secondGroup.id)
    setTeamGroup(alfa.id, secondGroup.id)
    setTeamGroup(beta.id, firstGroup.id)

    const response = await adminRequest(
      `/api/admin/tournaments/${tournament.id}/groups`,
    )
    expect(response.status).toBe(200)
    expectNoStore(response)

    const list = (await response.json()) as GroupListBody
    expect(list.groups.map((entry) => entry.id)).toEqual([
      secondGroup.id,
      thirdGroup.id,
      firstGroup.id,
    ])
    expect(list.groups.map((entry) => entry.name)).toEqual([
      'Grupo Beta',
      'Grupo Gamma',
      'Grupo Alfa',
    ])
    expect(list.groups[0]?.teams.map((entry) => entry.id)).toEqual([
      alfa.id,
      zeta.id,
    ])
    expect(list.groups[1]?.teams).toEqual([])
    expect(list.groups[2]?.teams.map((entry) => entry.id)).toEqual([
      beta.id,
    ])
    expect(list.unassignedTeams.map((entry) => entry.id)).toEqual([
      mu.id,
      omega.id,
    ])

    const missingResponse = await adminRequest(
      `/api/admin/tournaments/${MISSING_ID}/groups`,
    )
    expect(missingResponse.status).toBe(404)
    expect(await missingResponse.json()).toEqual({ error: 'not_found' })
    expectNoStore(missingResponse)
  })
})

describe('admin group creation', () => {
  it('normalizes names and assigns increasing sort orders', async () => {
    const tournament = seedTournament()
    const groupsPath = `/api/admin/tournaments/${tournament.id}/groups`

    const firstResponse = await adminRequest(groupsPath, {
      method: 'POST',
      body: JSON.stringify({ name: '  Grupo   A  ' }),
    })
    expect(firstResponse.status).toBe(201)
    expectNoStore(firstResponse)

    const first = (await firstResponse.json()) as GroupBody
    expect(first).toMatchObject({
      tournamentId: tournament.id,
      name: 'Grupo A',
      sortOrder: 1,
      teams: [],
    })

    const secondResponse = await adminRequest(groupsPath, {
      method: 'POST',
      body: JSON.stringify({ name: 'Grupo B' }),
    })
    expect(secondResponse.status).toBe(201)

    const second = (await secondResponse.json()) as GroupBody
    expect(second).toMatchObject({
      tournamentId: tournament.id,
      name: 'Grupo B',
      sortOrder: 2,
      teams: [],
    })
  })

  it('rejects duplicate names ignoring case and spacing but allows them in another tournament', async () => {
    const tournamentA = seedTournament({ name: 'Torneo A' })
    const tournamentB = seedTournament({ name: 'Torneo B' })
    const groupsPathA = `/api/admin/tournaments/${tournamentA.id}/groups`
    const groupsPathB = `/api/admin/tournaments/${tournamentB.id}/groups`

    seedGroup(tournamentA.id, { name: 'Grupo A' })

    const duplicateResponse = await adminRequest(groupsPathA, {
      method: 'POST',
      body: JSON.stringify({ name: '  grupo   a  ' }),
    })
    expect(duplicateResponse.status).toBe(409)
    expect(await duplicateResponse.json()).toEqual({
      error: 'duplicate_name',
    })

    const list = groupSnapshot(tournamentA.id)
    expect(list.groups).toHaveLength(1)

    const otherTournamentResponse = await adminRequest(groupsPathB, {
      method: 'POST',
      body: JSON.stringify({ name: 'Grupo A' }),
    })
    expect(otherTournamentResponse.status).toBe(201)
  })

  it('returns not_found for a missing tournament and creates nothing', async () => {
    const tournament = seedTournament()
    const before = countGroups()

    const response = await adminRequest(
      `/api/admin/tournaments/${MISSING_ID}/groups`,
      { method: 'POST', body: JSON.stringify({ name: 'Grupo nuevo' }) },
    )
    expect(response.status).toBe(404)
    expect(await response.json()).toEqual({ error: 'not_found' })
    expectNoStore(response)
    expect(countGroups()).toBe(before)
    expect(groupSnapshot(tournament.id).groups).toEqual([])
  })
})

describe('admin group updates and deletion', () => {
  it('renames groups keeping their teams and allows capitalization-only changes', async () => {
    const tournament = seedTournament()
    const group = seedGroup(tournament.id, { name: 'Grupo A' })
    const firstTeam = seedTeam(tournament.id, { name: 'Equipo A' })
    const secondTeam = seedTeam(tournament.id, { name: 'Equipo B' })
    setTeamGroup(firstTeam.id, group.id)
    setTeamGroup(secondTeam.id, group.id)

    const renameResponse = await adminRequest(
      `/api/admin/tournaments/${tournament.id}/groups/${group.id}`,
      { method: 'PATCH', body: JSON.stringify({ name: 'GRUPO a' }) },
    )
    expect(renameResponse.status).toBe(200)
    expectNoStore(renameResponse)

    const renamed = (await renameResponse.json()) as GroupBody
    expect(renamed.name).toBe('GRUPO a')
    expect(renamed.teams.map((team) => team.id)).toEqual([
      firstTeam.id,
      secondTeam.id,
    ])

    const secondRenameResponse = await adminRequest(
      `/api/admin/tournaments/${tournament.id}/groups/${group.id}`,
      { method: 'PATCH', body: JSON.stringify({ name: 'Grupo Renombrado' }) },
    )
    expect(secondRenameResponse.status).toBe(200)
    const secondRenamed = (await secondRenameResponse.json()) as GroupBody
    expect(secondRenamed.name).toBe('Grupo Renombrado')
    expect(secondRenamed.teams.map((team) => team.id)).toEqual([
      firstTeam.id,
      secondTeam.id,
    ])
  })

  it('rejects duplicate renames without changing the name', async () => {
    const tournament = seedTournament()
    seedGroup(tournament.id, { name: 'Grupo A' })
    const groupB = seedGroup(tournament.id, { name: 'Grupo B' })

    const response = await adminRequest(
      `/api/admin/tournaments/${tournament.id}/groups/${groupB.id}`,
      { method: 'PATCH', body: JSON.stringify({ name: ' grupo   a ' }) },
    )
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ error: 'duplicate_name' })

    const list = groupSnapshot(tournament.id)
    expect(list.groups.find((entry) => entry.id === groupB.id)?.name).toBe(
      'Grupo B',
    )
  })

  it('returns not_found for foreign or missing groups and keeps foreign groups intact', async () => {
    const tournamentA = seedTournament({ name: 'Torneo A' })
    const tournamentB = seedTournament({ name: 'Torneo B' })
    const group = seedGroup(tournamentA.id, { name: 'Grupo A' })
    const before = groupSnapshot(tournamentA.id)
    const foreignPath = `/api/admin/tournaments/${tournamentB.id}/groups/${group.id}`
    const missingPathA = `/api/admin/tournaments/${tournamentA.id}/groups/${MISSING_ID}`

    const foreignPatch = await adminRequest(foreignPath, {
      method: 'PATCH',
      body: JSON.stringify({ name: 'Cambiado' }),
    })
    expect(foreignPatch.status).toBe(404)
    expect(await foreignPatch.json()).toEqual({ error: 'not_found' })

    const foreignDelete = await adminRequest(foreignPath, {
      method: 'DELETE',
    })
    expect(foreignDelete.status).toBe(404)
    expect(await foreignDelete.json()).toEqual({ error: 'not_found' })

    const missingPatch = await adminRequest(missingPathA, {
      method: 'PATCH',
      body: JSON.stringify({ name: 'Cambiado' }),
    })
    expect(missingPatch.status).toBe(404)
    expect(await missingPatch.json()).toEqual({ error: 'not_found' })

    const missingDelete = await adminRequest(missingPathA, {
      method: 'DELETE',
    })
    expect(missingDelete.status).toBe(404)
    expect(await missingDelete.json()).toEqual({ error: 'not_found' })

    expect(groupSnapshot(tournamentA.id)).toEqual(before)
  })

  it('deletes a group leaving its teams unassigned and returns not_found afterwards', async () => {
    const tournament = seedTournament()
    const group = seedGroup(tournament.id, { name: 'Grupo A' })
    const firstTeam = seedTeam(tournament.id, { name: 'Equipo A' })
    const secondTeam = seedTeam(tournament.id, { name: 'Equipo B' })
    setTeamGroup(firstTeam.id, group.id)
    setTeamGroup(secondTeam.id, group.id)
    const path = `/api/admin/tournaments/${tournament.id}/groups/${group.id}`

    const deleteResponse = await adminRequest(path, { method: 'DELETE' })
    expect(deleteResponse.status).toBe(200)
    expect(await deleteResponse.json()).toEqual({ ok: true })
    expectNoStore(deleteResponse)

    const list = groupSnapshot(tournament.id)
    expect(list.groups).toEqual([])
    expect(list.unassignedTeams.map((team) => team.id)).toEqual([
      firstTeam.id,
      secondTeam.id,
    ])
    expect(getTeamGroupId(firstTeam.id)).toBeNull()
    expect(getTeamGroupId(secondTeam.id)).toBeNull()

    const secondDelete = await adminRequest(path, { method: 'DELETE' })
    expect(secondDelete.status).toBe(404)
    expect(await secondDelete.json()).toEqual({ error: 'not_found' })
  })

  it('rejects deleting a group with a group-stage match without changing anything', async () => {
    const tournament = seedTournament()
    const group = seedGroup(tournament.id, { name: 'Grupo A' })
    const firstTeam = seedTeam(tournament.id, { name: 'Equipo A' })
    const secondTeam = seedTeam(tournament.id, { name: 'Equipo B' })
    setTeamGroup(firstTeam.id, group.id)
    setTeamGroup(secondTeam.id, group.id)
    insertMatch(tournament.id, {
      stage: 'group',
      groupId: group.id,
      homeTeamId: firstTeam.id,
      awayTeamId: secondTeam.id,
    })
    const before = groupSnapshot(tournament.id)
    const beforeMatches = countMatches(tournament.id)

    const response = await adminRequest(
      `/api/admin/tournaments/${tournament.id}/groups/${group.id}`,
      { method: 'DELETE' },
    )
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({
      error: 'group_has_matches',
    })

    expect(groupSnapshot(tournament.id)).toEqual(before)
    expect(countMatches(tournament.id)).toBe(beforeMatches)
    expect(getTeamGroupId(firstTeam.id)).toBe(group.id)
    expect(getTeamGroupId(secondTeam.id)).toBe(group.id)
  })
})

describe('team group assignment', () => {
  it('assigns, keeps idempotent, moves and unassigns a team', async () => {
    const tournament = seedTournament()
    const firstGroup = seedGroup(tournament.id, { name: 'Grupo A' })
    const secondGroup = seedGroup(tournament.id, { name: 'Grupo B' })
    const team = seedTeam(tournament.id, { name: 'Equipo' })
    const path = `/api/admin/tournaments/${tournament.id}/teams/${team.id}/group`

    const assignResponse = await adminRequest(path, {
      method: 'PUT',
      body: JSON.stringify({ groupId: firstGroup.id }),
    })
    expect(assignResponse.status).toBe(200)
    expect(await assignResponse.json()).toEqual({ ok: true })
    expectNoStore(assignResponse)
    expect(getTeamGroupId(team.id)).toBe(firstGroup.id)

    const sameResponse = await adminRequest(path, {
      method: 'PUT',
      body: JSON.stringify({ groupId: firstGroup.id }),
    })
    expect(sameResponse.status).toBe(200)
    expect(getTeamGroupId(team.id)).toBe(firstGroup.id)

    const moveResponse = await adminRequest(path, {
      method: 'PUT',
      body: JSON.stringify({ groupId: secondGroup.id }),
    })
    expect(moveResponse.status).toBe(200)
    expect(getTeamGroupId(team.id)).toBe(secondGroup.id)

    const unassignResponse = await adminRequest(path, {
      method: 'PUT',
      body: JSON.stringify({ groupId: null }),
    })
    expect(unassignResponse.status).toBe(200)
    expect(getTeamGroupId(team.id)).toBeNull()

    const list = groupSnapshot(tournament.id)
    expect(list.unassignedTeams.map((entry) => entry.id)).toEqual([team.id])
    expect(list.groups.every((entry) => entry.teams.length === 0)).toBe(true)
  })

  it('returns team_not_found and group_not_found for foreign or missing resources', async () => {
    const tournamentA = seedTournament({ name: 'Torneo A' })
    const tournamentB = seedTournament({ name: 'Torneo B' })
    const groupA = seedGroup(tournamentA.id, { name: 'Grupo A' })
    const groupB = seedGroup(tournamentB.id, { name: 'Grupo B' })
    const teamA = seedTeam(tournamentA.id, { name: 'Equipo A' })

    const foreignTeamResponse = await adminRequest(
      `/api/admin/tournaments/${tournamentB.id}/teams/${teamA.id}/group`,
      { method: 'PUT', body: JSON.stringify({ groupId: groupB.id }) },
    )
    expect(foreignTeamResponse.status).toBe(404)
    expect(await foreignTeamResponse.json()).toEqual({
      error: 'team_not_found',
    })

    const foreignGroupResponse = await adminRequest(
      `/api/admin/tournaments/${tournamentA.id}/teams/${teamA.id}/group`,
      { method: 'PUT', body: JSON.stringify({ groupId: groupB.id }) },
    )
    expect(foreignGroupResponse.status).toBe(404)
    expect(await foreignGroupResponse.json()).toEqual({
      error: 'group_not_found',
    })

    const missingTeamResponse = await adminRequest(
      `/api/admin/tournaments/${tournamentA.id}/teams/${MISSING_ID}/group`,
      { method: 'PUT', body: JSON.stringify({ groupId: groupA.id }) },
    )
    expect(missingTeamResponse.status).toBe(404)
    expect(await missingTeamResponse.json()).toEqual({
      error: 'team_not_found',
    })

    const missingGroupResponse = await adminRequest(
      `/api/admin/tournaments/${tournamentA.id}/teams/${teamA.id}/group`,
      { method: 'PUT', body: JSON.stringify({ groupId: MISSING_ID }) },
    )
    expect(missingGroupResponse.status).toBe(404)
    expect(await missingGroupResponse.json()).toEqual({
      error: 'group_not_found',
    })

    expect(getTeamGroupId(teamA.id)).toBeNull()
  })

  it('returns not_found for a missing tournament with a valid body', async () => {
    const tournament = seedTournament()
    const team = seedTeam(tournament.id, { name: 'Equipo' })

    const response = await adminRequest(
      `/api/admin/tournaments/${MISSING_ID}/teams/${team.id}/group`,
      { method: 'PUT', body: JSON.stringify({ groupId: null }) },
    )
    expect(response.status).toBe(404)
    expect(await response.json()).toEqual({ error: 'not_found' })
    expectNoStore(response)
  })

  it('keeps a team with group-stage matches in its group on move or unassign', async () => {
    const tournament = seedTournament()
    const firstGroup = seedGroup(tournament.id, { name: 'Grupo A' })
    const secondGroup = seedGroup(tournament.id, { name: 'Grupo B' })
    const team = seedTeam(tournament.id, { name: 'Equipo' })
    const opponent = seedTeam(tournament.id, { name: 'Rival' })
    setTeamGroup(team.id, firstGroup.id)
    insertMatch(tournament.id, {
      stage: 'group',
      groupId: firstGroup.id,
      homeTeamId: team.id,
      awayTeamId: opponent.id,
    })
    const path = `/api/admin/tournaments/${tournament.id}/teams/${team.id}/group`

    const moveResponse = await adminRequest(path, {
      method: 'PUT',
      body: JSON.stringify({ groupId: secondGroup.id }),
    })
    expect(moveResponse.status).toBe(409)
    expect(await moveResponse.json()).toEqual({
      error: 'team_has_group_matches',
    })

    const unassignResponse = await adminRequest(path, {
      method: 'PUT',
      body: JSON.stringify({ groupId: null }),
    })
    expect(unassignResponse.status).toBe(409)
    expect(await unassignResponse.json()).toEqual({
      error: 'team_has_group_matches',
    })

    expect(getTeamGroupId(team.id)).toBe(firstGroup.id)
  })

  it('allows the same group with group matches and a move with only a knockout match', async () => {
    const tournament = seedTournament()
    const firstGroup = seedGroup(tournament.id, { name: 'Grupo A' })
    const secondGroup = seedGroup(tournament.id, { name: 'Grupo B' })
    const groupTeam = seedTeam(tournament.id, { name: 'Equipo de grupo' })
    const knockoutTeam = seedTeam(tournament.id, { name: 'Equipo de eliminatoria' })
    const opponent = seedTeam(tournament.id, { name: 'Rival' })
    setTeamGroup(groupTeam.id, firstGroup.id)
    setTeamGroup(knockoutTeam.id, firstGroup.id)
    insertMatch(tournament.id, {
      stage: 'group',
      groupId: firstGroup.id,
      homeTeamId: groupTeam.id,
      awayTeamId: opponent.id,
      matchOrder: 1,
    })
    insertMatch(tournament.id, {
      stage: 'semifinal',
      homeTeamId: knockoutTeam.id,
      awayTeamId: opponent.id,
      matchOrder: 2,
    })

    const sameGroupResponse = await adminRequest(
      `/api/admin/tournaments/${tournament.id}/teams/${groupTeam.id}/group`,
      { method: 'PUT', body: JSON.stringify({ groupId: firstGroup.id }) },
    )
    expect(sameGroupResponse.status).toBe(200)
    expect(await sameGroupResponse.json()).toEqual({ ok: true })

    const moveResponse = await adminRequest(
      `/api/admin/tournaments/${tournament.id}/teams/${knockoutTeam.id}/group`,
      { method: 'PUT', body: JSON.stringify({ groupId: secondGroup.id }) },
    )
    expect(moveResponse.status).toBe(200)
    expect(getTeamGroupId(knockoutTeam.id)).toBe(secondGroup.id)
  })
})

describe('draw preview', () => {
  it('draws all teams across all groups without persisting anything', async () => {
    const tournament = seedTournament({ status: 'in_progress' })
    const firstGroup = seedGroup(tournament.id, { name: 'Grupo A' })
    const secondGroup = seedGroup(tournament.id, { name: 'Grupo B' })
    const thirdGroup = seedGroup(tournament.id, { name: 'Grupo C' })
    const tournamentTeams = Array.from({ length: 10 }, (_, index) =>
      seedTeam(tournament.id, {
        name: `Equipo ${String(index + 1).padStart(2, '0')}`,
      }),
    )
    setTeamGroup(tournamentTeams[0]!.id, firstGroup.id)
    setTeamGroup(tournamentTeams[1]!.id, thirdGroup.id)

    const otherTournament = seedTournament({ name: 'Otro torneo' })
    const foreignTeam = seedTeam(otherTournament.id, { name: 'Ajeno' })
    const before = groupSnapshot(tournament.id)

    const response = await adminRequest(
      `/api/admin/tournaments/${tournament.id}/groups/draw/preview`,
      {
        method: 'POST',
        body: 'this body must be ignored',
        contentType: 'application/json',
      },
    )
    expect(response.status).toBe(200)
    expectNoStore(response)

    const preview = (await response.json()) as DrawPreviewBody
    expect(preview.assignments.map((entry) => entry.groupId)).toEqual([
      firstGroup.id,
      secondGroup.id,
      thirdGroup.id,
    ])
    expect(preview.assignments.map((entry) => entry.teamIds.length)).toEqual([
      4, 3, 3,
    ])

    const flattenedTeamIds = preview.assignments.flatMap(
      (entry) => entry.teamIds,
    )
    expect(flattenedTeamIds).toHaveLength(tournamentTeams.length)
    expect(new Set(flattenedTeamIds).size).toBe(tournamentTeams.length)
    expect(new Set(flattenedTeamIds)).toEqual(
      new Set(tournamentTeams.map((team) => team.id)),
    )
    expect(flattenedTeamIds).not.toContain(foreignTeam.id)
    expect(groupSnapshot(tournament.id)).toEqual(before)
  })

  it('returns no_groups when the tournament has teams but no groups', async () => {
    const tournament = seedTournament()
    seedTeam(tournament.id, { name: 'Equipo' })
    const before = groupSnapshot(tournament.id)

    const response = await adminRequest(
      `/api/admin/tournaments/${tournament.id}/groups/draw/preview`,
      { method: 'POST' },
    )
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ error: 'no_groups' })
    expectNoStore(response)
    expect(groupSnapshot(tournament.id)).toEqual(before)
  })

  it('returns no_teams when the tournament has groups but no teams', async () => {
    const tournament = seedTournament()
    seedGroup(tournament.id, { name: 'Grupo A' })
    const before = groupSnapshot(tournament.id)

    const response = await adminRequest(
      `/api/admin/tournaments/${tournament.id}/groups/draw/preview`,
      { method: 'POST' },
    )
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ error: 'no_teams' })
    expect(groupSnapshot(tournament.id)).toEqual(before)
  })

  it('prefers no_groups when the tournament has neither groups nor teams', async () => {
    const tournament = seedTournament()

    const response = await adminRequest(
      `/api/admin/tournaments/${tournament.id}/groups/draw/preview`,
      { method: 'POST' },
    )
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ error: 'no_groups' })
  })

  it('returns matches_exist when the tournament has group-stage matches', async () => {
    const tournament = seedTournament()
    const group = seedGroup(tournament.id, { name: 'Grupo A' })
    const firstTeam = seedTeam(tournament.id, { name: 'Equipo A' })
    const secondTeam = seedTeam(tournament.id, { name: 'Equipo B' })
    setTeamGroup(firstTeam.id, group.id)
    setTeamGroup(secondTeam.id, group.id)
    insertMatch(tournament.id, {
      stage: 'group',
      groupId: group.id,
      homeTeamId: firstTeam.id,
      awayTeamId: secondTeam.id,
    })
    const before = groupSnapshot(tournament.id)

    const response = await adminRequest(
      `/api/admin/tournaments/${tournament.id}/groups/draw/preview`,
      { method: 'POST' },
    )
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ error: 'matches_exist' })
    expect(groupSnapshot(tournament.id)).toEqual(before)
  })

  it('ignores group-stage matches from another tournament', async () => {
    const tournament = seedTournament({ name: 'Torneo A' })
    const otherTournament = seedTournament({ name: 'Torneo B' })
    const group = seedGroup(tournament.id, { name: 'Grupo A' })
    const firstTeam = seedTeam(tournament.id, { name: 'Equipo A' })
    const secondTeam = seedTeam(tournament.id, { name: 'Equipo B' })
    const otherGroup = seedGroup(otherTournament.id, { name: 'Grupo A' })
    const otherFirstTeam = seedTeam(otherTournament.id, { name: 'Equipo A' })
    const otherSecondTeam = seedTeam(otherTournament.id, { name: 'Equipo B' })
    setTeamGroup(otherFirstTeam.id, otherGroup.id)
    setTeamGroup(otherSecondTeam.id, otherGroup.id)
    insertMatch(otherTournament.id, {
      stage: 'group',
      groupId: otherGroup.id,
      homeTeamId: otherFirstTeam.id,
      awayTeamId: otherSecondTeam.id,
    })

    const response = await adminRequest(
      `/api/admin/tournaments/${tournament.id}/groups/draw/preview`,
      { method: 'POST' },
    )
    expect(response.status).toBe(200)
    const preview = (await response.json()) as DrawPreviewBody
    expect(preview.assignments).toHaveLength(1)
    expect(new Set(preview.assignments[0]!.teamIds)).toEqual(
      new Set([firstTeam.id, secondTeam.id]),
    )
    expect(preview.assignments[0]!.groupId).toBe(group.id)
  })

  it('returns not_found for a missing tournament', async () => {
    const response = await adminRequest(
      `/api/admin/tournaments/${MISSING_ID}/groups/draw/preview`,
      { method: 'POST' },
    )
    expect(response.status).toBe(404)
    expect(await response.json()).toEqual({ error: 'not_found' })
    expectNoStore(response)
  })
})

describe('draw apply', () => {
  it('applies a preview end to end and is visible through admin and public routes', async () => {
    const tournament = seedTournament({ status: 'in_progress' })
    const seedGroups = Array.from({ length: 4 }, (_, index) =>
      seedGroup(tournament.id, { name: `Grupo ${index + 1}` }),
    )
    const seedTeams = Array.from({ length: 4 }, (_, index) =>
      seedTeam(tournament.id, { name: `Equipo ${index + 1}` }),
    )
    const before = groupSnapshot(tournament.id)
    const beforeNames = before.groups.map((entry) => entry.name)
    const beforeSortOrders = before.groups.map((entry) => entry.sortOrder)

    const previewResponse = await adminRequest(
      `/api/admin/tournaments/${tournament.id}/groups/draw/preview`,
      { method: 'POST' },
    )
    expect(previewResponse.status).toBe(200)
    const preview = (await previewResponse.json()) as DrawPreviewBody

    const applyResponse = await adminRequest(
      `/api/admin/tournaments/${tournament.id}/groups/draw`,
      {
        method: 'POST',
        body: JSON.stringify({ assignments: preview.assignments }),
      },
    )
    expect(applyResponse.status).toBe(200)
    expect(await applyResponse.json()).toEqual({ ok: true })
    expectNoStore(applyResponse)

    const adminListResponse = await adminRequest(
      `/api/admin/tournaments/${tournament.id}/groups`,
    )
    expect(adminListResponse.status).toBe(200)
    const adminList = (await adminListResponse.json()) as GroupListBody

    const publicListResponse = await request(
      `/api/tournaments/${tournament.id}/groups`,
      { origin: null },
    )
    expect(publicListResponse.status).toBe(200)
    const publicList = (await publicListResponse.json()) as GroupListBody

    for (const list of [adminList, publicList]) {
      expect(list.groups.map((entry) => entry.name)).toEqual(beforeNames)
      expect(list.groups.map((entry) => entry.sortOrder)).toEqual(
        beforeSortOrders,
      )
      expect(list.unassignedTeams).toEqual([])

      for (const assignment of preview.assignments) {
        const groupEntry = list.groups.find(
          (entry) => entry.id === assignment.groupId,
        )
        expect(groupEntry?.teams.map((team) => team.id)).toEqual(
          assignment.teamIds,
        )
      }
    }

    const assignedTeamIds = adminList.groups.flatMap((entry) =>
      entry.teams.map((team) => team.id),
    )
    expect(new Set(assignedTeamIds)).toEqual(
      new Set(seedTeams.map((team) => team.id)),
    )
    expect(adminList.groups.map((entry) => entry.id)).toEqual(
      seedGroups.map((entry) => entry.id),
    )
  })

  it('rejects incomplete assignments and accepts an empty draw for a tournament without teams', async () => {
    const tournament = seedTournament()
    const firstGroup = seedGroup(tournament.id, { name: 'Grupo A' })
    const secondGroup = seedGroup(tournament.id, { name: 'Grupo B' })
    const firstTeam = seedTeam(tournament.id, { name: 'Equipo A' })
    const secondTeam = seedTeam(tournament.id, { name: 'Equipo B' })
    const thirdTeam = seedTeam(tournament.id, { name: 'Equipo C' })
    const path = `/api/admin/tournaments/${tournament.id}/groups/draw`
    const before = groupSnapshot(tournament.id)

    const missingTeamResponse = await adminRequest(path, {
      method: 'POST',
      body: JSON.stringify({
        assignments: [
          { groupId: firstGroup.id, teamIds: [firstTeam.id, secondTeam.id] },
          { groupId: secondGroup.id, teamIds: [] },
        ],
      }),
    })
    expect(missingTeamResponse.status).toBe(409)
    expect(await missingTeamResponse.json()).toEqual({
      error: 'teams_missing',
    })
    expect(groupSnapshot(tournament.id)).toEqual(before)

    const emptyWithTeamsResponse = await adminRequest(path, {
      method: 'POST',
      body: JSON.stringify({ assignments: [] }),
    })
    expect(emptyWithTeamsResponse.status).toBe(409)
    expect(await emptyWithTeamsResponse.json()).toEqual({
      error: 'teams_missing',
    })
    expect(groupSnapshot(tournament.id)).toEqual(before)

    expect(getTeamGroupId(firstTeam.id)).toBeNull()
    expect(getTeamGroupId(secondTeam.id)).toBeNull()
    expect(getTeamGroupId(thirdTeam.id)).toBeNull()

    const emptyTournament = seedTournament({ name: 'Torneo vacío' })
    seedGroup(emptyTournament.id, { name: 'Grupo único' })

    const emptyResponse = await adminRequest(
      `/api/admin/tournaments/${emptyTournament.id}/groups/draw`,
      { method: 'POST', body: JSON.stringify({ assignments: [] }) },
    )
    expect(emptyResponse.status).toBe(200)
    expect(await emptyResponse.json()).toEqual({ ok: true })
  })

  it('rejects repeated group and team ids with validation issues', async () => {
    const tournament = seedTournament()
    const firstGroup = seedGroup(tournament.id, { name: 'Grupo A' })
    const secondGroup = seedGroup(tournament.id, { name: 'Grupo B' })
    const firstTeam = seedTeam(tournament.id, { name: 'Equipo A' })
    const secondTeam = seedTeam(tournament.id, { name: 'Equipo B' })
    const path = `/api/admin/tournaments/${tournament.id}/groups/draw`
    const before = groupSnapshot(tournament.id)

    const repeatedGroupResponse = await adminRequest(path, {
      method: 'POST',
      body: JSON.stringify({
        assignments: [
          { groupId: firstGroup.id, teamIds: [firstTeam.id] },
          { groupId: firstGroup.id, teamIds: [secondTeam.id] },
        ],
      }),
    })
    expect(repeatedGroupResponse.status).toBe(400)
    const repeatedGroupBody =
      (await repeatedGroupResponse.json()) as { error: string }
    expect(repeatedGroupBody.error).toBe('invalid_request')
    expectIssuePaths(repeatedGroupBody, ['assignments.1.groupId'])
    expect(groupSnapshot(tournament.id)).toEqual(before)

    const repeatedTeamResponse = await adminRequest(path, {
      method: 'POST',
      body: JSON.stringify({
        assignments: [
          { groupId: firstGroup.id, teamIds: [firstTeam.id, firstTeam.id] },
        ],
      }),
    })
    expect(repeatedTeamResponse.status).toBe(400)
    const repeatedTeamBody =
      (await repeatedTeamResponse.json()) as { error: string }
    expect(repeatedTeamBody.error).toBe('invalid_request')
    expectIssuePaths(repeatedTeamBody, ['assignments.0.teamIds.1'])
    expect(groupSnapshot(tournament.id)).toEqual(before)

    const repeatedAcrossGroupsResponse = await adminRequest(path, {
      method: 'POST',
      body: JSON.stringify({
        assignments: [
          { groupId: firstGroup.id, teamIds: [firstTeam.id] },
          { groupId: secondGroup.id, teamIds: [firstTeam.id, secondTeam.id] },
        ],
      }),
    })
    expect(repeatedAcrossGroupsResponse.status).toBe(400)
    const repeatedAcrossGroupsBody =
      (await repeatedAcrossGroupsResponse.json()) as { error: string }
    expect(repeatedAcrossGroupsBody.error).toBe('invalid_request')
    expectIssuePaths(repeatedAcrossGroupsBody, [
      'assignments.1.teamIds.0',
    ])
    expect(groupSnapshot(tournament.id)).toEqual(before)
  })

  it('returns group_not_found and team_not_found for foreign or unknown ids', async () => {
    const tournamentA = seedTournament({ name: 'Torneo A' })
    const tournamentB = seedTournament({ name: 'Torneo B' })
    const groupA = seedGroup(tournamentA.id, { name: 'Grupo A' })
    const groupB = seedGroup(tournamentB.id, { name: 'Grupo B' })
    const teamA = seedTeam(tournamentA.id, { name: 'Equipo A' })
    const teamB = seedTeam(tournamentB.id, { name: 'Equipo B' })
    const path = `/api/admin/tournaments/${tournamentA.id}/groups/draw`
    const before = groupSnapshot(tournamentA.id)

    const foreignGroupResponse = await adminRequest(path, {
      method: 'POST',
      body: JSON.stringify({
        assignments: [{ groupId: groupB.id, teamIds: [teamA.id] }],
      }),
    })
    expect(foreignGroupResponse.status).toBe(400)
    expect(await foreignGroupResponse.json()).toEqual({
      error: 'group_not_found',
    })

    const unknownGroupResponse = await adminRequest(path, {
      method: 'POST',
      body: JSON.stringify({
        assignments: [{ groupId: MISSING_ID, teamIds: [teamA.id] }],
      }),
    })
    expect(unknownGroupResponse.status).toBe(400)
    expect(await unknownGroupResponse.json()).toEqual({
      error: 'group_not_found',
    })

    const foreignTeamResponse = await adminRequest(path, {
      method: 'POST',
      body: JSON.stringify({
        assignments: [
          { groupId: groupA.id, teamIds: [teamA.id, teamB.id] },
        ],
      }),
    })
    expect(foreignTeamResponse.status).toBe(400)
    expect(await foreignTeamResponse.json()).toEqual({
      error: 'team_not_found',
    })

    const unknownTeamResponse = await adminRequest(path, {
      method: 'POST',
      body: JSON.stringify({
        assignments: [
          { groupId: groupA.id, teamIds: [teamA.id, MISSING_ID] },
        ],
      }),
    })
    expect(unknownTeamResponse.status).toBe(400)
    expect(await unknownTeamResponse.json()).toEqual({
      error: 'team_not_found',
    })

    expect(groupSnapshot(tournamentA.id)).toEqual(before)
    expect(getTeamGroupId(teamA.id)).toBeNull()
  })

  it('returns matches_exist for a complete assignment when group-stage matches exist', async () => {
    const tournament = seedTournament()
    const firstGroup = seedGroup(tournament.id, { name: 'Grupo A' })
    const secondGroup = seedGroup(tournament.id, { name: 'Grupo B' })
    const firstTeam = seedTeam(tournament.id, { name: 'Equipo A' })
    const secondTeam = seedTeam(tournament.id, { name: 'Equipo B' })
    setTeamGroup(firstTeam.id, secondGroup.id)
    setTeamGroup(secondTeam.id, firstGroup.id)
    insertMatch(tournament.id, {
      stage: 'group',
      groupId: firstGroup.id,
      homeTeamId: firstTeam.id,
      awayTeamId: secondTeam.id,
    })
    const before = groupSnapshot(tournament.id)

    const response = await adminRequest(
      `/api/admin/tournaments/${tournament.id}/groups/draw`,
      {
        method: 'POST',
        body: JSON.stringify({
          assignments: [
            { groupId: firstGroup.id, teamIds: [firstTeam.id] },
            { groupId: secondGroup.id, teamIds: [secondTeam.id] },
          ],
        }),
      },
    )
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ error: 'matches_exist' })
    expect(groupSnapshot(tournament.id)).toEqual(before)
    expect(getTeamGroupId(firstTeam.id)).toBe(secondGroup.id)
    expect(getTeamGroupId(secondTeam.id)).toBe(firstGroup.id)
  })

  it('returns not_found for a missing tournament with a valid body', async () => {
    const response = await adminRequest(
      `/api/admin/tournaments/${MISSING_ID}/groups/draw`,
      { method: 'POST', body: JSON.stringify({ assignments: [] }) },
    )
    expect(response.status).toBe(404)
    expect(await response.json()).toEqual({ error: 'not_found' })
    expectNoStore(response)
  })
})

describe('group validation', () => {
  const longName = 'x'.repeat(41)

  it('rejects invalid group create and update bodies with issue paths', async () => {
    const tournament = seedTournament()
    const group = seedGroup(tournament.id, { name: 'Grupo existente' })
    const groupsPath = `/api/admin/tournaments/${tournament.id}/groups`
    const groupPath = `${groupsPath}/${group.id}`
    const invalidCases: Array<{
      label: string
      body: Record<string, unknown>
      expectedPath: string
    }> = [
      {
        label: 'a missing name',
        body: {},
        expectedPath: 'name',
      },
      {
        label: 'an empty name',
        body: { name: '   ' },
        expectedPath: 'name',
      },
      {
        label: 'a name that is too long',
        body: { name: longName },
        expectedPath: 'name',
      },
      {
        label: 'an unknown key',
        body: { name: 'Grupo válido', extra: true },
        expectedPath: 'extra',
      },
    ]

    for (const testCase of invalidCases) {
      const createResponse = await adminRequest(groupsPath, {
        method: 'POST',
        body: JSON.stringify(testCase.body),
      })
      expect(createResponse.status).toBe(400)
      expectNoStore(createResponse)
      const createBody = (await createResponse.json()) as { error: string }
      expect(createBody.error).toBe('invalid_request')
      expectIssuePaths(createBody, [testCase.expectedPath])

      const updateResponse = await adminRequest(groupPath, {
        method: 'PATCH',
        body: JSON.stringify(testCase.body),
      })
      expect(updateResponse.status).toBe(400)
      const updateBody = (await updateResponse.json()) as { error: string }
      expect(updateBody.error).toBe('invalid_request')
      expectIssuePaths(updateBody, [testCase.expectedPath])
    }

    expect(
      groupSnapshot(tournament.id).groups.find(
        (entry) => entry.id === group.id,
      )?.name,
    ).toBe('Grupo existente')
  })

  it('rejects invalid team group assignment bodies with issue paths', async () => {
    const tournament = seedTournament()
    const team = seedTeam(tournament.id, { name: 'Equipo' })
    const path = `/api/admin/tournaments/${tournament.id}/teams/${team.id}/group`
    const invalidCases: Array<{
      body: Record<string, unknown>
      expectedPath: string
    }> = [
      { body: {}, expectedPath: 'groupId' },
      { body: { groupId: 0 }, expectedPath: 'groupId' },
      { body: { groupId: -1 }, expectedPath: 'groupId' },
      { body: { groupId: 1.5 }, expectedPath: 'groupId' },
      { body: { groupId: '1' }, expectedPath: 'groupId' },
      { body: { groupId: null, extra: true }, expectedPath: 'extra' },
    ]

    for (const testCase of invalidCases) {
      const response = await adminRequest(path, {
        method: 'PUT',
        body: JSON.stringify(testCase.body),
      })
      expect(response.status).toBe(400)
      expectNoStore(response)
      const body = (await response.json()) as { error: string }
      expect(body.error).toBe('invalid_request')
      expectIssuePaths(body, [testCase.expectedPath])
    }

    expect(getTeamGroupId(team.id)).toBeNull()
  })

  it('rejects invalid draw apply bodies with issue paths', async () => {
    const tournament = seedTournament()
    const group = seedGroup(tournament.id, { name: 'Grupo A' })
    const path = `/api/admin/tournaments/${tournament.id}/groups/draw`
    const invalidCases: Array<{
      label: string
      body?: string
      expectedPath: string
      contentType?: string | null
    }> = [
      {
        label: 'a missing assignments list',
        body: JSON.stringify({}),
        expectedPath: 'assignments',
      },
      {
        label: 'a null assignments list',
        body: JSON.stringify({ assignments: null }),
        expectedPath: 'assignments',
      },
      {
        label: 'a missing teamIds list',
        body: JSON.stringify({ assignments: [{ groupId: group.id }] }),
        expectedPath: 'assignments.0.teamIds',
      },
      {
        label: 'an unknown root key',
        body: JSON.stringify({ assignments: [], extra: true }),
        expectedPath: 'extra',
      },
      {
        label: 'an unknown assignment key',
        body: JSON.stringify({
          assignments: [{ groupId: group.id, teamIds: [], extra: true }],
        }),
        expectedPath: 'assignments.0.extra',
      },
      {
        label: 'a fractional group id',
        body: JSON.stringify({
          assignments: [{ groupId: 1.5, teamIds: [] }],
        }),
        expectedPath: 'assignments.0.groupId',
      },
      {
        label: 'a non-positive team id',
        body: JSON.stringify({
          assignments: [{ groupId: group.id, teamIds: [0] }],
        }),
        expectedPath: 'assignments.0.teamIds.0',
      },
      {
        label: 'malformed JSON',
        body: '{"assignments":[',
        expectedPath: '',
      },
      {
        label: 'an absent body',
        expectedPath: '',
        contentType: null,
      },
    ]

    for (const testCase of invalidCases) {
      const response = await adminRequest(path, {
        method: 'POST',
        body: testCase.body,
        contentType: testCase.contentType,
      })
      expect(response.status).toBe(400)
      expectNoStore(response)
      const body = (await response.json()) as { error: string }
      expect(body.error).toBe('invalid_request')
      expectIssuePaths(body, [testCase.expectedPath])
    }
  })

  it('never echoes submitted values in validation issues', async () => {
    const tournament = seedTournament()
    const group = seedGroup(tournament.id, { name: 'Grupo A' })
    const team = seedTeam(tournament.id, { name: 'Equipo' })
    const groupsPath = `/api/admin/tournaments/${tournament.id}/groups`
    const secretName = `secreto-nombre-${'x'.repeat(40)}`
    const secretRootKey = 'secretoRaiz'
    const secretRootValue = 'secreto-raiz-12345'
    const secretAssignmentKey = 'secretoAsignacion'
    const secretAssignmentValue = 'secreto-asignacion-12345'
    const secretTeamKey = 'secretoEquipo'
    const secretTeamValue = 'secreto-equipo-12345'

    const createResponse = await adminRequest(groupsPath, {
      method: 'POST',
      body: JSON.stringify({ name: secretName, [secretRootKey]: secretRootValue }),
    })
    expect(createResponse.status).toBe(400)
    const createText = await createResponse.text()
    expect(createText).not.toContain(secretName)
    expect(createText).not.toContain(secretRootValue)

    const assignmentResponse = await adminRequest(
      `/api/admin/tournaments/${tournament.id}/teams/${team.id}/group`,
      {
        method: 'PUT',
        body: JSON.stringify({
          groupId: secretAssignmentValue,
          [secretRootKey]: secretRootValue,
        }),
      },
    )
    expect(assignmentResponse.status).toBe(400)
    const assignmentText = await assignmentResponse.text()
    expect(assignmentText).not.toContain(secretAssignmentValue)
    expect(assignmentText).not.toContain(secretRootValue)

    const applyResponse = await adminRequest(
      `/api/admin/tournaments/${tournament.id}/groups/draw`,
      {
        method: 'POST',
        body: JSON.stringify({
          assignments: [
            {
              groupId: group.id,
              teamIds: [secretTeamValue],
              [secretTeamKey]: secretTeamValue,
            },
          ],
          [secretAssignmentKey]: secretAssignmentValue,
        }),
      },
    )
    expect(applyResponse.status).toBe(400)
    const applyText = await applyResponse.text()
    expect(applyText).not.toContain(secretTeamValue)
    expect(applyText).not.toContain(secretRootValue)
    expect(applyText).not.toContain(secretAssignmentValue)
  })
})

describe('validation order', () => {
  it('checks ids before bodies and bodies before resource existence', async () => {
    const tournament = seedTournament()
    const group = seedGroup(tournament.id, { name: 'Grupo A' })
    const team = seedTeam(tournament.id, { name: 'Equipo' })
    const teamGroupPath = `/api/admin/tournaments/${tournament.id}/teams/${team.id}/group`

    const invalidIdCreate = await adminRequest(
      '/api/admin/tournaments/abc/groups',
      { method: 'POST', body: JSON.stringify({}) },
    )
    expect(invalidIdCreate.status).toBe(400)
    expect(await invalidIdCreate.json()).toEqual({ error: 'invalid_id' })

    const missingTournamentCreate = await adminRequest(
      `/api/admin/tournaments/${MISSING_ID}/groups`,
      { method: 'POST', body: JSON.stringify({}) },
    )
    expect(missingTournamentCreate.status).toBe(400)
    const missingTournamentCreateBody =
      (await missingTournamentCreate.json()) as { error: string }
    expect(missingTournamentCreateBody.error).toBe('invalid_request')

    const missingTournamentValidCreate = await adminRequest(
      `/api/admin/tournaments/${MISSING_ID}/groups`,
      { method: 'POST', body: JSON.stringify({ name: 'Grupo' }) },
    )
    expect(missingTournamentValidCreate.status).toBe(404)
    expect(await missingTournamentValidCreate.json()).toEqual({
      error: 'not_found',
    })

    const invalidGroupId = await adminRequest(
      `/api/admin/tournaments/${tournament.id}/groups/abc`,
      { method: 'PATCH', body: JSON.stringify({}) },
    )
    expect(invalidGroupId.status).toBe(400)
    expect(await invalidGroupId.json()).toEqual({ error: 'invalid_id' })

    const missingGroupInvalidBody = await adminRequest(
      `/api/admin/tournaments/${tournament.id}/groups/${MISSING_ID}`,
      { method: 'PATCH', body: JSON.stringify({}) },
    )
    expect(missingGroupInvalidBody.status).toBe(400)
    const missingGroupInvalidBodyBody =
      (await missingGroupInvalidBody.json()) as { error: string }
    expect(missingGroupInvalidBodyBody.error).toBe('invalid_request')

    const missingGroupValidBody = await adminRequest(
      `/api/admin/tournaments/${tournament.id}/groups/${MISSING_ID}`,
      { method: 'PATCH', body: JSON.stringify({ name: 'Grupo B' }) },
    )
    expect(missingGroupValidBody.status).toBe(404)
    expect(await missingGroupValidBody.json()).toEqual({ error: 'not_found' })

    const missingTournamentPatch = await adminRequest(
      `/api/admin/tournaments/${MISSING_ID}/groups/${group.id}`,
      { method: 'PATCH', body: JSON.stringify({ name: 'Grupo B' }) },
    )
    expect(missingTournamentPatch.status).toBe(404)
    expect(await missingTournamentPatch.json()).toEqual({ error: 'not_found' })

    const invalidTeamId = await adminRequest(
      `/api/admin/tournaments/${tournament.id}/teams/abc/group`,
      { method: 'PUT', body: JSON.stringify({}) },
    )
    expect(invalidTeamId.status).toBe(400)
    expect(await invalidTeamId.json()).toEqual({ error: 'invalid_id' })

    const missingTeamInvalidBody = await adminRequest(
      `/api/admin/tournaments/${tournament.id}/teams/${MISSING_ID}/group`,
      { method: 'PUT', body: JSON.stringify({}) },
    )
    expect(missingTeamInvalidBody.status).toBe(400)
    const missingTeamInvalidBodyBody =
      (await missingTeamInvalidBody.json()) as { error: string }
    expect(missingTeamInvalidBodyBody.error).toBe('invalid_request')

    const missingTeamValidBody = await adminRequest(
      `/api/admin/tournaments/${tournament.id}/teams/${MISSING_ID}/group`,
      { method: 'PUT', body: JSON.stringify({ groupId: null }) },
    )
    expect(missingTeamValidBody.status).toBe(404)
    expect(await missingTeamValidBody.json()).toEqual({
      error: 'team_not_found',
    })

    const missingGroupAssignment = await adminRequest(teamGroupPath, {
      method: 'PUT',
      body: JSON.stringify({ groupId: MISSING_ID }),
    })
    expect(missingGroupAssignment.status).toBe(404)
    expect(await missingGroupAssignment.json()).toEqual({
      error: 'group_not_found',
    })

    const missingTournamentAssignmentInvalidBody = await adminRequest(
      `/api/admin/tournaments/${MISSING_ID}/teams/${team.id}/group`,
      { method: 'PUT', body: JSON.stringify({}) },
    )
    expect(missingTournamentAssignmentInvalidBody.status).toBe(400)
    const missingTournamentAssignmentBody =
      (await missingTournamentAssignmentInvalidBody.json()) as {
        error: string
      }
    expect(missingTournamentAssignmentBody.error).toBe('invalid_request')

    const missingTournamentAssignment = await adminRequest(
      `/api/admin/tournaments/${MISSING_ID}/teams/${team.id}/group`,
      { method: 'PUT', body: JSON.stringify({ groupId: null }) },
    )
    expect(missingTournamentAssignment.status).toBe(404)
    expect(await missingTournamentAssignment.json()).toEqual({
      error: 'not_found',
    })

    const invalidPreviewId = await adminRequest(
      '/api/admin/tournaments/abc/groups/draw/preview',
      { method: 'POST', body: JSON.stringify({}) },
    )
    expect(invalidPreviewId.status).toBe(400)
    expect(await invalidPreviewId.json()).toEqual({ error: 'invalid_id' })

    const missingPreviewTournament = await adminRequest(
      `/api/admin/tournaments/${MISSING_ID}/groups/draw/preview`,
      { method: 'POST', body: JSON.stringify({}) },
    )
    expect(missingPreviewTournament.status).toBe(404)
    expect(await missingPreviewTournament.json()).toEqual({
      error: 'not_found',
    })

    const invalidApplyId = await adminRequest(
      '/api/admin/tournaments/abc/groups/draw',
      { method: 'POST', body: JSON.stringify({}) },
    )
    expect(invalidApplyId.status).toBe(400)
    expect(await invalidApplyId.json()).toEqual({ error: 'invalid_id' })

    const missingTournamentApplyInvalidBody = await adminRequest(
      `/api/admin/tournaments/${MISSING_ID}/groups/draw`,
      { method: 'POST', body: JSON.stringify({}) },
    )
    expect(missingTournamentApplyInvalidBody.status).toBe(400)
    const missingTournamentApplyBody =
      (await missingTournamentApplyInvalidBody.json()) as { error: string }
    expect(missingTournamentApplyBody.error).toBe('invalid_request')

    const missingTournamentApply = await adminRequest(
      `/api/admin/tournaments/${MISSING_ID}/groups/draw`,
      { method: 'POST', body: JSON.stringify({ assignments: [] }) },
    )
    expect(missingTournamentApply.status).toBe(404)
    expect(await missingTournamentApply.json()).toEqual({
      error: 'not_found',
    })
  })
})

describe('group id validation', () => {
  it('returns invalid_id for invalid ids on every tournament, group and team route', async () => {
    const tournament = seedTournament()
    const group = seedGroup(tournament.id, { name: 'Grupo A' })
    const team = seedTeam(tournament.id, { name: 'Equipo' })
    const groupsPath = `/api/admin/tournaments/${tournament.id}/groups`

    for (const invalidId of INVALID_IDS) {
      const routeRequests: Array<{
        path: string
        options?: Omit<RequestOptions, 'cookie'>
        admin?: boolean
      }> = [
        {
          path: `/api/tournaments/${invalidId}/groups`,
        },
        {
          path: `/api/admin/tournaments/${invalidId}/groups`,
          admin: true,
        },
        {
          path: `/api/admin/tournaments/${invalidId}/groups`,
          options: {
            method: 'POST',
            body: JSON.stringify({ name: 'Grupo nuevo' }),
          },
          admin: true,
        },
        {
          path: `/api/admin/tournaments/${invalidId}/groups/${group.id}`,
          options: {
            method: 'PATCH',
            body: JSON.stringify({ name: 'Cambiado' }),
          },
          admin: true,
        },
        {
          path: `/api/admin/tournaments/${invalidId}/groups/${group.id}`,
          options: { method: 'DELETE' },
          admin: true,
        },
        {
          path: `/api/admin/tournaments/${invalidId}/teams/${team.id}/group`,
          options: {
            method: 'PUT',
            body: JSON.stringify({ groupId: null }),
          },
          admin: true,
        },
        {
          path: `/api/admin/tournaments/${invalidId}/groups/draw/preview`,
          options: { method: 'POST' },
          admin: true,
        },
        {
          path: `/api/admin/tournaments/${invalidId}/groups/draw`,
          options: {
            method: 'POST',
            body: JSON.stringify({ assignments: [] }),
          },
          admin: true,
        },
        {
          path: `${groupsPath}/${invalidId}`,
          options: {
            method: 'PATCH',
            body: JSON.stringify({ name: 'Cambiado' }),
          },
          admin: true,
        },
        {
          path: `${groupsPath}/${invalidId}`,
          options: { method: 'DELETE' },
          admin: true,
        },
        {
          path: `/api/admin/tournaments/${tournament.id}/teams/${invalidId}/group`,
          options: {
            method: 'PUT',
            body: JSON.stringify({ groupId: null }),
          },
          admin: true,
        },
      ]

      for (const routeRequest of routeRequests) {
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

describe('public groups API', () => {
  it('lists ordered groups and unassigned teams without private fields or foreign data', async () => {
    const visible = seedTournament({
      name: 'Visible',
      status: 'in_progress',
    })
    const other = seedTournament({ name: 'Otro', status: 'in_progress' })
    const firstGroup = seedGroup(visible.id, { name: 'Grupo B' })
    const secondGroup = seedGroup(visible.id, { name: 'Grupo A' })
    const emptyGroup = seedGroup(visible.id, { name: 'Grupo C' })
    testDatabase.db
      .update(groups)
      .set({ sortOrder: 2 })
      .where(eq(groups.id, firstGroup.id))
      .run()
    testDatabase.db
      .update(groups)
      .set({ sortOrder: 1 })
      .where(eq(groups.id, secondGroup.id))
      .run()

    const zeta = seedTeam(
      visible.id,
      {
        name: 'Zeta',
        shirtColor: '#DC2626',
        cycle: 'ciclo-privado-12345',
        captainEmail: 'privado@example.com',
      },
    )
    const alfa = seedTeam(
      visible.id,
      {
        name: 'Alfa',
        shirtColor: '#2563EB',
        cycle: 'otro-ciclo-privado',
        captainEmail: 'otro@example.com',
      },
    )
    const beta = seedTeam(
      visible.id,
      {
        name: 'Beta',
        cycle: 'tercer-ciclo-privado',
        captainEmail: 'tercero@example.com',
      },
    )
    const mu = seedTeam(visible.id, { name: 'Mu' })
    const omega = seedTeam(visible.id, { name: 'Omega' })
    const foreign = seedTeam(other.id, { name: 'Ajeno' })
    setTeamGroup(zeta.id, firstGroup.id)
    setTeamGroup(alfa.id, firstGroup.id)
    setTeamGroup(beta.id, secondGroup.id)

    testDatabase.db
      .update(teams)
      .set({ badgePath: 'badges/alfa.png', tiebreakOverride: 3 })
      .where(eq(teams.id, alfa.id))
      .run()

    const response = await request(
      `/api/tournaments/${visible.id}/groups`,
      { origin: null },
    )
    expect(response.status).toBe(200)
    expectNoStore(response)

    const text = await response.text()
    for (const privateValue of [
      'privado@example.com',
      'otro@example.com',
      'tercero@example.com',
      'ciclo-privado-12345',
      'otro-ciclo-privado',
      'tercer-ciclo-privado',
      'tiebreakOverride',
      'captainEmail',
      '"cycle"',
    ]) {
      expect(text).not.toContain(privateValue)
    }

    const list = JSON.parse(text) as GroupListBody
    expect(Object.keys(list).sort()).toEqual(['groups', 'unassignedTeams'])
    expect(list.groups.map((entry) => entry.id)).toEqual([
      secondGroup.id,
      firstGroup.id,
      emptyGroup.id,
    ])
    expect(list.groups.map((entry) => entry.name)).toEqual([
      'Grupo A',
      'Grupo B',
      'Grupo C',
    ])
    expect(list.groups[0]?.teams.map((entry) => entry.id)).toEqual([beta.id])
    expect(list.groups[1]?.teams.map((entry) => entry.id)).toEqual([
      alfa.id,
      zeta.id,
    ])
    expect(list.groups[2]?.teams).toEqual([])
    expect(list.unassignedTeams.map((entry) => entry.id)).toEqual([
      mu.id,
      omega.id,
    ])

    for (const group of list.groups) {
      expect(Object.keys(group).sort()).toEqual([
        'id',
        'name',
        'sortOrder',
        'teams',
        'tournamentId',
      ])

      for (const team of group.teams) {
        expect(Object.keys(team).sort()).toEqual([
          'badgePath',
          'id',
          'name',
          'shirtColor',
        ])
      }
    }

    for (const team of list.unassignedTeams) {
      expect(Object.keys(team).sort()).toEqual([
        'badgePath',
        'id',
        'name',
        'shirtColor',
      ])
    }

    const allTeamIds = [
      ...list.groups.flatMap((group) => group.teams.map((team) => team.id)),
      ...list.unassignedTeams.map((team) => team.id),
    ]
    expect(allTeamIds).not.toContain(foreign.id)
  })

  it('hides draft tournaments exactly like missing tournaments', async () => {
    const draft = seedTournament({ name: 'Borrador', status: 'draft' })
    const group = seedGroup(draft.id, { name: 'Grupo secreto' })
    const team = seedTeam(draft.id, {
      name: 'Equipo secreto',
      captainEmail: 'secreto@example.com',
    })
    setTeamGroup(team.id, group.id)

    const draftResponse = await request(
      `/api/tournaments/${draft.id}/groups`,
      { origin: null },
    )
    const missingResponse = await request(
      `/api/tournaments/${MISSING_ID}/groups`,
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

  it('serves finished tournaments and returns empty lists when there is nothing', async () => {
    const finished = seedTournament({ status: 'finished' })
    const group = seedGroup(finished.id, { name: 'Grupo A' })
    const team = seedTeam(finished.id, { name: 'Equipo' })
    setTeamGroup(team.id, group.id)

    const finishedResponse = await request(
      `/api/tournaments/${finished.id}/groups`,
      { origin: null },
    )
    expect(finishedResponse.status).toBe(200)
    expectNoStore(finishedResponse)
    const list = (await finishedResponse.json()) as GroupListBody
    expect(list.groups.map((entry) => entry.id)).toEqual([group.id])
    expect(list.groups[0]?.teams.map((entry) => entry.id)).toEqual([team.id])

    const empty = seedTournament({
      name: 'Terminado vacío',
      status: 'finished',
    })
    const emptyResponse = await request(
      `/api/tournaments/${empty.id}/groups`,
      { origin: null },
    )
    expect(emptyResponse.status).toBe(200)
    expectNoStore(emptyResponse)
    expect(await emptyResponse.json()).toEqual({
      groups: [],
      unassignedTeams: [],
    })
  })
})
