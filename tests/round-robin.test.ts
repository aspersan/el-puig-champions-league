import { describe, expect, it } from 'vitest'
import {
  generateGroupStageSchedule,
  generateRoundRobinRounds,
  interleaveGroupRounds,
  type GroupRoundRobinInput,
  type GroupScheduleMatch,
  type RoundRobinRound,
} from '../server/utils/round-robin'

function makeTeamIds(count: number): number[] {
  return Array.from({ length: count }, (_, index) => index + 1)
}

function pairKey(first: number, second: number): string {
  return first < second ? `${first}-${second}` : `${second}-${first}`
}

function sortedPairs(
  round: RoundRobinRound,
): [number, number][] {
  return round.matches
    .map((match): [number, number] => [
      Math.min(match.homeTeamId, match.awayTeamId),
      Math.max(match.homeTeamId, match.awayTeamId),
    ])
    .sort(
      ([firstHome, firstAway], [secondHome, secondAway]) =>
        firstHome - secondHome || firstAway - secondAway,
    )
}

function sortedExpectedPairs(
  pairs: readonly (readonly [number, number])[],
): [number, number][] {
  return pairs
    .map(([first, second]): [number, number] => [
      Math.min(first, second),
      Math.max(first, second),
    ])
    .sort(
      ([firstHome, firstAway], [secondHome, secondAway]) =>
        firstHome - secondHome || firstAway - secondAway,
    )
}

function requireRound(
  rounds: readonly RoundRobinRound[],
  index: number,
): RoundRobinRound {
  const round = rounds[index]

  if (round === undefined) {
    throw new Error(`Expected round ${index + 1} to exist`)
  }

  return round
}

function flatMatches(rounds: readonly RoundRobinRound[]) {
  return rounds.flatMap((round) => round.matches)
}

