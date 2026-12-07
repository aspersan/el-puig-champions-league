import { describe, expect, it } from 'vitest'
import {
  buildKnockoutBracket,
  buildKnockoutSeedOrder,
  formatBracketSourceLabel,
  formatSeedLabel,
  pairKnockoutSeeds,
  planBracketAdvance,
  type BracketMatchState,
  type KnockoutBracketMatch,
  type KnockoutSeedGroup,
  type KnockoutStage,
} from '../server/utils/knockout'

function bracketMatch(
  bracket: readonly KnockoutBracketMatch[],
  stage: KnockoutStage,
  slot: number,
): KnockoutBracketMatch {
  const found = bracket.find(
    (match) => match.stage === stage && match.slot === slot,
  )

  if (found === undefined) {
    throw new Error(`Missing ${stage} ${slot}`)
  }

  return found
}

function match(
  id: number,
  stage: KnockoutStage,
  status: BracketMatchState['status'],
  homeTeamId: number | null,
  awayTeamId: number | null,
  homeGoals = 0,
  awayGoals = 0,
): BracketMatchState {
  return {
    id,
    stage,
    status,
    homeTeamId,
    awayTeamId,
    homeGoals,
    awayGoals,
  }
}

describe('buildKnockoutBracket', () => {
  it('builds the quarterfinal bracket with a third-place match', () => {
    const bracket = buildKnockoutBracket({
      knockoutStart: 'quarterfinal',
      thirdPlaceMatch: true,
      seedCount: 8,
    })

    expect(bracket.map((entry) => [entry.stage, entry.slot])).toEqual([
      ['quarterfinal', 1],
      ['quarterfinal', 2],
      ['quarterfinal', 3],
      ['quarterfinal', 4],
      ['semifinal', 1],
      ['semifinal', 2],
      ['third_place', 1],
      ['final', 1],
    ])
    expect(bracketMatch(bracket, 'quarterfinal', 1).homeSource).toEqual({
      kind: 'seed',
      seed: 1,
    })
    expect(bracketMatch(bracket, 'quarterfinal', 1).awaySource).toEqual({
      kind: 'seed',
      seed: 8,
    })
    expect(bracketMatch(bracket, 'quarterfinal', 2).homeSource).toEqual({
      kind: 'seed',
      seed: 2,
    })
    expect(bracketMatch(bracket, 'quarterfinal', 2).awaySource).toEqual({
      kind: 'seed',
      seed: 7,
    })
    expect(bracketMatch(bracket, 'quarterfinal', 3).homeSource).toEqual({
      kind: 'seed',
      seed: 3,
    })
    expect(bracketMatch(bracket, 'quarterfinal', 3).awaySource).toEqual({
      kind: 'seed',
      seed: 6,
    })
    expect(bracketMatch(bracket, 'quarterfinal', 4).homeSource).toEqual({
      kind: 'seed',
      seed: 4,
    })
    expect(bracketMatch(bracket, 'quarterfinal', 4).awaySource).toEqual({
      kind: 'seed',
      seed: 5,
    })
  })

  it('builds the quarterfinal bracket without a third-place match', () => {
    const bracket = buildKnockoutBracket({
      knockoutStart: 'quarterfinal',
      thirdPlaceMatch: false,
      seedCount: 8,
    })

    expect(bracket).toHaveLength(7)
    expect(bracket.some((entry) => entry.stage === 'third_place')).toBe(false)
    expect(bracket.at(-1)?.stage).toBe('final')
  })

  it('builds the semifinal bracket with and without a third-place match', () => {
    const withThirdPlace = buildKnockoutBracket({
      knockoutStart: 'semifinal',
      thirdPlaceMatch: true,
      seedCount: 4,
    })
    const withoutThirdPlace = buildKnockoutBracket({
      knockoutStart: 'semifinal',
      thirdPlaceMatch: false,
      seedCount: 4,
    })

    expect(withThirdPlace.map((entry) => [entry.stage, entry.slot])).toEqual([
      ['semifinal', 1],
      ['semifinal', 2],
      ['third_place', 1],
      ['final', 1],
    ])
    expect(withoutThirdPlace.map((entry) => [entry.stage, entry.slot])).toEqual(
      [
        ['semifinal', 1],
        ['semifinal', 2],
        ['final', 1],
      ],
    )
    expect(bracketMatch(withThirdPlace, 'semifinal', 1).homeSource).toEqual({
      kind: 'seed',
      seed: 1,
    })
    expect(bracketMatch(withThirdPlace, 'semifinal', 1).awaySource).toEqual({
      kind: 'seed',
      seed: 4,
    })
    expect(bracketMatch(withThirdPlace, 'semifinal', 2).homeSource).toEqual({
      kind: 'seed',
      seed: 2,
    })
    expect(bracketMatch(withThirdPlace, 'semifinal', 2).awaySource).toEqual({
      kind: 'seed',
      seed: 3,
    })
  })

  it('feeds semifinals from quarterfinal winners', () => {
    const bracket = buildKnockoutBracket({
      knockoutStart: 'quarterfinal',
      thirdPlaceMatch: false,
      seedCount: 8,
    })

    expect(bracketMatch(bracket, 'semifinal', 1).homeSource).toEqual({
      kind: 'winner',
      stage: 'quarterfinal',
      slot: 1,
    })
    expect(bracketMatch(bracket, 'semifinal', 1).awaySource).toEqual({
      kind: 'winner',
      stage: 'quarterfinal',
      slot: 2,
    })
    expect(bracketMatch(bracket, 'semifinal', 2).homeSource).toEqual({
      kind: 'winner',
      stage: 'quarterfinal',
      slot: 3,
    })
    expect(bracketMatch(bracket, 'semifinal', 2).awaySource).toEqual({
      kind: 'winner',
      stage: 'quarterfinal',
      slot: 4,
    })
  })

  it('feeds the final from semifinal winners and third place from losers', () => {
    const bracket = buildKnockoutBracket({
      knockoutStart: 'semifinal',
      thirdPlaceMatch: true,
      seedCount: 4,
    })

    expect(bracketMatch(bracket, 'final', 1).homeSource).toEqual({
      kind: 'winner',
      stage: 'semifinal',
      slot: 1,
    })
    expect(bracketMatch(bracket, 'final', 1).awaySource).toEqual({
      kind: 'winner',
      stage: 'semifinal',
      slot: 2,
    })
    expect(bracketMatch(bracket, 'third_place', 1).homeSource).toEqual({
      kind: 'loser',
      stage: 'semifinal',
      slot: 1,
    })
    expect(bracketMatch(bracket, 'third_place', 1).awaySource).toEqual({
      kind: 'loser',
      stage: 'semifinal',
      slot: 2,
    })
  })

  it.each([
    { knockoutStart: 'semifinal' as const, seedCount: 8 },
    { knockoutStart: 'quarterfinal' as const, seedCount: 4 },
    { knockoutStart: 'semifinal' as const, seedCount: 2 },
    { knockoutStart: 'quarterfinal' as const, seedCount: 16 },
  ])(
    'rejects $knockoutStart with $seedCount seeds',
    ({ knockoutStart, seedCount }) => {
      expect(() =>
        buildKnockoutBracket({
          knockoutStart,
          thirdPlaceMatch: false,
          seedCount,
        }),
      ).toThrow(/requires/)
    },
  )
})

