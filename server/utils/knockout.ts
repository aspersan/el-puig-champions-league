export type KnockoutStage =
  | 'quarterfinal'
  | 'semifinal'
  | 'third_place'
  | 'final'

export type KnockoutStart = 'quarterfinal' | 'semifinal'

export type KnockoutSource =
  | { kind: 'seed'; seed: number }
  | { kind: 'winner'; stage: KnockoutStage; slot: number }
  | { kind: 'loser'; stage: KnockoutStage; slot: number }

export interface KnockoutBracketMatch {
  stage: KnockoutStage
  slot: number
  homeSource: KnockoutSource
  awaySource: KnockoutSource
}

export interface BuildKnockoutBracketInput {
  knockoutStart: KnockoutStart
  thirdPlaceMatch: boolean
  seedCount: number
}

export interface KnockoutSeedGroup {
  groupId: number
  groupName: string
  qualifiedTeamIds: readonly number[]
}

export interface KnockoutSeed {
  teamId: number
  groupId: number
  groupName: string
  position: number
}

export interface KnockoutSeedPair {
  homeTeamId: number
  awayTeamId: number
}

export interface BracketMatchState {
  id: number
  stage: KnockoutStage
  status: 'scheduled' | 'live' | 'finished'
  homeTeamId: number | null
  awayTeamId: number | null
  homeGoals: number
  awayGoals: number
}

export interface BracketAdvanceUpdate {
  matchId: number
  homeTeamId: number
  awayTeamId: number
}

export type BracketAdvancePlan =
  | { status: 'ready'; updates: BracketAdvanceUpdate[] }
  | { status: 'round_incomplete' }
  | { status: 'dependent_match_started'; matchId: number }

export interface PlanBracketAdvanceOptions {
  thirdPlaceMatch: boolean
}

const BRACKET_STAGE_ORDER: readonly KnockoutStage[] = [
  'quarterfinal',
  'semifinal',
  'third_place',
  'final',
]

const STAGE_ABBREVIATIONS: Record<KnockoutStage, string> = {
  quarterfinal: 'CF',
  semifinal: 'SF',
  third_place: 'TP',
  final: 'F',
}

export function buildKnockoutBracket(
  input: BuildKnockoutBracketInput,
): KnockoutBracketMatch[] {
  const { knockoutStart, thirdPlaceMatch, seedCount } = input

  if (knockoutStart === 'semifinal') {
    if (seedCount !== 4) {
      throw new Error(
        `A semifinal knockout bracket requires 4 seeds (received ${seedCount})`,
      )
    }

    const matches: KnockoutBracketMatch[] = [
      {
        stage: 'semifinal',
        slot: 1,
        homeSource: { kind: 'seed', seed: 1 },
        awaySource: { kind: 'seed', seed: 4 },
      },
      {
        stage: 'semifinal',
        slot: 2,
        homeSource: { kind: 'seed', seed: 2 },
        awaySource: { kind: 'seed', seed: 3 },
      },
    ]

    if (thirdPlaceMatch) {
      matches.push({
        stage: 'third_place',
        slot: 1,
        homeSource: { kind: 'loser', stage: 'semifinal', slot: 1 },
        awaySource: { kind: 'loser', stage: 'semifinal', slot: 2 },
      })
    }

    matches.push({
      stage: 'final',
      slot: 1,
      homeSource: { kind: 'winner', stage: 'semifinal', slot: 1 },
      awaySource: { kind: 'winner', stage: 'semifinal', slot: 2 },
    })

    return matches
  }

  if (seedCount !== 8) {
    throw new Error(
      `A quarterfinal knockout bracket requires 8 seeds (received ${seedCount})`,
    )
  }

  const matches: KnockoutBracketMatch[] = []

  for (let slot = 1; slot <= 4; slot += 1) {
    matches.push({
      stage: 'quarterfinal',
      slot,
      homeSource: { kind: 'seed', seed: slot },
      awaySource: { kind: 'seed', seed: 9 - slot },
    })
  }

  for (let slot = 1; slot <= 2; slot += 1) {
    matches.push({
      stage: 'semifinal',
      slot,
      homeSource: { kind: 'winner', stage: 'quarterfinal', slot: slot * 2 - 1 },
      awaySource: { kind: 'winner', stage: 'quarterfinal', slot: slot * 2 },
    })
  }

  if (thirdPlaceMatch) {
    matches.push({
      stage: 'third_place',
      slot: 1,
      homeSource: { kind: 'loser', stage: 'semifinal', slot: 1 },
      awaySource: { kind: 'loser', stage: 'semifinal', slot: 2 },
    })
  }

  matches.push({
    stage: 'final',
    slot: 1,
    homeSource: { kind: 'winner', stage: 'semifinal', slot: 1 },
    awaySource: { kind: 'winner', stage: 'semifinal', slot: 2 },
  })

  return matches
}

