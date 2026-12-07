import { createServer, type Server } from 'node:http'
import { asc, eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp, createRouter, toNodeListener } from 'h3'
import loginHandler from '../server/api/admin/login.post'
import adminStandingsHandler from '../server/api/admin/tournaments/[id]/standings.get'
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

interface StandingsTeamBody {
  id: number
  name: string
  shirtColor: string | null
  badgePath: string | null
}

interface StandingsRowBody {
  position: number
  team: StandingsTeamBody
  played: number
  won: number
  drawn: number
  lost: number
  goalsFor: number
  goalsAgainst: number
  goalDifference: number
  points: number
  fouls: number
  qualifies: boolean
  unresolvedTie: boolean
}

interface GroupStandingsBody {
  id: number
  name: string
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
  homeFouls?: number
  awayFouls?: number
  matchOrder?: number
}

let passwordHash = ''
let testDatabase: TestDatabase
let server: Server | undefined
let baseUrl = ''
let adminCookie = ''
let nextMatchOrder = 1

const GROUP_KEYS = [
  'complete',
  'id',
  'name',
  'needsManualDecision',
  'rows',
  'unresolvedTies',
]

const ROW_KEYS = [
  'drawn',
  'fouls',
  'goalDifference',
  'goalsAgainst',
  'goalsFor',
  'lost',
  'played',
  'points',
  'position',
  'qualifies',
  'team',
  'unresolvedTie',
  'won',
]

