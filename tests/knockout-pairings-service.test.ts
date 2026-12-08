import { eq } from 'drizzle-orm'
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
  advanceKnockoutBracket,
  applyKnockoutPairings,
  generateKnockoutBracket,
} from '../server/services/knockout'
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
  groupId: number | null,
  overrides: Partial<NewTeam> = {},
): number {
  const row = db
    .insert(teams)
    .values({ tournamentId, name, groupId, ...overrides })
    .returning({ id: teams.id })
    .get()

  if (row === undefined) {
    throw new Error('Expected the team to be inserted')
  }

  return row.id
}

interface InsertMatchOptions {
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

function nextMatchOrder(tournamentId: number): number {
  const rows = db
    .select({ matchOrder: matches.matchOrder })
    .from(matches)
    .where(eq(matches.tournamentId, tournamentId))
    .all()

  return (
    rows.reduce((maximum, row) => Math.max(maximum, row.matchOrder), 0) + 1
  )
}

function insertMatchRow(
  tournamentId: number,
  options: InsertMatchOptions = {},
): number {
  const row = db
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

interface GroupFixture {
  groupId: number
  teamIds: number[]
}

function createGroups(
  tournamentId: number,
  groupSizes: readonly number[],
): GroupFixture[] {
  return groupSizes.map((groupSize, groupIndex) => {
    const groupId = insertGroupRow(
      tournamentId,
      `Grupo ${String.fromCharCode(65 + groupIndex)}`,
      groupIndex + 1,
    )
    const teamIds = Array.from({ length: groupSize }, (_, teamIndex) =>
      insertTeamRow(
        tournamentId,
        `Equipo ${groupIndex + 1}-${teamIndex + 1}`,
        groupId,
      ),
    )

    return { groupId, teamIds }
  })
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

function createCompletedGroups(
  tournamentId: number,
  groupSizes: readonly number[],
): GroupFixture[] {
  const fixture = createGroups(tournamentId, groupSizes)

  for (const group of fixture) {
    const [homeTeamId, awayTeamId] = group.teamIds

    if (homeTeamId === undefined || awayTeamId === undefined) {
      throw new Error('Expected at least two teams per group')
    }

    finishGroupMatch(tournamentId, group.groupId, homeTeamId, awayTeamId, 1, 0)
  }

  return fixture
}

function createCompletedThreeTeamGroups(
  tournamentId: number,
): GroupFixture[] {
  const fixture = createGroups(tournamentId, [3, 3])

  for (const group of fixture) {
    const [first, second, third] = group.teamIds

    if (first === undefined || second === undefined || third === undefined) {
      throw new Error('Expected three teams per group')
    }

    finishGroupMatch(tournamentId, group.groupId, first, second, 1, 0)
    finishGroupMatch(tournamentId, group.groupId, first, third, 1, 0)
    finishGroupMatch(tournamentId, group.groupId, second, third, 1, 0)
  }

  return fixture
}

function teamAt(group: GroupFixture, index: number): number {
  const teamId = group.teamIds[index]

  if (teamId === undefined) {
    throw new Error(`Expected a team at index ${index}`)
  }

  return teamId
}

function getMatchRows(tournamentId: number) {
  return db
    .select()
    .from(matches)
    .where(eq(matches.tournamentId, tournamentId))
    .orderBy(matches.id)
    .all()
}

function getKnockoutRows(tournamentId: number) {
  return getMatchRows(tournamentId).filter(
    (match) => match.stage !== 'group',
  )
}

function getStageRows(
  tournamentId: number,
  stage: NewMatch['stage'],
) {
  return getKnockoutRows(tournamentId).filter((match) => match.stage === stage)
}

function getTournamentRow(tournamentId: number):
  | { revision: number; updatedAt: string }
  | undefined {
  return db
    .select({
      revision: tournaments.revision,
      updatedAt: tournaments.updatedAt,
    })
    .from(tournaments)
    .where(eq(tournaments.id, tournamentId))
    .get()
}

function revisionOf(tournamentId: number): number {
  const tournament = getTournamentRow(tournamentId)

  if (tournament === undefined) {
    throw new Error('Expected the tournament to exist')
  }

  return tournament.revision
}

function captureState(tournamentId: number) {
  const tournament = getTournamentRow(tournamentId)

  if (tournament === undefined) {
    throw new Error('Expected the tournament to exist')
  }

  return { rows: getMatchRows(tournamentId), tournament }
}

function expectStateUnchanged(
  tournamentId: number,
  state: ReturnType<typeof captureState>,
): void {
  expect(getMatchRows(tournamentId)).toEqual(state.rows)
  expect(getTournamentRow(tournamentId)).toEqual(state.tournament)
}

interface BracketFixture {
  tournamentId: number
  groups: GroupFixture[]
}

interface SetupBracketOptions {
  groupSizes?: readonly number[]
  qualifiersPerGroup?: number
  knockoutStart?: 'quarterfinal' | 'semifinal'
  thirdPlaceMatch?: 0 | 1
}

function setupBracket(
  options: SetupBracketOptions = {},
): BracketFixture {
  const tournamentId = insertTournament({
    qualifiersPerGroup: options.qualifiersPerGroup ?? 2,
    knockoutStart: options.knockoutStart ?? 'semifinal',
    thirdPlaceMatch: options.thirdPlaceMatch ?? 1,
  })
  const fixture = createCompletedGroups(
    tournamentId,
    options.groupSizes ?? [2, 2],
  )
  const generated = generateKnockoutBracket(db, tournamentId)

  if (generated.status !== 'generated') {
    throw new Error(`Expected a generated bracket, got ${generated.status}`)
  }

  return { tournamentId, groups: fixture }
}

function applyClassification(tournamentId: number): void {
  expect(
    applyKnockoutPairings(db, tournamentId, { mode: 'classification' }),
  ).toEqual({ status: 'applied', revision: 2 })
}

function finishKnockoutMatch(
  matchId: number,
  homeGoals: number,
  awayGoals: number,
): void {
  db.update(matches)
    .set({ status: 'finished', homeGoals, awayGoals })
    .where(eq(matches.id, matchId))
    .run()
}

function winnerTeamId(
  row: { homeTeamId: number | null; awayTeamId: number | null },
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
  row: { homeTeamId: number | null; awayTeamId: number | null },
  homeGoals: number,
  awayGoals: number,
): number {
  const loser = homeGoals > awayGoals ? row.awayTeamId : row.homeTeamId

  if (loser === null) {
    throw new Error('Expected both teams to be known')
  }

  return loser
}

function firstRoundRows(tournamentId: number) {
  const knockoutRows = getKnockoutRows(tournamentId)

  if (knockoutRows.some((match) => match.stage === 'quarterfinal')) {
    return knockoutRows.filter((match) => match.stage === 'quarterfinal')
  }

  return knockoutRows.filter((match) => match.stage === 'semifinal')
}

function manualPairings(
  rows: readonly { id: number }[],
  assignments: readonly (readonly [number, number])[],
) {
  return rows.map((row, index) => {
    const assignment = assignments[index]

    if (assignment === undefined) {
      throw new Error(`Missing assignment for pairing ${index}`)
    }

    return {
      matchId: row.id,
      homeTeamId: assignment[0],
      awayTeamId: assignment[1],
    }
  })
}

describe('applyKnockoutPairings', () => {
  it('fills quarterfinals from the classification and clears their labels', () => {
    const fixture = setupBracket({
      groupSizes: [2, 2, 2, 2],
      qualifiersPerGroup: 2,
      knockoutStart: 'quarterfinal',
    })
    const [groupA, groupB, groupC, groupD] = fixture.groups

    if (
      groupA === undefined ||
      groupB === undefined ||
      groupC === undefined ||
      groupD === undefined
    ) {
      throw new Error('Expected four groups')
    }

    expect(
      applyKnockoutPairings(db, fixture.tournamentId, {
        mode: 'classification',
      }),
    ).toEqual({ status: 'applied', revision: 2 })

    const quarterfinals = getStageRows(
      fixture.tournamentId,
      'quarterfinal',
    )

    expect(
      quarterfinals.map((match) => [
        match.homeTeamId,
        match.awayTeamId,
        match.homeLabel,
        match.awayLabel,
      ]),
    ).toEqual([
      [teamAt(groupA, 0), teamAt(groupD, 1), null, null],
      [teamAt(groupB, 0), teamAt(groupC, 1), null, null],
      [teamAt(groupC, 0), teamAt(groupB, 1), null, null],
      [teamAt(groupD, 0), teamAt(groupA, 1), null, null],
    ])
    expect(revisionOf(fixture.tournamentId)).toBe(2)

    const semifinals = getStageRows(fixture.tournamentId, 'semifinal')

    expect(
      semifinals.map((match) => [
        match.homeTeamId,
        match.awayTeamId,
        match.homeLabel,
        match.awayLabel,
      ]),
    ).toEqual([
      [null, null, 'Ganador CF1', 'Ganador CF2'],
      [null, null, 'Ganador CF3', 'Ganador CF4'],
    ])
  })

  it('fills semifinals from the classification and clears their labels', () => {
    const fixture = setupBracket({
      groupSizes: [2, 2],
      qualifiersPerGroup: 2,
      knockoutStart: 'semifinal',
    })
    const [groupA, groupB] = fixture.groups

    if (groupA === undefined || groupB === undefined) {
      throw new Error('Expected two groups')
    }

    expect(
      applyKnockoutPairings(db, fixture.tournamentId, {
        mode: 'classification',
      }),
    ).toEqual({ status: 'applied', revision: 2 })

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

  it('applies manual pairings exactly as given', () => {
    const fixture = setupBracket()
    const [groupA, groupB] = fixture.groups

    if (groupA === undefined || groupB === undefined) {
      throw new Error('Expected two groups')
    }

    const semifinals = firstRoundRows(fixture.tournamentId)
    const pairings = manualPairings(semifinals, [
      [teamAt(groupA, 1), teamAt(groupB, 0)],
      [teamAt(groupB, 1), teamAt(groupA, 0)],
    ])

    expect(
      applyKnockoutPairings(db, fixture.tournamentId, {
        mode: 'manual',
        pairings,
      }),
    ).toEqual({ status: 'applied', revision: 2 })

    const rows = getStageRows(fixture.tournamentId, 'semifinal')

    expect(
      rows.map((match) => [
        match.homeTeamId,
        match.awayTeamId,
        match.homeLabel,
        match.awayLabel,
      ]),
    ).toEqual([
      [teamAt(groupA, 1), teamAt(groupB, 0), null, null],
      [teamAt(groupB, 1), teamAt(groupA, 0), null, null],
    ])
  })

  it('returns pairings_mismatch for a wrong number of pairings', () => {
    const fixture = setupBracket()
    const state = captureState(fixture.tournamentId)
    const [first] = firstRoundRows(fixture.tournamentId)

    if (first === undefined) {
      throw new Error('Expected a first-round match')
    }

    expect(
      applyKnockoutPairings(db, fixture.tournamentId, {
        mode: 'manual',
        pairings: [
          { matchId: first.id, homeTeamId: 1, awayTeamId: 2 },
        ],
      }),
    ).toEqual({ status: 'pairings_mismatch' })
    expectStateUnchanged(fixture.tournamentId, state)
  })

  it('returns pairings_mismatch when a first-round match is missing', () => {
    const fixture = setupBracket()
    const state = captureState(fixture.tournamentId)
    const [first, second] = firstRoundRows(fixture.tournamentId)

    if (first === undefined || second === undefined) {
      throw new Error('Expected two first-round matches')
    }

    expect(
      applyKnockoutPairings(db, fixture.tournamentId, {
        mode: 'manual',
        pairings: [
          { matchId: first.id, homeTeamId: 1, awayTeamId: 2 },
          { matchId: first.id, homeTeamId: 3, awayTeamId: 4 },
        ],
      }),
    ).toEqual({ status: 'pairings_mismatch' })
    expectStateUnchanged(fixture.tournamentId, state)
  })

  it('returns pairings_mismatch for a duplicated match id', () => {
    const fixture = setupBracket()
    const state = captureState(fixture.tournamentId)
    const [first, second] = firstRoundRows(fixture.tournamentId)

    if (first === undefined || second === undefined) {
      throw new Error('Expected two first-round matches')
    }

    expect(
      applyKnockoutPairings(db, fixture.tournamentId, {
        mode: 'manual',
        pairings: [
          { matchId: first.id, homeTeamId: 1, awayTeamId: 2 },
          { matchId: second.id, homeTeamId: 3, awayTeamId: 4 },
          { matchId: second.id, homeTeamId: 2, awayTeamId: 1 },
        ],
      }),
    ).toEqual({ status: 'pairings_mismatch' })
    expectStateUnchanged(fixture.tournamentId, state)
  })

  it('returns match_not_found for a match outside the bracket', () => {
    const fixture = setupBracket()
    const state = captureState(fixture.tournamentId)
    const [first, second] = firstRoundRows(fixture.tournamentId)
    const groupMatch = getMatchRows(fixture.tournamentId).find(
      (match) => match.stage === 'group',
    )

    if (
      first === undefined ||
      second === undefined ||
      groupMatch === undefined
    ) {
      throw new Error('Expected the fixture rows')
    }

    expect(
      applyKnockoutPairings(db, fixture.tournamentId, {
        mode: 'manual',
        pairings: [
          { matchId: first.id, homeTeamId: 1, awayTeamId: 2 },
          { matchId: groupMatch.id, homeTeamId: 3, awayTeamId: 4 },
        ],
      }),
    ).toEqual({ status: 'match_not_found' })
    expectStateUnchanged(fixture.tournamentId, state)
  })

  it('returns match_not_found for a nonexistent match id', () => {
    const fixture = setupBracket()
    const state = captureState(fixture.tournamentId)
    const [first, second] = firstRoundRows(fixture.tournamentId)

    if (first === undefined || second === undefined) {
      throw new Error('Expected two first-round matches')
    }

    expect(
      applyKnockoutPairings(db, fixture.tournamentId, {
        mode: 'manual',
        pairings: [
          { matchId: first.id, homeTeamId: 1, awayTeamId: 2 },
          { matchId: 999_999, homeTeamId: 3, awayTeamId: 4 },
        ],
      }),
    ).toEqual({ status: 'match_not_found' })
    expectStateUnchanged(fixture.tournamentId, state)
  })

  it('returns match_not_first_round for a later-round match', () => {
    const fixture = setupBracket({
      groupSizes: [2, 2, 2, 2],
      qualifiersPerGroup: 2,
      knockoutStart: 'quarterfinal',
    })
    const state = captureState(fixture.tournamentId)
    const quarterfinals = firstRoundRows(fixture.tournamentId)
    const [semifinal] = getStageRows(fixture.tournamentId, 'semifinal')

    if (quarterfinals.length !== 4 || semifinal === undefined) {
      throw new Error('Expected four quarterfinals and a semifinal')
    }

    const [first, second, third, fourth] = quarterfinals

    if (
      first === undefined ||
      second === undefined ||
      third === undefined ||
      fourth === undefined
    ) {
      throw new Error('Expected four quarterfinals')
    }

    expect(
      applyKnockoutPairings(db, fixture.tournamentId, {
        mode: 'manual',
        pairings: [
          { matchId: first.id, homeTeamId: 1, awayTeamId: 2 },
          { matchId: second.id, homeTeamId: 3, awayTeamId: 4 },
          { matchId: third.id, homeTeamId: 5, awayTeamId: 6 },
          { matchId: semifinal.id, homeTeamId: 7, awayTeamId: 8 },
        ],
      }),
    ).toEqual({ status: 'match_not_first_round' })
    expectStateUnchanged(fixture.tournamentId, state)
  })

  it('returns team_not_found for a team from another tournament', () => {
    const fixture = setupBracket()
    const otherTournamentId = insertTournament({ name: 'Otro' })
    const foreignTeamId = insertTeamRow(
      otherTournamentId,
      'Equipo ajeno',
      null,
    )
    const state = captureState(fixture.tournamentId)
    const [first, second] = firstRoundRows(fixture.tournamentId)

    if (first === undefined || second === undefined) {
      throw new Error('Expected two first-round matches')
    }

    expect(
      applyKnockoutPairings(db, fixture.tournamentId, {
        mode: 'manual',
        pairings: [
          { matchId: first.id, homeTeamId: foreignTeamId, awayTeamId: 2 },
          { matchId: second.id, homeTeamId: 3, awayTeamId: 4 },
        ],
      }),
    ).toEqual({ status: 'team_not_found' })
    expectStateUnchanged(fixture.tournamentId, state)
  })

  it('returns team_not_found for a nonexistent team id', () => {
    const fixture = setupBracket()
    const state = captureState(fixture.tournamentId)
    const [first, second] = firstRoundRows(fixture.tournamentId)

    if (first === undefined || second === undefined) {
      throw new Error('Expected two first-round matches')
    }

    expect(
      applyKnockoutPairings(db, fixture.tournamentId, {
        mode: 'manual',
        pairings: [
          { matchId: first.id, homeTeamId: 999_999, awayTeamId: 2 },
          { matchId: second.id, homeTeamId: 3, awayTeamId: 4 },
        ],
      }),
    ).toEqual({ status: 'team_not_found' })
    expectStateUnchanged(fixture.tournamentId, state)
  })

  it('returns team_repeated when a team appears in two pairings', () => {
    const fixture = setupBracket()
    const [groupA, groupB] = fixture.groups

    if (groupA === undefined || groupB === undefined) {
      throw new Error('Expected two groups')
    }

    const state = captureState(fixture.tournamentId)
    const semifinals = firstRoundRows(fixture.tournamentId)

    expect(
      applyKnockoutPairings(db, fixture.tournamentId, {
        mode: 'manual',
        pairings: manualPairings(semifinals, [
          [teamAt(groupA, 0), teamAt(groupA, 1)],
          [teamAt(groupA, 0), teamAt(groupB, 1)],
        ]),
      }),
    ).toEqual({ status: 'team_repeated' })
    expectStateUnchanged(fixture.tournamentId, state)
  })

  it('returns same_team when home and away are the same team', () => {
    const fixture = setupBracket()
    const [groupA, groupB] = fixture.groups

    if (groupA === undefined || groupB === undefined) {
      throw new Error('Expected two groups')
    }

    const state = captureState(fixture.tournamentId)
    const semifinals = firstRoundRows(fixture.tournamentId)

    expect(
      applyKnockoutPairings(db, fixture.tournamentId, {
        mode: 'manual',
        pairings: manualPairings(semifinals, [
          [teamAt(groupA, 0), teamAt(groupA, 0)],
          [teamAt(groupB, 0), teamAt(groupB, 1)],
        ]),
      }),
    ).toEqual({ status: 'same_team' })
    expectStateUnchanged(fixture.tournamentId, state)
  })

  it('returns team_not_qualified for an eliminated team', () => {
    const tournamentId = insertTournament({
      qualifiersPerGroup: 2,
      knockoutStart: 'semifinal',
      thirdPlaceMatch: 1,
    })
    const fixture = createCompletedThreeTeamGroups(tournamentId)
    const groupA = fixture[0]
    const groupB = fixture[1]

    if (groupA === undefined || groupB === undefined) {
      throw new Error('Expected two groups')
    }

    const generated = generateKnockoutBracket(db, tournamentId)

    if (generated.status !== 'generated') {
      throw new Error('Expected a generated bracket')
    }

    const state = captureState(tournamentId)
    const semifinals = firstRoundRows(tournamentId)

    expect(
      applyKnockoutPairings(db, tournamentId, {
        mode: 'manual',
        pairings: manualPairings(semifinals, [
          [teamAt(groupA, 0), teamAt(groupA, 2)],
          [teamAt(groupB, 0), teamAt(groupB, 1)],
        ]),
      }),
    ).toEqual({ status: 'team_not_qualified' })
    expectStateUnchanged(tournamentId, state)
  })

  it.each(['live', 'finished'] as const)(
    'returns matches_started when a first-round match is %s',
    (status) => {
      const fixture = setupBracket()
      const [firstRound] = firstRoundRows(fixture.tournamentId)

      if (firstRound === undefined) {
        throw new Error('Expected a first-round match')
      }

      db.update(matches)
        .set({ status })
        .where(eq(matches.id, firstRound.id))
        .run()

      const state = captureState(fixture.tournamentId)

      expect(
        applyKnockoutPairings(db, fixture.tournamentId, {
          mode: 'classification',
        }),
      ).toEqual({ status: 'matches_started' })
      expectStateUnchanged(fixture.tournamentId, state)
    },
  )

  it.each(['live', 'finished'] as const)(
    'returns dependent_match_started when a downstream match is %s',
    (status) => {
      const fixture = setupBracket()
      applyClassification(fixture.tournamentId)

      const [final] = getStageRows(fixture.tournamentId, 'final')

      if (final === undefined) {
        throw new Error('Expected the final')
      }

      db.update(matches)
        .set({ status })
        .where(eq(matches.id, final.id))
        .run()

      const state = captureState(fixture.tournamentId)

      expect(
        applyKnockoutPairings(db, fixture.tournamentId, {
          mode: 'classification',
        }),
      ).toEqual({ status: 'dependent_match_started' })
      expectStateUnchanged(fixture.tournamentId, state)
    },
  )

  it('resets scheduled downstream teams and restores their labels', () => {
    const fixture = setupBracket({
      groupSizes: [2, 2, 2, 2],
      qualifiersPerGroup: 2,
      knockoutStart: 'quarterfinal',
    })
    applyClassification(fixture.tournamentId)

    const semifinals = getStageRows(fixture.tournamentId, 'semifinal')
    const [firstSemifinal, secondSemifinal] = semifinals

    if (firstSemifinal === undefined || secondSemifinal === undefined) {
      throw new Error('Expected two semifinals')
    }

    db.update(matches)
      .set({ homeTeamId: 1, awayTeamId: 2, homeLabel: null, awayLabel: null })
      .where(eq(matches.id, firstSemifinal.id))
      .run()
    db.update(matches)
      .set({ homeTeamId: 3, awayTeamId: 4, homeLabel: null, awayLabel: null })
      .where(eq(matches.id, secondSemifinal.id))
      .run()

    expect(
      applyKnockoutPairings(db, fixture.tournamentId, {
        mode: 'classification',
      }),
    ).toEqual({ status: 'applied', revision: 3 })

    const refreshedSemifinals = getStageRows(
      fixture.tournamentId,
      'semifinal',
    )

    expect(
      refreshedSemifinals.map((match) => [
        match.homeTeamId,
        match.awayTeamId,
        match.homeLabel,
        match.awayLabel,
      ]),
    ).toEqual([
      [null, null, 'Ganador CF1', 'Ganador CF2'],
      [null, null, 'Ganador CF3', 'Ganador CF4'],
    ])
    expect(
      getStageRows(fixture.tournamentId, 'third_place').map((match) => [
        match.homeTeamId,
        match.awayTeamId,
        match.homeLabel,
        match.awayLabel,
      ]),
    ).toEqual([[null, null, 'Perdedor SF1', 'Perdedor SF2']])
    expect(
      getStageRows(fixture.tournamentId, 'final').map((match) => [
        match.homeTeamId,
        match.awayTeamId,
        match.homeLabel,
        match.awayLabel,
      ]),
    ).toEqual([[null, null, 'Ganador SF1', 'Ganador SF2']])
  })

  it('bumps the revision once even when the same pairings are applied twice', () => {
    const fixture = setupBracket()
    const [groupA, groupB] = fixture.groups

    if (groupA === undefined || groupB === undefined) {
      throw new Error('Expected two groups')
    }

    const semifinals = firstRoundRows(fixture.tournamentId)
    const pairings = manualPairings(semifinals, [
      [teamAt(groupA, 0), teamAt(groupB, 1)],
      [teamAt(groupB, 0), teamAt(groupA, 1)],
    ])

    expect(
      applyKnockoutPairings(db, fixture.tournamentId, {
        mode: 'manual',
        pairings,
      }),
    ).toEqual({ status: 'applied', revision: 2 })
    expect(revisionOf(fixture.tournamentId)).toBe(2)

    expect(
      applyKnockoutPairings(db, fixture.tournamentId, {
        mode: 'manual',
        pairings,
      }),
    ).toEqual({ status: 'applied', revision: 3 })
    expect(revisionOf(fixture.tournamentId)).toBe(3)
  })

  it('returns no_knockout_matches without changing anything', () => {
    const tournamentId = insertTournament({
      qualifiersPerGroup: 2,
      knockoutStart: 'semifinal',
      thirdPlaceMatch: 1,
    })
    createCompletedGroups(tournamentId, [2, 2])
    const state = captureState(tournamentId)

    expect(
      applyKnockoutPairings(db, tournamentId, {
        mode: 'classification',
      }),
    ).toEqual({ status: 'no_knockout_matches' })
    expectStateUnchanged(tournamentId, state)
  })

  it('returns bracket_incomplete when a knockout row is missing', () => {
    const fixture = setupBracket()
    const [final] = getStageRows(fixture.tournamentId, 'final')

    if (final === undefined) {
      throw new Error('Expected the final')
    }

    db.delete(matches).where(eq(matches.id, final.id)).run()
    const state = captureState(fixture.tournamentId)

    expect(
      applyKnockoutPairings(db, fixture.tournamentId, {
        mode: 'classification',
      }),
    ).toEqual({ status: 'bracket_incomplete' })
    expectStateUnchanged(fixture.tournamentId, state)
  })

  it('returns groups_incomplete when a group match is reopened', () => {
    const fixture = setupBracket()
    const groupMatch = getMatchRows(fixture.tournamentId).find(
      (match) => match.stage === 'group',
    )

    if (groupMatch === undefined) {
      throw new Error('Expected a group match')
    }

    db.update(matches)
      .set({ status: 'scheduled' })
      .where(eq(matches.id, groupMatch.id))
      .run()

    const state = captureState(fixture.tournamentId)

    expect(
      applyKnockoutPairings(db, fixture.tournamentId, {
        mode: 'classification',
      }),
    ).toEqual({ status: 'groups_incomplete' })
    expectStateUnchanged(fixture.tournamentId, state)
  })

  it('returns unresolved_tie when a new tie crosses the cut', () => {
    const tournamentId = insertTournament({
      qualifiersPerGroup: 2,
      knockoutStart: 'semifinal',
      thirdPlaceMatch: 1,
    })
    const fixture = createCompletedThreeTeamGroups(tournamentId)
    const groupA = fixture[0]

    if (groupA === undefined) {
      throw new Error('Expected group A')
    }

    const generated = generateKnockoutBracket(db, tournamentId)

    if (generated.status !== 'generated') {
      throw new Error('Expected a generated bracket')
    }

    const firstTeamId = teamAt(groupA, 0)
    const thirdTeamId = teamAt(groupA, 2)
    const matchToFlip = getMatchRows(tournamentId).find(
      (match) =>
        match.stage === 'group' &&
        match.groupId === groupA.groupId &&
        match.homeTeamId === firstTeamId &&
        match.awayTeamId === thirdTeamId,
    )

    if (matchToFlip === undefined) {
      throw new Error('Expected the group match to flip')
    }

    db.update(matches)
      .set({ homeGoals: 0, awayGoals: 1 })
      .where(eq(matches.id, matchToFlip.id))
      .run()

    const state = captureState(tournamentId)

    expect(
      applyKnockoutPairings(db, tournamentId, {
        mode: 'classification',
      }),
    ).toEqual({ status: 'unresolved_tie' })
    expectStateUnchanged(tournamentId, state)
  })

  it('returns qualifier_count_mismatch when the count is wrong', () => {
    const fixture = setupBracket({
      groupSizes: [2, 2],
      qualifiersPerGroup: 2,
      knockoutStart: 'semifinal',
    })

    // Only the structure remains valid: the new group configuration qualifies
    // two teams instead of the four a semifinal bracket requires.
    db.update(tournaments)
      .set({ qualifiersPerGroup: 1 })
      .where(eq(tournaments.id, fixture.tournamentId))
      .run()

    const state = captureState(fixture.tournamentId)

    expect(
      applyKnockoutPairings(db, fixture.tournamentId, {
        mode: 'classification',
      }),
    ).toEqual({ status: 'qualifier_count_mismatch' })
    expectStateUnchanged(fixture.tournamentId, state)
  })
})

describe('advanceKnockoutBracket', () => {
  it('fills semifinals from the quarterfinal winners', () => {
    const fixture = setupBracket({
      groupSizes: [2, 2, 2, 2],
      qualifiersPerGroup: 2,
      knockoutStart: 'quarterfinal',
    })
    applyClassification(fixture.tournamentId)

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

    finishKnockoutMatch(first.id, 1, 0)
    finishKnockoutMatch(second.id, 0, 2)
    finishKnockoutMatch(third.id, 2, 1)
    finishKnockoutMatch(fourth.id, 0, 1)

    expect(advanceKnockoutBracket(db, fixture.tournamentId)).toEqual({
      status: 'advanced',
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
      [
        winnerTeamId(first, 1, 0),
        winnerTeamId(second, 0, 2),
        null,
        null,
      ],
      [
        winnerTeamId(third, 2, 1),
        winnerTeamId(fourth, 0, 1),
        null,
        null,
      ],
    ])
  })

  it('fills the final and third place from the semifinal results', () => {
    const fixture = setupBracket({
      groupSizes: [2, 2, 2, 2],
      qualifiersPerGroup: 2,
      knockoutStart: 'quarterfinal',
    })
    applyClassification(fixture.tournamentId)

    const quarterfinals = getStageRows(fixture.tournamentId, 'quarterfinal')

    quarterfinals.forEach((match) => {
      finishKnockoutMatch(match.id, 1, 0)
    })

    expect(advanceKnockoutBracket(db, fixture.tournamentId)).toEqual({
      status: 'advanced',
      filledCount: 2,
      revision: 3,
    })

    const semifinals = getStageRows(fixture.tournamentId, 'semifinal')
    const [first, second] = semifinals

    if (first === undefined || second === undefined) {
      throw new Error('Expected two semifinals')
    }

    finishKnockoutMatch(first.id, 3, 1)
    finishKnockoutMatch(second.id, 0, 2)

    expect(advanceKnockoutBracket(db, fixture.tournamentId)).toEqual({
      status: 'advanced',
      filledCount: 2,
      revision: 4,
    })

    const [thirdPlace] = getStageRows(fixture.tournamentId, 'third_place')
    const [final] = getStageRows(fixture.tournamentId, 'final')

    expect([
      thirdPlace?.homeTeamId,
      thirdPlace?.awayTeamId,
      thirdPlace?.homeLabel,
      thirdPlace?.awayLabel,
    ]).toEqual([
      loserTeamId(first, 3, 1),
      loserTeamId(second, 0, 2),
      null,
      null,
    ])
    expect([
      final?.homeTeamId,
      final?.awayTeamId,
      final?.homeLabel,
      final?.awayLabel,
    ]).toEqual([
      winnerTeamId(first, 3, 1),
      winnerTeamId(second, 0, 2),
      null,
      null,
    ])
  })

  it('returns round_incomplete when no feeder is finished', () => {
    const fixture = setupBracket()
    applyClassification(fixture.tournamentId)
    const state = captureState(fixture.tournamentId)

    expect(advanceKnockoutBracket(db, fixture.tournamentId)).toEqual({
      status: 'round_incomplete',
    })
    expectStateUnchanged(fixture.tournamentId, state)
  })

  it('returns dependent_match_started when the target is live with other teams', () => {
    const fixture = setupBracket({
      groupSizes: [2, 2, 2, 2],
      qualifiersPerGroup: 2,
      knockoutStart: 'quarterfinal',
    })
    applyClassification(fixture.tournamentId)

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

    finishKnockoutMatch(first.id, 1, 0)
    finishKnockoutMatch(second.id, 0, 2)
    finishKnockoutMatch(third.id, 2, 1)
    finishKnockoutMatch(fourth.id, 0, 1)

    const [semifinal] = getStageRows(fixture.tournamentId, 'semifinal')

    if (semifinal === undefined) {
      throw new Error('Expected a semifinal')
    }

    db.update(matches)
      .set({
        status: 'live',
        homeTeamId: winnerTeamId(third, 2, 1),
        awayTeamId: winnerTeamId(fourth, 0, 1),
      })
      .where(eq(matches.id, semifinal.id))
      .run()

    const state = captureState(fixture.tournamentId)

    expect(advanceKnockoutBracket(db, fixture.tournamentId)).toEqual({
      status: 'dependent_match_started',
    })
    expectStateUnchanged(fixture.tournamentId, state)
  })

  it('is idempotent once the bracket is complete', () => {
    const fixture = setupBracket({
      groupSizes: [2, 2, 2, 2],
      qualifiersPerGroup: 2,
      knockoutStart: 'quarterfinal',
    })
    applyClassification(fixture.tournamentId)

    getStageRows(fixture.tournamentId, 'quarterfinal').forEach((match) => {
      finishKnockoutMatch(match.id, 1, 0)
    })
    advanceKnockoutBracket(db, fixture.tournamentId)

    const semifinals = getStageRows(fixture.tournamentId, 'semifinal')

    semifinals.forEach((match) => {
      finishKnockoutMatch(match.id, 1, 0)
    })
    advanceKnockoutBracket(db, fixture.tournamentId)

    const state = captureState(fixture.tournamentId)

    expect(advanceKnockoutBracket(db, fixture.tournamentId)).toEqual({
      status: 'advanced',
      filledCount: 0,
      revision: 4,
    })
    expectStateUnchanged(fixture.tournamentId, state)
  })

  it('overwrites a scheduled target after a corrected winner', () => {
    const fixture = setupBracket({
      groupSizes: [2, 2, 2, 2],
      qualifiersPerGroup: 2,
      knockoutStart: 'quarterfinal',
    })
    applyClassification(fixture.tournamentId)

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

    finishKnockoutMatch(first.id, 1, 0)
    finishKnockoutMatch(second.id, 0, 2)
    finishKnockoutMatch(third.id, 2, 1)
    finishKnockoutMatch(fourth.id, 0, 1)
    advanceKnockoutBracket(db, fixture.tournamentId)

    db.update(matches)
      .set({ homeGoals: 0, awayGoals: 1 })
      .where(eq(matches.id, first.id))
      .run()

    expect(advanceKnockoutBracket(db, fixture.tournamentId)).toEqual({
      status: 'advanced',
      filledCount: 1,
      revision: 4,
    })

    const [firstSemifinal] = getStageRows(fixture.tournamentId, 'semifinal')

    expect(firstSemifinal?.homeTeamId).toBe(winnerTeamId(first, 0, 1))
  })

  it('leaves a finished target with the same teams unchanged', () => {
    const fixture = setupBracket({
      groupSizes: [2, 2, 2, 2],
      qualifiersPerGroup: 2,
      knockoutStart: 'quarterfinal',
    })
    applyClassification(fixture.tournamentId)

    const quarterfinals = getStageRows(fixture.tournamentId, 'quarterfinal')

    quarterfinals.forEach((match) => {
      finishKnockoutMatch(match.id, 1, 0)
    })
    advanceKnockoutBracket(db, fixture.tournamentId)

    const semifinals = getStageRows(fixture.tournamentId, 'semifinal')

    semifinals.forEach((match) => {
      finishKnockoutMatch(match.id, 1, 0)
    })
    advanceKnockoutBracket(db, fixture.tournamentId)

    const [final] = getStageRows(fixture.tournamentId, 'final')

    if (final === undefined) {
      throw new Error('Expected the final')
    }

    db.update(matches)
      .set({ status: 'finished', homeGoals: 2, awayGoals: 1 })
      .where(eq(matches.id, final.id))
      .run()

    const state = captureState(fixture.tournamentId)

    expect(advanceKnockoutBracket(db, fixture.tournamentId)).toEqual({
      status: 'advanced',
      filledCount: 0,
      revision: 4,
    })
    expectStateUnchanged(fixture.tournamentId, state)
  })

  it('returns dependent_match_started for a finished target with other teams', () => {
    const fixture = setupBracket({
      groupSizes: [2, 2, 2, 2],
      qualifiersPerGroup: 2,
      knockoutStart: 'quarterfinal',
    })
    applyClassification(fixture.tournamentId)

    const quarterfinals = getStageRows(fixture.tournamentId, 'quarterfinal')

    quarterfinals.forEach((match) => {
      finishKnockoutMatch(match.id, 1, 0)
    })
    advanceKnockoutBracket(db, fixture.tournamentId)

    const semifinals = getStageRows(fixture.tournamentId, 'semifinal')

    semifinals.forEach((match) => {
      finishKnockoutMatch(match.id, 1, 0)
    })

    const [final] = getStageRows(fixture.tournamentId, 'final')
    const [firstSemifinal] = semifinals

    if (final === undefined || firstSemifinal === undefined) {
      throw new Error('Expected the final and a semifinal')
    }

    db.update(matches)
      .set({
        status: 'finished',
        homeTeamId: firstSemifinal.homeTeamId,
        awayTeamId: firstSemifinal.awayTeamId,
        homeGoals: 2,
        awayGoals: 1,
      })
      .where(eq(matches.id, final.id))
      .run()

    const state = captureState(fixture.tournamentId)

    expect(advanceKnockoutBracket(db, fixture.tournamentId)).toEqual({
      status: 'dependent_match_started',
    })
    expectStateUnchanged(fixture.tournamentId, state)
  })

  it('does not advance a drawn feeder', () => {
    const fixture = setupBracket()
    applyClassification(fixture.tournamentId)

    const semifinals = getStageRows(fixture.tournamentId, 'semifinal')
    const [first, second] = semifinals

    if (first === undefined || second === undefined) {
      throw new Error('Expected two semifinals')
    }

    finishKnockoutMatch(first.id, 1, 1)
    finishKnockoutMatch(second.id, 2, 0)
    const state = captureState(fixture.tournamentId)

    expect(advanceKnockoutBracket(db, fixture.tournamentId)).toEqual({
      status: 'round_incomplete',
    })
    expectStateUnchanged(fixture.tournamentId, state)
  })

  it('advances final and third place from a semifinal-start bracket', () => {
    const fixture = setupBracket({
      groupSizes: [2, 2],
      qualifiersPerGroup: 2,
      knockoutStart: 'semifinal',
      thirdPlaceMatch: 1,
    })
    applyClassification(fixture.tournamentId)

    const semifinals = getStageRows(fixture.tournamentId, 'semifinal')
    const [first, second] = semifinals

    if (first === undefined || second === undefined) {
      throw new Error('Expected two semifinals')
    }

    finishKnockoutMatch(first.id, 2, 0)
    finishKnockoutMatch(second.id, 1, 3)

    expect(advanceKnockoutBracket(db, fixture.tournamentId)).toEqual({
      status: 'advanced',
      filledCount: 2,
      revision: 3,
    })

    const [thirdPlace] = getStageRows(fixture.tournamentId, 'third_place')
    const [final] = getStageRows(fixture.tournamentId, 'final')

    expect(thirdPlace?.homeTeamId).toBe(loserTeamId(first, 2, 0))
    expect(thirdPlace?.awayTeamId).toBe(loserTeamId(second, 1, 3))
    expect(final?.homeTeamId).toBe(winnerTeamId(first, 2, 0))
    expect(final?.awayTeamId).toBe(winnerTeamId(second, 1, 3))
  })

  it('only fills the final when the third-place match is disabled', () => {
    const fixture = setupBracket({
      groupSizes: [2, 2],
      qualifiersPerGroup: 2,
      knockoutStart: 'semifinal',
      thirdPlaceMatch: 0,
    })
    applyClassification(fixture.tournamentId)

    const semifinals = getStageRows(fixture.tournamentId, 'semifinal')
    const [first, second] = semifinals

    if (first === undefined || second === undefined) {
      throw new Error('Expected two semifinals')
    }

    finishKnockoutMatch(first.id, 2, 0)
    finishKnockoutMatch(second.id, 1, 3)

    expect(advanceKnockoutBracket(db, fixture.tournamentId)).toEqual({
      status: 'advanced',
      filledCount: 1,
      revision: 3,
    })

    expect(getStageRows(fixture.tournamentId, 'third_place')).toEqual([])

    const [final] = getStageRows(fixture.tournamentId, 'final')

    expect(final?.homeTeamId).toBe(winnerTeamId(first, 2, 0))
    expect(final?.awayTeamId).toBe(winnerTeamId(second, 1, 3))
  })

  it('returns no_knockout_matches without changing anything', () => {
    const tournamentId = insertTournament()
    const state = captureState(tournamentId)

    expect(advanceKnockoutBracket(db, tournamentId)).toEqual({
      status: 'no_knockout_matches',
    })
    expectStateUnchanged(tournamentId, state)
  })

  it('returns bracket_incomplete when a knockout row is missing', () => {
    const fixture = setupBracket()
    const [final] = getStageRows(fixture.tournamentId, 'final')

    if (final === undefined) {
      throw new Error('Expected the final')
    }

    db.delete(matches).where(eq(matches.id, final.id)).run()
    const state = captureState(fixture.tournamentId)

    expect(advanceKnockoutBracket(db, fixture.tournamentId)).toEqual({
      status: 'bracket_incomplete',
    })
    expectStateUnchanged(fixture.tournamentId, state)
  })

  it('returns tournament_not_found', () => {
    expect(advanceKnockoutBracket(db, 999_999)).toEqual({
      status: 'tournament_not_found',
    })
  })
})
