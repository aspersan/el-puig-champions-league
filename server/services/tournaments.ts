import { asc, count, desc, eq, inArray, sql } from 'drizzle-orm'
import type { Database } from '../database'
import {
  groups,
  teams,
  tournamentSettings,
  tournaments,
  type NewTournament,
  type Tournament,
} from '../database/schema'
import { bumpTournamentRevision } from './calendar'
import type { TiebreakerCriterion } from './standings'
import {
  tiebreakerListSchema,
  type TournamentCreateInput,
  type TournamentDuplicateInput,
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

export interface AdminTournamentListDto {
  tournaments: (TournamentDto & {
    isActive: boolean
    teamCount: number
    groupCount: number
  })[]
  defaultTournamentId: number | null
  publicCurrentId: number | null
}

export interface PublicTournamentListDto {
  current: number | null
  tournaments: PublicTournamentDto[]
}

export type DeleteTournamentResult =
  | { status: 'deleted' }
  | { status: 'not_found' }
  | { status: 'name_mismatch' }

export type DuplicateTournamentResult =
  | { status: 'duplicated'; tournament: TournamentDto }
  | { status: 'not_found' }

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
  db: Pick<Database, 'select'>,
  options: ListTournamentsOptions,
): TournamentDto[] {
  const rows = db
    .select()
    .from(tournaments)
    .where(options.includeDrafts ? undefined : inArray(tournaments.status, ['in_progress', 'finished']))
    .orderBy(
      sql`${tournaments.date} IS NULL`,
      desc(tournaments.date),
      desc(tournaments.id),
    )
    .all()

  return rows.map(toTournamentDto)
}

const TOURNAMENT_SETTINGS_ID = 1

function getExplicitActiveId(db: Pick<Database, 'select'>): number | null {
  return db.select({ id: tournamentSettings.activeTournamentId })
    .from(tournamentSettings)
    .where(eq(tournamentSettings.id, TOURNAMENT_SETTINGS_ID))
    .get()?.id ?? null
}

function resolveTournamentSelection(
  db: Pick<Database, 'select'>,
  editions: readonly TournamentDto[],
) {
  const activeTournamentId = getExplicitActiveId(db)
  // The automatic default also considers drafts, even when the caller's list excludes them.
  const defaultTournamentId = activeTournamentId ?? db.select({ id: tournaments.id })
    .from(tournaments)
    .orderBy(desc(tournaments.createdAt), desc(tournaments.id))
    .limit(1)
    .get()?.id ?? null
  const publicCurrentId = editions.some(edition =>
    edition.id === defaultTournamentId && edition.status !== 'draft',
  ) ? defaultTournamentId : pickCurrentTournament(editions)?.id ?? null

  return { activeTournamentId, defaultTournamentId, publicCurrentId }
}

export function getPublicTournamentList(db: Database): PublicTournamentListDto {
  return db.transaction((tx) => {
    const editions = listTournaments(tx, { includeDrafts: false })
    const { publicCurrentId } = resolveTournamentSelection(tx, editions)

    return { current: publicCurrentId, tournaments: editions.map(toPublicTournamentDto) }
  })
}

export function getAdminTournamentList(db: Database): AdminTournamentListDto {
  return db.transaction((tx) => {
    const editions = listTournaments(tx, { includeDrafts: true })
    const { activeTournamentId, defaultTournamentId, publicCurrentId } = resolveTournamentSelection(tx, editions)
    const teamCounts = tx.select({ id: teams.tournamentId, total: count() })
      .from(teams).groupBy(teams.tournamentId).all()
    const groupCounts = tx.select({ id: groups.tournamentId, total: count() })
      .from(groups).groupBy(groups.tournamentId).all()
    const teamsByTournament = new Map(teamCounts.map(({ id, total }) => [id, total]))
    const groupsByTournament = new Map(groupCounts.map(({ id, total }) => [id, total]))

    return {
      tournaments: editions.map(edition => ({
        ...edition,
        isActive: edition.id === activeTournamentId,
        teamCount: teamsByTournament.get(edition.id) ?? 0,
        groupCount: groupsByTournament.get(edition.id) ?? 0,
      })),
      defaultTournamentId,
      publicCurrentId,
    }
  })
}

export function setActiveTournament(db: Database, tournamentId: number | null): boolean {
  return db.transaction((tx) => {
    if (getExplicitActiveId(tx) === tournamentId) return true

    if (tournamentId !== null && !tx.select({ id: tournaments.id })
      .from(tournaments).where(eq(tournaments.id, tournamentId)).get()) return false

    tx.insert(tournamentSettings)
      .values({ id: TOURNAMENT_SETTINGS_ID, activeTournamentId: tournamentId })
      .onConflictDoUpdate({
        target: tournamentSettings.id,
        set: { activeTournamentId: tournamentId },
      })
      .run()

    return true
  }, { behavior: 'immediate' })
}

