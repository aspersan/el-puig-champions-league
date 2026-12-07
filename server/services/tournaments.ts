import { desc, eq, ne, sql } from 'drizzle-orm'
import type { Database } from '../database'
import {
  tournaments,
  type NewTournament,
  type Tournament,
} from '../database/schema'
import type { TiebreakerCriterion } from './standings'
import {
  tiebreakerListSchema,
  type TournamentCreateInput,
  type TournamentUpdateInput,
} from '../validation/tournament'

export type TournamentDto = Omit<
  Tournament,
  'thirdPlaceMatch' | 'tiebreakers' | 'tvDisplayState'
> & {
  thirdPlaceMatch: boolean
  tiebreakers: TiebreakerCriterion[]
}

export type PublicTournamentDto = Omit<TournamentDto, 'notes'>

export type DeleteTournamentResult =
  | { status: 'deleted' }
  | { status: 'not_found' }
  | { status: 'name_mismatch' }

export interface ListTournamentsOptions {
  includeDrafts: boolean
}

function parseStoredTiebreakers(value: string): TiebreakerCriterion[] {
  let parsed: unknown

  try {
    parsed = JSON.parse(value)
  } catch {
    throw new Error('Stored tournament tiebreakers are not valid JSON')
  }

  const result = tiebreakerListSchema.safeParse(parsed)

  if (!result.success) {
    throw new Error('Stored tournament tiebreakers are invalid')
  }

  return result.data
}

export function toTournamentDto(row: Tournament): TournamentDto {
  const { tvDisplayState: _tvDisplayState, ...tournament } = row
  void _tvDisplayState

  return {
    ...tournament,
    thirdPlaceMatch: row.thirdPlaceMatch === 1,
    tiebreakers: parseStoredTiebreakers(row.tiebreakers),
  }
}

export function toPublicTournamentDto(
  tournament: TournamentDto,
): PublicTournamentDto {
  const { notes: _notes, ...publicTournament } = tournament
  void _notes

  return publicTournament
}

function toTournamentInsertValues(input: TournamentCreateInput): NewTournament {
  return {
    name: input.name,
    editionLabel: input.editionLabel,
    year: input.year,
    date: input.date,
    startTime: input.startTime,
    location: input.location,
    notes: input.notes,
    articleUrl: input.articleUrl,
    status: input.status,
    completeness: input.completeness,
    championName: input.championName,
    runnerUpName: input.runnerUpName,
    pointsWin: input.pointsWin,
    pointsDraw: input.pointsDraw,
    pointsLoss: input.pointsLoss,
    tiebreakers: JSON.stringify(input.tiebreakers),
    qualifiersPerGroup: input.qualifiersPerGroup,
    thirdPlaceMatch: input.thirdPlaceMatch ? 1 : 0,
    knockoutStart: input.knockoutStart,
    durationGroupMin: input.durationGroupMin,
    durationQuarterfinalMin: input.durationQuarterfinalMin,
    durationSemifinalMin: input.durationSemifinalMin,
    durationThirdPlaceMin: input.durationThirdPlaceMin,
    durationFinalMin: input.durationFinalMin,
    breakBetweenMin: input.breakBetweenMin,
  }
}

function toTournamentUpdateValues(
  patch: TournamentUpdateInput,
): Partial<NewTournament> {
  const values: Partial<NewTournament> = {}

  if (patch.name !== undefined) values.name = patch.name
  if (patch.editionLabel !== undefined) values.editionLabel = patch.editionLabel
  if (patch.year !== undefined) values.year = patch.year
  if (patch.date !== undefined) values.date = patch.date
  if (patch.startTime !== undefined) values.startTime = patch.startTime
  if (patch.location !== undefined) values.location = patch.location
  if (patch.notes !== undefined) values.notes = patch.notes
  if (patch.articleUrl !== undefined) values.articleUrl = patch.articleUrl
  if (patch.status !== undefined) values.status = patch.status
  if (patch.completeness !== undefined) values.completeness = patch.completeness
  if (patch.championName !== undefined) values.championName = patch.championName
  if (patch.runnerUpName !== undefined) values.runnerUpName = patch.runnerUpName
  if (patch.pointsWin !== undefined) values.pointsWin = patch.pointsWin
  if (patch.pointsDraw !== undefined) values.pointsDraw = patch.pointsDraw
  if (patch.pointsLoss !== undefined) values.pointsLoss = patch.pointsLoss
  if (patch.tiebreakers !== undefined) {
    values.tiebreakers = JSON.stringify(patch.tiebreakers)
  }
  if (patch.qualifiersPerGroup !== undefined) {
    values.qualifiersPerGroup = patch.qualifiersPerGroup
  }
  if (patch.thirdPlaceMatch !== undefined) {
    values.thirdPlaceMatch = patch.thirdPlaceMatch ? 1 : 0
  }
  if (patch.knockoutStart !== undefined) values.knockoutStart = patch.knockoutStart
  if (patch.durationGroupMin !== undefined) {
    values.durationGroupMin = patch.durationGroupMin
  }
  if (patch.durationQuarterfinalMin !== undefined) {
    values.durationQuarterfinalMin = patch.durationQuarterfinalMin
  }
  if (patch.durationSemifinalMin !== undefined) {
    values.durationSemifinalMin = patch.durationSemifinalMin
  }
  if (patch.durationThirdPlaceMin !== undefined) {
    values.durationThirdPlaceMin = patch.durationThirdPlaceMin
  }
  if (patch.durationFinalMin !== undefined) {
    values.durationFinalMin = patch.durationFinalMin
  }
  if (patch.breakBetweenMin !== undefined) {
    values.breakBetweenMin = patch.breakBetweenMin
  }

  return values
}

