import { and, count, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  teamCrests,
  teams,
  tournaments,
  type NewTeam,
} from '../server/database/schema'
import {
  getTeamCrest,
  putTeamCrest,
  removeTeamCrest,
} from '../server/services/team-crests'
import { getTeam } from '../server/services/teams'
import { duplicateTournament } from '../server/services/tournaments'
import { tournamentDuplicateSchema } from '../server/validation/tournament'
import {
  createTestDatabase,
  destroyTestDatabase,
  type TestDatabase,
} from './helpers/database'

const HASH_A = 'aaaaaaaaaaaaaaaa'
const HASH_B = 'bbbbbbbbbbbbbbbb'

let testDatabase: TestDatabase
let db: TestDatabase['db']

beforeEach(() => {
  testDatabase = createTestDatabase()
  db = testDatabase.db
})

afterEach(() => {
  destroyTestDatabase(testDatabase)
})

function insertTournament(name = 'Torneo'): number {
  const row = db
    .insert(tournaments)
    .values({ name })
    .returning({ id: tournaments.id })
    .get()

  if (row === undefined) {
    throw new Error('Expected the tournament to be inserted')
  }

  return row.id
}

function insertTeam(
  tournamentId: number,
  name = 'Equipo',
  overrides: Partial<NewTeam> = {},
): number {
  const row = db
    .insert(teams)
    .values({ tournamentId, name, ...overrides })
    .returning({ id: teams.id })
    .get()

  if (row === undefined) {
    throw new Error('Expected the team to be inserted')
  }

  return row.id
}

function revisionOf(tournamentId: number): number {
  const row = db
    .select({ revision: tournaments.revision })
    .from(tournaments)
    .where(eq(tournaments.id, tournamentId))
    .get()

  return row?.revision ?? -1
}

function crestRowCount(tournamentId: number, teamId?: number): number {
  const query = db
    .select({ value: count() })
    .from(teamCrests)
    .where(
      teamId === undefined
        ? eq(teamCrests.tournamentId, tournamentId)
        : and(
            eq(teamCrests.tournamentId, tournamentId),
            eq(teamCrests.teamId, teamId),
          ),
    )

  return query.get()?.value ?? 0
}

function crestPayload(hash: string, content = `webp-${hash}`) {
  return { webp: Buffer.from(content), hash }
}

function crestPath(tournamentId: number, teamId: number, hash: string): string {
  return `/api/tournaments/${tournamentId}/crests/${teamId}-${hash}.webp`
}

function teamBadgePath(teamId: number): string | null | undefined {
  return db
    .select({ badgePath: teams.badgePath })
    .from(teams)
    .where(eq(teams.id, teamId))
    .get()?.badgePath
}

function crestUpdatedAt(teamId: number): string | undefined {
  return db
    .select({ updatedAt: teamCrests.updatedAt })
    .from(teamCrests)
    .where(eq(teamCrests.teamId, teamId))
    .get()?.updatedAt
}