const TEAM_KEYS = ['badgePath', 'id', 'name', 'shirtColor']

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
      homeFouls: options.homeFouls ?? 0,
      awayFouls: options.awayFouls ?? 0,
    })
    .returning({ id: matches.id })
    .get()

  nextMatchOrder += 1

  if (row === undefined) {
    throw new Error('Expected the match to be inserted')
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

function expectIssuePaths(
  body: ApiErrorBody,
  paths: readonly string[],
): void {
  expect(body.error).toBe('invalid_request')
  expect(body.issues?.map((issue) => issue.path).sort()).toEqual(
    [...paths].sort(),
  )
}

function findGroup(
  standings: StandingsBody,
  name: string,
): GroupStandingsBody {
  const group = standings.groups.find((candidate) => candidate.name === name)

  if (group === undefined) {
    throw new Error(`Expected the group ${name} to exist`)
  }

  return group
}

function findRow(
  group: GroupStandingsBody,
  teamId: number,
): StandingsRowBody {
  const row = group.rows.find((candidate) => candidate.team.id === teamId)

  if (row === undefined) {
    throw new Error(`Expected the team ${teamId} to have a row`)
  }

  return row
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

interface ProvisionalFixture {
  tournamentId: number
  groupId: number
  teamIds: { a: number; b: number; c: number }
}

function createProvisionalFixture(): ProvisionalFixture {
  const tournamentId = insertTournament({ revision: 9 })
  const groupId = insertGroupRow(tournamentId, 'Grupo A')
  const a = insertTeamRow(tournamentId, 'Alfa', groupId, {
    shirtColor: '#DC2626',
    badgePath: '/badges/alfa.png',
    captainEmail: 'privado@example.com',
    cycle: 'ciclo-privado-12345',
    tiebreakOverride: 1,
  })
  const b = insertTeamRow(tournamentId, 'Beta', groupId, {
    shirtColor: '#2563EB',
  })
  const c = insertTeamRow(tournamentId, 'Gamma', groupId, {
    shirtColor: '#16A34A',
  })

  insertMatchRow(tournamentId, {
    groupId,
    status: 'finished',
    homeTeamId: a,
    awayTeamId: b,
    homeGoals: 1,
    awayGoals: 0,
    homeFouls: 2,
    awayFouls: 3,
  })
  insertMatchRow(tournamentId, {
    groupId,
    status: 'live',
    homeTeamId: b,
    awayTeamId: c,
    homeGoals: 2,
    awayGoals: 1,
    homeFouls: 1,
    awayFouls: 0,
  })
  insertMatchRow(tournamentId, {
    groupId,
    status: 'scheduled',
    homeTeamId: a,
    awayTeamId: c,
  })

  return { tournamentId, groupId, teamIds: { a, b, c } }
}

describe('admin standings guard', () => {
  it('requires a session, sets no-store and returns the standings', async () => {
    const fixture = createProvisionalFixture()

    const unauthorized = await request(
      `/api/admin/tournaments/${fixture.tournamentId}/standings`,
    )
    expect(unauthorized.status).toBe(401)
    expect(await unauthorized.json()).toEqual({ error: 'unauthorized' })
    expectNoStore(unauthorized)

    const before = databaseSnapshot(fixture.tournamentId)
    const response = await adminRequest(
      `/api/admin/tournaments/${fixture.tournamentId}/standings`,
    )
    expect(response.status).toBe(200)
    expectNoStore(response)
    const body = (await response.json()) as StandingsBody
    expect(body.revision).toBe(9)
    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
  })
})

describe('public standings', () => {
  it('uses provisional=false by default and includes the live match with provisional=true', async () => {
    const fixture = createProvisionalFixture()
    const path = `/api/tournaments/${fixture.tournamentId}/standings`

    const defaultResponse = await request(path)
    expect(defaultResponse.status).toBe(200)
    expectNoStore(defaultResponse)

    const defaultText = await defaultResponse.text()

    for (const privateValue of [
      'privado@example.com',
      'ciclo-privado-12345',
      'captainEmail',
      'tiebreakOverride',
      'cycle',
    ]) {
      expect(defaultText).not.toContain(privateValue)
    }

    const defaultBody = JSON.parse(defaultText) as StandingsBody
    expect(Object.keys(defaultBody).sort()).toEqual(['groups', 'revision'])
    expect(defaultBody.revision).toBe(9)
    expect(defaultBody.groups).toHaveLength(1)

    const defaultGroup = defaultBody.groups[0] as GroupStandingsBody
    expect(Object.keys(defaultGroup).sort()).toEqual(GROUP_KEYS)

    for (const row of defaultGroup.rows) {
      expect(Object.keys(row).sort()).toEqual(ROW_KEYS)
      expect(Object.keys(row.team).sort()).toEqual(TEAM_KEYS)
    }

    expect(findRow(defaultGroup, fixture.teamIds.a)).toMatchObject({
      played: 1,
      won: 1,
      drawn: 0,
      lost: 0,
      goalsFor: 1,
      goalsAgainst: 0,
      goalDifference: 1,
      points: 3,
      fouls: 2,
    })
    expect(findRow(defaultGroup, fixture.teamIds.b)).toMatchObject({
      played: 1,
      won: 0,
      drawn: 0,
      lost: 1,
      goalsFor: 0,
      goalsAgainst: 1,
      points: 0,
    })
    expect(findRow(defaultGroup, fixture.teamIds.c)).toMatchObject({
      played: 0,
      goalsFor: 0,
      goalsAgainst: 0,
      points: 0,
    })

    const provisionalResponse = await request(`${path}?provisional=true`)
    expect(provisionalResponse.status).toBe(200)
    expectNoStore(provisionalResponse)

    const provisionalBody =
      (await provisionalResponse.json()) as StandingsBody
    const provisionalGroup = provisionalBody.groups[0] as GroupStandingsBody

    expect(provisionalBody.revision).toBe(9)
    expect(findRow(provisionalGroup, fixture.teamIds.b)).toMatchObject({
      played: 2,
      won: 1,
      drawn: 0,
      lost: 1,
      goalsFor: 2,
      goalsAgainst: 2,
      goalDifference: 0,
      points: 3,
      fouls: 4,
    })
    expect(findRow(provisionalGroup, fixture.teamIds.c)).toMatchObject({
      played: 1,
      won: 0,
      drawn: 0,
      lost: 1,
      goalsFor: 1,
      goalsAgainst: 2,
      goalDifference: -1,
      points: 0,
      fouls: 0,
    })

    const explicitFalse = await request(`${path}?provisional=false`)
    expect(await explicitFalse.json()).toEqual(defaultBody)
  })

  it.each([
    'provisional=',
    'provisional=TRUE',
    'provisional=True',
    'provisional=yes',
    'provisional=true&provisional=false',
  ])('rejects the invalid query %s', async (query) => {
    const fixture = createProvisionalFixture()
    const before = databaseSnapshot(fixture.tournamentId)
    const response = await request(
      `/api/tournaments/${fixture.tournamentId}/standings?${query}`,
    )
    expect(response.status).toBe(400)
    expectNoStore(response)
    expectIssuePaths((await response.json()) as ApiErrorBody, [
      'provisional',
    ])
    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
    expect(requireTournamentRow(fixture.tournamentId).revision).toBe(9)
  })

  it('ignores unknown query parameters', async () => {
    const fixture = createProvisionalFixture()
    const path = `/api/tournaments/${fixture.tournamentId}/standings`

    const defaultResponse = await request(path)
    const defaultBody = (await defaultResponse.json()) as StandingsBody

    const unknownResponse = await request(`${path}?foo=bar`)
    expect(unknownResponse.status).toBe(200)
    expectNoStore(unknownResponse)
    expect(await unknownResponse.json()).toEqual(defaultBody)

    const provisionalResponse = await request(
      `${path}?foo=bar&provisional=true`,
    )
    expect(provisionalResponse.status).toBe(200)
    const provisionalBody =
      (await provisionalResponse.json()) as StandingsBody
    expect(
      findRow(provisionalBody.groups[0] as GroupStandingsBody, fixture.teamIds.b)
        .played,
    ).toBe(2)
  })

  it('rejects invalid ids before reading the query', async () => {
    for (const invalidId of INVALID_IDS) {
      await expectInvalidId(
        await request(
          `/api/tournaments/${invalidId}/standings?provisional=TRUE`,
        ),
      )
    }
  })

  it('validates the query before checking whether the tournament exists', async () => {
    const response = await request(
      `/api/tournaments/${MISSING_ID}/standings?provisional=TRUE`,
    )
    expect(response.status).toBe(400)
    expectIssuePaths((await response.json()) as ApiErrorBody, [
      'provisional',
    ])
  })

  it('hides nonexistent and draft tournaments with the same 404 body', async () => {
    const draftId = insertTournament({
      name: 'Borrador',
      status: 'draft',
      revision: 4,
    })

    const missingResponse = await request(
      `/api/tournaments/${MISSING_ID}/standings`,
    )
    const draftResponse = await request(
      `/api/tournaments/${draftId}/standings`,
    )

    expect(missingResponse.status).toBe(404)
    expect(draftResponse.status).toBe(404)
    expectNoStore(missingResponse)
    expectNoStore(draftResponse)

    const missingText = await missingResponse.text()
    const draftText = await draftResponse.text()

    expect(missingText).toBe(draftText)
    expect(JSON.parse(missingText)).toEqual({ error: 'not_found' })

    const draftProvisional = await request(
      `/api/tournaments/${draftId}/standings?provisional=true`,
    )
    expect(draftProvisional.status).toBe(404)
    expect(await draftProvisional.json()).toEqual({ error: 'not_found' })
  })

  it('reports complete, needsManualDecision, positions and qualifies as computed', async () => {
    const tournamentId = insertTournament({
      qualifiersPerGroup: 1,
      revision: 2,
    })
    const tiedGroupId = insertGroupRow(tournamentId, 'Empatado', 1)
    const a = insertTeamRow(tournamentId, 'Alfa', tiedGroupId)
    const b = insertTeamRow(tournamentId, 'Beta', tiedGroupId)

    insertMatchRow(tournamentId, {
      groupId: tiedGroupId,
      homeTeamId: a,
      awayTeamId: b,
      homeGoals: 1,
      awayGoals: 1,
    })

    const decisiveGroupId = insertGroupRow(tournamentId, 'Decidido', 2)
    const c = insertTeamRow(tournamentId, 'Gamma', decisiveGroupId)
    const d = insertTeamRow(tournamentId, 'Delta', decisiveGroupId)

    insertMatchRow(tournamentId, {
      groupId: decisiveGroupId,
      homeTeamId: c,
      awayTeamId: d,
      homeGoals: 2,
      awayGoals: 0,
    })

    const response = await request(
      `/api/tournaments/${tournamentId}/standings`,
    )
    expect(response.status).toBe(200)

    const body = (await response.json()) as StandingsBody
    const tied = findGroup(body, 'Empatado')
    const decisive = findGroup(body, 'Decidido')

    expect(tied.complete).toBe(true)
    expect(tied.needsManualDecision).toBe(true)
    expect(tied.unresolvedTies).toEqual([{ teamIds: [a, b] }])
    expect(tied.rows.map((row) => row.position)).toEqual([1, 2])
    expect(tied.rows.map((row) => row.team.id)).toEqual([a, b])
    expect(tied.rows.map((row) => row.qualifies)).toEqual([true, false])
    expect(tied.rows.map((row) => row.unresolvedTie)).toEqual([true, true])

    expect(decisive.complete).toBe(true)
    expect(decisive.needsManualDecision).toBe(false)
    expect(decisive.unresolvedTies).toEqual([])
    expect(decisive.rows.map((row) => row.position)).toEqual([1, 2])
    expect(decisive.rows.map((row) => row.team.id)).toEqual([c, d])
    expect(decisive.rows.map((row) => row.qualifies)).toEqual([true, false])
    expect(decisive.rows.map((row) => row.unresolvedTie)).toEqual([
      false,
      false,
    ])
  })

  it('uses the qualifiers cut positionally across a three-team group', async () => {
    const tournamentId = insertTournament({
      qualifiersPerGroup: 2,
      revision: 3,
    })
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    const a = insertTeamRow(tournamentId, 'Alfa', groupId)
    const b = insertTeamRow(tournamentId, 'Beta', groupId)
    const c = insertTeamRow(tournamentId, 'Gamma', groupId)

    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId: a,
      awayTeamId: b,
      homeGoals: 1,
      awayGoals: 0,
    })
    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId: a,
      awayTeamId: c,
      homeGoals: 1,
      awayGoals: 0,
    })
    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId: b,
      awayTeamId: c,
      homeGoals: 1,
      awayGoals: 0,
    })

    const response = await request(
      `/api/tournaments/${tournamentId}/standings`,
    )
    expect(response.status).toBe(200)

    const body = (await response.json()) as StandingsBody
    const group = body.groups[0] as GroupStandingsBody

    expect(group.complete).toBe(true)
    expect(group.rows.map((row) => row.team.id)).toEqual([a, b, c])
    expect(group.rows.map((row) => row.position)).toEqual([1, 2, 3])
    expect(group.rows.map((row) => row.qualifies)).toEqual([
      true,
      true,
      false,
    ])
  })

  it('returns the stored tournament revision without bumping it', async () => {
    const fixture = createProvisionalFixture()

    testDatabase.db
      .update(tournaments)
      .set({ revision: 7 })
      .where(eq(tournaments.id, fixture.tournamentId))
      .run()

    const response = await request(
      `/api/tournaments/${fixture.tournamentId}/standings`,
    )
    expect(response.status).toBe(200)

    const body = (await response.json()) as StandingsBody
    expect(body.revision).toBe(7)
    expect(requireTournamentRow(fixture.tournamentId).revision).toBe(7)
  })
})

