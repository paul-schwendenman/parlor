import { sql } from 'drizzle-orm';
import { check, index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const roomSnapshots = sqliteTable('room_snapshots', {
  roomCode: text('room_code').primaryKey().notNull(),
  matchId: text('match_id').notNull(),
  formatVersion: integer('format_version').notNull(),
  revision: integer('revision').notNull(),
  updatedAtMs: integer('updated_at_ms').notNull(),
  snapshotJson: text('snapshot_json').notNull(),
}, (table) => [check('room_snapshot_valid_json', sql`json_valid(${table.snapshotJson})`)]);

export const roomHistory = sqliteTable('room_snapshot_history', {
  matchId: text('match_id').notNull(),
  revision: integer('revision').notNull(),
  roomCode: text('room_code').notNull(),
  committedAtMs: integer('committed_at_ms').notNull(),
  formatVersion: integer('format_version').notNull(),
  buildVersion: text('build_version').notNull(),
  eventKind: text('event_kind').notNull(),
  actorId: text('actor_id'),
  detailsJson: text('details_json'),
  stateJson: text('state_json').notNull(),
}, (table) => [
  primaryKey({ columns: [table.matchId, table.revision] }),
  index('room_history_code_time').on(table.roomCode, table.committedAtMs),
  index('room_history_retention').on(table.committedAtMs),
]);

// Preserve the exact rejected payload for offline inspection, outside the active room-code namespace.
export const quarantinedSnapshots = sqliteTable('quarantined_room_snapshots', {
  id: integer('id').primaryKey(),
  roomCode: text('room_code').notNull(),
  matchId: text('match_id').notNull(),
  formatVersion: integer('format_version').notNull(),
  revision: integer('revision').notNull(),
  updatedAtMs: integer('updated_at_ms').notNull(),
  snapshotJson: text('snapshot_json').notNull(),
  quarantinedAtMs: integer('quarantined_at_ms').notNull(),
  reason: text('reason').notNull(),
});
