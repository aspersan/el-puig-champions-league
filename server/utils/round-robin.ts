export interface RoundRobinMatch {
  homeTeamId: number
  awayTeamId: number
}

export interface RoundRobinRound {
  roundNumber: number
  matches: RoundRobinMatch[]
}

export interface GroupRoundRobinInput {
  groupId: number
  teamIds: readonly number[]
}

export interface GroupRoundRobinRounds {
  groupId: number
  rounds: readonly RoundRobinRound[]
}

export interface GroupScheduleMatch {
  groupId: number
  roundNumber: number
  homeTeamId: number
  awayTeamId: number
}

interface Orientation {
  homeIndex: number
}

function edgeKey(first: number, second: number): string {
  return first < second ? `${first}:${second}` : `${second}:${first}`
}

function buildOrientations(vertexCount: number): Map<string, Orientation> {
  const neighbours: number[][] = Array.from(
    { length: vertexCount },
    (_, vertex) => {
      const row: number[] = []

      for (let other = 0; other < vertexCount; other += 1) {
        if (other !== vertex) {
          row.push(other)
        }
      }

      return row
    },
  )
  const usedEdges = new Set<string>()
  const stack: number[] = [0]
  const circuit: number[] = []

  while (stack.length > 0) {
    const vertex = stack[stack.length - 1]

    if (vertex === undefined) {
      throw new Error('Failed to build the round-robin orientation')
    }

    const row = neighbours[vertex]
    const neighbour = row?.find(
      (candidate) => !usedEdges.has(edgeKey(vertex, candidate)),
    )

    if (neighbour === undefined) {
      circuit.push(stack.pop() ?? vertex)
      continue
    }

    usedEdges.add(edgeKey(vertex, neighbour))
    stack.push(neighbour)
  }

  circuit.reverse()

  const orientations = new Map<string, Orientation>()

  for (let index = 0; index < circuit.length - 1; index += 1) {
    const from = circuit[index]
    const to = circuit[index + 1]

    if (from === undefined || to === undefined) {
      throw new Error('Failed to build the round-robin orientation')
    }

    orientations.set(edgeKey(from, to), { homeIndex: from })
  }

  return orientations
}

function rotateSlots(slots: (number | null)[]): void {
  const last = slots.pop()

  if (last === undefined) {
    throw new Error('Cannot rotate an empty round-robin slot list')
  }

  slots.splice(1, 0, last)
}

export function generateRoundRobinRounds(
  teamIds: readonly number[],
): RoundRobinRound[] {
  if (teamIds.length < 2) {
    throw new Error('generateRoundRobinRounds requires at least 2 teams')
  }

  const seenTeamIds = new Set<number>()

  for (const teamId of teamIds) {
    if (seenTeamIds.has(teamId)) {
      throw new Error(
        `generateRoundRobinRounds requires unique team ids (duplicate ${teamId})`,
      )
    }

    seenTeamIds.add(teamId)
  }

  const teamCount = teamIds.length
  const orientationVertexCount = teamCount % 2 === 0 ? teamCount + 1 : teamCount
  const orientations = buildOrientations(orientationVertexCount)
  const slots: (number | null)[] = [...teamIds]

  if (teamCount % 2 === 1) {
    slots.push(null)
  }

  const slotCount = slots.length
  const indexByTeamId = new Map<number, number>()

  teamIds.forEach((teamId, index) => {
    indexByTeamId.set(teamId, index)
  })

  const rounds: RoundRobinRound[] = []

  for (let roundIndex = 0; roundIndex < slotCount - 1; roundIndex += 1) {
    const matches: RoundRobinMatch[] = []

    for (let pairIndex = 0; pairIndex < slotCount / 2; pairIndex += 1) {
      const first = slots[pairIndex]
      const second = slots[slotCount - 1 - pairIndex]

      if (first === null || second === null) {
        continue
      }

      if (first === undefined || second === undefined) {
        throw new Error('Failed to build the round-robin rounds')
      }

      const firstIndex = indexByTeamId.get(first)
      const secondIndex = indexByTeamId.get(second)

      if (firstIndex === undefined || secondIndex === undefined) {
        throw new Error('Failed to look up a round-robin team index')
      }

      const orientation = orientations.get(edgeKey(firstIndex, secondIndex))

      if (orientation === undefined) {
        throw new Error('Failed to orient a round-robin pair')
      }

      if (orientation.homeIndex === firstIndex) {
        matches.push({ homeTeamId: first, awayTeamId: second })
      } else {
        matches.push({ homeTeamId: second, awayTeamId: first })
      }
    }

    rounds.push({ roundNumber: roundIndex + 1, matches })
    rotateSlots(slots)
  }

  return rounds
}

export function interleaveGroupRounds(
  groups: readonly GroupRoundRobinRounds[],
): GroupScheduleMatch[] {
  if (groups.length === 0) {
    return []
  }

  const maxRounds = Math.max(...groups.map((group) => group.rounds.length))
  const schedule: GroupScheduleMatch[] = []

  for (let roundIndex = 0; roundIndex < maxRounds; roundIndex += 1) {
    let maxSlots = 0

    for (const group of groups) {
      const matchCount = group.rounds[roundIndex]?.matches.length ?? 0

      if (matchCount > maxSlots) {
        maxSlots = matchCount
      }
    }

    for (let slot = 0; slot < maxSlots; slot += 1) {
      for (const group of groups) {
        const match = group.rounds[roundIndex]?.matches[slot]

        if (match === undefined) {
          continue
        }

        schedule.push({
          groupId: group.groupId,
          roundNumber: roundIndex + 1,
          homeTeamId: match.homeTeamId,
          awayTeamId: match.awayTeamId,
        })
      }
    }
  }

  return schedule
}

export function generateGroupStageSchedule(
  groups: readonly GroupRoundRobinInput[],
): GroupScheduleMatch[] {
  const roundsByGroup = groups.map((group) => ({
    groupId: group.groupId,
    rounds: generateRoundRobinRounds(group.teamIds),
  }))

  return interleaveGroupRounds(roundsByGroup)
}
