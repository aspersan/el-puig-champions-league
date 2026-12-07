import { describe, expect, it } from 'vitest'
import {
  computeStandings,
  computeStandingsWithTies,
  TIEBREAKER_CRITERIA,
  type ComputeStandingsInput,
  type StandingRow,
  type StandingsConfig,
  type StandingsMatch,
  type StandingsTeam,
} from '../server/services/standings'

const A = 1
const B = 2
const C = 3
const D = 4

function makeConfig(
  overrides: Partial<StandingsConfig> = {},
): StandingsConfig {
  return {
    pointsWin: 3,
    pointsDraw: 1,
    pointsLoss: 0,
    tiebreakers: ['points'],
    ...overrides,
  }
}

function team(
  id: number,
  tiebreakOverride: number | null = null,
): StandingsTeam {
  return { id, tiebreakOverride }
}

function match(
  homeTeamId: number | null,
  awayTeamId: number | null,
  homeGoals: number,
  awayGoals: number,
  overrides: Partial<StandingsMatch> = {},
): StandingsMatch {
  return {
    stage: 'group',
    status: 'finished',
    homeTeamId,
    awayTeamId,
    homeGoals,
    awayGoals,
    homeFouls: 0,
    awayFouls: 0,
    ...overrides,
  }
}

function rowFor(rows: readonly StandingRow[], teamId: number): StandingRow {
  const row = rows.find((candidate) => candidate.teamId === teamId)

  if (row === undefined) {
    throw new Error(`Missing standings row for team ${teamId}`)
  }

  return row
}

function teamIds(rows: readonly StandingRow[]): number[] {
  return rows.map((row) => row.teamId)
}

