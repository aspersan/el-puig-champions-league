import { sql } from 'drizzle-orm'
import {
  blob,
  check,
  foreignKey,
  index,
  integer,
  sqliteTable,
  text,
  unique,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'

const DEFAULT_TIEBREAKERS =
  '["points","head_to_head","goal_difference","goals_for","fair_play","manual"]'

const DEFAULT_TV_DISPLAY_STATE =
  '{"mode":"full","panel":"standings","showNextMatchPopup":false}'

function nowIso(): string {
  return new Date().toISOString()
}

export const tournaments = sqliteTable(
  'tournaments',
  {
    id: integer('id').primaryKey(),
    name: text('name').notNull(),
    editionLabel: text('edition_label'),
    year: integer('year'),
    date: text('date'),
    startTime: text('start_time'),
    location: text('location'),
    notes: text('notes'),
    coverImagePath: text('cover_image_path'),
    articleUrl: text('article_url'),
    status: text('status', {
      enum: ['draft', 'in_progress', 'finished'],
    })
      .notNull()
      .default('draft'),
    completeness: text('completeness', {
      enum: ['complete', 'partial', 'basic'],
    })
      .notNull()
      .default('complete'),
    championName: text('champion_name'),
    runnerUpName: text('runner_up_name'),
    pointsWin: integer('points_win').notNull().default(3),
    pointsDraw: integer('points_draw').notNull().default(1),
    pointsLoss: integer('points_loss').notNull().default(0),
    tiebreakers: text('tiebreakers').notNull().default(DEFAULT_TIEBREAKERS),
    tvDisplayState: text('tv_display_state')
      .notNull()
      .default(DEFAULT_TV_DISPLAY_STATE),
    qualifiersPerGroup: integer('qualifiers_per_group').notNull().default(1),
    thirdPlaceMatch: integer('third_place_match').notNull().default(0),
    knockoutStart: text('knockout_start', {
      enum: ['quarterfinal', 'semifinal'],
    })
      .notNull()
      .default('semifinal'),
    durationGroupMin: integer('duration_group_min'),
    durationQuarterfinalMin: integer('duration_quarterfinal_min'),
    durationSemifinalMin: integer('duration_semifinal_min'),
    durationThirdPlaceMin: integer('duration_third_place_min'),
    durationFinalMin: integer('duration_final_min'),
    breakBetweenMin: integer('break_between_min').notNull().default(0),
    revision: integer('revision').notNull().default(0),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
    updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
  },
  (table) => [
    check(
      'tournaments_status_check',
      sql`${table.status} IN ('draft', 'in_progress', 'finished')`,
    ),
    check(
      'tournaments_completeness_check',
      sql`${table.completeness} IN ('complete', 'partial', 'basic')`,
    ),
    check(
      'tournaments_knockout_start_check',
      sql`${table.knockoutStart} IN ('quarterfinal', 'semifinal')`,
    ),
    check(
      'tournaments_third_place_match_check',
      sql`${table.thirdPlaceMatch} IN (0, 1)`,
    ),
  ],
)

export const tournamentSettings = sqliteTable(
  'tournament_settings',
  {
    id: integer('id').primaryKey(),
    activeTournamentId: integer('active_tournament_id')
      .references(() => tournaments.id, { onDelete: 'set null' }),
  },
  (table) => [
    check('tournament_settings_singleton_check', sql`${table.id} = 1`),
  ],
)

export const groups = sqliteTable(
  'groups',
  {
    id: integer('id').primaryKey(),
    tournamentId: integer('tournament_id')
      .notNull()
      .references(() => tournaments.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    sortOrder: integer('sort_order').notNull(),
  },
  (table) => [
    unique('groups_tournament_id_name_unique').on(
      table.tournamentId,
      table.name,
    ),
    unique('groups_tournament_id_id_unique').on(table.tournamentId, table.id),
    index('groups_tournament_id_idx').on(table.tournamentId),
  ],
)

export const teams = sqliteTable(
  'teams',
  {
    id: integer('id').primaryKey(),
    tournamentId: integer('tournament_id')
      .notNull()
      .references(() => tournaments.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    shirtColor: text('shirt_color'),
    cycle: text('cycle'),
    badgePath: text('badge_path'),
    captainEmail: text('captain_email'),
    groupId: integer('group_id'),
    tiebreakOverride: integer('tiebreak_override'),
  },
  (table) => [
    unique('teams_tournament_id_name_unique').on(
      table.tournamentId,
      table.name,
    ),
    unique('teams_tournament_id_id_unique').on(table.tournamentId, table.id),
    foreignKey({
      name: 'teams_tournament_id_group_id_groups_tournament_id_id_fk',
      columns: [table.tournamentId, table.groupId],
      foreignColumns: [groups.tournamentId, groups.id],
    }).onDelete('no action'),
    index('teams_tournament_id_idx').on(table.tournamentId),
    index('teams_group_id_idx').on(table.groupId),
  ],
)

export const players = sqliteTable(
  'players',
  {
    id: integer('id').primaryKey(),
    teamId: integer('team_id')
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    isCaptain: integer('is_captain').notNull().default(0),
    sortOrder: integer('sort_order').notNull(),
  },
  (table) => [
    uniqueIndex('players_team_id_captain_unique')
      .on(table.teamId)
      .where(sql`${table.isCaptain} = 1`),
    check('players_is_captain_check', sql`${table.isCaptain} IN (0, 1)`),
    index('players_team_id_idx').on(table.teamId),
  ],
)

export const matches = sqliteTable(
  'matches',
  {
    id: integer('id').primaryKey(),
    tournamentId: integer('tournament_id')
      .notNull()
      .references(() => tournaments.id, { onDelete: 'cascade' }),
    stage: text('stage', {
      enum: ['group', 'quarterfinal', 'semifinal', 'third_place', 'final'],
    }).notNull(),
    groupId: integer('group_id'),
    roundNumber: integer('round_number'),
    matchOrder: integer('match_order').notNull(),
    homeTeamId: integer('home_team_id'),
    awayTeamId: integer('away_team_id'),
    homeLabel: text('home_label'),
    awayLabel: text('away_label'),
    scheduledAt: text('scheduled_at'),
    startedAt: text('started_at'),
    finishedAt: text('finished_at'),
    status: text('status', {
      enum: ['scheduled', 'live', 'finished'],
    })
      .notNull()
      .default('scheduled'),
    homeGoals: integer('home_goals').notNull().default(0),
    awayGoals: integer('away_goals').notNull().default(0),
    homeFouls: integer('home_fouls').notNull().default(0),
    awayFouls: integer('away_fouls').notNull().default(0),
  },
  (table) => [
    unique('matches_tournament_id_match_order_unique').on(
      table.tournamentId,
      table.matchOrder,
    ),
    check(
      'matches_stage_check',
      sql`${table.stage} IN ('group', 'quarterfinal', 'semifinal', 'third_place', 'final')`,
    ),
    check(
      'matches_status_check',
      sql`${table.status} IN ('scheduled', 'live', 'finished')`,
    ),
    check(
      'matches_home_away_teams_check',
      sql`${table.homeTeamId} <> ${table.awayTeamId}`,
    ),
    check('matches_home_goals_check', sql`${table.homeGoals} >= 0`),
    check('matches_away_goals_check', sql`${table.awayGoals} >= 0`),
    check('matches_home_fouls_check', sql`${table.homeFouls} >= 0`),
    check('matches_away_fouls_check', sql`${table.awayFouls} >= 0`),
    foreignKey({
      name: 'matches_tournament_id_home_team_id_teams_tournament_id_id_fk',
      columns: [table.tournamentId, table.homeTeamId],
      foreignColumns: [teams.tournamentId, teams.id],
    }).onDelete('no action'),
    foreignKey({
      name: 'matches_tournament_id_away_team_id_teams_tournament_id_id_fk',
      columns: [table.tournamentId, table.awayTeamId],
      foreignColumns: [teams.tournamentId, teams.id],
    }).onDelete('no action'),
    foreignKey({
      name: 'matches_tournament_id_group_id_groups_tournament_id_id_fk',
      columns: [table.tournamentId, table.groupId],
      foreignColumns: [groups.tournamentId, groups.id],
    }).onDelete('no action'),
    index('matches_tournament_id_stage_round_number_idx').on(
      table.tournamentId,
      table.stage,
      table.roundNumber,
    ),
    uniqueIndex('matches_tournament_id_live_unique')
      .on(table.tournamentId)
      .where(sql`${table.status} = 'live'`),
  ],
)

export const teamCrests = sqliteTable(
  'team_crests',
  {
    teamId: integer('team_id').primaryKey(),
    tournamentId: integer('tournament_id').notNull(),
    contentHash: text('content_hash').notNull(),
    data: blob('data', { mode: 'buffer' }).notNull(),
    updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
  },
  (table) => [
    foreignKey({
      name: 'team_crests_tournament_id_team_id_teams_tournament_id_id_fk',
      columns: [table.tournamentId, table.teamId],
      foreignColumns: [teams.tournamentId, teams.id],
    }).onDelete('cascade'),
    index('team_crests_tournament_id_idx').on(table.tournamentId),
  ],
)

export type Tournament = typeof tournaments.$inferSelect
export type NewTournament = typeof tournaments.$inferInsert
export type Group = typeof groups.$inferSelect
export type NewGroup = typeof groups.$inferInsert
export type Team = typeof teams.$inferSelect
export type NewTeam = typeof teams.$inferInsert
export type Player = typeof players.$inferSelect
export type NewPlayer = typeof players.$inferInsert
export type Match = typeof matches.$inferSelect
export type NewMatch = typeof matches.$inferInsert
export type TeamCrest = typeof teamCrests.$inferSelect
export type NewTeamCrest = typeof teamCrests.$inferInsert