describe('putTeamCrest', () => {
  it('stores the crest, updates badge_path and bumps the revision once', () => {
    const tournamentId = insertTournament()
    const teamId = insertTeam(tournamentId)
    const before = revisionOf(tournamentId)

    const result = putTeamCrest(
      db,
      tournamentId,
      teamId,
      crestPayload(HASH_A),
    )

    if (result.status !== 'updated') {
      throw new Error(`Expected updated, got ${result.status}`)
    }

    const expectedPath = crestPath(tournamentId, teamId, HASH_A)
    expect(result.team.badgePath).toBe(expectedPath)
    expect(result.team.id).toBe(teamId)
    expect(result.team.players).toEqual([])
    expect(teamBadgePath(teamId)).toBe(expectedPath)
    expect(revisionOf(tournamentId)).toBe(before + 1)
    expect(crestRowCount(tournamentId, teamId)).toBe(1)

    const stored = getTeamCrest(db, tournamentId, teamId, HASH_A)
    expect(stored).toEqual({
      status: 'found',
      data: Buffer.from(`webp-${HASH_A}`),
      hash: HASH_A,
    })
  })

  it('is a true no-op for the same hash when badge_path already matches', () => {
    const tournamentId = insertTournament()
    const teamId = insertTeam(tournamentId)

    const first = putTeamCrest(db, tournamentId, teamId, crestPayload(HASH_A))
    if (first.status !== 'updated') {
      throw new Error('Expected the first put to update the crest')
    }

    const revision = revisionOf(tournamentId)
    const updatedAt = crestUpdatedAt(teamId)

    const second = putTeamCrest(
      db,
      tournamentId,
      teamId,
      crestPayload(HASH_A, 'different bytes with the same hash'),
    )

    if (second.status !== 'unchanged') {
      throw new Error(`Expected unchanged, got ${second.status}`)
    }

    expect(second.team.badgePath).toBe(crestPath(tournamentId, teamId, HASH_A))
    expect(revisionOf(tournamentId)).toBe(revision)
    expect(crestUpdatedAt(teamId)).toBe(updatedAt)

    const stored = getTeamCrest(db, tournamentId, teamId, HASH_A)
    expect(stored.status).toBe('found')
    if (stored.status === 'found') {
      expect(stored.data).toEqual(Buffer.from(`webp-${HASH_A}`))
    }
  })

  it('replaces an existing crest and changes the hashed URL', () => {
    const tournamentId = insertTournament()
    const teamId = insertTeam(tournamentId)

    putTeamCrest(db, tournamentId, teamId, crestPayload(HASH_A))
    const revisionBeforeReplace = revisionOf(tournamentId)

    const result = putTeamCrest(
      db,
      tournamentId,
      teamId,
      crestPayload(HASH_B, 'webp-b'),
    )

    if (result.status !== 'updated') {
      throw new Error('Expected the replacement to update the crest')
    }

    expect(result.team.badgePath).toBe(crestPath(tournamentId, teamId, HASH_B))
    expect(teamBadgePath(teamId)).toBe(crestPath(tournamentId, teamId, HASH_B))
    expect(revisionOf(tournamentId)).toBe(revisionBeforeReplace + 1)
    expect(crestRowCount(tournamentId, teamId)).toBe(1)
    expect(getTeamCrest(db, tournamentId, teamId, HASH_A)).toEqual({
      status: 'not_found',
    })

    const stored = getTeamCrest(db, tournamentId, teamId, HASH_B)
    expect(stored.status).toBe('found')
    if (stored.status === 'found') {
      expect(stored.data).toEqual(Buffer.from('webp-b'))
    }
  })

  it('returns not_found for a team from another tournament without touching it', () => {
    const tournamentA = insertTournament('Torneo A')
    const tournamentB = insertTournament('Torneo B')
    const teamA = insertTeam(tournamentA, 'Equipo A')
    const revisionA = revisionOf(tournamentA)
    const revisionB = revisionOf(tournamentB)

    expect(
      putTeamCrest(db, tournamentB, teamA, crestPayload(HASH_A)),
    ).toEqual({ status: 'not_found' })

    expect(teamBadgePath(teamA)).toBeNull()
    expect(crestRowCount(tournamentA)).toBe(0)
    expect(crestRowCount(tournamentB)).toBe(0)
    expect(revisionOf(tournamentA)).toBe(revisionA)
    expect(revisionOf(tournamentB)).toBe(revisionB)
  })
})

