CREATE TABLE `groups` (
	`id` integer PRIMARY KEY NOT NULL,
	`tournament_id` integer NOT NULL,
	`name` text NOT NULL,
	`sort_order` integer NOT NULL,
	FOREIGN KEY (`tournament_id`) REFERENCES `tournaments`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `groups_tournament_id_idx` ON `groups` (`tournament_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `groups_tournament_id_name_unique` ON `groups` (`tournament_id`,`name`);--> statement-breakpoint
CREATE UNIQUE INDEX `groups_tournament_id_id_unique` ON `groups` (`tournament_id`,`id`);--> statement-breakpoint
CREATE TABLE `matches` (
	`id` integer PRIMARY KEY NOT NULL,
	`tournament_id` integer NOT NULL,
	`stage` text NOT NULL,
	`group_id` integer,
	`round_number` integer,
	`match_order` integer NOT NULL,
	`home_team_id` integer,
	`away_team_id` integer,
	`home_label` text,
	`away_label` text,
	`scheduled_at` text,
	`started_at` text,
	`finished_at` text,
	`status` text DEFAULT 'scheduled' NOT NULL,
	`home_goals` integer DEFAULT 0 NOT NULL,
	`away_goals` integer DEFAULT 0 NOT NULL,
	`home_fouls` integer DEFAULT 0 NOT NULL,
	`away_fouls` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`tournament_id`) REFERENCES `tournaments`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tournament_id`,`home_team_id`) REFERENCES `teams`(`tournament_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`tournament_id`,`away_team_id`) REFERENCES `teams`(`tournament_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`tournament_id`,`group_id`) REFERENCES `groups`(`tournament_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "matches_stage_check" CHECK("matches"."stage" IN ('group', 'quarterfinal', 'semifinal', 'third_place', 'final')),
	CONSTRAINT "matches_status_check" CHECK("matches"."status" IN ('scheduled', 'live', 'finished')),
	CONSTRAINT "matches_home_away_teams_check" CHECK("matches"."home_team_id" <> "matches"."away_team_id"),
	CONSTRAINT "matches_home_goals_check" CHECK("matches"."home_goals" >= 0),
	CONSTRAINT "matches_away_goals_check" CHECK("matches"."away_goals" >= 0),
	CONSTRAINT "matches_home_fouls_check" CHECK("matches"."home_fouls" >= 0),
	CONSTRAINT "matches_away_fouls_check" CHECK("matches"."away_fouls" >= 0)
);
--> statement-breakpoint
CREATE INDEX `matches_tournament_id_stage_round_number_idx` ON `matches` (`tournament_id`,`stage`,`round_number`);--> statement-breakpoint
CREATE UNIQUE INDEX `matches_tournament_id_live_unique` ON `matches` (`tournament_id`) WHERE "matches"."status" = 'live';--> statement-breakpoint
CREATE UNIQUE INDEX `matches_tournament_id_match_order_unique` ON `matches` (`tournament_id`,`match_order`);--> statement-breakpoint
CREATE TABLE `players` (
	`id` integer PRIMARY KEY NOT NULL,
	`team_id` integer NOT NULL,
	`name` text NOT NULL,
	`is_captain` integer DEFAULT 0 NOT NULL,
	`sort_order` integer NOT NULL,
	FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "players_is_captain_check" CHECK("players"."is_captain" IN (0, 1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `players_team_id_captain_unique` ON `players` (`team_id`) WHERE "players"."is_captain" = 1;--> statement-breakpoint
CREATE INDEX `players_team_id_idx` ON `players` (`team_id`);--> statement-breakpoint
CREATE TABLE `teams` (
	`id` integer PRIMARY KEY NOT NULL,
	`tournament_id` integer NOT NULL,
	`name` text NOT NULL,
	`shirt_color` text,
	`cycle` text,
	`badge_path` text,
	`captain_email` text,
	`group_id` integer,
	`tiebreak_override` integer,
	FOREIGN KEY (`tournament_id`) REFERENCES `tournaments`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tournament_id`,`group_id`) REFERENCES `groups`(`tournament_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `teams_tournament_id_idx` ON `teams` (`tournament_id`);--> statement-breakpoint
CREATE INDEX `teams_group_id_idx` ON `teams` (`group_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `teams_tournament_id_name_unique` ON `teams` (`tournament_id`,`name`);--> statement-breakpoint
CREATE UNIQUE INDEX `teams_tournament_id_id_unique` ON `teams` (`tournament_id`,`id`);--> statement-breakpoint
CREATE TABLE `tournaments` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`edition_label` text,
	`year` integer,
	`date` text,
	`start_time` text,
	`location` text,
	`notes` text,
	`cover_image_path` text,
	`article_url` text,
	`status` text DEFAULT 'draft' NOT NULL,
	`completeness` text DEFAULT 'complete' NOT NULL,
	`champion_name` text,
	`runner_up_name` text,
	`points_win` integer DEFAULT 3 NOT NULL,
	`points_draw` integer DEFAULT 1 NOT NULL,
	`points_loss` integer DEFAULT 0 NOT NULL,
	`tiebreakers` text DEFAULT '["points","head_to_head","goal_difference","goals_for","fair_play","manual"]' NOT NULL,
	`qualifiers_per_group` integer DEFAULT 1 NOT NULL,
	`third_place_match` integer DEFAULT 0 NOT NULL,
	`knockout_start` text DEFAULT 'semifinal' NOT NULL,
	`duration_group_min` integer,
	`duration_quarterfinal_min` integer,
	`duration_semifinal_min` integer,
	`duration_third_place_min` integer,
	`duration_final_min` integer,
	`break_between_min` integer DEFAULT 0 NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "tournaments_status_check" CHECK("tournaments"."status" IN ('draft', 'in_progress', 'finished')),
	CONSTRAINT "tournaments_completeness_check" CHECK("tournaments"."completeness" IN ('complete', 'partial', 'basic')),
	CONSTRAINT "tournaments_knockout_start_check" CHECK("tournaments"."knockout_start" IN ('quarterfinal', 'semifinal')),
	CONSTRAINT "tournaments_third_place_match_check" CHECK("tournaments"."third_place_match" IN (0, 1))
);