describe('generateRoundRobinRounds', () => {
  it.each([2, 3, 4, 5, 6, 7, 8])(
    'generates every pair exactly once for %i teams',
    (teamCount) => {
      const ids = makeTeamIds(teamCount)
      const rounds = generateRoundRobinRounds(ids)
      const matches = flatMatches(rounds)

      expect(rounds).toHaveLength(teamCount % 2 === 0 ? teamCount - 1 : teamCount)
      expect(matches).toHaveLength((teamCount * (teamCount - 1)) / 2)
      expect(rounds.map((round) => round.roundNumber)).toEqual(
        Array.from({ length: rounds.length }, (_, index) => index + 1),
      )
      expect(new Set(matches.map((match) => pairKey(match.homeTeamId, match.awayTeamId))).size).toBe(
        matches.length,
      )
      expect(new Set(matches.map((match) => pairKey(match.homeTeamId, match.awayTeamId))).size).toBe(
        (teamCount * (teamCount - 1)) / 2,
      )

      for (const round of rounds) {
        const participants = round.matches.flatMap((match) => [
          match.homeTeamId,
          match.awayTeamId,
        ])

        expect(round.matches).toHaveLength(
          teamCount % 2 === 0 ? teamCount / 2 : (teamCount - 1) / 2,
        )
        expect(new Set(participants).size).toBe(participants.length)
      }
    },
  )

  it.each([3, 4, 5, 6, 7, 8])(
    'gives every team exactly one rest when %i teams play',
    (teamCount) => {
      const rounds = generateRoundRobinRounds(makeTeamIds(teamCount))
      const restCounts = new Map<number, number>(
        makeTeamIds(teamCount).map((teamId) => [teamId, 0]),
      )

      for (const round of rounds) {
        const participants = new Set(
          round.matches.flatMap((match) => [
            match.homeTeamId,
            match.awayTeamId,
          ]),
        )

        if (teamCount % 2 === 0) {
          expect(participants.size).toBe(teamCount)
        } else {
          expect(participants.size).toBe(teamCount - 1)
          expect(round.matches).toHaveLength((teamCount - 1) / 2)

          for (const teamId of makeTeamIds(teamCount)) {
            if (!participants.has(teamId)) {
              restCounts.set(teamId, (restCounts.get(teamId) ?? 0) + 1)
            }
          }
        }
      }

      if (teamCount % 2 === 1) {
        expect([...restCounts.values()]).toEqual(
          Array.from({ length: teamCount }, () => 1),
        )
      } else {
        expect([...restCounts.values()]).toEqual(
          Array.from({ length: teamCount }, () => 0),
        )
      }
    },
  )

  it.each([2, 3, 4, 5, 6, 7, 8])(
    'balances home and away matches for %i teams',
    (teamCount) => {
      const rounds = generateRoundRobinRounds(makeTeamIds(teamCount))
      const matches = flatMatches(rounds)

      for (const teamId of makeTeamIds(teamCount)) {
        const homeCount = matches.filter(
          (match) => match.homeTeamId === teamId,
        ).length
        const awayCount = matches.filter(
          (match) => match.awayTeamId === teamId,
        ).length

        expect(homeCount + awayCount).toBe(teamCount - 1)

        if (teamCount % 2 === 1) {
          expect(homeCount).toBe((teamCount - 1) / 2)
          expect(awayCount).toBe((teamCount - 1) / 2)
        } else {
          expect([teamCount / 2, teamCount / 2 - 1]).toContain(homeCount)
          expect([teamCount / 2, teamCount / 2 - 1]).toContain(awayCount)
        }

        if (teamCount >= 3 && teamCount <= 8) {
          expect(homeCount).toBeGreaterThan(0)
          expect(awayCount).toBeGreaterThan(0)
        }
      }
    },
  )

  it('matches the acceptance example for 4 teams', () => {
    const rounds = generateRoundRobinRounds([1, 2, 3, 4])

    expect(rounds).toHaveLength(3)
    expect(sortedPairs(requireRound(rounds, 0))).toEqual(
      sortedExpectedPairs([
        [1, 4],
        [2, 3],
      ]),
    )
    expect(
      requireRound(rounds, 0).matches.map((match) => match.homeTeamId),
    ).toEqual([1, 2])
    expect(sortedPairs(requireRound(rounds, 1))).toEqual(
      sortedExpectedPairs([
        [1, 3],
        [2, 4],
      ]),
    )
    expect(
      requireRound(rounds, 1).matches.map((match) => match.homeTeamId),
    ).toEqual([3, 4])
    expect(sortedPairs(requireRound(rounds, 2))).toEqual(
      sortedExpectedPairs([
        [1, 2],
        [3, 4],
      ]),
    )
    expect(
      requireRound(rounds, 2).matches.map((match) => match.homeTeamId),
    ).toEqual([1, 3])
  })

  it('matches the acceptance example for 5 teams', () => {
    const rounds = generateRoundRobinRounds([1, 2, 3, 4, 5])

    expect(rounds).toHaveLength(5)
    expect(sortedPairs(requireRound(rounds, 0))).toEqual(
      sortedExpectedPairs([
        [2, 5],
        [3, 4],
      ]),
    )
    expect(
      requireRound(rounds, 0).matches.map((match) => match.homeTeamId),
    ).toEqual([2, 3])
    expect(sortedPairs(requireRound(rounds, 1))).toEqual(
      sortedExpectedPairs([
        [1, 5],
        [2, 3],
      ]),
    )
    expect(
      requireRound(rounds, 1).matches.map((match) => match.homeTeamId),
    ).toEqual([5, 2])
    expect(sortedPairs(requireRound(rounds, 2))).toEqual(
      sortedExpectedPairs([
        [1, 4],
        [3, 5],
      ]),
    )
    expect(
      requireRound(rounds, 2).matches.map((match) => match.homeTeamId),
    ).toEqual([1, 5])
    expect(sortedPairs(requireRound(rounds, 3))).toEqual(
      sortedExpectedPairs([
        [1, 3],
        [2, 4],
      ]),
    )
    expect(
      requireRound(rounds, 3).matches.map((match) => match.homeTeamId),
    ).toEqual([3, 4])
    expect(sortedPairs(requireRound(rounds, 4))).toEqual(
      sortedExpectedPairs([
        [1, 2],
        [4, 5],
      ]),
    )
    expect(
      requireRound(rounds, 4).matches.map((match) => match.homeTeamId),
    ).toEqual([1, 4])

    const byeTeams = rounds.map((round) => {
      const participants = new Set(
        round.matches.flatMap((match) => [
          match.homeTeamId,
          match.awayTeamId,
        ]),
      )

      return [1, 2, 3, 4, 5].filter((teamId) => !participants.has(teamId))
    })

    expect(byeTeams.map((teams) => teams.length)).toEqual([1, 1, 1, 1, 1])
    expect(new Set(byeTeams.flat()).size).toBe(5)
  })

  it('is deterministic and preserves the caller order without mutating the input', () => {
    const ids: readonly number[] = Object.freeze([5, 3, 1, 4, 2])
    const first = generateRoundRobinRounds(ids)
    const second = generateRoundRobinRounds(ids)

    expect(first).toEqual(second)
    expect(ids).toEqual([5, 3, 1, 4, 2])
    expect(first).toEqual(generateRoundRobinRounds([5, 3, 1, 4, 2]))
  })

  it('rejects fewer than two teams and duplicate team ids', () => {
    expect(() => generateRoundRobinRounds([])).toThrow(/at least 2 teams/i)
    expect(() => generateRoundRobinRounds([1])).toThrow(/at least 2 teams/i)
    expect(() => generateRoundRobinRounds([1, 2, 1])).toThrow(/unique/i)
  })
})

