import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm'
import type { Database } from '../database'
import {
  groups,
  matches,
  teams,
  tournaments,
  type Match,
  type NewMatch,
  type Team,
} from '../database/schema'
import {
  generateGroupStageSchedule,
  type GroupRoundRobinInput,
} from '../utils/round-robin'
import {
  DEFAULT_TOURNAMENT_TIMEZONE,
  estimateScheduledTimes,
} from '../utils/schedule-times'

export interface MatchTeamDto {
  id: number
  name: string
  shirtColor: string | null
  badgePath: string | null
}

export type MatchStage = Match['stage']

export type MatchStatus = Match['status']

export interface MatchDto {
  id: number
  tournamentId: number
  stage: MatchStage
  groupId: number | null
  roundNumber: number | null
  matchOrder: number
  homeTeam: MatchTeamDto | null
  awayTeam: MatchTeamDto | null
  homeLabel: string | null
  awayLabel: string | null
  scheduledAt: string | null
  status: MatchStatus
  homeGoals: number
  awayGoals: number
  homeFouls: number
  awayFouls: number
}

export type GenerateGroupCalendarResult =
  | { status: 'generated'; matchCount: number }
  | { status: 'tournament_not_found' }
  | { status: 'no_groups' }
  | { status: 'unassigned_teams' }
  | { status: 'group_too_small' }
  | { status: 'matches_started' }
  | { status: 'knockout_matches_exist' }

export type DeleteGroupCalendarResult =
  | { status: 'deleted'; count: number }
  | { status: 'tournament_not_found' }
  | { status: 'matches_started' }

type MatchTeamRow = Pick<Team, 'id' | 'name' | 'shirtColor' | 'badgePath'>

type MatchRow = Omit<Match, 'startedAt' | 'finishedAt'>

const matchColumns = {
  id: matches.id,
  tournamentId: matches.tournamentId,
  stage: matches.stage,
  groupId: matches.groupId,
  roundNumber: matches.roundNumber,
  matchOrder: matches.matchOrder,
  homeTeamId: matches.homeTeamId,
  awayTeamId: matches.awayTeamId,
  homeLabel: matches.homeLabel,
  awayLabel: matches.awayLabel,
  scheduledAt: matches.scheduledAt,
  status: matches.status,
  homeGoals: matches.homeGoals,
  awayGoals: matches.awayGoals,
  homeFouls: matches.homeFouls,
  awayFouls: matches.awayFouls,
}

function toMatchTeamDto(team: MatchTeamRow): MatchTeamDto {
  return {
    id: team.id,
    name: team.name,
    shirtColor: team.shirtColor,
    badgePath: team.badgePath,
  }
}

export function bumpTournamentRevision(
  db: Pick<Database, 'update'>,
  tournamentId: number,
): void {
  db.update(tournaments)
    .set({
      revision: sql`${tournaments.revision} + 1`,
      updatedAt: new Date().toISOString(),
    })
    .where(eq(tournaments.id, tournamentId))
    .run()
}

export function generateGroupCalendar(
  db: Database,
  tournamentId: number,
): GenerateGroupCalendarResult {
  return db.transaction((tx): GenerateGroupCalendarResult => {
    const tournament = tx
      .select({
        id: tournaments.id,
        date: tournaments.date,
        startTime: tournaments.startTime,
        durationGroupMin: tournaments.durationGroupMin,
        breakBetweenMin: tournaments.breakBetweenMin,
      })
      .from(tournaments)
      .where(eq(tournaments.id, tournamentId))
      .get()

    if (tournament === undefined) {
      return { status: 'tournament_not_found' }
    }

    const groupRows = tx
      .select({ id: groups.id })
      .from(groups)
      .where(eq(groups.tournamentId, tournamentId))
      .orderBy(asc(groups.sortOrder), asc(groups.id))
      .all()

    if (groupRows.length === 0) {
      return { status: 'no_groups' }
    }

    const teamRows = tx
      .select({ id: teams.id, groupId: teams.groupId })
      .from(teams)
      .where(eq(teams.tournamentId, tournamentId))
      .orderBy(asc(teams.id))
      .all()

    if (teamRows.some((team) => team.groupId === null)) {
      return { status: 'unassigned_teams' }
    }

    const teamIdsByGroup = new Map<number, number[]>()

    for (const group of groupRows) {
      teamIdsByGroup.set(group.id, [])
    }

    for (const team of teamRows) {
      if (team.groupId === null) {
        continue
      }

      teamIdsByGroup.get(team.groupId)?.push(team.id)
    }

    if (
      groupRows.some(
        (group) => (teamIdsByGroup.get(group.id)?.length ?? 0) < 2,
      )
    ) {
      return { status: 'group_too_small' }
    }

    const startedMatch = tx
      .select({ id: matches.id })
      .from(matches)
      .where(
        and(
          eq(matches.tournamentId, tournamentId),
          eq(matches.stage, 'group'),
          ne(matches.status, 'scheduled'),
        ),
      )
      .get()

    if (startedMatch !== undefined) {
      return { status: 'matches_started' }
    }

    const knockoutMatch = tx
      .select({ id: matches.id })
      .from(matches)
      .where(
        and(
          eq(matches.tournamentId, tournamentId),
          ne(matches.stage, 'group'),
        ),
      )
      .get()

    if (knockoutMatch !== undefined) {
      return { status: 'knockout_matches_exist' }
    }

    const scheduleGroups: GroupRoundRobinInput[] = groupRows.map((group) => ({
      groupId: group.id,
      teamIds: teamIdsByGroup.get(group.id) ?? [],
    }))
    const schedule = generateGroupStageSchedule(scheduleGroups)
    const timezone =
      process.env.TOURNAMENT_TIMEZONE?.trim() || DEFAULT_TOURNAMENT_TIMEZONE
    const scheduledTimes = estimateScheduledTimes(schedule.length, {
      date: tournament.date,
      startTime: tournament.startTime,
      durationMinutes: tournament.durationGroupMin,
      breakMinutes: tournament.breakBetweenMin,
      timezone,
    })

    tx.delete(matches)
      .where(
        and(
          eq(matches.tournamentId, tournamentId),
          eq(matches.stage, 'group'),
        ),
      )
      .run()

    const rows: NewMatch[] = schedule.map((match, index) => ({
      tournamentId,
      stage: 'group',
      groupId: match.groupId,
      roundNumber: match.roundNumber,
      matchOrder: index + 1,
      homeTeamId: match.homeTeamId,
      awayTeamId: match.awayTeamId,
      homeLabel: null,
      awayLabel: null,
      scheduledAt: scheduledTimes[index] ?? null,
      status: 'scheduled',
    }))

    for (let offset = 0; offset < rows.length; offset += 100) {
      tx.insert(matches)
        .values(rows.slice(offset, offset + 100))
        .run()
    }

    bumpTournamentRevision(tx, tournamentId)

    return { status: 'generated', matchCount: rows.length }
  })
}

