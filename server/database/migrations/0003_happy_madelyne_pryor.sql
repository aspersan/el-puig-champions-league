CREATE TABLE `team_crests` (
	`team_id` integer PRIMARY KEY NOT NULL,
	`tournament_id` integer NOT NULL,
	`content_hash` text NOT NULL,
	`data` blob NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`tournament_id`,`team_id`) REFERENCES `teams`(`tournament_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `team_crests_tournament_id_idx` ON `team_crests` (`tournament_id`);