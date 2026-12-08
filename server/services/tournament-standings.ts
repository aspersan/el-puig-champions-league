import { and, asc, eq } from 'drizzle-orm'
import type { Database } from '../database'
import { groups, matches, teams, tournaments } from '../database/schema'
import {
  computeStandingsWithTies,
  type StandingRow,
  type StandingsConfig,
  type StandingsMatch,
  type UnresolvedTie,
} from './standings'
import { toTournamentDto } from './tournaments'

export interface StandingsTeamDto {
  id: number
  name: string
  shirtColor: string | null
  badgePath: string | null
}

export interface StandingsRowDto {
  position: number
  team: StandingsTeamDto
  played: number
  won: number
  drawn: number
  lost: number
  goalsFor: number
  goalsAgainst: number
  goalDifference: number
  points: number
  fouls: number
  qualifies: boolean
  unresolvedTie: boolean
}

export interface UnresolvedTieDto {
  teamIds: number[]
}

export interface GroupStandingsDto {
  id: number
  name: string
  rows: StandingsRowDto[]
  unresolvedTies: UnresolvedTieDto[]
  complete: boolean
  needsManualDecision: boolean
}

export interface TournamentStandingsDto {
  revision: number
  groups: GroupStandingsDto[]
}

export interface GetTournamentStandingsOptions {
  provisional: boolean
}

export interface StandingsSourceTeam {
  id: number
  name: string
  shirtColor: string | null
  badgePath: string | null
  groupId: number | null
  tiebreakOverride: number | null
}

export interface StandingsSnapshotGroup {
  id: number
  name: string
  teams: StandingsSourceTeam[]
  matches: StandingsMatch[]
  rows: StandingRow[]
  unresolvedTies: UnresolvedTie[]
  complete: boolean
}

export interface StandingsSnapshot {
  revision: number
  config: StandingsConfig
  qualifiersPerGroup: number
  groups: StandingsSnapshotGroup[]
}

type DatabaseReader = Pick<Database, 'select'>

export function readStandingsSnapshot(
  db: DatabaseReader,
  tournamentId: number,
  options: GetTournamentStandingsOptions,
): StandingsSnapshot | null {
  const tournamentRow = db
    .select()
    .from(tournaments)
    .where(eq(tournaments.id, tournamentId))
    .get()

  if (tournamentRow === undefined) {
    return null
  }

  const tournament = toTournamentDto(tournamentRow)
  const config: StandingsConfig = {
    pointsWin: tournament.pointsWin,
    pointsDraw: tournament.pointsDraw,
    pointsLoss: tournament.pointsLoss,
    tiebreakers: tournament.tiebreakers,
  }

  const groupRows = db
    .select({ id: groups.id, name: groups.name })
    .from(groups)
    .where(eq(groups.tournamentId, tournamentId))
    .orderBy(asc(groups.sortOrder), asc(groups.id))
    .all()

  const teamRows = db
    .select({
      id: teams.id,
      name: teams.name,
      shirtColor: teams.shirtColor,
      badgePath: teams.badgePath,
      groupId: teams.groupId,
      tiebreakOverride: teams.tiebreakOverride,
    })
    .from(teams)
    .where(eq(teams.tournamentId, tournamentId))
    .orderBy(asc(teams.id))
    .all()

  const matchRows = db
    .select({
      groupId: matches.groupId,
      stage: matches.stage,
      status: matches.status,
      homeTeamId: matches.homeTeamId,
      awayTeamId: matches.awayTeamId,
      homeGoals: matches.homeGoals,
      awayGoals: matches.awayGoals,
      homeFouls: matches.homeFouls,
      awayFouls: matches.awayFouls,
    })
    .from(matches)
    .where(
      and(
        eq(matches.tournamentId, tournamentId),
        eq(matches.stage, 'group'),
      ),
    )
    .orderBy(asc(matches.matchOrder), asc(matches.id))
    .all()

  const teamsByGroupId = new Map<number, StandingsSourceTeam[]>()
  const matchesByGroupId = new Map<number, StandingsMatch[]>()

  for (const group of groupRows) {
    teamsByGroupId.set(group.id, [])
    matchesByGroupId.set(group.id, [])
  }

  for (const team of teamRows) {
    if (team.groupId === null) {
      continue
    }

    teamsByGroupId.get(team.groupId)?.push(team)
  }

  for (const match of matchRows) {
    if (match.groupId === null) {
      continue
    }

    matchesByGroupId.get(match.groupId)?.push({
      stage: match.stage,
      status: match.status,
      homeTeamId: match.homeTeamId,
      awayTeamId: match.awayTeamId,
      homeGoals: match.homeGoals,
      awayGoals: match.awayGoals,
      homeFouls: match.homeFouls,
      awayFouls: match.awayFouls,
    })
  }

  const snapshotGroups: StandingsSnapshotGroup[] = groupRows.map((group) => {
    const groupTeams = teamsByGroupId.get(group.id) ?? []
    const groupMatches = matchesByGroupId.get(group.id) ?? []
    const computation = computeStandingsWithTies({
      config,
      teams: groupTeams.map((team) => ({
        id: team.id,
        tiebreakOverride: team.tiebreakOverride,
      })),
      matches: groupMatches,
      provisional: options.provisional,
    })

    return {
      id: group.id,
      name: group.name,
      teams: groupTeams,
      matches: groupMatches,
      rows: computation.rows,
      unresolvedTies: computation.unresolvedTies,
      complete:
        groupMatches.length > 0 &&
        groupMatches.every((match) => match.status === 'finished'),
    }
  })

  return {
    revision: tournament.revision,
    config,
    qualifiersPerGroup: tournament.qualifiersPerGroup,
    groups: snapshotGroups,
  }
}

