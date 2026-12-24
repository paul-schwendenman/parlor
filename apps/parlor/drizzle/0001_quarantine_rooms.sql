CREATE TABLE `quarantined_room_snapshots` (
	`id` integer PRIMARY KEY NOT NULL,
	`room_code` text NOT NULL,
	`match_id` text NOT NULL,
	`format_version` integer NOT NULL,
	`revision` integer NOT NULL,
	`updated_at_ms` integer NOT NULL,
	`snapshot_json` text NOT NULL,
	`quarantined_at_ms` integer NOT NULL,
	`reason` text NOT NULL
);