export function deleteGroupCalendar(
  db: Database,
  tournamentId: number,
): DeleteGroupCalendarResult {
  return db.transaction((tx): DeleteGroupCalendarResult => {
    const tournament = tx
      .select({ id: tournaments.id })
      .from(tournaments)
      .where(eq(tournaments.id, tournamentId))
      .get()

    if (tournament === undefined) {
      return { status: 'tournament_not_found' }
    }

    const startedMatch = tx
      .select({ id: matches.id })
      .from(matches)
      .where(
        and(
          eq(matches.tournamentId, tournamentId),
          eq(matches.stage, 'group'),
          ne(matches.status, 'scheduled'),
        ),
      )
      .get()

    if (startedMatch !== undefined) {
      return { status: 'matches_started' }
    }

    const groupMatches = tx
      .select({ id: matches.id })
      .from(matches)
      .where(
        and(
          eq(matches.tournamentId, tournamentId),
          eq(matches.stage, 'group'),
        ),
      )
      .all()

    if (groupMatches.length === 0) {
      return { status: 'deleted', count: 0 }
    }

    tx.delete(matches)
      .where(
        and(
          eq(matches.tournamentId, tournamentId),
          eq(matches.stage, 'group'),
        ),
      )
      .run()

    bumpTournamentRevision(tx, tournamentId)

    return { status: 'deleted', count: groupMatches.length }
  })
}

function toMatchDtos(
  db: Pick<Database, 'select'>,
  matchRows: readonly MatchRow[],
): MatchDto[] {
  if (matchRows.length === 0) {
    return []
  }

  const teamIds = new Set<number>()

  for (const match of matchRows) {
    if (match.homeTeamId !== null) {
      teamIds.add(match.homeTeamId)
    }

    if (match.awayTeamId !== null) {
      teamIds.add(match.awayTeamId)
    }
  }

  const teamRows =
    teamIds.size === 0
      ? []
      : db
          .select({
            id: teams.id,
            name: teams.name,
            shirtColor: teams.shirtColor,
            badgePath: teams.badgePath,
          })
          .from(teams)
          .where(inArray(teams.id, [...teamIds]))
          .all()
  const teamsById = new Map<number, MatchTeamDto>()

  for (const team of teamRows) {
    teamsById.set(team.id, toMatchTeamDto(team))
  }

  return matchRows.map((match) => ({
    id: match.id,
    tournamentId: match.tournamentId,
    stage: match.stage,
    groupId: match.groupId,
    roundNumber: match.roundNumber,
    matchOrder: match.matchOrder,
    homeTeam:
      match.homeTeamId === null
        ? null
        : (teamsById.get(match.homeTeamId) ?? null),
    awayTeam:
      match.awayTeamId === null
        ? null
        : (teamsById.get(match.awayTeamId) ?? null),
    homeLabel: match.homeLabel,
    awayLabel: match.awayLabel,
    scheduledAt: match.scheduledAt,
    status: match.status,
    homeGoals: match.homeGoals,
    awayGoals: match.awayGoals,
    homeFouls: match.homeFouls,
    awayFouls: match.awayFouls,
  }))
}

export function listMatches(
  db: Pick<Database, 'select'>,
  tournamentId: number,
): MatchDto[] {
  const matchRows = db
    .select(matchColumns)
    .from(matches)
    .where(eq(matches.tournamentId, tournamentId))
    .orderBy(asc(matches.matchOrder), asc(matches.id))
    .all()

  return toMatchDtos(db, matchRows)
}

export function getMatch(
  db: Pick<Database, 'select'>,
  tournamentId: number,
  matchId: number,
): MatchDto | null {
  const match = db
    .select(matchColumns)
    .from(matches)
    .where(
      and(
        eq(matches.tournamentId, tournamentId),
        eq(matches.id, matchId),
      ),
    )
    .get()

  if (match === undefined) {
    return null
  }

  return toMatchDtos(db, [match])[0] ?? null
}