describe('buildKnockoutSeedOrder', () => {
  it('orders four groups of two qualifiers position-major', () => {
    const groups: KnockoutSeedGroup[] = [
      { groupId: 1, groupName: 'Grupo A', qualifiedTeamIds: [11, 21] },
      { groupId: 2, groupName: 'Grupo B', qualifiedTeamIds: [12, 22] },
      { groupId: 3, groupName: 'Grupo C', qualifiedTeamIds: [13, 23] },
      { groupId: 4, groupName: 'Grupo D', qualifiedTeamIds: [14, 24] },
    ]

    const seeds = buildKnockoutSeedOrder(groups)

    expect(seeds.map((seed) => seed.teamId)).toEqual([
      11, 12, 13, 14, 21, 22, 23, 24,
    ])
    expect(seeds.map((seed) => seed.position)).toEqual([
      1, 1, 1, 1, 2, 2, 2, 2,
    ])
    expect(seeds.map((seed) => seed.groupName)).toEqual([
      'Grupo A',
      'Grupo B',
      'Grupo C',
      'Grupo D',
      'Grupo A',
      'Grupo B',
      'Grupo C',
      'Grupo D',
    ])
  })

  it('orders two groups of two qualifiers position-major', () => {
    const seeds = buildKnockoutSeedOrder([
      { groupId: 1, groupName: 'Grupo A', qualifiedTeamIds: [11, 21] },
      { groupId: 2, groupName: 'Grupo B', qualifiedTeamIds: [12, 22] },
    ])

    expect(seeds.map((seed) => seed.teamId)).toEqual([11, 12, 21, 22])
  })

  it('preserves the provided group order and skips missing positions', () => {
    const seeds = buildKnockoutSeedOrder([
      { groupId: 1, groupName: 'Grupo A', qualifiedTeamIds: [11, 21] },
      { groupId: 2, groupName: 'Grupo B', qualifiedTeamIds: [12] },
    ])

    expect(seeds.map((seed) => seed.teamId)).toEqual([11, 12, 21])
  })

  it('rejects duplicate team ids across groups', () => {
    expect(() =>
      buildKnockoutSeedOrder([
        { groupId: 1, groupName: 'Grupo A', qualifiedTeamIds: [11, 21] },
        { groupId: 2, groupName: 'Grupo B', qualifiedTeamIds: [11, 22] },
      ]),
    ).toThrow(/duplicate/i)
  })

  it('rejects duplicate team ids inside a group', () => {
    expect(() =>
      buildKnockoutSeedOrder([
        { groupId: 1, groupName: 'Grupo A', qualifiedTeamIds: [11, 11] },
      ]),
    ).toThrow(/duplicate/i)
  })
})

