import { describe, expect, it } from 'vitest'
import { derivePodium, type Podium, type PodiumInput } from '../../app/utils/podium'
import type { MatchDto, MatchStage, MatchTeamDto } from '../../server/services/calendar'
import type { GroupStandingsDto, StandingsRowDto } from '../../server/services/tournament-standings'
import type { PublicTournamentDto } from '../../server/services/tournaments'

interface BuiltPodiumInput {
  tournament: PublicTournamentDto
  matches: MatchDto[]
  groups: GroupStandingsDto[]
}

interface LoserFixture {
  teamId: number
  semifinalGoalsFor: number
  semifinalGoalsAgainst: number
  stats: Partial<StandingsRowDto>
}

function team(id: number, overrides: Partial<MatchTeamDto> = {}): MatchTeamDto {
  return { id, name: `Equipo ${id}`, shirtColor: null, badgePath: null, ...overrides }
}

function match(
  id: number,
  stage: MatchStage,
  home: MatchTeamDto | null,
  away: MatchTeamDto | null,
  homeGoals: number,
  awayGoals: number,
  overrides: Partial<MatchDto> = {},
): MatchDto {
  return {
    id,
    tournamentId: 1,
    stage,
    groupId: stage === 'group' ? 1 : null,
    roundNumber: null,
    matchOrder: id,
    homeTeam: home,
    awayTeam: away,
    homeLabel: null,
    awayLabel: null,
    scheduledAt: null,
    status: 'finished',
    homeGoals,
    awayGoals,
    homeFouls: 0,
    awayFouls: 0,
    ...overrides,
  }
}

function groupRow(teamId: number, overrides: Partial<StandingsRowDto> = {}): StandingsRowDto {
  const goalsFor = overrides.goalsFor ?? 1
  const goalsAgainst = overrides.goalsAgainst ?? 1
  const position = overrides.position ?? 1
  return {
    position,
    team: overrides.team ?? team(teamId),
    played: overrides.played ?? 3,
    won: overrides.won ?? 0,
    drawn: overrides.drawn ?? 0,
    lost: overrides.lost ?? 0,
    goalsFor,
    goalsAgainst,
    goalDifference: overrides.goalDifference ?? goalsFor - goalsAgainst,
    points: overrides.points ?? 0,
    fouls: overrides.fouls ?? 0,
    qualifies: overrides.qualifies ?? position <= 2,
    unresolvedTie: overrides.unresolvedTie ?? false,
  }
}

function group(id: number, rows: StandingsRowDto[], name = `Grupo ${id}`): GroupStandingsDto {
  return { id, name, rows, unresolvedTies: [], complete: true, needsManualDecision: false }
}

function tournament(overrides: Partial<PublicTournamentDto> = {}): PublicTournamentDto {
  return {
    id: 1,
    name: 'El Puig Champions League',
    editionLabel: null,
    year: 2026,
    date: '2026-12-18',
    startTime: '09:00',
    location: 'Santa Coloma de Gramenet',
    coverImagePath: null,
    articleUrl: null,
    status: 'in_progress',
    completeness: 'complete',
    championName: null,
    runnerUpName: null,
    pointsWin: 3,
    pointsDraw: 1,
    pointsLoss: 0,
    tiebreakers: ['points', 'head_to_head', 'goal_difference', 'goals_for', 'fair_play', 'manual'],
    qualifiersPerGroup: 2,
    thirdPlaceMatch: false,
    knockoutStart: 'semifinal',
    durationGroupMin: null,
    durationQuarterfinalMin: null,
    durationSemifinalMin: null,
    durationThirdPlaceMin: null,
    durationFinalMin: null,
    breakBetweenMin: 0,
    revision: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  }
}

function loser(teamId: number, overrides: Partial<Omit<LoserFixture, 'teamId'>> = {}): LoserFixture {
  return {
    teamId,
    semifinalGoalsFor: 1,
    semifinalGoalsAgainst: 2,
    stats: {},
    ...overrides,
  }
}

