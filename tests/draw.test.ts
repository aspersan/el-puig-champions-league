import { describe, expect, it } from 'vitest'
import {
  drawGroups,
  type DrawGroup,
  type RandomSource,
} from '../server/utils/draw'

function createRandom(seed: number): RandomSource {
  let state = seed >>> 0

  return (maxExclusive) => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    const result = ((value ^ (value >>> 14)) >>> 0) / 4294967296

    return Math.floor(result * maxExclusive)
  }
}

function range(size: number): number[] {
  return Array.from({ length: size }, (_, index) => index + 1)
}

function groupSizes(draw: readonly DrawGroup[]): number[] {
  return draw.map(({ teamIds }) => teamIds.length)
}

function allTeamIds(draw: readonly DrawGroup[]): number[] {
  return draw.flatMap(({ teamIds }) => teamIds)
}

describe('drawGroups', () => {
  it('draws 16 teams into 4 groups of size 4', () => {
    const teamIds = range(16)
    const groupIds = [101, 102, 103, 104]
    const draw = drawGroups(teamIds, groupIds, createRandom(1))

    expect(draw.map(({ groupId }) => groupId)).toEqual(groupIds)
    expect(groupSizes(draw)).toEqual([4, 4, 4, 4])
    expect(allTeamIds(draw).sort((a, b) => a - b)).toEqual(teamIds)
  })

  it('draws 15 teams into sizes 4, 4, 4, 3 with the extra team first', () => {
    const draw = drawGroups(range(15), [101, 102, 103, 104], createRandom(2))

    expect(groupSizes(draw)).toEqual([4, 4, 4, 3])
  })

  it('draws 7 teams into sizes 3, 2, 2', () => {
    const draw = drawGroups(range(7), [101, 102, 103], createRandom(3))

    expect(groupSizes(draw)).toEqual([3, 2, 2])
  })

  it('returns all groups when there are more groups than teams', () => {
    const groupIds = [101, 102, 103, 104]
    const draw = drawGroups([7], groupIds, createRandom(4))

    expect(draw.map(({ groupId }) => groupId)).toEqual(groupIds)
    expect(groupSizes(draw)).toEqual([1, 0, 0, 0])
    expect(draw[0]?.teamIds).toEqual([7])
  })

  it('draws 1 team into 1 group', () => {
    const draw = drawGroups([42], [9], createRandom(5))

    expect(draw).toEqual([{ groupId: 9, teamIds: [42] }])
  })

  it('includes every team exactly once and no duplicates across several cases', () => {
    const cases = [
      { teams: 16, groups: 4 },
      { teams: 15, groups: 4 },
      { teams: 7, groups: 3 },
      { teams: 3, groups: 4 },
      { teams: 1, groups: 1 },
    ]

    cases.forEach(({ teams, groups }, index) => {
      const teamIds = range(teams)
      const draw = drawGroups(teamIds, range(groups), createRandom(index + 1))
      const drawnTeamIds = allTeamIds(draw)

      expect(draw).toHaveLength(groups)
      expect(drawnTeamIds).toHaveLength(teams)
      expect(new Set(drawnTeamIds).size).toBe(teams)
      expect(drawnTeamIds.sort((a, b) => a - b)).toEqual(teamIds)
    })
  })

  it('does not mutate the input arrays', () => {
    const teamIds = Object.freeze([5, 3, 8, 1])
    const groupIds = Object.freeze([20, 10])
    const originalTeamIds = [...teamIds]
    const originalGroupIds = [...groupIds]

    drawGroups(teamIds, groupIds, createRandom(6))

    expect(teamIds).toEqual(originalTeamIds)
    expect(groupIds).toEqual(originalGroupIds)
  })

  it('returns groups in the same order as groupIds', () => {
    const groupIds = [30, 10, 20]
    const draw = drawGroups(range(8), groupIds, createRandom(7))

    expect(draw.map(({ groupId }) => groupId)).toEqual(groupIds)
  })

  it('is deterministic with the same injected random sequence', () => {
    const first = drawGroups(range(16), range(4), createRandom(8))
    const second = drawGroups(range(16), range(4), createRandom(8))

    expect(first).toEqual(second)
  })

  it('produces a different result with a different injected sequence', () => {
    const allZero: RandomSource = () => 0
    const allMaximum: RandomSource = (maxExclusive) => maxExclusive - 1

    const first = drawGroups(range(4), range(2), allZero)
    const second = drawGroups(range(4), range(2), allMaximum)

    expect(first).not.toEqual(second)
  })

  it('keeps a reasonably uniform distribution over deterministic iterations', () => {
    const teamIds = range(16)
    const groupIds = range(4)
    const random = createRandom(9)
    const counts = new Map<string, number>()

    for (const teamId of teamIds) {
      for (const groupId of groupIds) {
        counts.set(`${teamId}:${groupId}`, 0)
      }
    }

    for (let iteration = 0; iteration < 1000; iteration += 1) {
      const draw = drawGroups(teamIds, groupIds, random)

      expect(allTeamIds(draw)).toHaveLength(16)

      for (const { groupId, teamIds: assignedTeamIds } of draw) {
        for (const teamId of assignedTeamIds) {
          const key = `${teamId}:${groupId}`
          counts.set(key, (counts.get(key) ?? 0) + 1)
        }
      }
    }

    for (const count of counts.values()) {
      expect(count).toBeGreaterThanOrEqual(150)
      expect(count).toBeLessThanOrEqual(350)
    }
  })

  it('throws when there are no teams', () => {
    expect(() => drawGroups([], [1], createRandom(10))).toThrow(
      'drawGroups requires at least one team',
    )
  })

  it('throws when there are no groups', () => {
    expect(() => drawGroups([1], [], createRandom(10))).toThrow(
      'drawGroups requires at least one group',
    )
  })
})
