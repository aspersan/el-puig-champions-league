import { createServer, type Server } from 'node:http'
import { asc, eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp, createRouter, toNodeListener } from 'h3'
import adminAdvanceKnockoutHandler from '../server/api/admin/tournaments/[id]/knockout/advance.post'
import adminGenerateKnockoutHandler from '../server/api/admin/tournaments/[id]/knockout/generate.post'
import adminDeleteKnockoutHandler from '../server/api/admin/tournaments/[id]/knockout/index.delete'
import adminPairingsKnockoutHandler from '../server/api/admin/tournaments/[id]/knockout/pairings.put'
import adminGenerateCalendarHandler from '../server/api/admin/tournaments/[id]/calendar/generate.post'
import adminFinishMatchHandler from '../server/api/admin/tournaments/[id]/matches/[matchId]/finish.post'
import adminStartMatchHandler from '../server/api/admin/tournaments/[id]/matches/[matchId]/start.post'
import loginHandler from '../server/api/admin/login.post'
import publicLiveHandler from '../server/api/tournaments/[id]/live.get'
import publicListMatchesHandler from '../server/api/tournaments/[id]/matches/index.get'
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

interface ApiIssue {
  path: string
  code: string
  message: string
}

interface ApiErrorBody {
  error: string
  issues?: ApiIssue[]
}

interface GeneratedBody {
  ok: true
  matchCount: number
  revision: number
}

interface AppliedBody {
  ok: true
  revision: number
}

interface AdvancedBody {
  ok: true
  filledCount: number
  revision: number
}

interface DeletedBody {
  ok: true
  count: number
}

interface GroupFixture {
  groupId: number
  teamIds: number[]
}

interface SeededTournament {
  tournamentId: number
  groups: GroupFixture[]
}

type MatchRow = typeof matches.$inferSelect

let passwordHash = ''
let testDatabase: TestDatabase
let server: Server | undefined
let baseUrl = ''
let adminCookie = ''

function getDb(): TestDatabase['db'] {
  return testDatabase.db
}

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

function expectNoStore(response: Response): void {
  expect(response.headers.get('cache-control')).toBe('no-store')
}

async function expectError(
  response: Response,
  status: number,
  code: string,
): Promise<void> {
  expect(response.status).toBe(status)
  expectNoStore(response)
  expect(await response.json()).toEqual({ error: code })
}

async function expectInvalidId(response: Response): Promise<void> {
  await expectError(response, 400, 'invalid_id')
}

function knockoutPath(
  tournamentId: number | string,
  leaf: '' | 'generate' | 'pairings' | 'advance',
): string {
  const basePath = `/api/admin/tournaments/${tournamentId}/knockout`

  return leaf === '' ? basePath : `${basePath}/${leaf}`
}

function matchLifecyclePath(
  tournamentId: number | string,
  matchId: number | string,
  action: 'start' | 'finish',
): string {
  return `/api/admin/tournaments/${tournamentId}/matches/${matchId}/${action}`
}

function insertTournament(
  overrides: Partial<NewTournament> = {},
): number {
  const row = getDb()
    .insert(tournaments)
    .values({
      name: 'Torneo de prueba',
      status: 'in_progress',
      qualifiersPerGroup: 2,
      knockoutStart: 'semifinal',
      thirdPlaceMatch: 1,
      ...overrides,
    })
    .returning({ id: tournaments.id })
    .get()

  if (row === undefined) {
    throw new Error('Expected the tournament to be inserted')
  }

  return row.id
}

function insertGroupRow(
  tournamentId: number,
  name: string,
  sortOrder: number,
): number {
  const row = getDb()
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
  const row = getDb()
    .insert(teams)
    .values({ tournamentId, name, groupId, ...overrides })
    .returning({ id: teams.id })
    .get()

  if (row === undefined) {
    throw new Error('Expected the team to be inserted')
  }

  return row.id
}

function nextMatchOrder(tournamentId: number): number {
  const rows = getDb()
    .select({ matchOrder: matches.matchOrder })
    .from(matches)
    .where(eq(matches.tournamentId, tournamentId))
    .all()

  return rows.reduce((maximum, row) => Math.max(maximum, row.matchOrder), 0) + 1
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
  status?: NewMatch['status']
  homeGoals?: number
  awayGoals?: number
}

function insertMatchRow(
  tournamentId: number,
  options: MatchOptions = {},
): number {
  const row = getDb()
    .insert(matches)
    .values({
      tournamentId,
      stage: options.stage ?? 'group',
      groupId: options.groupId ?? null,
      roundNumber: options.roundNumber ?? null,
      matchOrder: options.matchOrder ?? nextMatchOrder(tournamentId),
      homeTeamId: options.homeTeamId ?? null,
      awayTeamId: options.awayTeamId ?? null,
      homeLabel: options.homeLabel ?? null,
      awayLabel: options.awayLabel ?? null,
      scheduledAt: options.scheduledAt ?? null,
      status: options.status ?? 'scheduled',
      homeGoals: options.homeGoals ?? 0,
      awayGoals: options.awayGoals ?? 0,
    })
    .returning({ id: matches.id })
    .get()

  if (row === undefined) {
    throw new Error('Expected the match to be inserted')
  }

  return row.id
}

function updateMatchRow(matchId: number, values: Partial<NewMatch>): void {
  getDb().update(matches).set(values).where(eq(matches.id, matchId)).run()
}

function seedTournamentWithGroups(
  groupSizes: readonly number[],
  tournamentOverrides: Partial<NewTournament> = {},
  teamOverrides: Partial<NewTeam> = {},
): SeededTournament {
  const tournamentId = insertTournament(tournamentOverrides)
  const seededGroups = groupSizes.map((groupSize, groupIndex) => {
    const groupId = insertGroupRow(
      tournamentId,
      `Grupo ${String.fromCharCode(65 + groupIndex)}`,
      groupIndex + 1,
    )
    const teamIds = Array.from({ length: groupSize }, (_, teamIndex) =>
      insertTeamRow(
        tournamentId,
        `Equipo ${String.fromCharCode(65 + groupIndex)}${teamIndex + 1}`,
        groupId,
        teamOverrides,
      ),
    )

    return { groupId, teamIds }
  })

  return { tournamentId, groups: seededGroups }
}

function teamAt(group: GroupFixture, index: number): number {
  const teamId = group.teamIds[index]

  if (teamId === undefined) {
    throw new Error(`Expected a team at index ${index}`)
  }

  return teamId
}

function finishGroupMatch(
  tournamentId: number,
  groupId: number,
  homeTeamId: number,
  awayTeamId: number,
  homeGoals = 1,
  awayGoals = 0,
): number {
  return insertMatchRow(tournamentId, {
    stage: 'group',
    groupId,
    roundNumber: 1,
    homeTeamId,
    awayTeamId,
    homeGoals,
    awayGoals,
    status: 'finished',
  })
}