function toStandingsTeamDto(team: StandingsSourceTeam): StandingsTeamDto {
  return {
    id: team.id,
    name: team.name,
    shirtColor: team.shirtColor,
    badgePath: team.badgePath,
  }
}

function tieStraddlesQualificationCut(
  tie: UnresolvedTie,
  positionByTeamId: ReadonlyMap<number, number>,
  qualifiersPerGroup: number,
): boolean {
  let hasQualifyingTeam = false
  let hasEliminatedTeam = false

  for (const teamId of tie.teamIds) {
    const position = positionByTeamId.get(teamId)

    if (position === undefined) {
      throw new Error(`Missing standings position for team ${teamId}`)
    }

    if (position <= qualifiersPerGroup) {
      hasQualifyingTeam = true
    } else {
      hasEliminatedTeam = true
    }
  }

  return hasQualifyingTeam && hasEliminatedTeam
}

export function groupNeedsManualDecision(
  group: Pick<StandingsSnapshotGroup, 'rows' | 'unresolvedTies' | 'complete'>,
  qualifiersPerGroup: number,
): boolean {
  if (!group.complete) {
    return false
  }

  const positionByTeamId = new Map(
    group.rows.map((row) => [row.teamId, row.position] as const),
  )

  return group.unresolvedTies.some((tie) =>
    tieStraddlesQualificationCut(tie, positionByTeamId, qualifiersPerGroup),
  )
}

export function toTournamentStandingsDto(
  snapshot: StandingsSnapshot,
): TournamentStandingsDto {
  return {
    revision: snapshot.revision,
    groups: snapshot.groups.map((group) => {
      const teamById = new Map(
        group.teams.map((team) => [team.id, team] as const),
      )
      const rows = group.rows.map((row): StandingsRowDto => {
        const team = teamById.get(row.teamId)

        if (team === undefined) {
          throw new Error(`Missing team for standings row ${row.teamId}`)
        }

        return {
          position: row.position,
          team: toStandingsTeamDto(team),
          played: row.played,
          won: row.won,
          drawn: row.drawn,
          lost: row.lost,
          goalsFor: row.goalsFor,
          goalsAgainst: row.goalsAgainst,
          goalDifference: row.goalDifference,
          points: row.points,
          fouls: row.fouls,
          qualifies: row.position <= snapshot.qualifiersPerGroup,
          unresolvedTie: row.unresolvedTie,
        }
      })

      return {
        id: group.id,
        name: group.name,
        rows,
        unresolvedTies: group.unresolvedTies.map((tie) => ({
          teamIds: [...tie.teamIds],
        })),
        complete: group.complete,
        needsManualDecision: groupNeedsManualDecision(
          group,
          snapshot.qualifiersPerGroup,
        ),
      }
    }),
  }
}

export function getTournamentStandings(
  db: Database,
  tournamentId: number,
  options: GetTournamentStandingsOptions,
): TournamentStandingsDto | null {
  return db.transaction(
    (tx): TournamentStandingsDto | null => {
      const snapshot = readStandingsSnapshot(tx, tournamentId, options)

      return snapshot === null ? null : toTournamentStandingsDto(snapshot)
    },
  )
}
