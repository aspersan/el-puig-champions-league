CREATE TABLE `tournament_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`active_tournament_id` integer,
	FOREIGN KEY (`active_tournament_id`) REFERENCES `tournaments`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "tournament_settings_singleton_check" CHECK("tournament_settings"."id" = 1)
);