function completeGroups(
  tournamentId: number,
  seededGroups: readonly GroupFixture[],
  drawGroups: readonly number[] = [],
): void {
  seededGroups.forEach((group, groupIndex) => {
    const isDrawGroup = drawGroups.includes(groupIndex)

    for (let first = 0; first < group.teamIds.length; first += 1) {
      for (let second = first + 1; second < group.teamIds.length; second += 1) {
        const isDrawn = isDrawGroup && first === 0 && second === 1

        finishGroupMatch(
          tournamentId,
          group.groupId,
          teamAt(group, first),
          teamAt(group, second),
          1,
          isDrawn ? 1 : 0,
        )
      }
    }
  })
}

interface CompletedOptions {
  groupSizes?: readonly number[]
  tournamentOverrides?: Partial<NewTournament>
  teamOverrides?: Partial<NewTeam>
  drawGroups?: readonly number[]
}

function seedCompletedTournament(
  options: CompletedOptions = {},
): SeededTournament {
  const seeded = seedTournamentWithGroups(
    options.groupSizes ?? [2, 2],
    options.tournamentOverrides,
    options.teamOverrides,
  )

  completeGroups(seeded.tournamentId, seeded.groups, options.drawGroups)

  return seeded
}

function getMatchRows(tournamentId: number): MatchRow[] {
  return getDb()
    .select()
    .from(matches)
    .where(eq(matches.tournamentId, tournamentId))
    .orderBy(asc(matches.matchOrder), asc(matches.id))
    .all()
}

function getKnockoutRows(tournamentId: number): MatchRow[] {
  return getMatchRows(tournamentId).filter((match) => match.stage !== 'group')
}

function getGroupRows(tournamentId: number): MatchRow[] {
  return getMatchRows(tournamentId).filter((match) => match.stage === 'group')
}

function getStageRows(
  tournamentId: number,
  stage: NewMatch['stage'],
): MatchRow[] {
  return getKnockoutRows(tournamentId).filter((match) => match.stage === stage)
}

function firstRoundRows(tournamentId: number): MatchRow[] {
  const knockoutRows = getKnockoutRows(tournamentId)

  if (knockoutRows.some((match) => match.stage === 'quarterfinal')) {
    return knockoutRows.filter((match) => match.stage === 'quarterfinal')
  }

  return knockoutRows.filter((match) => match.stage === 'semifinal')
}

function revisionOf(tournamentId: number): number {
  const row = getDb()
    .select({ revision: tournaments.revision })
    .from(tournaments)
    .where(eq(tournaments.id, tournamentId))
    .get()

  if (row === undefined) {
    throw new Error('Expected the tournament to exist')
  }

  return row.revision
}

function databaseSnapshot(tournamentId: number): string {
  const matchRows = getDb()
    .select()
    .from(matches)
    .where(eq(matches.tournamentId, tournamentId))
    .orderBy(asc(matches.matchOrder), asc(matches.id))
    .all()
  const tournamentRow = getDb()
    .select({
      revision: tournaments.revision,
      updatedAt: tournaments.updatedAt,
    })
    .from(tournaments)
    .where(eq(tournaments.id, tournamentId))
    .get()

  return JSON.stringify({ matchRows, tournamentRow })
}

async function generateBracket(tournamentId: number): Promise<GeneratedBody> {
  const response = await adminRequest(knockoutPath(tournamentId, 'generate'), {
    method: 'POST',
  })
  expect(response.status).toBe(200)
  expectNoStore(response)

  return (await response.json()) as GeneratedBody
}

