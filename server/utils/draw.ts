import { randomInt } from 'node:crypto'

export type RandomSource = (maxExclusive: number) => number

export interface DrawGroup {
  groupId: number
  teamIds: number[]
}

function shuffleInPlace(values: number[], random: RandomSource): void {
  for (let index = values.length - 1; index > 0; index -= 1) {
    const swapIndex = random(index + 1)
    const current = values[index]
    const target = values[swapIndex]

    if (current === undefined || target === undefined) {
      throw new Error('Invalid shuffle index')
    }

    values[index] = target
    values[swapIndex] = current
  }
}

export function drawGroups(
  teamIds: readonly number[],
  groupIds: readonly number[],
  random: RandomSource = (maxExclusive) => randomInt(maxExclusive),
): DrawGroup[] {
  if (groupIds.length === 0) {
    throw new Error('drawGroups requires at least one group')
  }

  if (teamIds.length === 0) {
    throw new Error('drawGroups requires at least one team')
  }

  const shuffledTeamIds = [...teamIds]
  shuffleInPlace(shuffledTeamIds, random)

  const baseSize = Math.floor(shuffledTeamIds.length / groupIds.length)
  const remainder = shuffledTeamIds.length % groupIds.length
  let offset = 0

  return groupIds.map((groupId, index) => {
    const size = baseSize + (index < remainder ? 1 : 0)
    const assignedTeamIds = shuffledTeamIds.slice(offset, offset + size)
    offset += size

    return { groupId, teamIds: assignedTeamIds }
  })
}