describe('pairKnockoutSeeds', () => {
  it('pairs eight seeds first against last', () => {
    expect(pairKnockoutSeeds([1, 2, 3, 4, 5, 6, 7, 8])).toEqual([
      { homeTeamId: 1, awayTeamId: 8 },
      { homeTeamId: 2, awayTeamId: 7 },
      { homeTeamId: 3, awayTeamId: 6 },
      { homeTeamId: 4, awayTeamId: 5 },
    ])
  })

  it('pairs four seeds first against last', () => {
    expect(pairKnockoutSeeds([1, 2, 3, 4])).toEqual([
      { homeTeamId: 1, awayTeamId: 4 },
      { homeTeamId: 2, awayTeamId: 3 },
    ])
  })

  it.each([[0], [3], [5], [6], [7]])(
    'rejects the unsupported seed count %i',
    (seedCount) => {
      expect(() =>
        pairKnockoutSeeds(
          Array.from({ length: seedCount }, (_, index) => index + 1),
        ),
      ).toThrow(/4 or 8/)
    },
  )

  it('rejects duplicate seed ids', () => {
    expect(() => pairKnockoutSeeds([1, 2, 3, 3])).toThrow(/duplicate/i)
    expect(() => pairKnockoutSeeds([1, 2, 3, 4, 5, 6, 7, 7])).toThrow(
      /duplicate/i,
    )
  })
})

describe('knockout labels', () => {
  it('formats seed labels with the real group name', () => {
    expect(formatSeedLabel('Grupo A', 1)).toBe('1.º Grupo A')
    expect(formatSeedLabel('Grupo B', 2)).toBe('2.º Grupo B')
  })

  it('formats bracket source labels', () => {
    expect(
      formatBracketSourceLabel({
        kind: 'winner',
        stage: 'quarterfinal',
        slot: 1,
      }),
    ).toBe('Ganador CF1')
    expect(
      formatBracketSourceLabel({
        kind: 'winner',
        stage: 'semifinal',
        slot: 2,
      }),
    ).toBe('Ganador SF2')
    expect(
      formatBracketSourceLabel({
        kind: 'loser',
        stage: 'semifinal',
        slot: 1,
      }),
    ).toBe('Perdedor SF1')
    expect(formatBracketSourceLabel({ kind: 'seed', seed: 3 })).toBe('3.º')
  })
})