function semifinalInput(
  first: LoserFixture,
  second: LoserFixture,
  overrides: {
    tournament?: Partial<PublicTournamentDto>
    matches?: MatchDto[]
    groups?: GroupStandingsDto[]
  } = {},
): BuiltPodiumInput {
  return {
    tournament: tournament(overrides.tournament),
    matches: overrides.matches ?? [
      match(11, 'semifinal', team(1), team(first.teamId), first.semifinalGoalsAgainst, first.semifinalGoalsFor),
      match(12, 'semifinal', team(2), team(second.teamId), second.semifinalGoalsAgainst, second.semifinalGoalsFor),
      match(13, 'final', team(1), team(2), 2, 1),
    ],
    groups: overrides.groups ?? [
      group(1, [
        groupRow(1),
        groupRow(2),
        groupRow(first.teamId, first.stats),
        groupRow(second.teamId, second.stats),
      ]),
    ],
  }
}

function thirdPlaceInput(overrides: {
  tournament?: Partial<PublicTournamentDto>
  matches?: MatchDto[]
  groups?: GroupStandingsDto[]
  thirdPlace?: MatchDto | null
} = {}): BuiltPodiumInput {
  const thirdPlace = overrides.thirdPlace === undefined
    ? match(14, 'third_place', team(3), team(4), 2, 3)
    : overrides.thirdPlace
  const matches = [
    match(11, 'semifinal', team(1), team(3), 1, 0),
    match(12, 'semifinal', team(2), team(4), 5, 0),
    match(13, 'final', team(1), team(2), 2, 1),
    ...(thirdPlace === null ? [] : [thirdPlace]),
  ]

  return {
    tournament: tournament(overrides.tournament),
    matches: overrides.matches ?? matches,
    groups: overrides.groups ?? [
      group(1, [
        groupRow(1, { position: 1, points: 9 }),
        groupRow(2, { position: 2, points: 6 }),
        groupRow(3, { position: 3, points: 3 }),
        groupRow(4, { position: 4, points: 0 }),
      ]),
    ],
  }
}

function podiumRanks(input: PodiumInput): number[] | null {
  const podium = derivePodium(input)
  return podium?.entries.map(entry => entry.team.id) ?? null
}

function requirePodium(input: PodiumInput): Podium {
  const podium = derivePodium(input)
  if (podium === null) throw new Error('Expected a podium')
  return podium
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const nested of Object.values(value as Record<string, unknown>)) {
      deepFreeze(nested)
    }
  }
  return value
}