describe('interleaveGroupRounds', () => {
  it('returns an empty schedule for no groups', () => {
    expect(interleaveGroupRounds([])).toEqual([])
  })

  it('interleaves four equal groups by slot and group order', () => {
    const groupIds = [10, 20, 30, 40]
    const inputs: GroupRoundRobinInput[] = groupIds.map((groupId, index) => ({
      groupId,
      teamIds: Array.from({ length: 4 }, (_, teamIndex) => index * 10 + teamIndex + 1),
    }))
    const schedule = generateGroupStageSchedule(inputs)

    expect(schedule).toHaveLength(24)

    for (let roundIndex = 0; roundIndex < 3; roundIndex += 1) {
      const roundSlice = schedule.slice(roundIndex * 8, (roundIndex + 1) * 8)

      expect(roundSlice.map((match) => match.groupId)).toEqual([
        10, 20, 30, 40, 10, 20, 30, 40,
      ])
      expect(roundSlice.every((match) => match.roundNumber === roundIndex + 1)).toBe(
        true,
      )
    }
  })

  it('interleaves groups with 4, 3 and 5 teams in the documented order', () => {
    const inputs: GroupRoundRobinInput[] = [
      { groupId: 1, teamIds: [1, 2, 3, 4] },
      { groupId: 2, teamIds: [11, 12, 13] },
      { groupId: 3, teamIds: [21, 22, 23, 24, 25] },
    ]
    const roundsByGroup = inputs.map((input) => ({
      groupId: input.groupId,
      rounds: generateRoundRobinRounds(input.teamIds),
    }))
    const allMatchesByGroup = roundsByGroup.map((group) =>
      flatMatches(group.rounds),
    )
    const expectedSequence: { groupIndex: number; matchIndex: number }[][] = [
      [
        { groupIndex: 0, matchIndex: 0 },
        { groupIndex: 1, matchIndex: 0 },
        { groupIndex: 2, matchIndex: 0 },
        { groupIndex: 0, matchIndex: 1 },
        { groupIndex: 2, matchIndex: 1 },
      ],
      [
        { groupIndex: 0, matchIndex: 2 },
        { groupIndex: 1, matchIndex: 1 },
        { groupIndex: 2, matchIndex: 2 },
        { groupIndex: 0, matchIndex: 3 },
        { groupIndex: 2, matchIndex: 3 },
      ],
      [
        { groupIndex: 0, matchIndex: 4 },
        { groupIndex: 1, matchIndex: 2 },
        { groupIndex: 2, matchIndex: 4 },
        { groupIndex: 0, matchIndex: 5 },
        { groupIndex: 2, matchIndex: 5 },
      ],
      [
        { groupIndex: 2, matchIndex: 6 },
        { groupIndex: 2, matchIndex: 7 },
      ],
      [
        { groupIndex: 2, matchIndex: 8 },
        { groupIndex: 2, matchIndex: 9 },
      ],
    ]
    const expected: GroupScheduleMatch[] = []

    expectedSequence.forEach((round, roundIndex) => {
      for (const item of round) {
        const group = inputs[item.groupIndex]
        const match = allMatchesByGroup[item.groupIndex]?.[item.matchIndex]

        if (group === undefined || match === undefined) {
          throw new Error('Invalid expected interleaving fixture')
        }

        expected.push({
          groupId: group.groupId,
          roundNumber: roundIndex + 1,
          homeTeamId: match.homeTeamId,
          awayTeamId: match.awayTeamId,
        })
      }
    })

    const schedule = interleaveGroupRounds(roundsByGroup)

    expect(schedule).toHaveLength(19)
    expect(schedule).toEqual(expected)
  })

  it('returns an empty schedule from generateGroupStageSchedule for no groups', () => {
    expect(generateGroupStageSchedule([])).toEqual([])
  })
})
