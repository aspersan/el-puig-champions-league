import { sql } from 'drizzle-orm'
import {
  check,
  foreignKey,
  index,
  integer,
  sqliteTable,
  text,
  unique,
} from 'drizzle-orm/sqlite-core'

const DEFAULT_TIEBREAKERS =
  '["points","head_to_head","goal_difference","goals_for","fair_play","manual"]'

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

export type Tournament = typeof tournaments.$inferSelect
export type NewTournament = typeof tournaments.$inferInsert
export type Group = typeof groups.$inferSelect
export type NewGroup = typeof groups.$inferInsert
export type Team = typeof teams.$inferSelect
export type NewTeam = typeof teams.$inferInsert
