CREATE TABLE `room_snapshot_history` (
	`match_id` text NOT NULL,
	`revision` integer NOT NULL,
	`room_code` text NOT NULL,
	`committed_at_ms` integer NOT NULL,
	`format_version` integer NOT NULL,
	`build_version` text NOT NULL,
	`event_kind` text NOT NULL,
	`actor_id` text,
	`details_json` text,
	`state_json` text NOT NULL,
	PRIMARY KEY(`match_id`, `revision`)
);
--> statement-breakpoint
CREATE INDEX `room_history_code_time` ON `room_snapshot_history` (`room_code`,`committed_at_ms`);--> statement-breakpoint
CREATE INDEX `room_history_retention` ON `room_snapshot_history` (`committed_at_ms`);--> statement-breakpoint
CREATE TABLE `room_snapshots` (
	`room_code` text PRIMARY KEY NOT NULL,
	`match_id` text NOT NULL,
	`format_version` integer NOT NULL,
	`revision` integer NOT NULL,
	`updated_at_ms` integer NOT NULL,
	`snapshot_json` text NOT NULL,
	CONSTRAINT "room_snapshot_valid_json" CHECK(json_valid("room_snapshots"."snapshot_json"))
);
