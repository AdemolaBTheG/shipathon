CREATE TABLE `release_alerts` (
	`game_id` integer PRIMARY KEY NOT NULL,
	`notification_id` text NOT NULL,
	`release_date` text NOT NULL,
	`scheduled_for` integer NOT NULL,
	`language` text DEFAULT 'en' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`game_id`) REFERENCES `games`(`igdb_id`) ON UPDATE no action ON DELETE cascade
);