describe('computeStandings', () => {
  it('scores wins, draws and losses with the configured point values', () => {
    const teams = [team(A), team(B), team(C), team(D)]
    const matches = [
      match(A, B, 2, 1),
      match(C, D, 0, 0),
    ]

    // A wins (3 points), C and D draw (1 each), B loses (0).
    const standard = computeStandings({
      config: makeConfig(),
      teams,
      matches,
    })

    expect(teamIds(standard)).toEqual([A, C, D, B])
    expect(rowFor(standard, A).points).toBe(3)
    expect(rowFor(standard, C).points).toBe(1)
    expect(rowFor(standard, D).points).toBe(1)
    expect(rowFor(standard, B).points).toBe(0)

    // With 2/1/0 the order is unchanged, but A now has 2 points.
    const custom = computeStandings({
      config: makeConfig({ pointsWin: 2, pointsDraw: 1, pointsLoss: 0 }),
      teams,
      matches,
    })

    expect(teamIds(custom)).toEqual([A, C, D, B])
    expect(rowFor(custom, A).points).toBe(2)
    expect(rowFor(custom, C).points).toBe(1)
    expect(rowFor(custom, D).points).toBe(1)
    expect(rowFor(custom, B).points).toBe(0)
  })

  it('calculates every table column and assigns fouls by home/away role', () => {
    const teams = [team(A), team(B), team(C)]
    const matches = [
      // A 3-1 B; A: 4 fouls as home, B: 6 as away.
      match(A, B, 3, 1, { homeFouls: 4, awayFouls: 6 }),
      // A 2-2 C; A: 2 fouls as home, C: 5 as away.
      match(A, C, 2, 2, { homeFouls: 2, awayFouls: 5 }),
      // B 0-1 C; B: 3 fouls as home, C: 1 as away.
      match(B, C, 0, 1, { homeFouls: 3, awayFouls: 1 }),
    ]

    const rows = computeStandings({
      config: makeConfig({
        tiebreakers: ['points', 'goal_difference'],
      }),
      teams,
      matches,
    })

    expect(teamIds(rows)).toEqual([A, C, B])
    expect(rowFor(rows, A)).toEqual({
      teamId: A,
      position: 1,
      played: 2,
      won: 1,
      drawn: 1,
      lost: 0,
      goalsFor: 5,
      goalsAgainst: 3,
      goalDifference: 2,
      points: 4,
      fouls: 6,
      unresolvedTie: false,
    })
    expect(rowFor(rows, C)).toEqual({
      teamId: C,
      position: 2,
      played: 2,
      won: 1,
      drawn: 1,
      lost: 0,
      goalsFor: 3,
      goalsAgainst: 2,
      goalDifference: 1,
      points: 4,
      fouls: 6,
      unresolvedTie: false,
    })
    expect(rowFor(rows, B)).toEqual({
      teamId: B,
      position: 3,
      played: 2,
      won: 0,
      drawn: 0,
      lost: 2,
      goalsFor: 1,
      goalsAgainst: 4,
      goalDifference: -3,
      points: 0,
      fouls: 9,
      unresolvedTie: false,
    })
  })

  describe('individual tiebreaker criteria', () => {
    it('orders by goal difference when points are tied', () => {
      const teams = [team(A), team(B), team(C), team(D)]
      const matches = [
        match(A, C, 1, 0),
        match(B, D, 3, 0),
      ]

      const rows = computeStandings({
        config: makeConfig({
          tiebreakers: ['points', 'goal_difference'],
        }),
        teams,
        matches,
      })

      // A and B have 3 points; B has +3 GD and A has +1. C and D have 0
      // points; C has -1 GD and D has -3.
      expect(teamIds(rows)).toEqual([B, A, C, D])
    })

    it('orders by goals scored when points and goal difference are tied', () => {
      const teams = [team(A), team(B), team(C), team(D)]
      const matches = [
        match(A, C, 1, 0),
        match(B, D, 3, 2),
      ]

      const rows = computeStandings({
        config: makeConfig({
          tiebreakers: ['points', 'goal_difference', 'goals_for'],
        }),
        teams,
        matches,
      })

      // A and B: 3 points and +1 GD each; B has 3 goals for, A has 1.
      // C and D: 0 points and -1 GD each; D has 2 goals for, C has 0.
      expect(teamIds(rows)).toEqual([B, A, D, C])
    })

    it('orders by fair play using fewer fouls first', () => {
      const teams = [team(A), team(B), team(C), team(D)]
      const matches = [
        match(A, C, 2, 1, { homeFouls: 1, awayFouls: 4 }),
        match(B, D, 2, 1, { homeFouls: 6, awayFouls: 2 }),
      ]

      const rows = computeStandings({
        config: makeConfig({
          tiebreakers: [
            'points',
            'goal_difference',
            'goals_for',
            'fair_play',
          ],
        }),
        teams,
        matches,
      })

      // A and B have 3 points, +1 GD and 2 goals for; A has 1 foul, B has 6.
      // C and D have 0 points, -1 GD and 1 goal for; D has 2 fouls, C has 4.
      expect(teamIds(rows)).toEqual([A, B, D, C])
    })
  })

  it('resolves a two-team points tie with head-to-head', () => {
    const teams = [team(A), team(B), team(C), team(D)]
    const matches = [
      match(A, B, 1, 0),
      match(B, C, 2, 0),
      match(C, D, 0, 0),
    ]

    const rows = computeStandings({
      config: makeConfig({
        tiebreakers: ['points', 'head_to_head', 'goal_difference'],
      }),
      teams,
      matches,
    })

    // A and B have 3 points each. A beat B, so A is first; B's better goal
    // difference does not matter. C and D have 1 point each and drew their
    // direct match, so D's 0 GD beats C's -2 GD.
    expect(teamIds(rows)).toEqual([A, B, D, C])
  })

  it('uses only matches between the tied teams for head-to-head', () => {
    const teams = [team(A), team(B), team(C), team(D)]
    const matches = [
      match(A, B, 1, 0),
      match(A, C, 1, 0),
      match(B, C, 1, 0),
      match(A, D, 0, 1),
      match(B, D, 1, 0),
      match(C, D, 1, 0),
    ]

    const rows = computeStandings({
      config: makeConfig({
        tiebreakers: ['points', 'head_to_head'],
      }),
      teams,
      matches,
    })

    // A, B and C have 6 points each. In matches only between them:
    // A 6 points, B 3 points, C 0 points. Matches against D must be ignored:
    // including them would leave A and B tied on 6 head-to-head points.
    expect(teamIds(rows)).toEqual([A, B, C, D])
    expect(rowFor(rows, A).unresolvedTie).toBe(false)
    expect(rowFor(rows, B).unresolvedTie).toBe(false)
    expect(rowFor(rows, C).unresolvedTie).toBe(false)
  })

  it('does not recalculate head-to-head for a subgroup', () => {
    const teams = [team(A), team(B), team(C), team(D)]
    const matches = [
      // The requested three-team head-to-head results. B-C is played twice:
      // C wins the first meeting, B wins the second.
      match(A, C, 1, 0),
      match(C, B, 3, 0),
      match(B, A, 1, 0),
      match(B, C, 1, 0),
      // D only provides the wins that level A, B and C at 6 overall points.
      // Without D, B would have 6 and A/C 3, so points would split them before
      // head-to-head and the no-recalculation check would be meaningless.
      match(A, D, 1, 0),
      match(C, D, 1, 0),
    ]

    const rows = computeStandings({
      config: makeConfig({
        tiebreakers: ['points', 'head_to_head', 'goal_difference'],
      }),
      teams,
      matches,
    })

    // Overall: A 6, B 6, C 6, D 0. Head-to-head only among A/B/C:
    // B 6 (beats A and C), A 3 (beats C), C 3 (beats B).
    // B is first. A and C remain tied, so the next criterion is GLOBAL goal
    // difference, not another head-to-head: A is +1 (2-1), C is +2 (4-2).
    // Therefore C finishes above A. Recomputing head-to-head for A/C alone
    // would put A above C because A beat C 1-0.
    expect(rowFor(rows, A).points).toBe(6)
    expect(rowFor(rows, B).points).toBe(6)
    expect(rowFor(rows, C).points).toBe(6)
    expect(teamIds(rows)).toEqual([B, C, A, D])
    expect(rowFor(rows, C).position).toBeLessThan(rowFor(rows, A).position)
  })

  it('moves to the next criterion when head-to-head is circular', () => {
    const teams = [team(A), team(B), team(C)]
    const matches = [
      match(A, B, 3, 0),
      match(B, C, 2, 0),
      match(C, A, 1, 0),
    ]

    const rows = computeStandings({
      config: makeConfig({
        tiebreakers: [
          'points',
          'head_to_head',
          'goal_difference',
          'goals_for',
        ],
      }),
      teams,
      matches,
    })

    // All three have 3 points. Each has 3 head-to-head points (A beats B,
    // B beats C, C beats A), so goal difference decides: A +2, B -1, C -1.
    // Goals scored then separates B (2) from C (1).
    expect(teamIds(rows)).toEqual([A, B, C])
  })

  it('includes the live match only in provisional mode and never counts scheduled matches', () => {
    const teams = [team(A), team(B), team(C)]
    const matches = [
      match(A, B, 1, 0),
      match(B, C, 2, 1, { status: 'live' }),
      match(A, C, 5, 0, { status: 'scheduled' }),
    ]

    const finalRows = computeStandings({
      config: makeConfig({
        tiebreakers: ['points', 'goal_difference', 'goals_for'],
      }),
      teams,
      matches,
    })

    // Without provisional mode only A-B counts: A 3 points, B 0, C 0.
    // C has 0 GD and B has -1 GD, so C is second.
    expect(teamIds(finalRows)).toEqual([A, C, B])
    expect(rowFor(finalRows, B).played).toBe(1)
    expect(rowFor(finalRows, C).played).toBe(0)
    expect(rowFor(finalRows, A).goalsFor).toBe(1)

    const provisionalRows = computeStandings({
      config: makeConfig({
        tiebreakers: ['points', 'goal_difference', 'goals_for'],
      }),
      teams,
      matches,
      provisional: true,
    })

    // The live B 2-1 C result adds three points to B. A and B have 3 points;
    // A's +1 GD beats B's 0. The scheduled 5-0 must still be ignored.
    expect(teamIds(provisionalRows)).toEqual([A, B, C])
    expect(rowFor(provisionalRows, B)).toMatchObject({
      played: 2,
      won: 1,
      drawn: 0,
      lost: 1,
      goalsFor: 2,
      goalsAgainst: 2,
      goalDifference: 0,
      points: 3,
    })
    expect(rowFor(provisionalRows, C)).toMatchObject({
      played: 1,
      goalsFor: 1,
      goalsAgainst: 2,
      points: 0,
    })
    expect(rowFor(provisionalRows, A).goalsFor).toBe(1)
  })

  it('applies manual overrides with null last and equal values still tied', () => {
    const teams = [team(A, 2), team(B, 1), team(C, 1), team(D, null)]
    const matches = [
      match(A, B, 0, 0),
      match(C, D, 0, 0),
    ]

    const rows = computeStandings({
      config: makeConfig({
        tiebreakers: ['points', 'manual'],
      }),
      teams,
      matches,
    })

    // All teams have 1 point. Manual positions 1 beat 2, and null is last.
    // B and C share position 1 and remain unresolved, ordered by team id.
    expect(teamIds(rows)).toEqual([B, C, A, D])
    expect(rowFor(rows, B).position).toBe(1)
    expect(rowFor(rows, C).position).toBe(2)
    expect(rowFor(rows, B).unresolvedTie).toBe(true)
    expect(rowFor(rows, C).unresolvedTie).toBe(true)
    expect(rowFor(rows, A).unresolvedTie).toBe(false)
    expect(rowFor(rows, D).position).toBe(4)
    expect(rowFor(rows, D).unresolvedTie).toBe(false)
  })

  it('marks an unresolved tie only when a tied team has played', () => {
    const idleTeams = [team(3), team(1), team(2)]

    const idleRows = computeStandings({
      config: makeConfig(),
      teams: idleTeams,
      matches: [],
    })

    // At the start nobody has played: every team is tied on zero, but the
    // tie is not marked and the stable order is team id ascending.
    expect(teamIds(idleRows)).toEqual([1, 2, 3])
    expect(idleRows.map((row) => row.position)).toEqual([1, 2, 3])
    expect(idleRows.every((row) => !row.unresolvedTie)).toBe(true)

    const playedRows = computeStandings({
      config: makeConfig(),
      teams: [team(B), team(A)],
      matches: [match(A, B, 1, 1)],
    })

    // A 1-1 B leaves both on 1 point with identical stats. They have played,
    // so the unresolved tie is marked and the order is team id ascending.
    expect(teamIds(playedRows)).toEqual([A, B])
    expect(playedRows.every((row) => row.unresolvedTie)).toBe(true)
  })

  it('uses a custom criterion order and can omit head-to-head', () => {
    const teams = [team(A), team(B), team(C), team(D)]
    const matches = [
      match(A, C, 1, 0),
      match(A, D, 1, 0),
      match(B, C, 4, 0),
      match(B, D, 0, 1),
    ]

    const rows = computeStandings({
      config: makeConfig({
        tiebreakers: ['goal_difference', 'points'],
      }),
      teams,
      matches,
    })

    // Goal difference is applied first: B +3, A +2, D 0, C -5.
    // A has 6 points and B only 3, which proves the configured order is used
    // literally and that head-to-head is not implicitly inserted.
    expect(teamIds(rows)).toEqual([B, A, D, C])
    expect(rowFor(rows, A).points).toBe(6)
    expect(rowFor(rows, B).points).toBe(3)
  })

  it('throws on an unknown tiebreaker criterion', () => {
    expect(() =>
      computeStandings({
        config: makeConfig({
          tiebreakers: ['points', 'coin_flip'],
        }),
        teams: [team(A), team(B)],
        matches: [],
      }),
    ).toThrow('Unknown tiebreaker criterion: "coin_flip"')
  })

  it('ignores other stages, unknown teams and null teams, and does not mutate input', () => {
    const input: ComputeStandingsInput = {
      config: makeConfig({
        tiebreakers: ['points', 'goal_difference'],
      }),
      teams: [team(A), team(B)],
      matches: [
        match(A, B, 2, 0),
        match(A, B, 5, 0, { status: 'scheduled' }),
        match(A, B, 1, 1, { status: 'live' }),
        match(A, B, 9, 0, { stage: 'semifinal' }),
        match(A, C, 9, 0),
        match(A, null, 9, 0),
        match(null, B, 9, 0),
      ],
    }
    const snapshot = structuredClone(input)

    const rows = computeStandings(input)

    expect(teamIds(rows)).toEqual([A, B])
    expect(rowFor(rows, A)).toMatchObject({
      played: 1,
      won: 1,
      drawn: 0,
      lost: 0,
      goalsFor: 2,
      goalsAgainst: 0,
      goalDifference: 2,
      points: 3,
    })
    expect(rowFor(rows, B)).toMatchObject({
      played: 1,
      won: 0,
      drawn: 0,
      lost: 1,
      goalsFor: 0,
      goalsAgainst: 2,
      goalDifference: -2,
      points: 0,
    })

    expect(input).toEqual(snapshot)
    expect(computeStandings(input)).toEqual(rows)
  })
})