export function getTournament(db: Pick<Database, 'select'>, id: number): TournamentDto | null {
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

/**
 * Creates a new draft edition from an existing tournament's configuration and
 * empty groups. This is the only place that derives a tournament's year from
 * its date. The explicit active selection is never read or modified here.
 */
export function duplicateTournament(
  db: Database,
  sourceId: number,
  input: TournamentDuplicateInput,
): DuplicateTournamentResult {
  return db.transaction((tx): DuplicateTournamentResult => {
    const source = tx
      .select()
      .from(tournaments)
      .where(eq(tournaments.id, sourceId))
      .get()

    if (source === undefined) {
      return { status: 'not_found' }
    }

    const date = input.date ?? null
    const inserted = tx
      .insert(tournaments)
      .values({
        name: input.name,
        date,
        year: date === null ? null : Number(date.slice(0, 4)),
        startTime: source.startTime,
        location: source.location,
        status: 'draft',
        completeness: 'complete',
        editionLabel: null,
        notes: null,
        coverImagePath: null,
        articleUrl: null,
        championName: null,
        runnerUpName: null,
        pointsWin: source.pointsWin,
        pointsDraw: source.pointsDraw,
        pointsLoss: source.pointsLoss,
        tiebreakers: source.tiebreakers,
        qualifiersPerGroup: source.qualifiersPerGroup,
        thirdPlaceMatch: source.thirdPlaceMatch,
        knockoutStart: source.knockoutStart,
        durationGroupMin: source.durationGroupMin,
        durationQuarterfinalMin: source.durationQuarterfinalMin,
        durationSemifinalMin: source.durationSemifinalMin,
        durationThirdPlaceMin: source.durationThirdPlaceMin,
        durationFinalMin: source.durationFinalMin,
        breakBetweenMin: source.breakBetweenMin,
      })
      .returning()
      .get()

    if (inserted === undefined) {
      throw new Error('Failed to duplicate tournament')
    }

    const sourceGroups = tx
      .select({ name: groups.name, sortOrder: groups.sortOrder })
      .from(groups)
      .where(eq(groups.tournamentId, sourceId))
      .orderBy(asc(groups.sortOrder), asc(groups.id))
      .all()

    for (const group of sourceGroups) {
      tx.insert(groups)
        .values({
          tournamentId: inserted.id,
          name: group.name,
          sortOrder: group.sortOrder,
        })
        .run()
    }

    return { status: 'duplicated', tournament: toTournamentDto(inserted) }
  }, { behavior: 'immediate' })
}

function hasTiebreakerChange(
  storedTiebreakers: string,
  patchTiebreakers: readonly TiebreakerCriterion[],
): boolean {
  const currentTiebreakers = parseStoredTiebreakers(storedTiebreakers)

  return (
    currentTiebreakers.length !== patchTiebreakers.length
    || currentTiebreakers.some(
      (criterion, index) => criterion !== patchTiebreakers[index],
    )
  )
}

/**
 * Standings and live views depend on these values, so changing any of them
 * (to a different effective value) must invalidate cached readers through
 * the tournament revision.
 */
function hasStandingsConfigurationChange(
  current: Tournament,
  patch: TournamentUpdateInput,
): boolean {
  if (patch.pointsWin !== undefined && patch.pointsWin !== current.pointsWin) {
    return true
  }

  if (
    patch.pointsDraw !== undefined
    && patch.pointsDraw !== current.pointsDraw
  ) {
    return true
  }

  if (
    patch.pointsLoss !== undefined
    && patch.pointsLoss !== current.pointsLoss
  ) {
    return true
  }

  if (
    patch.qualifiersPerGroup !== undefined
    && patch.qualifiersPerGroup !== current.qualifiersPerGroup
  ) {
    return true
  }

  if (
    patch.tiebreakers !== undefined
    && hasTiebreakerChange(current.tiebreakers, patch.tiebreakers)
  ) {
    return true
  }

  return false
}

export function updateTournament(
  db: Database,
  id: number,
  patch: TournamentUpdateInput,
): TournamentDto | null {
  return db.transaction((tx): TournamentDto | null => {
    const current = tx
      .select()
      .from(tournaments)
      .where(eq(tournaments.id, id))
      .get()

    if (current === undefined) {
      return null
    }

    const standingsConfigurationChanged = hasStandingsConfigurationChange(
      current,
      patch,
    )

    tx.update(tournaments)
      .set({
        ...toTournamentUpdateValues(patch),
        updatedAt: new Date().toISOString(),
      })
      .where(eq(tournaments.id, id))
      .run()

    if (standingsConfigurationChanged) {
      bumpTournamentRevision(tx, id)
    }

    const updated = tx
      .select()
      .from(tournaments)
      .where(eq(tournaments.id, id))
      .get()

    if (updated === undefined) {
      throw new Error(`Tournament ${id} disappeared during update`)
    }

    return toTournamentDto(updated)
  })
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