export function buildKnockoutSeedOrder(
  groups: readonly KnockoutSeedGroup[],
): KnockoutSeed[] {
  const seeds: KnockoutSeed[] = []
  const seenTeamIds = new Set<number>()
  let maxQualified = 0

  for (const group of groups) {
    if (group.qualifiedTeamIds.length > maxQualified) {
      maxQualified = group.qualifiedTeamIds.length
    }
  }

  for (let index = 0; index < maxQualified; index += 1) {
    for (const group of groups) {
      const teamId = group.qualifiedTeamIds[index]

      if (teamId === undefined) {
        continue
      }

      if (seenTeamIds.has(teamId)) {
        throw new Error(`Duplicate qualified team id: ${teamId}`)
      }

      seenTeamIds.add(teamId)
      seeds.push({
        teamId,
        groupId: group.groupId,
        groupName: group.groupName,
        position: index + 1,
      })
    }
  }

  return seeds
}

export function pairKnockoutSeeds(
  seededTeamIds: readonly number[],
): KnockoutSeedPair[] {
  if (seededTeamIds.length !== 4 && seededTeamIds.length !== 8) {
    throw new Error(
      `Knockout pairing requires 4 or 8 seeds (received ${seededTeamIds.length})`,
    )
  }

  const seenTeamIds = new Set<number>()

  for (const teamId of seededTeamIds) {
    if (seenTeamIds.has(teamId)) {
      throw new Error(`Duplicate knockout seed team id: ${teamId}`)
    }

    seenTeamIds.add(teamId)
  }

  const pairs: KnockoutSeedPair[] = []
  const half = seededTeamIds.length / 2

  for (let index = 0; index < half; index += 1) {
    const homeTeamId = seededTeamIds[index]
    const awayTeamId = seededTeamIds[seededTeamIds.length - 1 - index]

    if (homeTeamId === undefined || awayTeamId === undefined) {
      throw new Error('Failed to pair knockout seeds')
    }

    pairs.push({ homeTeamId, awayTeamId })
  }

  return pairs
}

function formatSeedPosition(seed: number): string {
  return `${seed}.º`
}

export function formatSeedLabel(groupName: string, position: number): string {
  return `${formatSeedPosition(position)} ${groupName}`
}

export function formatBracketSourceLabel(source: KnockoutSource): string {
  if (source.kind === 'seed') {
    return formatSeedPosition(source.seed)
  }

  const prefix = source.kind === 'winner' ? 'Ganador' : 'Perdedor'

  return `${prefix} ${STAGE_ABBREVIATIONS[source.stage]}${source.slot}`
}

function groupMatchesByStage(
  matches: readonly BracketMatchState[],
): Map<KnockoutStage, BracketMatchState[]> {
  const byStage = new Map<KnockoutStage, BracketMatchState[]>()

  for (const stage of BRACKET_STAGE_ORDER) {
    byStage.set(stage, [])
  }

  for (const match of matches) {
    byStage.get(match.stage)?.push(match)
  }

  for (const stageMatches of byStage.values()) {
    stageMatches.sort((first, second) => first.id - second.id)
  }

  return byStage
}