describe('computeStandingsWithTies', () => {
  it('returns the same rows as computeStandings without mutating input', () => {
    const input: ComputeStandingsInput = {
      config: makeConfig({
        tiebreakers: ['points', 'goal_difference', 'goals_for'],
      }),
      teams: [team(A), team(B), team(C)],
      matches: [
        match(A, B, 2, 1),
        match(B, C, 0, 0),
        match(A, C, 5, 0, { status: 'scheduled' }),
      ],
    }
    const snapshot = structuredClone(input)

    const result = computeStandingsWithTies(input)

    expect(result.rows).toEqual(computeStandings(input))
    expect(result.unresolvedTies).toEqual([])
    expect(input).toEqual(snapshot)
    expect(computeStandingsWithTies(input)).toEqual(result)
  })

  it('reports a two-way unresolved tie as a separate group', () => {
    const result = computeStandingsWithTies({
      config: makeConfig(),
      teams: [team(B), team(A), team(C)],
      matches: [match(A, B, 1, 1)],
    })

    expect(result.unresolvedTies).toEqual([{ teamIds: [A, B] }])
    expect(rowFor(result.rows, A).unresolvedTie).toBe(true)
    expect(rowFor(result.rows, B).unresolvedTie).toBe(true)
    expect(rowFor(result.rows, C).unresolvedTie).toBe(false)
  })

  it('reports a three-way unresolved tie as a separate group', () => {
    const result = computeStandingsWithTies({
      config: makeConfig(),
      teams: [team(C), team(A), team(B)],
      matches: [
        match(A, B, 0, 0),
        match(A, C, 0, 0),
        match(B, C, 0, 0),
      ],
    })

    expect(result.unresolvedTies).toEqual([{ teamIds: [A, B, C] }])
    expect(teamIds(result.rows)).toEqual([A, B, C])
    expect(result.rows.every((row) => row.unresolvedTie)).toBe(true)
  })

  it('keeps adjacent unresolved ties as separate groups', () => {
    const result = computeStandingsWithTies({
      config: makeConfig({ tiebreakers: [...TIEBREAKER_CRITERIA] }),
      teams: [team(A), team(B), team(C), team(D)],
      matches: [
        match(A, B, 0, 0),
        match(A, C, 1, 0),
        match(A, D, 1, 0),
        match(B, C, 1, 0),
        match(B, D, 1, 0),
        match(C, D, 0, 0),
      ],
    })

    // A and B are tied for positions 1-2; C and D are tied for 3-4. All four
    // rows carry unresolvedTie = true, so tie boundaries cannot be inferred
    // from the row flags alone.
    expect(result.unresolvedTies).toEqual([
      { teamIds: [A, B] },
      { teamIds: [C, D] },
    ])
    expect(result.rows.every((row) => row.unresolvedTie)).toBe(true)
    expect(result.rows.map((row) => row.position)).toEqual([1, 2, 3, 4])
  })

  it('does not report a tie when none of its teams has played', () => {
    const result = computeStandingsWithTies({
      config: makeConfig(),
      teams: [team(3), team(1), team(2)],
      matches: [],
    })

    expect(result.unresolvedTies).toEqual([])
    expect(teamIds(result.rows)).toEqual([1, 2, 3])
    expect(result.rows.every((row) => !row.unresolvedTie)).toBe(true)
  })
})