describe('removeTeamCrest', () => {
  it('deletes the uploaded crest, clears badge_path and bumps the revision once', () => {
    const tournamentId = insertTournament()
    const teamId = insertTeam(tournamentId)

    putTeamCrest(db, tournamentId, teamId, crestPayload(HASH_A))
    const revision = revisionOf(tournamentId)

    const result = removeTeamCrest(db, tournamentId, teamId)

    if (result.status !== 'removed') {
      throw new Error(`Expected removed, got ${result.status}`)
    }

    expect(result.team.badgePath).toBeNull()
    expect(teamBadgePath(teamId)).toBeNull()
    expect(crestRowCount(tournamentId, teamId)).toBe(0)
    expect(revisionOf(tournamentId)).toBe(revision + 1)
    expect(getTeamCrest(db, tournamentId, teamId, HASH_A)).toEqual({
      status: 'not_found',
    })
  })

  it('is idempotent when there is no uploaded crest', () => {
    const tournamentId = insertTournament()
    const teamId = insertTeam(tournamentId)

    putTeamCrest(db, tournamentId, teamId, crestPayload(HASH_A))
    removeTeamCrest(db, tournamentId, teamId)
    const revision = revisionOf(tournamentId)

    const second = removeTeamCrest(db, tournamentId, teamId)

    if (second.status !== 'unchanged') {
      throw new Error(`Expected unchanged, got ${second.status}`)
    }

    expect(second.team.badgePath).toBeNull()
    expect(revisionOf(tournamentId)).toBe(revision)
  })

  it('leaves a legacy badge_path untouched', () => {
    const tournamentId = insertTournament()
    const teamId = insertTeam(tournamentId, 'Equipo', {
      badgePath: '/escudos/equipo.webp',
    })
    const revision = revisionOf(tournamentId)

    const result = removeTeamCrest(db, tournamentId, teamId)

    if (result.status !== 'unchanged') {
      throw new Error(`Expected unchanged, got ${result.status}`)
    }

    expect(result.team.badgePath).toBe('/escudos/equipo.webp')
    expect(teamBadgePath(teamId)).toBe('/escudos/equipo.webp')
    expect(revisionOf(tournamentId)).toBe(revision)
  })

  it('returns not_found for a team from another tournament without touching it', () => {
    const tournamentA = insertTournament('Torneo A')
    const tournamentB = insertTournament('Torneo B')
    const teamA = insertTeam(tournamentA, 'Equipo A')

    putTeamCrest(db, tournamentA, teamA, crestPayload(HASH_A))
    const revisionA = revisionOf(tournamentA)
    const revisionB = revisionOf(tournamentB)

    expect(removeTeamCrest(db, tournamentB, teamA)).toEqual({
      status: 'not_found',
    })

    expect(teamBadgePath(teamA)).toBe(crestPath(tournamentA, teamA, HASH_A))
    expect(crestRowCount(tournamentA, teamA)).toBe(1)
    expect(revisionOf(tournamentA)).toBe(revisionA)
    expect(revisionOf(tournamentB)).toBe(revisionB)
  })
})

describe('getTeamCrest', () => {
  it('returns not_found for stale, invented or cross-tournament hashes', () => {
    const tournamentA = insertTournament('Torneo A')
    const tournamentB = insertTournament('Torneo B')
    const teamA = insertTeam(tournamentA, 'Equipo A')

    putTeamCrest(db, tournamentA, teamA, crestPayload(HASH_A))

    expect(getTeamCrest(db, tournamentA, teamA, HASH_B)).toEqual({
      status: 'not_found',
    })
    expect(getTeamCrest(db, tournamentA, teamA, '0123456789abcdef')).toEqual({
      status: 'not_found',
    })
    expect(getTeamCrest(db, tournamentB, teamA, HASH_A)).toEqual({
      status: 'not_found',
    })
    expect(getTeamCrest(db, tournamentA, teamA + 1000, HASH_A)).toEqual({
      status: 'not_found',
    })
  })
})

describe('crest cascades', () => {
  it('deletes the crest when its team is deleted', () => {
    const tournamentId = insertTournament()
    const teamId = insertTeam(tournamentId)

    putTeamCrest(db, tournamentId, teamId, crestPayload(HASH_A))

    db.delete(teams).where(eq(teams.id, teamId)).run()

    expect(crestRowCount(tournamentId)).toBe(0)
    expect(
      db.select({ id: teamCrests.teamId }).from(teamCrests).all(),
    ).toEqual([])
  })

  it('deletes the crest when its tournament is deleted', () => {
    const tournamentId = insertTournament()
    const teamId = insertTeam(tournamentId)

    putTeamCrest(db, tournamentId, teamId, crestPayload(HASH_A))

    db.delete(tournaments).where(eq(tournaments.id, tournamentId)).run()

    expect(crestRowCount(tournamentId)).toBe(0)
    expect(db.select({ id: teamCrests.teamId }).from(teamCrests).all()).toEqual(
      [],
    )
  })

  it('creates no crests when a tournament is duplicated', () => {
    const sourceId = insertTournament('IX Edición')
    const teamId = insertTeam(sourceId)

    putTeamCrest(db, sourceId, teamId, crestPayload(HASH_A))

    const result = duplicateTournament(
      db,
      sourceId,
      tournamentDuplicateSchema.parse({ name: 'X Edición' }),
    )

    if (result.status !== 'duplicated') {
      throw new Error('Expected duplication to succeed')
    }

    expect(crestRowCount(result.tournament.id)).toBe(0)
    expect(crestRowCount(sourceId, teamId)).toBe(1)

    const copiedTeam = getTeam(db, result.tournament.id, teamId)
    expect(copiedTeam).toBeNull()
  })
})