describe('admin standings', () => {
  it('works for draft tournaments and honors the provisional query', async () => {
    const tournamentId = insertTournament({
      name: 'Borrador',
      status: 'draft',
      revision: 6,
    })
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    const a = insertTeamRow(tournamentId, 'Alfa', groupId)
    const b = insertTeamRow(tournamentId, 'Beta', groupId)

    insertMatchRow(tournamentId, {
      groupId,
      homeTeamId: a,
      awayTeamId: b,
      status: 'live',
      homeGoals: 2,
      awayGoals: 1,
    })

    const publicResponse = await request(
      `/api/tournaments/${tournamentId}/standings`,
    )
    expect(publicResponse.status).toBe(404)

    const response = await adminRequest(
      `/api/admin/tournaments/${tournamentId}/standings`,
    )
    expect(response.status).toBe(200)
    expectNoStore(response)

    const body = (await response.json()) as StandingsBody
    expect(body.revision).toBe(6)
    expect(
      findRow(body.groups[0] as GroupStandingsBody, a),
    ).toMatchObject({ played: 0, points: 0 })

    const provisionalResponse = await adminRequest(
      `/api/admin/tournaments/${tournamentId}/standings?provisional=true`,
    )
    expect(provisionalResponse.status).toBe(200)
    const provisionalBody =
      (await provisionalResponse.json()) as StandingsBody
    expect(
      findRow(provisionalBody.groups[0] as GroupStandingsBody, a),
    ).toMatchObject({ played: 1, won: 1, points: 3 })
  })

  it('rejects invalid ids, invalid queries and missing tournaments', async () => {
    for (const invalidId of INVALID_IDS) {
      await expectInvalidId(
        await adminRequest(
          `/api/admin/tournaments/${invalidId}/standings`,
        ),
      )
    }

    const invalidQuery = await adminRequest(
      `/api/admin/tournaments/${MISSING_ID}/standings?provisional=TRUE`,
    )
    expect(invalidQuery.status).toBe(400)
    expectIssuePaths((await invalidQuery.json()) as ApiErrorBody, [
      'provisional',
    ])

    const missing = await adminRequest(
      `/api/admin/tournaments/${MISSING_ID}/standings`,
    )
    expect(missing.status).toBe(404)
    expect(await missing.json()).toEqual({ error: 'not_found' })
    expectNoStore(missing)
  })

  it('ignores unknown query parameters in administration', async () => {
    const fixture = createProvisionalFixture()
    const response = await adminRequest(
      `/api/admin/tournaments/${fixture.tournamentId}/standings?foo=bar&provisional=true`,
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as StandingsBody
    expect(
      findRow(body.groups[0] as GroupStandingsBody, fixture.teamIds.b).played,
    ).toBe(2)
  })
})