export function listTournaments(
  db: Database,
  options: ListTournamentsOptions,
): TournamentDto[] {
  const rows = db
    .select()
    .from(tournaments)
    .where(options.includeDrafts ? undefined : ne(tournaments.status, 'draft'))
    .orderBy(
      sql`${tournaments.date} IS NULL`,
      desc(tournaments.date),
      desc(tournaments.id),
    )
    .all()

  return rows.map(toTournamentDto)
}

export function getTournament(db: Database, id: number): TournamentDto | null {
  const row = db
    .select()
    .from(tournaments)
    .where(eq(tournaments.id, id))
    .get()

  return row === undefined ? null : toTournamentDto(row)
}

export function createTournament(
  db: Database,
  input: TournamentCreateInput,
): TournamentDto {
  const row = db
    .insert(tournaments)
    .values(toTournamentInsertValues(input))
    .returning()
    .get()

  if (row === undefined) {
    throw new Error('Failed to create tournament')
  }

  return toTournamentDto(row)
}

export function updateTournament(
  db: Database,
  id: number,
  patch: TournamentUpdateInput,
): TournamentDto | null {
  const row = db
    .update(tournaments)
    .set({
      ...toTournamentUpdateValues(patch),
      updatedAt: new Date().toISOString(),
    })
    .where(eq(tournaments.id, id))
    .returning()
    .get()

  return row === undefined ? null : toTournamentDto(row)
}

export function deleteTournament(
  db: Database,
  id: number,
  confirmName: string,
): DeleteTournamentResult {
  const row = db
    .select({ name: tournaments.name })
    .from(tournaments)
    .where(eq(tournaments.id, id))
    .get()

  if (row === undefined) {
    return { status: 'not_found' }
  }

  if (row.name !== confirmName.trim()) {
    return { status: 'name_mismatch' }
  }

  db.delete(tournaments).where(eq(tournaments.id, id)).run()

  return { status: 'deleted' }
}

function isMoreRecent(
  candidate: Pick<TournamentDto, 'id' | 'date'>,
  current: Pick<TournamentDto, 'id' | 'date'>,
): boolean {
  if (candidate.date !== null && current.date !== null) {
    if (candidate.date !== current.date) {
      return candidate.date > current.date
    }

    return candidate.id > current.id
  }

  if (candidate.date !== null) {
    return true
  }

  if (current.date !== null) {
    return false
  }

  return candidate.id > current.id
}

function pickMostRecent<T extends Pick<TournamentDto, 'id' | 'date'>>(
  candidates: readonly T[],
): T | null {
  let mostRecent: T | null = null

  for (const candidate of candidates) {
    if (mostRecent === null || isMoreRecent(candidate, mostRecent)) {
      mostRecent = candidate
    }
  }

  return mostRecent
}

export function pickCurrentTournament<
  T extends Pick<TournamentDto, 'id' | 'status' | 'date'>,
>(tournamentList: readonly T[]): T | null {
  const inProgress = pickMostRecent(
    tournamentList.filter((tournament) => tournament.status === 'in_progress'),
  )

  if (inProgress !== null) {
    return inProgress
  }

  return pickMostRecent(
    tournamentList.filter((tournament) => tournament.status === 'finished'),
  )
}