function putPairings(
  tournamentId: number | string,
  body: unknown,
): Promise<Response> {
  return adminRequest(knockoutPath(tournamentId, 'pairings'), {
    method: 'PUT',
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

async function applyClassification(tournamentId: number): Promise<number> {
  const response = await putPairings(tournamentId, { mode: 'classification' })
  expect(response.status).toBe(200)
  expectNoStore(response)
  const body = (await response.json()) as AppliedBody
  expect(body).toEqual({ ok: true, revision: expect.any(Number) })

  return body.revision
}

function manualBody(
  rows: readonly { id: number }[],
  assignments: readonly (readonly [number, number])[],
): { mode: 'manual'; pairings: Array<{
  matchId: number
  homeTeamId: number
  awayTeamId: number
}> } {
  return {
    mode: 'manual',
    pairings: rows.map((row, index) => {
      const assignment = assignments[index]

      if (assignment === undefined) {
        throw new Error(`Missing assignment for pairing ${index}`)
      }

      return {
        matchId: row.id,
        homeTeamId: assignment[0],
        awayTeamId: assignment[1],
      }
    }),
  }
}

function winnerTeamId(
  row: MatchRow,
  homeGoals: number,
  awayGoals: number,
): number {
  const winner = homeGoals > awayGoals ? row.homeTeamId : row.awayTeamId

  if (winner === null) {
    throw new Error('Expected both teams to be known')
  }

  return winner
}

function loserTeamId(
  row: MatchRow,
  homeGoals: number,
  awayGoals: number,
): number {
  const loser = homeGoals > awayGoals ? row.awayTeamId : row.homeTeamId

  if (loser === null) {
    throw new Error('Expected both teams to be known')
  }

  return loser
}

function expectIssuePaths(body: ApiErrorBody, paths: readonly string[]): void {
  expect(body.error).toBe('invalid_request')
  expect(Object.keys(body).sort()).toEqual(['error', 'issues'])
  expect(body.issues).toBeDefined()
  const issuePaths = (body.issues ?? []).map((issue) => issue.path)

  for (const path of paths) {
    expect(issuePaths).toContain(path)
  }

  for (const issue of body.issues ?? []) {
    expect(Object.keys(issue).sort()).toEqual(['code', 'message', 'path'])
  }
}

const invalidBodies: ReadonlyArray<{
  label: string
  body: unknown
  paths: readonly string[]
}> = [
  { label: 'missing mode', body: {}, paths: ['mode'] },
  { label: 'unknown mode', body: { mode: 'bogus' }, paths: ['mode'] },
  {
    label: 'classification with pairings',
    body: { mode: 'classification', pairings: [] },
    paths: ['pairings'],
  },
  {
    label: 'manual without pairings',
    body: { mode: 'manual' },
    paths: ['pairings'],
  },
  {
    label: 'manual with empty pairings',
    body: { mode: 'manual', pairings: [] },
    paths: ['pairings'],
  },
  {
    label: 'duplicate match id',
    body: {
      mode: 'manual',
      pairings: [
        { matchId: 1, homeTeamId: 10, awayTeamId: 11 },
        { matchId: 1, homeTeamId: 12, awayTeamId: 13 },
      ],
    },
    paths: ['pairings.1.matchId'],
  },
  {
    label: 'duplicate team id',
    body: {
      mode: 'manual',
      pairings: [
        { matchId: 1, homeTeamId: 10, awayTeamId: 11 },
        { matchId: 2, homeTeamId: 10, awayTeamId: 12 },
      ],
    },
    paths: ['pairings.1.homeTeamId'],
  },
  {
    label: 'same home and away team',
    body: {
      mode: 'manual',
      pairings: [{ matchId: 1, homeTeamId: 10, awayTeamId: 10 }],
    },
    paths: ['pairings.0.awayTeamId'],
  },
  {
    label: 'unknown top-level key',
    body: { mode: 'classification', extra: true },
    paths: ['extra'],
  },
  {
    label: 'unknown pairing key',
    body: {
      mode: 'manual',
      pairings: [
        { matchId: 1, homeTeamId: 2, awayTeamId: 3, extra: true },
      ],
    },
    paths: ['pairings.0.extra'],
  },
  {
    label: 'string match id',
    body: {
      mode: 'manual',
      pairings: [{ matchId: '1', homeTeamId: 2, awayTeamId: 3 }],
    },
    paths: ['pairings.0.matchId'],
  },
  {
    label: 'fractional match id',
    body: {
      mode: 'manual',
      pairings: [{ matchId: 1.5, homeTeamId: 2, awayTeamId: 3 }],
    },
    paths: ['pairings.0.matchId'],
  },
  {
    label: 'non-positive team id',
    body: {
      mode: 'manual',
      pairings: [{ matchId: 1, homeTeamId: 0, awayTeamId: 3 }],
    },
    paths: ['pairings.0.homeTeamId'],
  },
]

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
  router.get('/api/tournaments/:id/live', publicLiveHandler)
  router.get('/api/tournaments/:id/matches', publicListMatchesHandler)
  router.post(
    '/api/admin/tournaments/:id/calendar/generate',
    adminGenerateCalendarHandler,
  )
  router.post(
    '/api/admin/tournaments/:id/knockout/generate',
    adminGenerateKnockoutHandler,
  )
  router.put(
    '/api/admin/tournaments/:id/knockout/pairings',
    adminPairingsKnockoutHandler,
  )
  router.post(
    '/api/admin/tournaments/:id/knockout/advance',
    adminAdvanceKnockoutHandler,
  )
  router.delete(
    '/api/admin/tournaments/:id/knockout',
    adminDeleteKnockoutHandler,
  )
  router.post(
    '/api/admin/tournaments/:id/matches/:matchId/start',
    adminStartMatchHandler,
  )
  router.post(
    '/api/admin/tournaments/:id/matches/:matchId/finish',
    adminFinishMatchHandler,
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
  getDb().delete(tournaments).run()
})

describe('knockout guards', () => {
  it('returns 401 without a session and 403 for a foreign origin without changing the database', async () => {
    const fixture = seedCompletedTournament({ groupSizes: [2, 2] })
    await generateBracket(fixture.tournamentId)

    const routes: ReadonlyArray<{
      method: string
      path: string
      body?: string
    }> = [
      {
        method: 'POST',
        path: knockoutPath(fixture.tournamentId, 'generate'),
      },
      {
        method: 'PUT',
        path: knockoutPath(fixture.tournamentId, 'pairings'),
        body: JSON.stringify({ mode: 'classification' }),
      },
      {
        method: 'POST',
        path: knockoutPath(fixture.tournamentId, 'advance'),
      },
      {
        method: 'DELETE',
        path: knockoutPath(fixture.tournamentId, ''),
      },
    ]
    const before = databaseSnapshot(fixture.tournamentId)

    for (const route of routes) {
      await expectError(
        await request(route.path, {
          method: route.method,
          body: route.body,
        }),
        401,
        'unauthorized',
      )
    }

    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)

    for (const route of routes) {
      await expectError(
        await adminRequest(route.path, {
          method: route.method,
          body: route.body,
          origin: FOREIGN_ORIGIN,
        }),
        403,
        'forbidden_origin',
      )
    }

    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
  })

  it('returns invalid_id for every invalid tournament id before the body or the service', async () => {
    const fixture = seedCompletedTournament({ groupSizes: [2, 2] })
    await generateBracket(fixture.tournamentId)
    const before = databaseSnapshot(fixture.tournamentId)

    for (const invalidId of INVALID_IDS) {
      await expectInvalidId(
        await adminRequest(knockoutPath(invalidId, 'generate'), {
          method: 'POST',
          body: '{"ignored":true}',
        }),
      )
      await expectInvalidId(
        await adminRequest(knockoutPath(invalidId, 'pairings'), {
          method: 'PUT',
          body: JSON.stringify({ mode: 'classification' }),
        }),
      )
      await expectInvalidId(
        await adminRequest(knockoutPath(invalidId, 'advance'), {
          method: 'POST',
          body: '{"ignored":true}',
        }),
      )
      await expectInvalidId(
        await adminRequest(knockoutPath(invalidId, ''), {
          method: 'DELETE',
          body: '{"ignored":true}',
        }),
      )
    }

    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
  })

  it('returns not_found on every route for a missing tournament', async () => {
    await expectError(
      await adminRequest(knockoutPath(MISSING_ID, 'generate'), {
        method: 'POST',
      }),
      404,
      'not_found',
    )
    await expectError(
      await putPairings(MISSING_ID, { mode: 'classification' }),
      404,
      'not_found',
    )
    await expectError(
      await adminRequest(knockoutPath(MISSING_ID, 'advance'), {
        method: 'POST',
      }),
      404,
      'not_found',
    )
    await expectError(
      await adminRequest(knockoutPath(MISSING_ID, ''), {
        method: 'DELETE',
      }),
      404,
      'not_found',
    )
  })
})

describe('knockout generation', () => {
  it('generates the bracket, bumps the revision, exposes it through /live and ignores the body', async () => {
    const fixture = seedCompletedTournament({ groupSizes: [2, 2] })

    const response = await adminRequest(
      knockoutPath(fixture.tournamentId, 'generate'),
      {
        method: 'POST',
        body: 'this body must be ignored',
        contentType: 'application/json',
      },
    )
    expect(response.status).toBe(200)
    expectNoStore(response)
    expect(await response.json()).toEqual({
      ok: true,
      matchCount: 4,
      revision: 1,
    })

    const knockoutRows = getKnockoutRows(fixture.tournamentId)
    expect(knockoutRows.map((match) => match.stage)).toEqual([
      'semifinal',
      'semifinal',
      'third_place',
      'final',
    ])
    expect(
      knockoutRows.map((match) => [match.homeLabel, match.awayLabel]),
    ).toEqual([
      ['1.º Grupo A', '2.º Grupo B'],
      ['1.º Grupo B', '2.º Grupo A'],
      ['Perdedor SF1', 'Perdedor SF2'],
      ['Ganador SF1', 'Ganador SF2'],
    ])
    expect(
      knockoutRows.every(
        (match) =>
          match.homeTeamId === null &&
          match.awayTeamId === null &&
          match.status === 'scheduled',
      ),
    ).toBe(true)
    expect(revisionOf(fixture.tournamentId)).toBe(1)

    const liveResponse = await request(
      `/api/tournaments/${fixture.tournamentId}/live?since=0`,
      { origin: null },
    )
    expect(liveResponse.status).toBe(200)
    expectNoStore(liveResponse)
    const live = (await liveResponse.json()) as { revision: number }
    expect(Object.keys(live).sort()).toEqual([
      'display',
      'liveMatch',
      'revision',
      'upcomingMatches',
    ])
    expect(live.revision).toBe(1)

    const unchangedLiveResponse = await request(
      `/api/tournaments/${fixture.tournamentId}/live?since=1`,
      { origin: null },
    )
    expect(unchangedLiveResponse.status).toBe(200)
    expect(await unchangedLiveResponse.json()).toEqual({ changed: false })
  })

  it('maps every generation precondition to 409 and changes nothing', async () => {
    const cases: ReadonlyArray<{
      code: string
      setup: () => number
    }> = [
      {
        code: 'no_groups',
        setup: () => insertTournament(),
      },
      {
        code: 'groups_incomplete',
        setup: () => seedTournamentWithGroups([2, 2]).tournamentId,
      },
      {
        code: 'unresolved_tie',
        setup: () => {
          const seeded = seedCompletedTournament({
            groupSizes: [2, 2, 2, 2],
            tournamentOverrides: {
              qualifiersPerGroup: 1,
              knockoutStart: 'semifinal',
            },
            drawGroups: [0],
          })

          return seeded.tournamentId
        },
      },
      {
        code: 'qualifier_count_mismatch',
        setup: () =>
          seedCompletedTournament({
            groupSizes: [2, 2],
            tournamentOverrides: { qualifiersPerGroup: 1 },
          }).tournamentId,
      },
      {
        code: 'matches_started',
        setup: () => {
          const seeded = seedCompletedTournament({ groupSizes: [2, 2] })
          insertMatchRow(seeded.tournamentId, {
            stage: 'semifinal',
            status: 'live',
          })

          return seeded.tournamentId
        },
      },
    ]

    for (const testCase of cases) {
      const tournamentId = testCase.setup()
      const before = databaseSnapshot(tournamentId)

      await expectError(
        await adminRequest(knockoutPath(tournamentId, 'generate'), {
          method: 'POST',
        }),
        409,
        testCase.code,
      )
      expect(databaseSnapshot(tournamentId)).toBe(before)
    }
  })
})

describe('knockout pairings validation', () => {
  it('rejects invalid bodies with invalid_request and issue paths, keeping the revision', async () => {
    const fixture = seedCompletedTournament({ groupSizes: [2, 2] })
    await generateBracket(fixture.tournamentId)
    expect(revisionOf(fixture.tournamentId)).toBe(1)

    for (const invalid of invalidBodies) {
      const response = await putPairings(fixture.tournamentId, invalid.body)
      expect(response.status).toBe(400)
      expectNoStore(response)
      const body = (await response.json()) as ApiErrorBody
      expectIssuePaths(body, invalid.paths)
      expect(revisionOf(fixture.tournamentId)).toBe(1)
    }

    const malformed = await putPairings(fixture.tournamentId, 'not-json')
    expect(malformed.status).toBe(400)
    expectNoStore(malformed)
    const malformedBody = (await malformed.json()) as ApiErrorBody
    expectIssuePaths(malformedBody, [''])
    expect(revisionOf(fixture.tournamentId)).toBe(1)
  })

  it('checks the id before the body and the body before the tournament', async () => {
    const fixture = seedCompletedTournament({ groupSizes: [2, 2] })
    await generateBracket(fixture.tournamentId)
    const before = databaseSnapshot(fixture.tournamentId)

    const invalidIdResponse = await putPairings('abc', {})
    expect(invalidIdResponse.status).toBe(400)
    expect(await invalidIdResponse.json()).toEqual({ error: 'invalid_id' })
    expectNoStore(invalidIdResponse)

    const invalidBodyResponse = await putPairings(MISSING_ID, {})
    expect(invalidBodyResponse.status).toBe(400)
    const invalidBody = (await invalidBodyResponse.json()) as ApiErrorBody
    expectIssuePaths(invalidBody, ['mode'])
    expectNoStore(invalidBodyResponse)

    await expectError(
      await putPairings(MISSING_ID, { mode: 'classification' }),
      404,
      'not_found',
    )
    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
  })

  it('applies classification pairings and bumps the revision once', async () => {
    const fixture = seedCompletedTournament({ groupSizes: [2, 2] })
    await generateBracket(fixture.tournamentId)
    const [groupA, groupB] = fixture.groups

    if (groupA === undefined || groupB === undefined) {
      throw new Error('Expected two groups')
    }

    const response = await putPairings(fixture.tournamentId, {
      mode: 'classification',
    })
    expect(response.status).toBe(200)
    expectNoStore(response)
    expect(await response.json()).toEqual({ ok: true, revision: 2 })

    const semifinals = getStageRows(fixture.tournamentId, 'semifinal')
    expect(
      semifinals.map((match) => [
        match.homeTeamId,
        match.awayTeamId,
        match.homeLabel,
        match.awayLabel,
      ]),
    ).toEqual([
      [teamAt(groupA, 0), teamAt(groupB, 1), null, null],
      [teamAt(groupB, 0), teamAt(groupA, 1), null, null],
    ])
    expect(revisionOf(fixture.tournamentId)).toBe(2)

    const [thirdPlace] = getStageRows(fixture.tournamentId, 'third_place')
    const [final] = getStageRows(fixture.tournamentId, 'final')
    expect([thirdPlace?.homeLabel, thirdPlace?.awayLabel]).toEqual([
      'Perdedor SF1',
      'Perdedor SF2',
    ])
    expect([final?.homeLabel, final?.awayLabel]).toEqual([
      'Ganador SF1',
      'Ganador SF2',
    ])
  })

  it('applies manual pairings exactly and bumps the revision on every success', async () => {
    const fixture = seedCompletedTournament({ groupSizes: [2, 2] })
    await generateBracket(fixture.tournamentId)
    const [groupA, groupB] = fixture.groups

    if (groupA === undefined || groupB === undefined) {
      throw new Error('Expected two groups')
    }

    const semifinals = firstRoundRows(fixture.tournamentId)
    const body = manualBody(semifinals, [
      [teamAt(groupA, 1), teamAt(groupB, 0)],
      [teamAt(groupB, 1), teamAt(groupA, 0)],
    ])

    const firstResponse = await putPairings(fixture.tournamentId, body)
    expect(firstResponse.status).toBe(200)
    expectNoStore(firstResponse)
    expect(await firstResponse.json()).toEqual({ ok: true, revision: 2 })

    const secondResponse = await putPairings(fixture.tournamentId, body)
    expect(secondResponse.status).toBe(200)
    expectNoStore(secondResponse)
    expect(await secondResponse.json()).toEqual({ ok: true, revision: 3 })

    const rows = getStageRows(fixture.tournamentId, 'semifinal')
    expect(
      rows.map((match) => [match.homeTeamId, match.awayTeamId]),
    ).toEqual([
      [teamAt(groupA, 1), teamAt(groupB, 0)],
      [teamAt(groupB, 1), teamAt(groupA, 0)],
    ])
    expect(revisionOf(fixture.tournamentId)).toBe(3)
  })
})

describe('knockout pairings service results', () => {
  it('maps tournament_not_found, match_not_found and team_not_found to 404', async () => {
    const fixture = seedCompletedTournament({ groupSizes: [2, 2] })
    await generateBracket(fixture.tournamentId)
    const [groupA, groupB] = fixture.groups

    if (groupA === undefined || groupB === undefined) {
      throw new Error('Expected two groups')
    }

    const semifinals = firstRoundRows(fixture.tournamentId)
    const [first, second] = semifinals

    if (first === undefined || second === undefined) {
      throw new Error('Expected two semifinals')
    }

    const otherTournamentId = insertTournament({ name: 'Otro torneo' })
    const foreignTeamId = insertTeamRow(otherTournamentId, 'Equipo ajeno', null)
    const states = new Map<number, string>()
    states.set(fixture.tournamentId, databaseSnapshot(fixture.tournamentId))

    await expectError(
      await putPairings(fixture.tournamentId, {
        mode: 'manual',
        pairings: [
          { matchId: first.id, homeTeamId: teamAt(groupA, 0), awayTeamId: teamAt(groupB, 1) },
          { matchId: 999_999, homeTeamId: teamAt(groupB, 0), awayTeamId: teamAt(groupA, 1) },
        ],
      }),
      404,
      'match_not_found',
    )
    expect(databaseSnapshot(fixture.tournamentId)).toBe(
      states.get(fixture.tournamentId),
    )

    await expectError(
      await putPairings(fixture.tournamentId, {
        mode: 'manual',
        pairings: [
          { matchId: first.id, homeTeamId: foreignTeamId, awayTeamId: teamAt(groupB, 1) },
          { matchId: second.id, homeTeamId: teamAt(groupB, 0), awayTeamId: teamAt(groupA, 1) },
        ],
      }),
      404,
      'team_not_found',
    )
    expect(databaseSnapshot(fixture.tournamentId)).toBe(
      states.get(fixture.tournamentId),
    )
  })

  it('maps match_not_first_round to 400 with the service status as the error code', async () => {
    const fixture = seedCompletedTournament({
      groupSizes: [2, 2, 2, 2],
      tournamentOverrides: { knockoutStart: 'quarterfinal' },
    })
    await generateBracket(fixture.tournamentId)
    const quarterfinals = getStageRows(fixture.tournamentId, 'quarterfinal')
    const [semifinal] = getStageRows(fixture.tournamentId, 'semifinal')
    const [first, second, third, fourth] = quarterfinals

    if (
      first === undefined ||
      second === undefined ||
      third === undefined ||
      fourth === undefined ||
      semifinal === undefined
    ) {
      throw new Error('Expected four quarterfinals and a semifinal')
    }

    const before = databaseSnapshot(fixture.tournamentId)

    await expectError(
      await putPairings(fixture.tournamentId, {
        mode: 'manual',
        pairings: [
          { matchId: first.id, homeTeamId: 1, awayTeamId: 2 },
          { matchId: second.id, homeTeamId: 3, awayTeamId: 4 },
          { matchId: third.id, homeTeamId: 5, awayTeamId: 6 },
          { matchId: semifinal.id, homeTeamId: 7, awayTeamId: 8 },
        ],
      }),
      400,
      'match_not_first_round',
    )
    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
  })

  it('maps pairings_mismatch to 400 with the service status as the error code', async () => {
    const fixture = seedCompletedTournament({ groupSizes: [2, 2] })
    await generateBracket(fixture.tournamentId)
    const before = databaseSnapshot(fixture.tournamentId)
    const [first] = firstRoundRows(fixture.tournamentId)

    if (first === undefined) {
      throw new Error('Expected a first-round match')
    }

    await expectError(
      await putPairings(fixture.tournamentId, {
        mode: 'manual',
        pairings: [{ matchId: first.id, homeTeamId: 1, awayTeamId: 2 }],
      }),
      400,
      'pairings_mismatch',
    )
    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
  })

  const conflictCases: ReadonlyArray<{
    code: string
    setup: (fixture: SeededTournament) => void
    body: (fixture: SeededTournament) => unknown
  }> = [
    {
      code: 'team_not_qualified',
      setup: () => undefined,
      body: (fixture) => {
        const [groupA, groupB] = fixture.groups

        if (groupA === undefined || groupB === undefined) {
          throw new Error('Expected two groups')
        }

        const semifinals = firstRoundRows(fixture.tournamentId)

        return manualBody(semifinals, [
          [teamAt(groupA, 0), teamAt(groupA, 2)],
          [teamAt(groupB, 0), teamAt(groupB, 1)],
        ])
      },
    },
    {
      code: 'no_knockout_matches',
      setup: () => undefined,
      body: () => ({ mode: 'classification' }),
    },
    {
      code: 'bracket_incomplete',
      setup: (fixture) => {
        const [final] = getStageRows(fixture.tournamentId, 'final')

        if (final === undefined) {
          throw new Error('Expected the final')
        }

        getDb().delete(matches).where(eq(matches.id, final.id)).run()
      },
      body: () => ({ mode: 'classification' }),
    },
    {
      code: 'groups_incomplete',
      setup: (fixture) => {
        const [groupMatch] = getGroupRows(fixture.tournamentId)

        if (groupMatch === undefined) {
          throw new Error('Expected a group match')
        }

        updateMatchRow(groupMatch.id, { status: 'scheduled' })
      },
      body: () => ({ mode: 'classification' }),
    },
    {
      code: 'unresolved_tie',
      setup: (fixture) => {
        const [groupMatch] = getGroupRows(fixture.tournamentId)

        if (groupMatch === undefined) {
          throw new Error('Expected a group match')
        }

        updateMatchRow(groupMatch.id, { homeGoals: 1, awayGoals: 1 })
      },
      body: () => ({ mode: 'classification' }),
    },
    {
      code: 'qualifier_count_mismatch',
      setup: (fixture) => {
        getDb()
          .update(tournaments)
          .set({ qualifiersPerGroup: 1 })
          .where(eq(tournaments.id, fixture.tournamentId))
          .run()
      },
      body: () => ({ mode: 'classification' }),
    },
    {
      code: 'matches_started',
      setup: (fixture) => {
        const [semifinal] = firstRoundRows(fixture.tournamentId)

        if (semifinal === undefined) {
          throw new Error('Expected a first-round match')
        }

        updateMatchRow(semifinal.id, { status: 'live' })
      },
      body: () => ({ mode: 'classification' }),
    },
    {
      code: 'dependent_match_started',
      setup: (fixture) => {
        const [final] = getStageRows(fixture.tournamentId, 'final')

        if (final === undefined) {
          throw new Error('Expected the final')
        }

        updateMatchRow(final.id, { status: 'live' })
      },
      body: () => ({ mode: 'classification' }),
    },
  ]

  it('maps every 409 service status with the exact error body', async () => {
    for (const testCase of conflictCases) {
      getDb().delete(tournaments).run()

      const fixture =
        testCase.code === 'team_not_qualified'
          ? seedCompletedTournament({
              groupSizes: [3, 3],
              tournamentOverrides: { qualifiersPerGroup: 2 },
            })
          : testCase.code === 'unresolved_tie'
            ? seedCompletedTournament({
                groupSizes: [2, 2, 2, 2],
                tournamentOverrides: {
                  qualifiersPerGroup: 1,
                  knockoutStart: 'semifinal',
                },
              })
            : seedCompletedTournament({ groupSizes: [2, 2] })

      if (testCase.code !== 'no_knockout_matches') {
        await generateBracket(fixture.tournamentId)
      }

      if (testCase.code === 'dependent_match_started') {
        await applyClassification(fixture.tournamentId)
      }

      testCase.setup(fixture)
      const before = databaseSnapshot(fixture.tournamentId)

      await expectError(
        await putPairings(fixture.tournamentId, testCase.body(fixture)),
        409,
        testCase.code,
      )
      expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
    }
  })
})

describe('knockout advance', () => {
  async function seededQuarterfinalBracket(): Promise<SeededTournament> {
    const fixture = seedCompletedTournament({
      groupSizes: [2, 2, 2, 2],
      tournamentOverrides: {
        qualifiersPerGroup: 2,
        knockoutStart: 'quarterfinal',
      },
    })
    await generateBracket(fixture.tournamentId)
    await applyClassification(fixture.tournamentId)

    return fixture
  }

  it('fills the semifinals after the quarterfinals finish', async () => {
    const fixture = await seededQuarterfinalBracket()
    const quarterfinals = getStageRows(fixture.tournamentId, 'quarterfinal')
    const [first, second, third, fourth] = quarterfinals

    if (
      first === undefined ||
      second === undefined ||
      third === undefined ||
      fourth === undefined
    ) {
      throw new Error('Expected four quarterfinals')
    }

    updateMatchRow(first.id, { status: 'finished', homeGoals: 1, awayGoals: 0 })
    updateMatchRow(second.id, { status: 'finished', homeGoals: 0, awayGoals: 2 })
    updateMatchRow(third.id, { status: 'finished', homeGoals: 2, awayGoals: 1 })
    updateMatchRow(fourth.id, { status: 'finished', homeGoals: 0, awayGoals: 1 })

    const response = await adminRequest(
      knockoutPath(fixture.tournamentId, 'advance'),
      { method: 'POST' },
    )
    expect(response.status).toBe(200)
    expectNoStore(response)
    expect(await response.json()).toEqual({
      ok: true,
      filledCount: 2,
      revision: 3,
    })

    const semifinals = getStageRows(fixture.tournamentId, 'semifinal')
    expect(
      semifinals.map((match) => [
        match.homeTeamId,
        match.awayTeamId,
        match.homeLabel,
        match.awayLabel,
      ]),
    ).toEqual([
      [winnerTeamId(first, 1, 0), winnerTeamId(second, 0, 2), null, null],
      [winnerTeamId(third, 2, 1), winnerTeamId(fourth, 0, 1), null, null],
    ])
    expect(revisionOf(fixture.tournamentId)).toBe(3)
  })

  it('returns round_incomplete while the feeders are unfinished', async () => {
    const fixture = await seededQuarterfinalBracket()
    const before = databaseSnapshot(fixture.tournamentId)

    await expectError(
      await adminRequest(knockoutPath(fixture.tournamentId, 'advance'), {
        method: 'POST',
      }),
      409,
      'round_incomplete',
    )
    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
  })

  it('returns dependent_match_started when the target already started', async () => {
    const fixture = await seededQuarterfinalBracket()
    const quarterfinals = getStageRows(fixture.tournamentId, 'quarterfinal')
    const [first, second, third, fourth] = quarterfinals
    const [semifinal] = getStageRows(fixture.tournamentId, 'semifinal')

    if (
      first === undefined ||
      second === undefined ||
      third === undefined ||
      fourth === undefined ||
      semifinal === undefined
    ) {
      throw new Error('Expected four quarterfinals and a semifinal')
    }

    updateMatchRow(first.id, { status: 'finished', homeGoals: 1, awayGoals: 0 })
    updateMatchRow(second.id, { status: 'finished', homeGoals: 0, awayGoals: 2 })
    updateMatchRow(third.id, { status: 'finished', homeGoals: 2, awayGoals: 1 })
    updateMatchRow(fourth.id, { status: 'finished', homeGoals: 0, awayGoals: 1 })
    updateMatchRow(semifinal.id, {
      status: 'live',
      homeTeamId: winnerTeamId(third, 2, 1),
      awayTeamId: winnerTeamId(fourth, 0, 1),
    })
    const before = databaseSnapshot(fixture.tournamentId)

    await expectError(
      await adminRequest(knockoutPath(fixture.tournamentId, 'advance'), {
        method: 'POST',
      }),
      409,
      'dependent_match_started',
    )
    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
  })

  it('returns no_knockout_matches and bracket_incomplete', async () => {
    const empty = seedCompletedTournament({ groupSizes: [2, 2] })
    const emptyBefore = databaseSnapshot(empty.tournamentId)
    await expectError(
      await adminRequest(knockoutPath(empty.tournamentId, 'advance'), {
        method: 'POST',
      }),
      409,
      'no_knockout_matches',
    )
    expect(databaseSnapshot(empty.tournamentId)).toBe(emptyBefore)

    const incomplete = seedCompletedTournament({ groupSizes: [2, 2] })
    await generateBracket(incomplete.tournamentId)
    const [final] = getStageRows(incomplete.tournamentId, 'final')

    if (final === undefined) {
      throw new Error('Expected the final')
    }

    getDb().delete(matches).where(eq(matches.id, final.id)).run()
    const incompleteBefore = databaseSnapshot(incomplete.tournamentId)

    await expectError(
      await adminRequest(knockoutPath(incomplete.tournamentId, 'advance'), {
        method: 'POST',
      }),
      409,
      'bracket_incomplete',
    )
    expect(databaseSnapshot(incomplete.tournamentId)).toBe(incompleteBefore)
  })

  it('is idempotent once the bracket is complete', async () => {
    const fixture = await seededQuarterfinalBracket()
    const quarterfinals = getStageRows(fixture.tournamentId, 'quarterfinal')

    for (const match of quarterfinals) {
      updateMatchRow(match.id, {
        status: 'finished',
        homeGoals: 1,
        awayGoals: 0,
      })
    }

    const firstAdvance = await adminRequest(
      knockoutPath(fixture.tournamentId, 'advance'),
      { method: 'POST' },
    )
    expect(firstAdvance.status).toBe(200)
    expect(await firstAdvance.json()).toEqual({
      ok: true,
      filledCount: 2,
      revision: 3,
    })

    const semifinals = getStageRows(fixture.tournamentId, 'semifinal')

    for (const match of semifinals) {
      updateMatchRow(match.id, {
        status: 'finished',
        homeGoals: 2,
        awayGoals: 1,
      })
    }

    const secondAdvance = await adminRequest(
      knockoutPath(fixture.tournamentId, 'advance'),
      { method: 'POST' },
    )
    expect(secondAdvance.status).toBe(200)
    expect(await secondAdvance.json()).toEqual({
      ok: true,
      filledCount: 2,
      revision: 4,
    })

    const before = databaseSnapshot(fixture.tournamentId)
    const idempotentAdvance = await adminRequest(
      knockoutPath(fixture.tournamentId, 'advance'),
      { method: 'POST' },
    )
    expect(idempotentAdvance.status).toBe(200)
    expectNoStore(idempotentAdvance)
    expect(await idempotentAdvance.json()).toEqual({
      ok: true,
      filledCount: 0,
      revision: 4,
    })
    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
  })
})

describe('knockout deletion', () => {
  it('deletes only the knockout matches and bumps the revision when a bracket exists', async () => {
    const fixture = seedCompletedTournament({ groupSizes: [2, 2] })
    await generateBracket(fixture.tournamentId)
    expect(getGroupRows(fixture.tournamentId)).toHaveLength(2)
    expect(getKnockoutRows(fixture.tournamentId)).toHaveLength(4)

    const response = await adminRequest(knockoutPath(fixture.tournamentId, ''), {
      method: 'DELETE',
      body: 'this body must be ignored',
      contentType: 'application/json',
    })
    expect(response.status).toBe(200)
    expectNoStore(response)
    expect(await response.json()).toEqual({ ok: true, count: 4 })

    expect(getGroupRows(fixture.tournamentId)).toHaveLength(2)
    expect(getKnockoutRows(fixture.tournamentId)).toEqual([])
    expect(revisionOf(fixture.tournamentId)).toBe(2)
  })

  it('returns count 0 without bumping the revision when there is no bracket', async () => {
    const fixture = seedCompletedTournament({ groupSizes: [2, 2] })
    const before = databaseSnapshot(fixture.tournamentId)

    const response = await adminRequest(knockoutPath(fixture.tournamentId, ''), {
      method: 'DELETE',
    })
    expect(response.status).toBe(200)
    expectNoStore(response)
    expect(await response.json()).toEqual({ ok: true, count: 0 })
    expect(revisionOf(fixture.tournamentId)).toBe(0)
    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
  })

  it('returns matches_started without deleting a started bracket', async () => {
    const fixture = seedCompletedTournament({ groupSizes: [2, 2] })
    await generateBracket(fixture.tournamentId)
    const [semifinal] = getStageRows(fixture.tournamentId, 'semifinal')

    if (semifinal === undefined) {
      throw new Error('Expected a semifinal')
    }

    updateMatchRow(semifinal.id, { status: 'live' })
    const before = databaseSnapshot(fixture.tournamentId)

    await expectError(
      await adminRequest(knockoutPath(fixture.tournamentId, ''), {
        method: 'DELETE',
      }),
      409,
      'matches_started',
    )
    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
  })
})

describe('knockout integration', () => {
  it('lists knockout matches through the public API with stages, labels and team ids', async () => {
    const fixture = seedCompletedTournament({
      groupSizes: [2, 2],
      teamOverrides: {
        captainEmail: 'privado@example.com',
        cycle: 'ciclo-privado-12345',
      },
    })
    const [groupA, groupB] = fixture.groups

    if (groupA === undefined || groupB === undefined) {
      throw new Error('Expected two groups')
    }

    await generateBracket(fixture.tournamentId)
    await applyClassification(fixture.tournamentId)

    const response = await request(
      `/api/tournaments/${fixture.tournamentId}/matches`,
      { origin: null },
    )
    expect(response.status).toBe(200)
    expectNoStore(response)

    const text = await response.text()
    for (const privateValue of [
      'privado@example.com',
      'ciclo-privado-12345',
      'captainEmail',
      '"cycle"',
    ]) {
      expect(text).not.toContain(privateValue)
    }

    const list = JSON.parse(text) as MatchListBody
    expect(list.matches).toHaveLength(6)
    expect(list.matches.map((match) => match.stage)).toEqual([
      'group',
      'group',
      'semifinal',
      'semifinal',
      'third_place',
      'final',
    ])

    for (const match of list.matches) {
      expect(Object.keys(match).sort()).toEqual(MATCH_KEYS)
    }

    const [firstGroup, secondGroup, firstSemifinal, secondSemifinal, third, final] =
      list.matches

    if (
      firstGroup === undefined ||
      secondGroup === undefined ||
      firstSemifinal === undefined ||
      secondSemifinal === undefined ||
      third === undefined ||
      final === undefined
    ) {
      throw new Error('Expected six matches')
    }

    expect(Object.keys(firstGroup.homeTeam!).sort()).toEqual(MATCH_TEAM_KEYS)
    expect(firstSemifinal).toMatchObject({
      stage: 'semifinal',
      groupId: null,
      roundNumber: null,
      homeLabel: null,
      awayLabel: null,
      status: 'scheduled',
    })
    expect(firstSemifinal.homeTeam?.id).toBe(teamAt(groupA, 0))
    expect(firstSemifinal.awayTeam?.id).toBe(teamAt(groupB, 1))
    expect(secondSemifinal.homeTeam?.id).toBe(teamAt(groupB, 0))
    expect(secondSemifinal.awayTeam?.id).toBe(teamAt(groupA, 1))
    expect(third).toMatchObject({
      stage: 'third_place',
      homeTeam: null,
      awayTeam: null,
      homeLabel: 'Perdedor SF1',
      awayLabel: 'Perdedor SF2',
    })
    expect(final).toMatchObject({
      stage: 'final',
      homeTeam: null,
      awayTeam: null,
      homeLabel: 'Ganador SF1',
      awayLabel: 'Ganador SF2',
    })

    const draft = seedCompletedTournament({
      groupSizes: [2, 2],
      tournamentOverrides: { status: 'draft' },
    })
    await generateBracket(draft.tournamentId)

    const draftResponse = await request(
      `/api/tournaments/${draft.tournamentId}/matches`,
      { origin: null },
    )
    const missingResponse = await request(
      `/api/tournaments/${MISSING_ID}/matches`,
      { origin: null },
    )
    expect(draftResponse.status).toBe(404)
    expect(missingResponse.status).toBe(404)
    expect(await draftResponse.text()).toBe(await missingResponse.text())
    expectNoStore(draftResponse)
  })

  it('rejects finishing a drawn knockout match and starting one with empty slots', async () => {
    const unresolved = seedCompletedTournament({ groupSizes: [2, 2] })
    await generateBracket(unresolved.tournamentId)
    const [emptySemifinal] = getStageRows(unresolved.tournamentId, 'semifinal')

    if (emptySemifinal === undefined) {
      throw new Error('Expected a semifinal')
    }

    await expectError(
      await adminRequest(
        matchLifecyclePath(unresolved.tournamentId, emptySemifinal.id, 'start'),
        { method: 'POST' },
      ),
      409,
      'teams_missing',
    )

    const drawn = seedCompletedTournament({ groupSizes: [2, 2] })
    await generateBracket(drawn.tournamentId)
    await applyClassification(drawn.tournamentId)
    const [semifinal] = getStageRows(drawn.tournamentId, 'semifinal')

    if (semifinal === undefined) {
      throw new Error('Expected a semifinal')
    }

    updateMatchRow(semifinal.id, {
      status: 'live',
      homeGoals: 1,
      awayGoals: 1,
    })
    const before = databaseSnapshot(drawn.tournamentId)

    await expectError(
      await adminRequest(
        matchLifecyclePath(drawn.tournamentId, semifinal.id, 'finish'),
        { method: 'POST' },
      ),
      409,
      'knockout_draw',
    )
    expect(databaseSnapshot(drawn.tournamentId)).toBe(before)
  })

  it('advances a completed semifinal round into the final and third place, then plays the final', async () => {
    const fixture = seedCompletedTournament({ groupSizes: [2, 2] })
    await generateBracket(fixture.tournamentId)
    await applyClassification(fixture.tournamentId)
    const semifinals = getStageRows(fixture.tournamentId, 'semifinal')
    const [first, second] = semifinals

    if (first === undefined || second === undefined) {
      throw new Error('Expected two semifinals')
    }

    updateMatchRow(first.id, { status: 'finished', homeGoals: 2, awayGoals: 0 })
    updateMatchRow(second.id, { status: 'finished', homeGoals: 1, awayGoals: 3 })

    const advanceResponse = await adminRequest(
      knockoutPath(fixture.tournamentId, 'advance'),
      { method: 'POST' },
    )
    expect(advanceResponse.status).toBe(200)
    expectNoStore(advanceResponse)
    expect(await advanceResponse.json()).toEqual({
      ok: true,
      filledCount: 2,
      revision: 3,
    })

    const [thirdPlace] = getStageRows(fixture.tournamentId, 'third_place')
    const [final] = getStageRows(fixture.tournamentId, 'final')

    if (thirdPlace === undefined || final === undefined) {
      throw new Error('Expected the third-place match and the final')
    }

    expect([
      thirdPlace.homeTeamId,
      thirdPlace.awayTeamId,
      thirdPlace.homeLabel,
      thirdPlace.awayLabel,
    ]).toEqual([
      loserTeamId(first, 2, 0),
      loserTeamId(second, 1, 3),
      null,
      null,
    ])
    expect([
      final.homeTeamId,
      final.awayTeamId,
      final.homeLabel,
      final.awayLabel,
    ]).toEqual([
      winnerTeamId(first, 2, 0),
      winnerTeamId(second, 1, 3),
      null,
      null,
    ])

    const startResponse = await adminRequest(
      matchLifecyclePath(fixture.tournamentId, final.id, 'start'),
      { method: 'POST' },
    )
    expect(startResponse.status).toBe(200)
    expectNoStore(startResponse)
    const started = (await startResponse.json()) as {
      match: MatchBody
      revision: number
    }
    expect(Object.keys(started).sort()).toEqual(['match', 'revision'])
    expect(started.match.status).toBe('live')
    expect(started.revision).toBe(4)

    updateMatchRow(final.id, { homeGoals: 2, awayGoals: 1 })

    const finishResponse = await adminRequest(
      matchLifecyclePath(fixture.tournamentId, final.id, 'finish'),
      { method: 'POST' },
    )
    expect(finishResponse.status).toBe(200)
    expectNoStore(finishResponse)
    const finished = (await finishResponse.json()) as {
      match: MatchBody
      revision: number
    }
    expect(Object.keys(finished).sort()).toEqual(['match', 'revision'])
    expect(finished.match.status).toBe('finished')
    expect(finished.match.homeGoals).toBe(2)
    expect(finished.match.awayGoals).toBe(1)
    expect(finished.revision).toBe(5)
  })

  it('keeps the existing knockout_matches_exist conflict when regenerating the group calendar', async () => {
    const fixture = seedTournamentWithGroups([2, 2])
    insertMatchRow(fixture.tournamentId, {
      stage: 'semifinal',
      homeTeamId: teamAt(fixture.groups[0]!, 0),
      awayTeamId: teamAt(fixture.groups[1]!, 0),
    })
    const before = databaseSnapshot(fixture.tournamentId)

    await expectError(
      await adminRequest(
        `/api/admin/tournaments/${fixture.tournamentId}/calendar/generate`,
        { method: 'POST' },
      ),
      409,
      'knockout_matches_exist',
    )
    expect(databaseSnapshot(fixture.tournamentId)).toBe(before)
  })
})