describe('derivePodium', () => {
  describe('final placement', () => {
    it('puts the final winner first and the loser second with their team data', () => {
      const finalHome = team(1, {
        name: 'Cometas de Ópalo',
        shirtColor: '#112233',
        badgePath: 'escudos/cometas.webp',
      })
      const finalAway = team(2, {
        name: 'Club Aurora',
        shirtColor: '#445566',
        badgePath: null,
      })
      const input = semifinalInput(loser(3), loser(4), {
        matches: [
          match(11, 'semifinal', team(1), team(3), 2, 1),
          match(12, 'semifinal', team(2), team(4), 2, 0),
          match(13, 'final', finalHome, finalAway, 2, 1),
        ],
      })

      const podium = requirePodium(input)

      expect(podium.entries.map(entry => entry.rank)).toEqual([1, 2, 3, 4])
      expect(podium.entries[0]).toEqual({
        rank: 1,
        team: {
          id: 1,
          name: 'Cometas de Ópalo',
          shirtColor: '#112233',
          badgePath: 'escudos/cometas.webp',
        },
      })
      expect(podium.entries[1]?.team).toEqual({
        id: 2,
        name: 'Club Aurora',
        shirtColor: '#445566',
        badgePath: null,
      })
      expect(podium.thirdPlaceDecidedByMatch).toBe(false)
    })

    it('takes the away winner of the final as first and the home side as second', () => {
      const input = semifinalInput(loser(3), loser(4), {
        matches: [
          match(11, 'semifinal', team(1), team(3), 2, 1),
          match(12, 'semifinal', team(2), team(4), 2, 0),
          match(13, 'final', team(1), team(2), 1, 3),
        ],
      })

      expect(podiumRanks(input)).toEqual([2, 1, 3, 4])
    })

    it('handles a result decided on penalties recorded as a normal non-draw score', () => {
      const input = semifinalInput(loser(3), loser(4), {
        matches: [
          match(11, 'semifinal', team(1), team(3), 2, 1),
          match(12, 'semifinal', team(2), team(4), 2, 0),
          match(13, 'final', team(1), team(2), 3, 4),
        ],
      })

      expect(podiumRanks(input)).toEqual([2, 1, 3, 4])
    })

    it('ignores tournament.status in both directions', () => {
      for (const status of ['draft', 'in_progress', 'finished'] as const) {
        expect(podiumRanks(semifinalInput(loser(3), loser(4), { tournament: { status } })))
          .toEqual([1, 2, 3, 4])
      }
    })

    it('hides the podium while the final is scheduled or live and restores it when finished again', () => {
      const base = semifinalInput(loser(3), loser(4))

      for (const status of ['scheduled', 'live'] as const) {
        const reopened = {
          ...base,
          matches: base.matches.map(item => item.stage === 'final' ? { ...item, status } : item),
        }
        expect(derivePodium(reopened)).toBeNull()
      }

      expect(podiumRanks(base)).toEqual([1, 2, 3, 4])
    })

    it('returns null without a final even when manual champion fields exist', () => {
      const input = semifinalInput(loser(3), loser(4), {
        tournament: { championName: 'Campeón manual', runnerUpName: 'Subcampeón manual' },
        matches: [
          match(11, 'semifinal', team(1), team(3), 2, 1),
          match(12, 'semifinal', team(2), team(4), 2, 0),
          match(20, 'group', team(1), team(2), 1, 0, { groupId: 1 }),
        ],
      })

      expect(derivePodium(input)).toBeNull()
      expect(derivePodium({ ...input, matches: [] })).toBeNull()
    })

    it('ignores manual champion fields when the final exists', () => {
      const input = semifinalInput(loser(3), loser(4), {
        tournament: { championName: 'Campeón manual', runnerUpName: 'Subcampeón manual' },
      })

      expect(podiumRanks(input)).toEqual([1, 2, 3, 4])
    })

    const invalidFinalCases: [string, Partial<MatchDto>][] = [
      ['scheduled', { status: 'scheduled' }],
      ['live', { status: 'live' }],
      ['drawn', { homeGoals: 1, awayGoals: 1 }],
      ['missing the home team', { homeTeam: null }],
      ['missing the away team', { awayTeam: null }],
      ['using the same team on both sides', { awayTeam: team(1) }],
    ]

    it.each(invalidFinalCases)('returns null when the final is %s', (_label, overrides) => {
      const base = semifinalInput(loser(3), loser(4))
      const input = {
        ...base,
        matches: base.matches.map(item => item.stage === 'final' ? { ...item, ...overrides } : item),
      }

      expect(derivePodium(input)).toBeNull()
    })
  })

  describe('third-place match', () => {
    it('uses the third-place match winner and loser instead of the semifinal losers', () => {
      const podium = requirePodium(thirdPlaceInput())

      expect(podium.entries.map(entry => entry.rank)).toEqual([1, 2, 3, 4])
      expect(podium.entries.map(entry => entry.team.id)).toEqual([1, 2, 4, 3])
      expect(podium.thirdPlaceDecidedByMatch).toBe(true)
    })

    it('handles a third-place result decided on penalties recorded as a normal non-draw score', () => {
      const input = thirdPlaceInput({
        thirdPlace: match(14, 'third_place', team(3), team(4), 4, 3),
      })

      expect(podiumRanks(input)).toEqual([1, 2, 3, 4])
    })

    it('works with a valid third-place match without semifinal matches', () => {
      const input = thirdPlaceInput()
      const final = input.matches.find(item => item.stage === 'final')
      const thirdPlace = input.matches.find(item => item.stage === 'third_place')

      if (!final || !thirdPlace) throw new Error('Missing final or third-place fixture')

      expect(podiumRanks({ ...input, matches: [final, thirdPlace] })).toEqual([1, 2, 4, 3])
    })

    const invalidThirdPlaceCases: [string, Partial<MatchDto>][] = [
      ['scheduled', { status: 'scheduled' }],
      ['live', { status: 'live' }],
      ['drawn', { homeGoals: 2, awayGoals: 2 }],
      ['missing the home team', { homeTeam: null }],
      ['missing the away team', { awayTeam: null }],
    ]

    it.each(invalidThirdPlaceCases)('hides the whole podium when the third-place match is %s', (_label, overrides) => {
      const base = thirdPlaceInput()
      const input = {
        ...base,
        matches: base.matches.map(item => item.stage === 'third_place' ? { ...item, ...overrides } : item),
      }

      expect(derivePodium(input)).toBeNull()
    })

    it('never falls back to the semifinal losers when the third-place match exists but is invalid', () => {
      const input = thirdPlaceInput({
        thirdPlace: match(14, 'third_place', team(3), team(4), 2, 2),
      })

      expect(input.matches.filter(item => item.stage === 'semifinal')).toHaveLength(2)
      expect(derivePodium(input)).toBeNull()
    })

    it('returns null when there are several third-place matches', () => {
      const base = thirdPlaceInput()
      const input = {
        ...base,
        matches: [...base.matches, match(15, 'third_place', team(3), team(4), 1, 0)],
      }

      expect(derivePodium(input)).toBeNull()
    })

    it('returns null without a final even when a third-place match exists', () => {
      const base = thirdPlaceInput()
      const input = {
        ...base,
        matches: base.matches.filter(item => item.stage !== 'final'),
      }

      expect(derivePodium(input)).toBeNull()
    })
  })

  describe('semifinal losers and the fixed 3rd/4th chain', () => {
    it('orders by semifinal goal difference before any group criterion (1-2 beats 0-3)', () => {
      const input = semifinalInput(
        loser(3, {
          semifinalGoalsFor: 1,
          semifinalGoalsAgainst: 2,
          stats: { points: 0, goalDifference: -8, goalsFor: 1, fouls: 12, position: 4 },
        }),
        loser(4, {
          semifinalGoalsFor: 0,
          semifinalGoalsAgainst: 3,
          stats: { points: 9, goalDifference: 8, goalsFor: 12, fouls: 0, position: 1 },
        }),
      )

      expect(podiumRanks(input)).toEqual([1, 2, 3, 4])
      expect(podiumRanks({ ...input, matches: [...input.matches].reverse() })).toEqual([1, 2, 3, 4])
    })

    it('uses group-stage points after an equal semifinal goal difference', () => {
      const input = semifinalInput(
        loser(3, { stats: { points: 6, goalDifference: 1, goalsFor: 4, fouls: 6, position: 3 } }),
        loser(4, { stats: { points: 3, goalDifference: 5, goalsFor: 9, fouls: 0, position: 1 } }),
      )

      expect(podiumRanks(input)).toEqual([1, 2, 3, 4])
    })

    it('uses group-stage goal difference after equal semifinal GD and points', () => {
      const input = semifinalInput(
        loser(3, { stats: { points: 6, goalDifference: 3, goalsFor: 4, fouls: 6, position: 3 } }),
        loser(4, { stats: { points: 6, goalDifference: 1, goalsFor: 9, fouls: 0, position: 1 } }),
      )

      expect(podiumRanks(input)).toEqual([1, 2, 3, 4])
    })

    it('uses group-stage goals for after equal semifinal GD, points and group GD', () => {
      const input = semifinalInput(
        loser(3, { stats: { points: 6, goalDifference: 2, goalsFor: 5, fouls: 6, position: 3 } }),
        loser(4, { stats: { points: 6, goalDifference: 2, goalsFor: 3, fouls: 0, position: 1 } }),
      )

      expect(podiumRanks(input)).toEqual([1, 2, 3, 4])
    })

    it('uses fewer group-stage fouls after equal semifinal GD, points, group GD and goals for', () => {
      const input = semifinalInput(
        loser(3, { stats: { points: 6, goalDifference: 2, goalsFor: 5, fouls: 2, position: 3 } }),
        loser(4, { stats: { points: 6, goalDifference: 2, goalsFor: 5, fouls: 4, position: 1 } }),
      )

      expect(podiumRanks(input)).toEqual([1, 2, 3, 4])
    })

    it('uses the better (lower) group position after all previous criteria tie', () => {
      const input = semifinalInput(
        loser(3, { stats: { points: 6, goalDifference: 2, goalsFor: 5, fouls: 2, position: 1 } }),
        loser(4, { stats: { points: 6, goalDifference: 2, goalsFor: 5, fouls: 2, position: 2 } }),
      )

      expect(podiumRanks(input)).toEqual([1, 2, 3, 4])
    })

    it('uses the lower team id as the final deterministic fallback', () => {
      const stats = { points: 6, goalDifference: 2, goalsFor: 5, fouls: 2, position: 1 }
      const first = semifinalInput(
        loser(9, { stats }),
        loser(4, { stats }),
      )
      const swapped = semifinalInput(
        loser(4, { stats }),
        loser(9, { stats }),
      )

      expect(podiumRanks(first)).toEqual([1, 2, 4, 9])
      expect(podiumRanks(swapped)).toEqual([1, 2, 4, 9])
    })

    it('does not read tournament.tiebreakers for the 3rd/4th order', () => {
      const input = semifinalInput(
        loser(3, {
          semifinalGoalsFor: 1,
          semifinalGoalsAgainst: 2,
          stats: { points: 0, goalDifference: -8, goalsFor: 1, fouls: 12, position: 4 },
        }),
        loser(4, {
          semifinalGoalsFor: 0,
          semifinalGoalsAgainst: 3,
          stats: { points: 9, goalDifference: 8, goalsFor: 12, fouls: 0, position: 1 },
        }),
        {
          tournament: {
            tiebreakers: ['manual', 'fair_play', 'goals_for', 'goal_difference', 'head_to_head', 'points'],
          },
        },
      )

      expect(podiumRanks(input)).toEqual([1, 2, 3, 4])
    })

    const invalidSemifinalCases: [string, Partial<MatchDto>][] = [
      ['scheduled', { status: 'scheduled' }],
      ['live', { status: 'live' }],
      ['drawn', { homeGoals: 1, awayGoals: 1 }],
      ['missing the home team', { homeTeam: null }],
      ['missing the away team', { awayTeam: null }],
    ]

    it.each(invalidSemifinalCases)('returns null when a semifinal is %s', (_label, overrides) => {
      const base = semifinalInput(loser(3), loser(4))
      const input = {
        ...base,
        matches: base.matches.map(item => item.stage === 'semifinal' ? { ...item, ...overrides } : item),
      }

      expect(derivePodium(input)).toBeNull()
    })

    it('returns null when there are not exactly two semifinals', () => {
      const base = semifinalInput(loser(3), loser(4))

      expect(derivePodium({
        ...base,
        matches: base.matches.filter(item => item.stage !== 'semifinal'),
      })).toBeNull()
      expect(derivePodium({
        ...base,
        matches: base.matches.filter(item => item.id !== 12),
      })).toBeNull()
      expect(derivePodium({
        ...base,
        matches: [...base.matches, match(16, 'semifinal', team(5), team(6), 2, 1)],
      })).toBeNull()
    })

    it('returns null when both semifinals have the same loser', () => {
      const base = semifinalInput(loser(3), loser(4))
      const input = {
        ...base,
        matches: base.matches.map(item => item.id === 12 ? { ...item, awayTeam: team(3) } : item),
      }

      expect(derivePodium(input)).toBeNull()
    })

    it('returns null when a semifinal loser is missing from the group standings', () => {
      const base = semifinalInput(loser(3), loser(4))
      const input = {
        ...base,
        groups: [group(1, [groupRow(1), groupRow(2), groupRow(3)])],
      }

      expect(derivePodium(input)).toBeNull()
    })
  })

  describe('bracket shapes and missing data', () => {
    it('returns null when there are no knockout rounds', () => {
      const input = semifinalInput(loser(3), loser(4), {
        matches: [
          match(1, 'group', team(1), team(2), 2, 1, { groupId: 1, roundNumber: 1 }),
          match(2, 'group', team(3), team(4), 0, 0, { groupId: 1, roundNumber: 1 }),
        ],
      })

      expect(derivePodium(input)).toBeNull()
    })

    it('derives the podium when the bracket starts at the quarter-finals', () => {
      const input = semifinalInput(loser(3), loser(4), {
        tournament: { knockoutStart: 'quarterfinal', qualifiersPerGroup: 2 },
        matches: [
          match(7, 'quarterfinal', team(1), team(5), 2, 0),
          match(8, 'quarterfinal', team(3), team(6), 2, 0),
          match(9, 'quarterfinal', team(2), team(7), 2, 0),
          match(10, 'quarterfinal', team(4), team(8), 2, 0),
          match(11, 'semifinal', team(1), team(3), 2, 1),
          match(12, 'semifinal', team(2), team(4), 2, 0),
          match(13, 'final', team(1), team(2), 2, 1),
        ],
      })

      expect(podiumRanks(input)).toEqual([1, 2, 3, 4])
    })

    it('derives the podium in a single-group format', () => {
      const input = semifinalInput(loser(3), loser(4), {
        tournament: { qualifiersPerGroup: 4, knockoutStart: 'semifinal', thirdPlaceMatch: false },
        groups: [
          group(1, [
            groupRow(1, { position: 1, points: 9 }),
            groupRow(2, { position: 2, points: 6 }),
            groupRow(3, { position: 3, points: 3 }),
            groupRow(4, { position: 4, points: 0 }),
          ], 'Grupo Único'),
        ],
      })

      expect(podiumRanks(input)).toEqual([1, 2, 3, 4])
    })

    it('returns null when there are several finals', () => {
      const base = semifinalInput(loser(3), loser(4))
      const input = {
        ...base,
        matches: [...base.matches, match(15, 'final', team(1), team(2), 1, 0)],
      }

      expect(derivePodium(input)).toBeNull()
    })

    it('returns null when matches or groups are not loaded', () => {
      const base = thirdPlaceInput()

      expect(derivePodium({ ...base, matches: undefined })).toBeNull()
      expect(derivePodium({ ...base, matches: null })).toBeNull()
      expect(derivePodium({ ...base, groups: undefined })).toBeNull()
      expect(derivePodium({ ...base, groups: null })).toBeNull()
      expect(derivePodium({ ...base, groups: [] })).toBeNull()
    })
  })

  describe('purity and determinism', () => {
    it('does not mutate its inputs and copies team objects into the result', () => {
      const thirdPlace = thirdPlaceInput()
      thirdPlace.matches.push(match(20, 'group', team(1), team(2), 3, 3, { groupId: 1 }))
      const thirdPlaceSnapshot = JSON.stringify(thirdPlace)
      deepFreeze(thirdPlace)

      const semifinal = semifinalInput(loser(3), loser(4))
      const semifinalSnapshot = JSON.stringify(semifinal)
      deepFreeze(semifinal)

      const thirdPlacePodium = requirePodium(thirdPlace)
      expect(podiumRanks(semifinal)).toEqual([1, 2, 3, 4])

      expect(JSON.stringify(thirdPlace)).toBe(thirdPlaceSnapshot)
      expect(JSON.stringify(semifinal)).toBe(semifinalSnapshot)

      const final = thirdPlace.matches.find(item => item.stage === 'final')
      expect(final?.homeTeam).toBeDefined()
      expect(thirdPlacePodium.entries[0]?.team).not.toBe(final?.homeTeam)
      expect(thirdPlacePodium.entries[0]?.team).toEqual({
        id: final?.homeTeam?.id,
        name: final?.homeTeam?.name,
        shirtColor: final?.homeTeam?.shirtColor,
        badgePath: final?.homeTeam?.badgePath,
      })
    })

    it('returns the same result on repeated calls and regardless of array order', () => {
      const stats = { points: 6, goalDifference: 2, goalsFor: 5, fouls: 2, position: 1 }
      const input = semifinalInput(
        loser(9, { stats }),
        loser(4, { stats }),
      )

      const first = derivePodium(input)
      const second = derivePodium(input)

      expect(second).toEqual(first)
      expect(first?.entries.map(entry => entry.team.id)).toEqual([1, 2, 4, 9])

      const reordered = {
        ...input,
        matches: [...input.matches].reverse(),
        groups: input.groups.map(item => ({ ...item, rows: [...item.rows].reverse() })),
      }

      expect(derivePodium(reordered)).toEqual(first)
    })
  })
})