describe('planBracketAdvance', () => {
  it('fills semifinals from quarterfinal winners', () => {
    const plan = planBracketAdvance(
      [
        match(1, 'quarterfinal', 'finished', 101, 102, 2, 0),
        match(2, 'quarterfinal', 'finished', 103, 104, 1, 0),
        match(3, 'quarterfinal', 'finished', 105, 106, 0, 3),
        match(4, 'quarterfinal', 'finished', 107, 108, 0, 2),
        match(10, 'semifinal', 'scheduled', null, null),
        match(11, 'semifinal', 'scheduled', null, null),
        match(12, 'third_place', 'scheduled', null, null),
        match(13, 'final', 'scheduled', null, null),
      ],
      { thirdPlaceMatch: true },
    )

    expect(plan).toEqual({
      status: 'ready',
      updates: [
        { matchId: 10, homeTeamId: 101, awayTeamId: 103 },
        { matchId: 11, homeTeamId: 106, awayTeamId: 108 },
      ],
    })
  })

  it('fills third place and final from semifinal results', () => {
    const plan = planBracketAdvance(
      [
        match(1, 'quarterfinal', 'finished', 101, 102, 2, 0),
        match(2, 'quarterfinal', 'finished', 103, 104, 1, 0),
        match(3, 'quarterfinal', 'finished', 105, 106, 0, 3),
        match(4, 'quarterfinal', 'finished', 107, 108, 0, 2),
        match(10, 'semifinal', 'finished', 101, 103, 2, 1),
        match(11, 'semifinal', 'finished', 106, 108, 0, 4),
        match(12, 'third_place', 'scheduled', null, null),
        match(13, 'final', 'scheduled', null, null),
      ],
      { thirdPlaceMatch: true },
    )

    expect(plan).toEqual({
      status: 'ready',
      updates: [
        { matchId: 12, homeTeamId: 103, awayTeamId: 106 },
        { matchId: 13, homeTeamId: 101, awayTeamId: 108 },
      ],
    })
  })

  it('skips the third-place match when it is disabled', () => {
    const plan = planBracketAdvance(
      [
        match(10, 'semifinal', 'finished', 101, 103, 2, 1),
        match(11, 'semifinal', 'finished', 106, 108, 0, 4),
        match(12, 'third_place', 'scheduled', null, null),
        match(13, 'final', 'scheduled', null, null),
      ],
      { thirdPlaceMatch: false },
    )

    expect(plan).toEqual({
      status: 'ready',
      updates: [{ matchId: 13, homeTeamId: 101, awayTeamId: 108 }],
    })
  })

  it('reports round_incomplete when a feeder is unfinished', () => {
    const plan = planBracketAdvance(
      [
        match(1, 'quarterfinal', 'finished', 101, 102, 1, 0),
        match(2, 'quarterfinal', 'scheduled', 103, 104),
        match(10, 'semifinal', 'scheduled', null, null),
        match(13, 'final', 'scheduled', null, null),
      ],
      { thirdPlaceMatch: false },
    )

    expect(plan).toEqual({ status: 'round_incomplete' })
  })

  it('does not advance from a drawn feeder', () => {
    const plan = planBracketAdvance(
      [
        match(1, 'quarterfinal', 'finished', 101, 102, 1, 1),
        match(2, 'quarterfinal', 'finished', 103, 104, 1, 0),
        match(10, 'semifinal', 'scheduled', null, null),
      ],
      { thirdPlaceMatch: false },
    )

    expect(plan).toEqual({ status: 'round_incomplete' })
  })

  it.each(['live', 'finished'] as const)(
    'blocks a %s target with different teams',
    (status) => {
      const plan = planBracketAdvance(
        [
          match(1, 'quarterfinal', 'finished', 101, 102, 1, 0),
          match(2, 'quarterfinal', 'finished', 103, 104, 1, 0),
          match(10, 'semifinal', status, 999, 998),
          match(11, 'semifinal', 'scheduled', null, null),
        ],
        { thirdPlaceMatch: false },
      )

      expect(plan).toEqual({
        status: 'dependent_match_started',
        matchId: 10,
      })
    },
  )

  it('treats a finished target with the same teams as already done', () => {
    const plan = planBracketAdvance(
      [
        match(1, 'quarterfinal', 'finished', 101, 102, 1, 0),
        match(2, 'quarterfinal', 'finished', 103, 104, 1, 0),
        match(3, 'quarterfinal', 'finished', 105, 106, 0, 1),
        match(4, 'quarterfinal', 'finished', 107, 108, 0, 1),
        match(10, 'semifinal', 'finished', 101, 103, 2, 1),
        match(11, 'semifinal', 'finished', 106, 108, 1, 0),
        match(12, 'third_place', 'finished', 103, 108, 1, 0),
        match(13, 'final', 'finished', 101, 106, 1, 0),
      ],
      { thirdPlaceMatch: true },
    )

    expect(plan).toEqual({ status: 'ready', updates: [] })
  })

  it('orders slots by id, not by input order', () => {
    const plan = planBracketAdvance(
      [
        match(40, 'quarterfinal', 'finished', 107, 108, 1, 0),
        match(10, 'quarterfinal', 'finished', 101, 102, 1, 0),
        match(30, 'quarterfinal', 'finished', 105, 106, 1, 0),
        match(20, 'quarterfinal', 'finished', 103, 104, 1, 0),
        match(60, 'semifinal', 'scheduled', null, null),
        match(50, 'semifinal', 'scheduled', null, null),
      ],
      { thirdPlaceMatch: false },
    )

    expect(plan).toEqual({
      status: 'ready',
      updates: [
        { matchId: 50, homeTeamId: 101, awayTeamId: 103 },
        { matchId: 60, homeTeamId: 105, awayTeamId: 107 },
      ],
    })
  })

  it('overwrites a scheduled target after a corrected winner', () => {
    const plan = planBracketAdvance(
      [
        match(1, 'quarterfinal', 'finished', 101, 102, 3, 0),
        match(2, 'quarterfinal', 'finished', 103, 104, 2, 0),
        match(10, 'semifinal', 'scheduled', 999, 998),
      ],
      { thirdPlaceMatch: false },
    )

    expect(plan).toEqual({
      status: 'ready',
      updates: [{ matchId: 10, homeTeamId: 101, awayTeamId: 103 }],
    })
  })
})
