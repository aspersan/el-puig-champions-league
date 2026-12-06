import { asc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  groups,
  matches,
  teams,
  tournaments,
  type NewMatch,
  type NewTeam,
  type NewTournament,
} from '../server/database/schema'
import {
  reorderMatches,
  shiftScheduledTimes,
  updateMatch,
  type ReorderMatchesResult,
  type ShiftScheduledTimesResult,
  type UpdateMatchResult,
} from '../server/services/match-editing'
import {
  matchOrderSchema,
  matchShiftSchema,
  matchUpdateSchema,
} from '../server/validation/match'
import {
  createTestDatabase,
  destroyTestDatabase,
  type TestDatabase,
} from './helpers/database'

let testDatabase: TestDatabase
let db: TestDatabase['db']

beforeEach(() => {
  testDatabase = createTestDatabase()
  db = testDatabase.db
})

afterEach(() => {
  destroyTestDatabase(testDatabase)
})

function insertTournament(
  overrides: Partial<NewTournament> = {},
): number {
  const row = db
    .insert(tournaments)
    .values({ name: 'Torneo', ...overrides })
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
  sortOrder = 1,
): number {
  const row = db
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

function insertMatchRow(
  tournamentId: number,
  options: {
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
    homeFouls?: number
    awayFouls?: number
  } = {},
): number {
  const row = db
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
  return db.select().from(matches).where(eq(matches.id, matchId)).get()
}

function requireMatchRow(matchId: number) {
  const row = getMatchRow(matchId)

  if (row === undefined) {
    throw new Error('Expected the match row to exist')
  }

  return row
}

function getMatchRows(tournamentId: number) {
  return db
    .select()
    .from(matches)
    .where(eq(matches.tournamentId, tournamentId))
    .orderBy(asc(matches.matchOrder), asc(matches.id))
    .all()
}

function getTournamentRow(
  tournamentId: number,
): { revision: number; updatedAt: string } | undefined {
  return db
    .select({
      revision: tournaments.revision,
      updatedAt: tournaments.updatedAt,
    })
    .from(tournaments)
    .where(eq(tournaments.id, tournamentId))
    .get()
}

function requireTournamentRow(
  tournamentId: number,
): { revision: number; updatedAt: string } {
  const row = getTournamentRow(tournamentId)

  if (row === undefined) {
    throw new Error('Expected the tournament row to exist')
  }

  return row
}

function expectUpdated(result: UpdateMatchResult) {
  expect(result.status).toBe('updated')

  if (result.status !== 'updated') {
    throw new Error(`Expected an updated match, got ${result.status}`)
  }

  return result.match
}

function expectReordered(result: ReorderMatchesResult): void {
  expect(result).toEqual({ status: 'reordered' })
}

function expectShifted(
  result: ShiftScheduledTimesResult,
  shiftedCount: number,
): void {
  expect(result).toEqual({ status: 'shifted', shiftedCount })
}

function applyUpdate(
  tournamentId: number,
  matchId: number,
  input: unknown,
): UpdateMatchResult {
  return updateMatch(
    db,
    tournamentId,
    matchId,
    matchUpdateSchema.parse(input),
  )
}

function applyReorder(
  tournamentId: number,
  input: unknown,
): ReorderMatchesResult {
  return reorderMatches(db, tournamentId, matchOrderSchema.parse(input))
}

function applyShift(
  tournamentId: number,
  input: unknown,
): ShiftScheduledTimesResult {
  return shiftScheduledTimes(
    db,
    tournamentId,
    matchShiftSchema.parse(input),
  )
}

describe('updateMatch', () => {
  it('updates scheduledAt on a scheduled group match and bumps the revision once', () => {
    const tournamentId = insertTournament({
      updatedAt: '2026-01-01T00:00:00.000Z',
    })
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    const homeTeamId = insertTeamRow(tournamentId, 'Alfa', {
      groupId,
      shirtColor: '#DC2626',
      badgePath: 'badges/alfa.png',
    })
    const awayTeamId = insertTeamRow(tournamentId, 'Beta', { groupId })
    const matchId = insertMatchRow(tournamentId, {
      groupId,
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
    const before = requireMatchRow(matchId)

    const match = expectUpdated(
      applyUpdate(tournamentId, matchId, {
        scheduledAt: '2026-12-19T10:30:00.000Z',
      }),
    )

    expect(match).toMatchObject({
      id: matchId,
      tournamentId,
      stage: 'group',
      groupId,
      roundNumber: 1,
      matchOrder: 1,
      scheduledAt: '2026-12-19T10:30:00.000Z',
      homeLabel: 'Local',
      awayLabel: 'Visitante',
      status: 'scheduled',
      homeGoals: 2,
      awayGoals: 1,
    })
    expect(match.homeTeam).toEqual({
      id: homeTeamId,
      name: 'Alfa',
      shirtColor: '#DC2626',
      badgePath: 'badges/alfa.png',
    })
    expect(match.awayTeam?.id).toBe(awayTeamId)
    expect(requireMatchRow(matchId)).toEqual({
      ...before,
      scheduledAt: '2026-12-19T10:30:00.000Z',
    })
    expect(requireTournamentRow(tournamentId).revision).toBe(1)
    expect(requireTournamentRow(tournamentId).updatedAt).not.toBe(
      '2026-01-01T00:00:00.000Z',
    )
  })

  it('clears scheduledAt with null', () => {
    const tournamentId = insertTournament()
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    const homeTeamId = insertTeamRow(tournamentId, 'Alfa', { groupId })
    const awayTeamId = insertTeamRow(tournamentId, 'Beta', { groupId })
    const matchId = insertMatchRow(tournamentId, {
      groupId,
      matchOrder: 1,
      homeTeamId,
      awayTeamId,
      scheduledAt: '2026-12-18T09:00:00.000Z',
    })

    const match = expectUpdated(
      applyUpdate(tournamentId, matchId, { scheduledAt: null }),
    )

    expect(match.scheduledAt).toBeNull()
    expect(requireMatchRow(matchId).scheduledAt).toBeNull()
    expect(requireTournamentRow(tournamentId).revision).toBe(1)
  })

  it('swaps two teams within the same group', () => {
    const tournamentId = insertTournament()
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    const firstTeamId = insertTeamRow(tournamentId, 'Alfa', { groupId })
    const secondTeamId = insertTeamRow(tournamentId, 'Beta', { groupId })
    const matchId = insertMatchRow(tournamentId, {
      groupId,
      matchOrder: 1,
      homeTeamId: firstTeamId,
      awayTeamId: secondTeamId,
    })

    const match = expectUpdated(
      applyUpdate(tournamentId, matchId, {
        homeTeamId: secondTeamId,
        awayTeamId: firstTeamId,
      }),
    )

    expect(match.homeTeam?.id).toBe(secondTeamId)
    expect(match.awayTeam?.id).toBe(firstTeamId)

    const row = requireMatchRow(matchId)

    expect(row.homeTeamId).toBe(secondTeamId)
    expect(row.awayTeamId).toBe(firstTeamId)
    expect(requireTournamentRow(tournamentId).revision).toBe(1)
  })

  it('trims and collapses labels, converts blank labels to null and keeps teams and time', () => {
    const tournamentId = insertTournament()
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    const homeTeamId = insertTeamRow(tournamentId, 'Alfa', { groupId })
    const awayTeamId = insertTeamRow(tournamentId, 'Beta', { groupId })
    const matchId = insertMatchRow(tournamentId, {
      groupId,
      matchOrder: 1,
      homeTeamId,
      awayTeamId,
      homeLabel: 'Local',
      awayLabel: 'Visitante',
      scheduledAt: '2026-12-18T09:00:00.000Z',
    })

    const match = expectUpdated(
      applyUpdate(tournamentId, matchId, {
        homeLabel: '   ',
        awayLabel: '  1.º   Grupo \t A  ',
      }),
    )

    expect(match.homeLabel).toBeNull()
    expect(match.awayLabel).toBe('1.º Grupo A')

    const row = requireMatchRow(matchId)

    expect(row.homeLabel).toBeNull()
    expect(row.awayLabel).toBe('1.º Grupo A')
    expect(row.homeTeamId).toBe(homeTeamId)
    expect(row.awayTeamId).toBe(awayTeamId)
    expect(row.scheduledAt).toBe('2026-12-18T09:00:00.000Z')
    expect(requireTournamentRow(tournamentId).revision).toBe(1)
  })

  it('edits knockout teams and labels, including null teams', () => {
    const tournamentId = insertTournament()
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    const groupTeamId = insertTeamRow(tournamentId, 'Alfa', { groupId })
    const unassignedTeamId = insertTeamRow(tournamentId, 'Sin grupo')
    const matchId = insertMatchRow(tournamentId, {
      stage: 'semifinal',
      matchOrder: 1,
      homeLabel: 'Ganador 1',
      awayLabel: 'Ganador 2',
      scheduledAt: '2026-12-18T10:00:00.000Z',
    })

    const labelsMatch = expectUpdated(
      applyUpdate(tournamentId, matchId, {
        homeLabel: '   ',
        awayLabel: '  Ganador   semifinal   2  ',
      }),
    )

    expect(labelsMatch.homeTeam).toBeNull()
    expect(labelsMatch.awayTeam).toBeNull()
    expect(labelsMatch.homeLabel).toBeNull()
    expect(labelsMatch.awayLabel).toBe('Ganador semifinal 2')

    const teamsMatch = expectUpdated(
      applyUpdate(tournamentId, matchId, {
        homeTeamId: groupTeamId,
        awayTeamId: unassignedTeamId,
        homeLabel: null,
        awayLabel: null,
      }),
    )

    expect(teamsMatch.homeTeam?.id).toBe(groupTeamId)
    expect(teamsMatch.awayTeam?.id).toBe(unassignedTeamId)
    expect(teamsMatch.homeLabel).toBeNull()
    expect(teamsMatch.awayLabel).toBeNull()
    expect(requireTournamentRow(tournamentId).revision).toBe(2)
  })

  it('returns tournament_not_found and changes nothing', () => {
    const tournamentId = insertTournament({ revision: 4 })
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    const homeTeamId = insertTeamRow(tournamentId, 'Alfa', { groupId })
    const awayTeamId = insertTeamRow(tournamentId, 'Beta', { groupId })
    const matchId = insertMatchRow(tournamentId, {
      groupId,
      matchOrder: 1,
      homeTeamId,
      awayTeamId,
    })
    const before = requireMatchRow(matchId)

    expect(
      applyUpdate(9999, matchId, { homeLabel: 'Nuevo' }),
    ).toEqual({ status: 'tournament_not_found' })
    expect(requireMatchRow(matchId)).toEqual(before)
    expect(requireTournamentRow(tournamentId).revision).toBe(4)
  })

  it('returns match_not_found for a missing match and a match of another tournament', () => {
    const tournamentId = insertTournament({ revision: 4 })
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    const homeTeamId = insertTeamRow(tournamentId, 'Alfa', { groupId })
    const awayTeamId = insertTeamRow(tournamentId, 'Beta', { groupId })
    const matchId = insertMatchRow(tournamentId, {
      groupId,
      matchOrder: 1,
      homeTeamId,
      awayTeamId,
    })
    const otherTournamentId = insertTournament()
    const otherMatchId = insertMatchRow(otherTournamentId, {
      stage: 'semifinal',
      matchOrder: 1,
      homeLabel: 'Otro',
    })
    const before = requireMatchRow(matchId)
    const otherBefore = requireMatchRow(otherMatchId)

    expect(
      applyUpdate(tournamentId, 9999, { homeLabel: 'Nuevo' }),
    ).toEqual({ status: 'match_not_found' })
    expect(
      applyUpdate(tournamentId, otherMatchId, {
        homeLabel: 'Nuevo',
      }),
    ).toEqual({ status: 'match_not_found' })

    expect(requireMatchRow(matchId)).toEqual(before)
    expect(requireMatchRow(otherMatchId)).toEqual(otherBefore)
    expect(requireTournamentRow(tournamentId).revision).toBe(4)
  })

  it.each(['live', 'finished'] as const)(
    'returns match_not_editable for a %s match and changes nothing',
    (status) => {
      const tournamentId = insertTournament({
        updatedAt: '2026-01-01T00:00:00.000Z',
      })
      const groupId = insertGroupRow(tournamentId, 'Grupo A')
      const homeTeamId = insertTeamRow(tournamentId, 'Alfa', { groupId })
      const awayTeamId = insertTeamRow(tournamentId, 'Beta', { groupId })
      const matchId = insertMatchRow(tournamentId, {
        groupId,
        matchOrder: 1,
        homeTeamId,
        awayTeamId,
        scheduledAt: '2026-12-18T09:00:00.000Z',
        status,
      })
      const before = requireMatchRow(matchId)

      expect(
        applyUpdate(tournamentId, matchId, {
          scheduledAt: '2026-12-19T09:00:00.000Z',
        }),
      ).toEqual({ status: 'match_not_editable' })
      expect(requireMatchRow(matchId)).toEqual(before)
      expect(requireTournamentRow(tournamentId)).toEqual({
        revision: 0,
        updatedAt: '2026-01-01T00:00:00.000Z',
      })
    },
  )

  it('returns team_not_found for missing and foreign teams in both positions', () => {
    const tournamentId = insertTournament()
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    const homeTeamId = insertTeamRow(tournamentId, 'Alfa', { groupId })
    const awayTeamId = insertTeamRow(tournamentId, 'Beta', { groupId })
    const matchId = insertMatchRow(tournamentId, {
      groupId,
      matchOrder: 1,
      homeTeamId,
      awayTeamId,
    })
    const otherTournamentId = insertTournament()
    const foreignTeamId = insertTeamRow(otherTournamentId, 'Ajeno')
    const before = requireMatchRow(matchId)

    for (const input of [
      { homeTeamId: 9999 },
      { awayTeamId: 9999 },
      { homeTeamId: foreignTeamId },
      { awayTeamId: foreignTeamId },
    ]) {
      expect(applyUpdate(tournamentId, matchId, input)).toEqual({
        status: 'team_not_found',
      })
    }

    expect(requireMatchRow(matchId)).toEqual(before)
    expect(requireTournamentRow(tournamentId).revision).toBe(0)
  })

  it('returns same_team when the effective teams are equal', () => {
    const tournamentId = insertTournament()
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    const firstTeamId = insertTeamRow(tournamentId, 'Alfa', { groupId })
    const secondTeamId = insertTeamRow(tournamentId, 'Beta', { groupId })
    const thirdTeamId = insertTeamRow(tournamentId, 'Gamma', { groupId })
    const matchId = insertMatchRow(tournamentId, {
      groupId,
      matchOrder: 1,
      homeTeamId: firstTeamId,
      awayTeamId: secondTeamId,
    })
    const before = requireMatchRow(matchId)

    for (const input of [
      { homeTeamId: secondTeamId },
      { awayTeamId: firstTeamId },
      { homeTeamId: thirdTeamId, awayTeamId: thirdTeamId },
    ]) {
      expect(applyUpdate(tournamentId, matchId, input)).toEqual({
        status: 'same_team',
      })
    }

    expect(requireMatchRow(matchId)).toEqual(before)
    expect(requireTournamentRow(tournamentId).revision).toBe(0)
  })

  it('returns teams_required when a group match would lose a team', () => {
    const tournamentId = insertTournament()
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    const homeTeamId = insertTeamRow(tournamentId, 'Alfa', { groupId })
    const awayTeamId = insertTeamRow(tournamentId, 'Beta', { groupId })
    const completeMatchId = insertMatchRow(tournamentId, {
      groupId,
      matchOrder: 1,
      homeTeamId,
      awayTeamId,
    })
    const incompleteMatchId = insertMatchRow(tournamentId, {
      groupId,
      matchOrder: 2,
      homeTeamId,
      awayTeamId: null,
    })
    const completeBefore = requireMatchRow(completeMatchId)
    const incompleteBefore = requireMatchRow(incompleteMatchId)

    expect(
      applyUpdate(tournamentId, completeMatchId, {
        homeTeamId: null,
      }),
    ).toEqual({ status: 'teams_required' })
    expect(
      applyUpdate(tournamentId, incompleteMatchId, {
        homeLabel: 'Nueva etiqueta',
      }),
    ).toEqual({ status: 'teams_required' })

    expect(requireMatchRow(completeMatchId)).toEqual(completeBefore)
    expect(requireMatchRow(incompleteMatchId)).toEqual(incompleteBefore)
    expect(requireTournamentRow(tournamentId).revision).toBe(0)
  })

  it('returns team_not_in_group for a team of another group and an unassigned team', () => {
    const tournamentId = insertTournament()
    const groupAId = insertGroupRow(tournamentId, 'Grupo A', 1)
    const groupBId = insertGroupRow(tournamentId, 'Grupo B', 2)
    const homeTeamId = insertTeamRow(tournamentId, 'Alfa', {
      groupId: groupAId,
    })
    const awayTeamId = insertTeamRow(tournamentId, 'Beta', {
      groupId: groupAId,
    })
    const otherGroupTeamId = insertTeamRow(tournamentId, 'Gamma', {
      groupId: groupBId,
    })
    const unassignedTeamId = insertTeamRow(tournamentId, 'Sin grupo')
    const matchId = insertMatchRow(tournamentId, {
      groupId: groupAId,
      matchOrder: 1,
      homeTeamId,
      awayTeamId,
    })
    const before = requireMatchRow(matchId)

    expect(
      applyUpdate(tournamentId, matchId, {
        homeTeamId: otherGroupTeamId,
      }),
    ).toEqual({ status: 'team_not_in_group' })
    expect(
      applyUpdate(tournamentId, matchId, {
        awayTeamId: unassignedTeamId,
      }),
    ).toEqual({ status: 'team_not_in_group' })

    expect(requireMatchRow(matchId)).toEqual(before)
    expect(requireTournamentRow(tournamentId).revision).toBe(0)
  })

  it('keeps unspecified fields on a partial update', () => {
    const tournamentId = insertTournament()
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    const homeTeamId = insertTeamRow(tournamentId, 'Alfa', { groupId })
    const awayTeamId = insertTeamRow(tournamentId, 'Beta', { groupId })
    const matchId = insertMatchRow(tournamentId, {
      groupId,
      roundNumber: 2,
      matchOrder: 3,
      homeTeamId,
      awayTeamId,
      homeLabel: 'Local',
      awayLabel: 'Visitante',
      scheduledAt: '2026-12-18T09:00:00.000Z',
      homeGoals: 4,
      awayGoals: 2,
      homeFouls: 3,
      awayFouls: 1,
    })

    const match = expectUpdated(
      applyUpdate(tournamentId, matchId, {
        scheduledAt: '2026-12-18T11:00:00.000Z',
        homeLabel: '  Nuevo   local  ',
      }),
    )

    expect(match.scheduledAt).toBe('2026-12-18T11:00:00.000Z')
    expect(match.homeLabel).toBe('Nuevo local')

    const row = requireMatchRow(matchId)

    expect(row).toMatchObject({
      stage: 'group',
      groupId,
      roundNumber: 2,
      matchOrder: 3,
      homeTeamId,
      awayTeamId,
      awayLabel: 'Visitante',
      status: 'scheduled',
      homeGoals: 4,
      awayGoals: 2,
      homeFouls: 3,
      awayFouls: 1,
    })
    expect(requireTournamentRow(tournamentId).revision).toBe(1)
  })

  it('bumps the revision exactly once for a multi-field update and never on errors', () => {
    const tournamentId = insertTournament({
      revision: 3,
      updatedAt: '2026-01-01T00:00:00.000Z',
    })
    const groupAId = insertGroupRow(tournamentId, 'Grupo A', 1)
    const groupBId = insertGroupRow(tournamentId, 'Grupo B', 2)
    const firstTeamId = insertTeamRow(tournamentId, 'Alfa', {
      groupId: groupAId,
    })
    const secondTeamId = insertTeamRow(tournamentId, 'Beta', {
      groupId: groupAId,
    })
    const thirdTeamId = insertTeamRow(tournamentId, 'Gamma', {
      groupId: groupAId,
    })
    const otherGroupTeamId = insertTeamRow(tournamentId, 'Delta', {
      groupId: groupBId,
    })
    const matchId = insertMatchRow(tournamentId, {
      groupId: groupAId,
      matchOrder: 1,
      homeTeamId: firstTeamId,
      awayTeamId: secondTeamId,
      homeLabel: 'Local',
      awayLabel: 'Visitante',
      scheduledAt: '2026-12-18T09:00:00.000Z',
    })

    expectUpdated(
      applyUpdate(tournamentId, matchId, {
        scheduledAt: '2026-12-20T12:00:00.000Z',
        homeTeamId: thirdTeamId,
        awayTeamId: firstTeamId,
        homeLabel: '  Nuevo   local ',
        awayLabel: '',
      }),
    )

    const afterSuccess = requireTournamentRow(tournamentId)

    expect(afterSuccess.revision).toBe(4)
    expect(afterSuccess.updatedAt).not.toBe('2026-01-01T00:00:00.000Z')

    const matchAfterSuccess = requireMatchRow(matchId)
    const liveMatchId = insertMatchRow(tournamentId, {
      groupId: groupAId,
      matchOrder: 2,
      homeTeamId: firstTeamId,
      awayTeamId: secondTeamId,
      status: 'live',
    })

    const errorCalls: {
      tournamentId: number
      matchId: number
      input: Parameters<typeof updateMatch>[3]
      status: string
    }[] = [
      {
        tournamentId: 9999,
        matchId,
        input: { homeTeamId: firstTeamId },
        status: 'tournament_not_found',
      },
      {
        tournamentId,
        matchId: 9999,
        input: { homeTeamId: firstTeamId },
        status: 'match_not_found',
      },
      {
        tournamentId,
        matchId: liveMatchId,
        input: { scheduledAt: '2026-12-21T09:00:00.000Z' },
        status: 'match_not_editable',
      },
      {
        tournamentId,
        matchId,
        input: { homeTeamId: 9999 },
        status: 'team_not_found',
      },
      {
        tournamentId,
        matchId,
        input: { homeTeamId: firstTeamId },
        status: 'same_team',
      },
      {
        tournamentId,
        matchId,
        input: { homeTeamId: null },
        status: 'teams_required',
      },
      {
        tournamentId,
        matchId,
        input: { homeTeamId: otherGroupTeamId },
        status: 'team_not_in_group',
      },
    ]

    for (const errorCall of errorCalls) {
      expect(
        updateMatch(
          db,
          errorCall.tournamentId,
          errorCall.matchId,
          errorCall.input,
        ),
      ).toEqual({ status: errorCall.status })
      expect(requireTournamentRow(tournamentId)).toEqual(afterSuccess)
      expect(requireMatchRow(matchId)).toEqual(matchAfterSuccess)
    }
  })

  it('returns exactly the MatchDto fields and the public team keys', () => {
    const tournamentId = insertTournament()
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    const homeTeamId = insertTeamRow(tournamentId, 'Alfa', {
      groupId,
      shirtColor: '#DC2626',
      badgePath: 'badges/alfa.png',
    })
    const awayTeamId = insertTeamRow(tournamentId, 'Beta', {
      groupId,
      shirtColor: '#2563EB',
      badgePath: null,
    })
    const matchId = insertMatchRow(tournamentId, {
      groupId,
      roundNumber: 1,
      matchOrder: 1,
      homeTeamId,
      awayTeamId,
      scheduledAt: '2026-12-18T09:00:00.000Z',
    })

    const match = expectUpdated(
      applyUpdate(tournamentId, matchId, {
        scheduledAt: '2026-12-18T10:00:00.000Z',
      }),
    )

    expect(Object.keys(match).sort()).toEqual([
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
    ])
    expect(Object.keys(match.homeTeam ?? {}).sort()).toEqual([
      'badgePath',
      'id',
      'name',
      'shirtColor',
    ])
    expect(Object.keys(match.awayTeam ?? {}).sort()).toEqual([
      'badgePath',
      'id',
      'name',
      'shirtColor',
    ])
  })

  it('returns team_not_in_group for a group match without a group', () => {
    const tournamentId = insertTournament()
    const groupId = insertGroupRow(tournamentId, 'Grupo A')
    const homeTeamId = insertTeamRow(tournamentId, 'Alfa', { groupId })
    const awayTeamId = insertTeamRow(tournamentId, 'Beta', { groupId })
    const matchId = insertMatchRow(tournamentId, {
      stage: 'group',
      groupId: null,
      matchOrder: 1,
      homeTeamId,
      awayTeamId,
    })
    const before = requireMatchRow(matchId)

    expect(
      applyUpdate(tournamentId, matchId, { homeLabel: 'Etiqueta' }),
    ).toEqual({ status: 'team_not_in_group' })
    expect(requireMatchRow(matchId)).toEqual(before)
    expect(requireTournamentRow(tournamentId).revision).toBe(0)
  })
})

describe('reorderMatches', () => {
  it('fully reorders matches, numbers them 1..N and bumps the revision once', () => {
    const tournamentId = insertTournament({ revision: 2 })
    const matchIds = [1, 2, 3, 4].map((index) =>
      insertMatchRow(tournamentId, {
        stage: 'semifinal',
        matchOrder: index,
        homeLabel: `Local ${index}`,
        awayLabel: `Visitante ${index}`,
        scheduledAt: `2026-12-18T0${8 + index}:00:00.000Z`,
      }),
    )
    const beforeById = new Map(
      matchIds.map((matchId) => [matchId, requireMatchRow(matchId)]),
    )
    const reversedIds = [...matchIds].reverse()

    expectReordered(
      applyReorder(tournamentId, { matchIds: reversedIds }),
    )

    const rows = getMatchRows(tournamentId)

    expect(rows.map((row) => row.id)).toEqual(reversedIds)
    expect(rows.map((row) => row.matchOrder)).toEqual([1, 2, 3, 4])

    for (const row of rows) {
      const original = beforeById.get(row.id)

      if (original === undefined) {
        throw new Error('Expected the original match row')
      }

      expect(row).toEqual({ ...original, matchOrder: row.matchOrder })
    }

    expect(requireTournamentRow(tournamentId).revision).toBe(3)
  })

  it('swaps adjacent matches without violating the unique match order', () => {
    const tournamentId = insertTournament()
    const firstId = insertMatchRow(tournamentId, {
      stage: 'semifinal',
      matchOrder: 1,
    })
    const secondId = insertMatchRow(tournamentId, {
      stage: 'semifinal',
      matchOrder: 2,
    })
    const thirdId = insertMatchRow(tournamentId, {
      stage: 'semifinal',
      matchOrder: 3,
    })

    expectReordered(
      applyReorder(tournamentId, {
        matchIds: [secondId, firstId, thirdId],
      }),
    )

    const rows = getMatchRows(tournamentId)

    expect(rows.map((row) => row.id)).toEqual([
      secondId,
      firstId,
      thirdId,
    ])
    expect(rows.map((row) => row.matchOrder)).toEqual([1, 2, 3])
    expect(requireTournamentRow(tournamentId).revision).toBe(1)
  })

  it.each(['live', 'finished'] as const)(
    'keeps a %s match at its current position while scheduled matches move around it',
    (status) => {
      const tournamentId = insertTournament()
      const matchIds = [1, 2, 3, 4].map((index) =>
        insertMatchRow(tournamentId, {
          stage: 'semifinal',
          matchOrder: index,
          homeLabel: `Partido ${index}`,
          status: index === 2 ? status : 'scheduled',
        }),
      )
      const [, fixedMatchId] = matchIds

      if (fixedMatchId === undefined) {
        throw new Error('Expected four matches')
      }

      expectReordered(
        applyReorder(tournamentId, {
          matchIds: [
            matchIds[2] ?? 0,
            fixedMatchId,
            matchIds[0] ?? 0,
            matchIds[3] ?? 0,
          ],
        }),
      )

      const rows = getMatchRows(tournamentId)

      expect(rows.map((row) => row.id)).toEqual([
        matchIds[2],
        fixedMatchId,
        matchIds[0],
        matchIds[3],
      ])
      expect(rows[1]?.matchOrder).toBe(2)
      expect(rows.map((row) => row.matchOrder)).toEqual([1, 2, 3, 4])
      expect(requireTournamentRow(tournamentId).revision).toBe(1)
    },
  )

  it('returns tournament_not_found and changes nothing', () => {
    const tournamentId = insertTournament({ revision: 5 })
    const matchId = insertMatchRow(tournamentId, {
      stage: 'semifinal',
      matchOrder: 1,
    })
    const before = requireMatchRow(matchId)

    expect(
      applyReorder(9999, { matchIds: [matchId] }),
    ).toEqual({ status: 'tournament_not_found' })
    expect(requireMatchRow(matchId)).toEqual(before)
    expect(requireTournamentRow(tournamentId).revision).toBe(5)
  })

  it('returns ids_mismatch for missing, foreign and wrong-length lists', () => {
    const tournamentId = insertTournament({ revision: 5 })
    const matchIds = [1, 2, 3].map((index) =>
      insertMatchRow(tournamentId, {
        stage: 'semifinal',
        matchOrder: index,
      }),
    )
    const otherTournamentId = insertTournament()
    const foreignMatchId = insertMatchRow(otherTournamentId, {
      stage: 'semifinal',
      matchOrder: 1,
    })
    const before = getMatchRows(tournamentId)

    const invalidLists = [
      [matchIds[0], matchIds[1], 9999],
      [matchIds[0], matchIds[1], foreignMatchId],
      [matchIds[0], matchIds[1]],
      [...matchIds, foreignMatchId],
    ]

    for (const matchIdsInput of invalidLists) {
      expect(
        applyReorder(tournamentId, {
          matchIds: matchIdsInput as number[],
        }),
      ).toEqual({ status: 'ids_mismatch' })
      expect(getMatchRows(tournamentId)).toEqual(before)
      expect(requireTournamentRow(tournamentId).revision).toBe(5)
    }

    expect(requireMatchRow(foreignMatchId).matchOrder).toBe(1)
  })

  it.each(['live', 'finished'] as const)(
    'returns started_match_moved when a %s match is placed elsewhere',
    (status) => {
      const tournamentId = insertTournament()
      const matchIds = [1, 2, 3].map((index) =>
        insertMatchRow(tournamentId, {
          stage: 'semifinal',
          matchOrder: index,
          status: index === 2 ? status : 'scheduled',
        }),
      )
      const before = getMatchRows(tournamentId)

      expect(
        applyReorder(tournamentId, {
          matchIds: [matchIds[0] ?? 0, matchIds[2] ?? 0, matchIds[1] ?? 0],
        }),
      ).toEqual({ status: 'started_match_moved' })
      expect(getMatchRows(tournamentId)).toEqual(before)
      expect(requireTournamentRow(tournamentId).revision).toBe(0)
    },
  )

  it('succeeds for an identical order and still bumps the revision once', () => {
    const tournamentId = insertTournament({
      updatedAt: '2026-01-01T00:00:00.000Z',
    })
    const matchIds = [1, 2, 3].map((index) =>
      insertMatchRow(tournamentId, {
        stage: 'semifinal',
        matchOrder: index,
        homeLabel: `Partido ${index}`,
      }),
    )
    const before = getMatchRows(tournamentId)

    expectReordered(
      applyReorder(tournamentId, { matchIds }),
    )

    expect(getMatchRows(tournamentId)).toEqual(before)
    expect(requireTournamentRow(tournamentId).revision).toBe(1)
    expect(requireTournamentRow(tournamentId).updatedAt).not.toBe(
      '2026-01-01T00:00:00.000Z',
    )
  })

  it('rolls back every order change when a phase 2 update is aborted', () => {
    const tournamentId = insertTournament()
    const matchIds = [1, 2, 3].map((index) =>
      insertMatchRow(tournamentId, {
        stage: 'semifinal',
        matchOrder: index,
      }),
    )
    const before = getMatchRows(tournamentId)

    db.$client.exec(`
      CREATE TRIGGER matches_reorder_failure
      BEFORE UPDATE OF match_order ON matches
      WHEN NEW.match_order = 3
      BEGIN
        SELECT RAISE(ABORT, 'reorder failure');
      END;
    `)

    expect(() =>
      applyReorder(tournamentId, {
        matchIds: [matchIds[2] ?? 0, matchIds[1] ?? 0, matchIds[0] ?? 0],
      }),
    ).toThrow(/reorder failure/)

    expect(getMatchRows(tournamentId)).toEqual(before)
    expect(requireTournamentRow(tournamentId).revision).toBe(0)
  })

  it('reorders a tournament with a single match', () => {
    const tournamentId = insertTournament()
    const matchId = insertMatchRow(tournamentId, {
      stage: 'final',
      matchOrder: 1,
    })

    expectReordered(
      applyReorder(tournamentId, { matchIds: [matchId] }),
    )

    expect(requireMatchRow(matchId).matchOrder).toBe(1)
    expect(requireTournamentRow(tournamentId).revision).toBe(1)
  })
})

describe('shiftScheduledTimes', () => {
  it('shifts every eligible match from the first match with a positive delta', () => {
    const tournamentId = insertTournament()
    const scheduledTimes = [
      '2026-12-18T09:00:00.000Z',
      '2026-12-18T09:30:00.000Z',
      '2026-12-18T10:00:00.000Z',
      '2026-12-18T10:30:00.000Z',
    ]
    const matchIds = scheduledTimes.map((scheduledAt, index) =>
      insertMatchRow(tournamentId, {
        stage: 'semifinal',
        matchOrder: index + 1,
        homeLabel: `Partido ${index + 1}`,
        scheduledAt,
      }),
    )
    const [pivotId] = matchIds

    if (pivotId === undefined) {
      throw new Error('Expected a pivot match')
    }

    expectShifted(
      applyShift(tournamentId, {
        fromMatchId: pivotId,
        deltaMinutes: 30,
      }),
      4,
    )

    expect(getMatchRows(tournamentId).map((row) => row.scheduledAt)).toEqual([
      '2026-12-18T09:30:00.000Z',
      '2026-12-18T10:00:00.000Z',
      '2026-12-18T10:30:00.000Z',
      '2026-12-18T11:00:00.000Z',
    ])
    expect(requireTournamentRow(tournamentId).revision).toBe(1)
  })

  it('applies a negative delta with exact timestamps', () => {
    const tournamentId = insertTournament()
    const firstId = insertMatchRow(tournamentId, {
      stage: 'semifinal',
      matchOrder: 1,
      scheduledAt: '2026-12-18T10:00:00.000Z',
    })
    const secondId = insertMatchRow(tournamentId, {
      stage: 'semifinal',
      matchOrder: 2,
      scheduledAt: '2026-12-18T10:30:00.000Z',
    })
    const thirdId = insertMatchRow(tournamentId, {
      stage: 'semifinal',
      matchOrder: 3,
      scheduledAt: '2026-12-18T11:00:00.000Z',
    })

    expectShifted(
      applyShift(tournamentId, {
        fromMatchId: secondId,
        deltaMinutes: -45,
      }),
      2,
    )

    expect(requireMatchRow(firstId).scheduledAt).toBe(
      '2026-12-18T10:00:00.000Z',
    )
    expect(requireMatchRow(secondId).scheduledAt).toBe(
      '2026-12-18T09:45:00.000Z',
    )
    expect(requireMatchRow(thirdId).scheduledAt).toBe(
      '2026-12-18T10:15:00.000Z',
    )
    expect(requireTournamentRow(tournamentId).revision).toBe(1)
  })

  it('starts from a pivot in the middle and leaves earlier matches untouched', () => {
    const tournamentId = insertTournament()
    const matchIds = [1, 2, 3, 4].map((index) =>
      insertMatchRow(tournamentId, {
        stage: 'semifinal',
        matchOrder: index,
        scheduledAt: `2026-12-18T${String(8 + index).padStart(2, '0')}:00:00.000Z`,
      }),
    )
    const pivotId = matchIds[1]

    if (pivotId === undefined) {
      throw new Error('Expected a pivot match')
    }

    expectShifted(
      applyShift(tournamentId, {
        fromMatchId: pivotId,
        deltaMinutes: 15,
      }),
      3,
    )

    expect(getMatchRows(tournamentId).map((row) => row.scheduledAt)).toEqual([
      '2026-12-18T09:00:00.000Z',
      '2026-12-18T10:15:00.000Z',
      '2026-12-18T11:15:00.000Z',
      '2026-12-18T12:15:00.000Z',
    ])
    expect(requireTournamentRow(tournamentId).revision).toBe(1)
  })

  it('shifts only the pivot when it is the last match', () => {
    const tournamentId = insertTournament()
    const firstId = insertMatchRow(tournamentId, {
      stage: 'semifinal',
      matchOrder: 1,
      scheduledAt: '2026-12-18T09:00:00.000Z',
    })
    const secondId = insertMatchRow(tournamentId, {
      stage: 'semifinal',
      matchOrder: 2,
      scheduledAt: '2026-12-18T10:00:00.000Z',
    })
    const pivotId = insertMatchRow(tournamentId, {
      stage: 'semifinal',
      matchOrder: 3,
      scheduledAt: '2026-12-18T11:00:00.000Z',
    })

    expectShifted(
      applyShift(tournamentId, {
        fromMatchId: pivotId,
        deltaMinutes: 20,
      }),
      1,
    )

    expect(requireMatchRow(firstId).scheduledAt).toBe(
      '2026-12-18T09:00:00.000Z',
    )
    expect(requireMatchRow(secondId).scheduledAt).toBe(
      '2026-12-18T10:00:00.000Z',
    )
    expect(requireMatchRow(pivotId).scheduledAt).toBe(
      '2026-12-18T11:20:00.000Z',
    )
    expect(requireTournamentRow(tournamentId).revision).toBe(1)
  })

  it.each(['live', 'finished'] as const)(
    'shifts later scheduled matches without changing a %s pivot time',
    (status) => {
      const tournamentId = insertTournament()
      const firstId = insertMatchRow(tournamentId, {
        stage: 'semifinal',
        matchOrder: 1,
        scheduledAt: '2026-12-18T09:00:00.000Z',
      })
      const pivotId = insertMatchRow(tournamentId, {
        stage: 'semifinal',
        matchOrder: 2,
        scheduledAt: '2026-12-18T09:30:00.000Z',
        status,
      })
      const thirdId = insertMatchRow(tournamentId, {
        stage: 'semifinal',
        matchOrder: 3,
        scheduledAt: '2026-12-18T10:00:00.000Z',
      })
      const fourthId = insertMatchRow(tournamentId, {
        stage: 'semifinal',
        matchOrder: 4,
        scheduledAt: '2026-12-18T10:30:00.000Z',
      })

      expectShifted(
        applyShift(tournamentId, {
          fromMatchId: pivotId,
          deltaMinutes: 20,
        }),
        2,
      )

      expect(requireMatchRow(firstId).scheduledAt).toBe(
        '2026-12-18T09:00:00.000Z',
      )
      expect(requireMatchRow(pivotId).scheduledAt).toBe(
        '2026-12-18T09:30:00.000Z',
      )
      expect(requireMatchRow(thirdId).scheduledAt).toBe(
        '2026-12-18T10:20:00.000Z',
      )
      expect(requireMatchRow(fourthId).scheduledAt).toBe(
        '2026-12-18T10:50:00.000Z',
      )
      expect(requireTournamentRow(tournamentId).revision).toBe(1)
    },
  )

  it('skips and does not count null times, including a null-time pivot', () => {
    const tournamentId = insertTournament()
    const firstId = insertMatchRow(tournamentId, {
      stage: 'semifinal',
      matchOrder: 1,
      scheduledAt: '2026-12-18T09:00:00.000Z',
    })
    const pivotId = insertMatchRow(tournamentId, {
      stage: 'semifinal',
      matchOrder: 2,
      scheduledAt: null,
    })
    const nullTimeId = insertMatchRow(tournamentId, {
      stage: 'semifinal',
      matchOrder: 3,
      scheduledAt: null,
    })
    const lastId = insertMatchRow(tournamentId, {
      stage: 'semifinal',
      matchOrder: 4,
      scheduledAt: '2026-12-18T10:00:00.000Z',
    })

    expectShifted(
      applyShift(tournamentId, {
        fromMatchId: pivotId,
        deltaMinutes: 30,
      }),
      1,
    )

    expect(requireMatchRow(firstId).scheduledAt).toBe(
      '2026-12-18T09:00:00.000Z',
    )
    expect(requireMatchRow(pivotId).scheduledAt).toBeNull()
    expect(requireMatchRow(nullTimeId).scheduledAt).toBeNull()
    expect(requireMatchRow(lastId).scheduledAt).toBe(
      '2026-12-18T10:30:00.000Z',
    )
    expect(requireTournamentRow(tournamentId).revision).toBe(1)
  })

  it('leaves started matches after the pivot untouched', () => {
    const tournamentId = insertTournament()
    const pivotId = insertMatchRow(tournamentId, {
      stage: 'semifinal',
      matchOrder: 1,
      scheduledAt: '2026-12-18T09:00:00.000Z',
    })
    const liveId = insertMatchRow(tournamentId, {
      stage: 'semifinal',
      matchOrder: 2,
      scheduledAt: '2026-12-18T09:30:00.000Z',
      status: 'live',
    })
    const finishedId = insertMatchRow(tournamentId, {
      stage: 'semifinal',
      matchOrder: 3,
      scheduledAt: '2026-12-18T10:00:00.000Z',
      status: 'finished',
    })
    const lastId = insertMatchRow(tournamentId, {
      stage: 'semifinal',
      matchOrder: 4,
      scheduledAt: '2026-12-18T10:30:00.000Z',
    })

    expectShifted(
      applyShift(tournamentId, {
        fromMatchId: pivotId,
        deltaMinutes: 10,
      }),
      2,
    )

    expect(requireMatchRow(pivotId).scheduledAt).toBe(
      '2026-12-18T09:10:00.000Z',
    )
    expect(requireMatchRow(liveId).scheduledAt).toBe(
      '2026-12-18T09:30:00.000Z',
    )
    expect(requireMatchRow(finishedId).scheduledAt).toBe(
      '2026-12-18T10:00:00.000Z',
    )
    expect(requireMatchRow(lastId).scheduledAt).toBe(
      '2026-12-18T10:40:00.000Z',
    )
    expect(requireTournamentRow(tournamentId).revision).toBe(1)
  })

  it('returns tournament_not_found and changes nothing', () => {
    const tournamentId = insertTournament({ revision: 5 })
    const matchId = insertMatchRow(tournamentId, {
      stage: 'semifinal',
      matchOrder: 1,
      scheduledAt: '2026-12-18T09:00:00.000Z',
    })
    const before = requireMatchRow(matchId)

    expect(
      applyShift(9999, {
        fromMatchId: matchId,
        deltaMinutes: 15,
      }),
    ).toEqual({ status: 'tournament_not_found' })
    expect(requireMatchRow(matchId)).toEqual(before)
    expect(requireTournamentRow(tournamentId).revision).toBe(5)
  })

  it('returns match_not_found for a missing pivot and a pivot of another tournament', () => {
    const tournamentId = insertTournament({ revision: 5 })
    const matchId = insertMatchRow(tournamentId, {
      stage: 'semifinal',
      matchOrder: 1,
      scheduledAt: '2026-12-18T09:00:00.000Z',
    })
    const otherTournamentId = insertTournament()
    const foreignMatchId = insertMatchRow(otherTournamentId, {
      stage: 'semifinal',
      matchOrder: 1,
      scheduledAt: '2026-12-18T09:00:00.000Z',
    })
    const before = requireMatchRow(matchId)
    const foreignBefore = requireMatchRow(foreignMatchId)

    expect(
      applyShift(tournamentId, {
        fromMatchId: 9999,
        deltaMinutes: 15,
      }),
    ).toEqual({ status: 'match_not_found' })
    expect(
      applyShift(tournamentId, {
        fromMatchId: foreignMatchId,
        deltaMinutes: 15,
      }),
    ).toEqual({ status: 'match_not_found' })

    expect(requireMatchRow(matchId)).toEqual(before)
    expect(requireMatchRow(foreignMatchId)).toEqual(foreignBefore)
    expect(requireTournamentRow(tournamentId).revision).toBe(5)
  })

  it('returns zero shifted matches and still bumps the revision', () => {
    const tournamentId = insertTournament({
      updatedAt: '2026-01-01T00:00:00.000Z',
    })
    const pivotId = insertMatchRow(tournamentId, {
      stage: 'semifinal',
      matchOrder: 1,
      scheduledAt: null,
    })

    expectShifted(
      applyShift(tournamentId, {
        fromMatchId: pivotId,
        deltaMinutes: 15,
      }),
      0,
    )

    expect(requireMatchRow(pivotId).scheduledAt).toBeNull()
    expect(requireTournamentRow(tournamentId).revision).toBe(1)
    expect(requireTournamentRow(tournamentId).updatedAt).not.toBe(
      '2026-01-01T00:00:00.000Z',
    )
  })

  it('crosses the year boundary with exact timestamps', () => {
    const tournamentId = insertTournament()
    const pivotId = insertMatchRow(tournamentId, {
      stage: 'semifinal',
      matchOrder: 1,
      scheduledAt: '2026-12-31T23:30:00.000Z',
    })

    expectShifted(
      applyShift(tournamentId, {
        fromMatchId: pivotId,
        deltaMinutes: 60,
      }),
      1,
    )

    expect(requireMatchRow(pivotId).scheduledAt).toBe(
      '2027-01-01T00:30:00.000Z',
    )
    expect(requireTournamentRow(tournamentId).revision).toBe(1)
  })
})
