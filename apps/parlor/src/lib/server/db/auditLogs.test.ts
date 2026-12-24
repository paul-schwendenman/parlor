import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import Database from 'better-sqlite3';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { CantStopEngine } from '@parlor/cant-stop/server-definition';
import type { GameRoom } from '@parlor/multiplayer';
import { gameRecovery } from './gameRecovery.js';
import { openRoomSnapshots } from './roomSnapshots.js';

// The audit-logs skill reads this database and the engines' saved state, but lives outside the
// app, so nothing else notices when a change here breaks it.
const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));
const script = path('../../../../../../.claude/skills/audit-logs/scripts/audit.mts');
const directory = mkdtempSync(join(tmpdir(), 'parlor-audit-'));
const file = join(directory, 'audit.sqlite');
const players = [{ id: 'bot-71', name: 'Rosie', bot: true }, { id: 'human-secret-id', name: 'Zelda', bot: false }];

async function audit(...args: string[]) {
  const { stdout } = await promisify(execFile)(process.execPath, ['--import', 'tsx', script, ...args, '--db', file],
    { cwd: path('../../../../') });
  return stdout;
}

/** The bot rolls nothing but ones, so it claims column 2 and wins in seven events. */
function playMatch(store: ReturnType<typeof openRoomSnapshots>, code: string) {
  const game = new CantStopEngine(players, () => 0, { goal: 1 });
  const room: GameRoom = {
    code, hostId: players[1].id, sharedScreen: false, spectators: new Set(), gameData: game, gameId: 'cant-stop',
    players: new Map(players.map(({ id, name, bot }) => [id, { id, name, isBot: bot, isReady: true, connected: true }])),
    houseRules: {}, playHistory: ['cant-stop'], gameRules: gameRecovery('cant-stop')!.meta,
    gameParticipants: new Set(players.map(({ id }) => id)), defaultMaxPlayers: 4, maxPlayers: 4, status: 'playing',
    createdAt: 1, reconnectTokens: new Map([[players[1].id, 'token']]),
  };
  store.save(room, { kind: 'initial-deal' });
  for (const action of [
    { type: 'roll' }, { type: 'place', columns: [2, 2] }, { type: 'roll' }, { type: 'place', columns: [2] }, { type: 'stop' },
  ] as const) {
    game.act(players[0].id, action.type === 'place' ? { type: 'place', columns: [...action.columns] } : action);
    store.save(room, { kind: 'bot-move', actorId: players[0].id, details: action });
  }
  game.advanceReveal();
  room.status = 'finished';
  store.save(room, { kind: 'reveal' });
}

let healthy = '';
let broken = '';
beforeAll(() => {
  const store = openRoomSnapshots(file, path('../../../../drizzle'), 'test-build');
  playMatch(store, 'GOOD');
  playMatch(store, 'BADD');
  store.close();

  const db = new Database(file);
  const matchId = (code: string) =>
    (db.prepare('SELECT match_id AS id FROM room_snapshot_history WHERE room_code = ?').get(code) as { id: string }).id;
  healthy = matchId('GOOD');
  broken = matchId('BADD');
  // The step due after revision 3 comes a minute late, and revision 5 is lost.
  const saved = db.prepare('SELECT committed_at_ms AS at, state_json AS json FROM room_snapshot_history WHERE match_id = ? AND revision = 3')
    .get(broken) as { at: number; json: string };
  const state = JSON.parse(saved.json) as { game: ReturnType<CantStopEngine['snapshot']> };
  expect(state.game).toHaveProperty('pendingAt');
  state.game.pendingAt = saved.at + 700;
  db.prepare('UPDATE room_snapshot_history SET state_json = ? WHERE match_id = ? AND revision = 3').run(JSON.stringify(state), broken);
  db.prepare('UPDATE room_snapshot_history SET committed_at_ms = committed_at_ms + 60000 WHERE match_id = ? AND revision > 3').run(broken);
  db.prepare('DELETE FROM room_snapshot_history WHERE match_id = ? AND revision = 5').run(broken);
  db.close();
});
afterAll(() => rmSync(directory, { recursive: true, force: true }));

it('counts matches and winners, and reports only the planted problems', async () => {
  const report = await audit('report');
  const [, popularity, bots, leads] = report.split(/^## /m);
  expect(popularity).toContain('| cant-stop | 2 | 100% | 2 | 2 |');
  // Two matches with a bot in one of two seats: one win expected, two won.
  expect(bots).toContain('| cant-stop | 2 | 2.0 | 1.0 |');
  const rows = leads.split('\n').filter((line) => /^\| [a-z]/.test(line));
  expect(rows).toEqual([
    expect.stringMatching(new RegExp(`late-automatic-step .*${broken.slice(0, 8)} @ 4: \\d+s after it was due`)),
    expect.stringMatching(new RegExp(`missing-revisions .*${broken.slice(0, 8)} @ 6: jumps from 4`)),
  ]);
}, 20_000);

it('shows a match step by step without names or player ids', async () => {
  const [timeline, state] = await Promise.all([audit('timeline', healthy), audit('state', healthy, '3')]);
  expect(timeline).toContain('seats: B1, H1');
  expect(timeline).toMatch(/#3 .* bot-move B1 .*"place"/);
  expect(timeline).toContain('phase: "choosing" → "deciding"');
  expect(JSON.parse(state)).toMatchObject({ actor: 'B1', game: { phase: 'deciding', runners: { 2: 2 } } });
  for (const output of [timeline, state]) expect(output).not.toMatch(/Rosie|Zelda|bot-71|human-secret/);
}, 20_000);