function winnerOf(match: BracketMatchState | undefined): number | null {
  if (match === undefined || match.status !== 'finished') {
    return null
  }

  if (match.homeTeamId === null || match.awayTeamId === null) {
    return null
  }

  if (match.homeGoals === match.awayGoals) {
    return null
  }

  return match.homeGoals > match.awayGoals
    ? match.homeTeamId
    : match.awayTeamId
}

function loserOf(match: BracketMatchState | undefined): number | null {
  if (match === undefined || match.status !== 'finished') {
    return null
  }

  if (match.homeTeamId === null || match.awayTeamId === null) {
    return null
  }

  if (match.homeGoals === match.awayGoals) {
    return null
  }

  return match.homeGoals > match.awayGoals
    ? match.awayTeamId
    : match.homeTeamId
}

interface BracketTarget {
  target: BracketMatchState
  homeFeeder: BracketMatchState | undefined
  awayFeeder: BracketMatchState | undefined
  homeKind: 'winner' | 'loser'
  awayKind: 'winner' | 'loser'
}

export function planBracketAdvance(
  matches: readonly BracketMatchState[],
  options: PlanBracketAdvanceOptions,
): BracketAdvancePlan {
  // Bracket slots are identified by stage and ascending match id. `match_order`
  // is presentation order only and must never define topology: it can be
  // reordered by the admin while ids remain stable.
  const byStage = groupMatchesByStage(matches)
  const quarterfinals = byStage.get('quarterfinal') ?? []
  const semifinals = byStage.get('semifinal') ?? []
  const finals = byStage.get('final') ?? []
  const targets: BracketTarget[] = []

  if (quarterfinals.length > 0) {
    semifinals.forEach((target, index) => {
      targets.push({
        target,
        homeFeeder: quarterfinals[index * 2],
        awayFeeder: quarterfinals[index * 2 + 1],
        homeKind: 'winner',
        awayKind: 'winner',
      })
    })
  }

  if (options.thirdPlaceMatch) {
    const thirdPlace = byStage.get('third_place')?.[0]

    if (thirdPlace !== undefined) {
      targets.push({
        target: thirdPlace,
        homeFeeder: semifinals[0],
        awayFeeder: semifinals[1],
        homeKind: 'loser',
        awayKind: 'loser',
      })
    }
  }

  const final = finals[0]

  if (final !== undefined) {
    targets.push({
      target: final,
      homeFeeder: semifinals[0],
      awayFeeder: semifinals[1],
      homeKind: 'winner',
      awayKind: 'winner',
    })
  }

  const updates: BracketAdvanceUpdate[] = []
  let hasUnresolvedTarget = false

  for (const target of targets) {
    const homeTeamId =
      target.homeKind === 'winner'
        ? winnerOf(target.homeFeeder)
        : loserOf(target.homeFeeder)
    const awayTeamId =
      target.awayKind === 'winner'
        ? winnerOf(target.awayFeeder)
        : loserOf(target.awayFeeder)

    if (homeTeamId === null || awayTeamId === null) {
      hasUnresolvedTarget = true
      continue
    }

    const alreadyResolved =
      target.target.homeTeamId === homeTeamId &&
      target.target.awayTeamId === awayTeamId

    if (alreadyResolved) {
      continue
    }

    if (target.target.status !== 'scheduled') {
      return { status: 'dependent_match_started', matchId: target.target.id }
    }

    updates.push({ matchId: target.target.id, homeTeamId, awayTeamId })
  }

  if (updates.length > 0) {
    return { status: 'ready', updates }
  }

  if (hasUnresolvedTarget) {
    return { status: 'round_incomplete' }
  }

  // `ready` with zero updates means the bracket is already fully advanced
  // (complete). It is deliberately not reported as `round_incomplete`, so the
  // service can answer with filledCount 0 instead of an error.
  return { status: 'ready', updates: [] }
}
