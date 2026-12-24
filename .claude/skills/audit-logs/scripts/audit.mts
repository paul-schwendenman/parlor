/**
 * Pull and analyze Parlor's audit history. Run from the repo root:
 *   pnpm --filter @parlor/app exec tsx ../../.claude/skills/audit-logs/scripts/audit.mts <command>
 * See ../SKILL.md for the commands.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { createGunzip } from 'node:zlib';
import type BetterSqlite from 'better-sqlite3';
import type { gameRecovery as GameRecovery } from '../../../../apps/parlor/src/lib/server/db/gameRecovery.js';

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Obj = Record<string, Json>;
interface Row {
  matchId: string; revision: number; roomCode: string; at: number; build: string;
  kind: string; actor: string | null; details: Json; state: Obj; game: Obj;
}

// better-sqlite3 belongs to the app, so resolve it from there.
const Database = createRequire(new URL('../../../../apps/parlor/package.json', import.meta.url))('better-sqlite3') as typeof BetterSqlite;
const DEFAULT_DB = join(homedir(), '.cache', 'parlor-audit', 'audit.sqlite');
const { positionals, values: flags } = parseArgs({
  allowPositionals: true,
  options: {
    db: { type: 'string', default: DEFAULT_DB },
    host: { type: 'string', default: process.env.PARLOR_SSH_HOST ?? 'donnie.mesh-network.wg' },
    game: { type: 'string' }, actor: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' },
    limit: { type: 'string' }, 'include-tests': { type: 'boolean', default: false },
  },
});

const isObj = (value: unknown): value is Obj => !!value && typeof value === 'object' && !Array.isArray(value);
const list = (value: Json | undefined): Json[] => Array.isArray(value) ? value : [];
const minutes = (ms: number) => (ms / 60_000).toFixed(1);
const pct = (part: number, whole: number) => whole ? `${Math.round(100 * part / whole)}%` : '–';
const median = (nums: number[]) => {
  const sorted = [...nums].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
};
const count = <K,>(map: Map<K, number>, key: K, by = 1) => map.set(key, (map.get(key) ?? 0) + by);
function table(head: string[], rows: (string | number)[][]) {
  const line = (cells: (string | number)[]) => `| ${cells.join(' | ')} |`;
  return [line(head), line(head.map(() => '---')), ...rows.map(line)].join('\n');
}

// ---------------------------------------------------------------- pull

/**
 * Runs inside the pod. It opens the database read-only and streams rows, so it never holds the
 * whole history in the memory it shares with the live server. It leaves out room_snapshots and
 * quarantined payloads, because those contain reconnect tokens.
 */
const REMOTE = `
const Database = require('better-sqlite3'); const zlib = require('zlib');
const { Readable, pipeline } = require('stream');
try { require('os').setPriority(10); } catch {}
const db = new Database(process.env.PARLOR_DB_PATH, { readonly: true, fileMustExist: true });
function* lines() {
  let rows = 0;
  for (const h of db.prepare('SELECT match_id, revision, room_code, committed_at_ms, format_version, build_version, event_kind, actor_id, details_json, state_json FROM room_snapshot_history ORDER BY match_id, revision').iterate()) {
    rows++; yield JSON.stringify({ h }) + '\\n';
  }
  for (const q of db.prepare('SELECT room_code, match_id, revision, format_version, reason, quarantined_at_ms FROM quarantined_room_snapshots').iterate()) yield JSON.stringify({ q }) + '\\n';
  yield JSON.stringify({ end: rows }) + '\\n';
}
pipeline(Readable.from(lines()), zlib.createGzip(), process.stdout, (error) => { if (error) { console.error(error.message); process.exitCode = 1; } });
`;

async function pull() {
  const path = flags.db;
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const partial = `${path}.partial`;
  rmSync(partial, { force: true });
  const db = new Database(partial);
  chmodSync(partial, 0o600);
  db.exec(`CREATE TABLE room_snapshot_history (match_id TEXT, revision INTEGER, room_code TEXT, committed_at_ms INTEGER,
      format_version INTEGER, build_version TEXT, event_kind TEXT, actor_id TEXT, details_json TEXT, state_json TEXT,
      PRIMARY KEY (match_id, revision));
    CREATE TABLE quarantined_room_snapshots (room_code TEXT, match_id TEXT, revision INTEGER, format_version INTEGER,
      reason TEXT, quarantined_at_ms INTEGER);
    CREATE TABLE pull (pulled_at_ms INTEGER, host TEXT, rows INTEGER);`);
  const addHistory = db.prepare(`INSERT INTO room_snapshot_history VALUES (@match_id, @revision, @room_code, @committed_at_ms,
    @format_version, @build_version, @event_kind, @actor_id, @details_json, @state_json)`);
  const addQuarantine = db.prepare(`INSERT INTO quarantined_room_snapshots VALUES (@room_code, @match_id, @revision,
    @format_version, @reason, @quarantined_at_ms)`);

  const remote = spawn('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', '-o', 'LogLevel=ERROR', flags.host,
    'kubectl -n parlor exec -i deployment/parlor -- node --max-old-space-size=96 -'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const exited = new Promise<number | null>((resolve, reject) => { remote.on('close', resolve); remote.on('error', reject); });
  remote.stdin.end(REMOTE);
  let rows = 0;
  let expected = -1;
  db.exec('BEGIN');
  try {
    for await (const line of createInterface({ input: remote.stdout.pipe(createGunzip()) })) {
      const message = JSON.parse(line) as { h?: object; q?: object; end?: number };
      if (message.h) { addHistory.run(message.h); rows++; }
      if (message.q) addQuarantine.run(message.q);
      if (message.end !== undefined) expected = message.end;
    }
    const code = await exited;
    if (code !== 0 || rows !== expected) throw new Error(`exit ${code}, ${rows} of ${expected} rows`);
  } catch (error) {
    // Don't leave half a copy of private data behind.
    remote.kill();
    db.close();
    rmSync(partial, { force: true });
    throw new Error(`The pull failed (${(error as Error).message}). Any earlier copy is unchanged.`);
  }
  db.prepare('INSERT INTO pull VALUES (?, ?, ?)').run(Date.now(), flags.host, rows);
  db.exec('COMMIT');
  db.close();
  renameSync(partial, path);
  console.log(`Pulled ${rows} rows to ${path}`);
}

// ---------------------------------------------------------------- reading

function open() {
  if (!existsSync(flags.db)) throw new Error(`No audit copy at ${flags.db}. Run "pull" first.`);
  return new Database(flags.db, { readonly: true });
}

interface RawRow {
  match_id: string; revision: number; room_code: string; committed_at_ms: number; build_version: string;
  event_kind: string; actor_id: string | null; details_json: string | null; state_json: string;
}

function readMatch(db: BetterSqlite.Database, matchId: string): Row[] {
  const rows = db.prepare('SELECT * FROM room_snapshot_history WHERE match_id = ? ORDER BY revision').all(matchId) as RawRow[];
  return rows.map((row) => {
    const state = JSON.parse(row.state_json) as Obj;
    return {
      matchId, revision: row.revision, roomCode: row.room_code, at: row.committed_at_ms, build: row.build_version,
      kind: row.event_kind, actor: row.actor_id, details: row.details_json ? JSON.parse(row.details_json) as Json : null,
      state, game: isObj(state.game) ? state.game : {},
    };
  });
}

const isBot = (id: string) => id.startsWith('bot-');
const seatsOf = (row: Row) => list(row.game.seats).filter(isObj);
const inner = (game: Obj) => isObj(game.state) ? game.state : game;
const phaseOf = (game: Obj) => String(inner(game).phase ?? inner(game).turnPhase ?? inner(game).currentPhase ?? 'unknown');
const over = (row: Row) => row.state.status === 'finished';

/** Player names are private: everything printed uses H1, H2 (humans) and B1, B2 (bots) in seat order. */
function labeller(rows: Row[]) {
  const labels = new Map<string, string>();
  const names = new Map<string, string>();
  let humans = 0;
  let bots = 0;
  for (const row of rows) {
    for (const player of [...seatsOf(row), ...list(row.state.players).filter(isObj)]) {
      const id = String(player.id);
      if (!labels.has(id)) labels.set(id, isBot(id) ? `B${++bots}` : `H${++humans}`);
      if (typeof player.name === 'string' && player.name) names.set(player.name, labels.get(id)!);
    }
  }
  const words = [...labels, ...names].sort(([a], [b]) => b.length - a.length);
  const pattern = words.length ? new RegExp(words.map(([word]) =>
    `(?<![\\w-])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`).join('|'), 'g') : null;
  const lookup = new Map(words);
  return {
    id: (id: string | null) => id === null ? '-' : labels.get(id) ?? '?',
    text: (text: string) => pattern ? text.replace(pattern, (word) => lookup.get(word) ?? word) : text,
  };
}

// Loaded only for reports, so the other commands work without built packages.
let gameRecovery: typeof GameRecovery;

/** Load a saved state through the real engine: checks it is valid, and gives the view players saw. */
function viewOf(row: Row): Obj {
  const codec = gameRecovery(row.state.gameId);
  if (!codec) throw new Error('unknown game');
  const engine = codec.decode(structuredClone(row.game)).engine as { view?: () => unknown; getSpectatorView?: () => unknown };
  const view = engine.view ? engine.view() : engine.getSpectatorView?.();
  return isObj(view) ? view : {};
}

/** Winner ids, or null when the game has no individual winner (co-op, or not recorded). */
function winnersOf(view: Obj): string[] | null {
  if (Array.isArray(view.winnerIds)) return view.winnerIds.map(String);
  const winner = view.winnerId ?? (isObj(view.winner) ? view.winner.id : view.winner);
  if (typeof winner === 'string') return [winner];
  const players = list(view.players).filter(isObj);
  if (typeof view.winningTeam === 'number') return players.filter((p) => p.team === view.winningTeam).map((p) => String(p.id));
  const scores = list(view.scores).filter(isObj)
    .map((entry) => ({ id: String(entry.playerId ?? entry.id), total: Number(entry.total ?? entry.points) }))
    .filter(({ total }) => Number.isFinite(total));
  if (scores.length) return scores.filter(({ total }) => total === Math.max(...scores.map((s) => s.total))).map(({ id }) => id);
  // Word Split reports only scores. Co-op games have an outcome instead of a winner.
  const best = Math.max(...players.map((p) => Number(p.score)));
  return outcomeOf(view) === null && Number.isFinite(best) ? players.filter((p) => p.score === best).map((p) => String(p.id)) : null;
}

/** The shared result of a co-op game. */
function outcomeOf(view: Obj) {
  if (typeof view.won === 'boolean') return view.won ? 'won' : 'lost';
  return typeof view.outcome === 'string' ? view.outcome : null;
}

/** Counters and timers that move even when nothing has really changed. */
const VOLATILE = /^(log|gameLog|seq|\w+Seq|pendingAt|botTurn|botAt|phaseAt|revealAt|deadlineAt|deadline|connected)$/;
const COUNTER = /^(turn|turnNumber|turnRolls|rollId)$/;
function core(value: Json, counters: boolean): Json {
  if (Array.isArray(value)) return value.map((item) => core(item, counters));
  if (!isObj(value)) return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key, item]) => !VOLATILE.test(key) && !(counters && COUNTER.test(key) && typeof item === 'number'))
    .map(([key, item]) => [key, core(item, counters)]));
}
const hash = (value: Json) => createHash('sha1').update(JSON.stringify(value)).digest('base64');

/** When the next automated step was due, if one was scheduled. */
function dueAt(game: Obj): number | null {
  const due = [game.pendingAt, isObj(game.botTurn) ? game.botTurn.due : null, game.revealAt, game.botAt]
    .filter((value): value is number => typeof value === 'number');
  return due.length ? Math.min(...due) : null;
}

const MOVES = new Set(['player-move', 'bot-move', 'stand-in-move']);
const PRESENCE = new Set(['seat-disconnected', 'player-connected', 'seat-reconnected', 'seat-removed', 'player-removed', 'host-handoff']);
const CLOSING = new Set(['room-closed', 'return-to-lobby']);

/** "declare:tax", "raise", "roll": enough to compare habits without listing every card. */
function moveName(details: Json) {
  if (!isObj(details)) return typeof details === 'string' ? details : 'unrecorded';
  const type = typeof details.type === 'string' ? details.type : Object.keys(details).sort().join('+') || 'unrecorded';
  const detail = ['action', 'character', 'choice', 'source'].map((key) => details[key]).find((value) => typeof value === 'string');
  return detail ? `${type}:${String(detail)}` : type;
}

// ---------------------------------------------------------------- report

interface Finding { check: string; game: string; match: string; revision: number; note: string }
interface GameStats {
  matches: number; finished: number; humanSeats: number; botSeats: number; activeMs: number[]; events: { match: string; n: number }[];
  screen: number; rooms: Map<string, number>; quitPhases: Map<string, number>; outcomes: Map<string, number>;
  mixed: number; botWins: number; botExpected: number; seatWins: Map<number, number>; seatExpected: Map<number, number>;
  botMoves: Map<string, number>; humanMoves: Map<string, number>; standIns: number;
}
const newStats = (): GameStats => ({
  matches: 0, finished: 0, humanSeats: 0, botSeats: 0, activeMs: [], events: [], screen: 0, rooms: new Map(), quitPhases: new Map(),
  outcomes: new Map(), mixed: 0, botWins: 0, botExpected: 0, seatWins: new Map(), seatExpected: new Map(),
  botMoves: new Map(), humanMoves: new Map(), standIns: 0,
});

function inspect(rows: Row[], pulledAt: number, stats: GameStats, findings: Finding[]) {
  const game = String(rows[0].state.gameId);
  const match = rows[0].matchId.slice(0, 8);
  const add = (check: string, revision: number, note: string) => findings.push({ check, game, match, revision, note });
  const seen = new Map<string, { n: number; first: number }>();
  let lastView: Obj | null = null;
  let previous: Row | null = null;
  let previousCore = '';
  let activeMs = 0;
  let restoreFailed = false;
  let loopReported = false;

  for (const row of rows) {
    if (row.revision !== (previous?.revision ?? 0) + 1) add('missing-revisions', row.revision, `jumps from ${previous?.revision ?? 'nothing'}`);
    try { lastView = viewOf(row); } catch (error) {
      if (!restoreFailed) add('engine-rejects-state', row.revision, `${row.kind}: ${(error as Error).message.slice(0, 80)} (build ${row.build.slice(0, 7)})`);
      restoreFailed = true;
      lastView = null;
    }
    const now = hash(core(row.game, false));
    if (previous) {
      activeMs += Math.min(row.at - previous.at, 120_000);
      const due = dueAt(previous.game);
      const present = seatsOf(previous).some((seat) => !isBot(String(seat.id)) && seat.connected !== false);
      if (due !== null && present && !PRESENCE.has(previous.kind) && row.at - due > 5000 && row.build === previous.build) {
        add('late-automatic-step', row.revision, `${((row.at - due) / 1000).toFixed(0)}s after it was due, in ${phaseOf(previous.game)}, ended by ${row.kind}`);
      }
      if (over(previous) && !PRESENCE.has(row.kind) && !CLOSING.has(row.kind)) add('change-after-game-over', row.revision, row.kind);
      if (MOVES.has(row.kind) && now === previousCore) add('move-changed-nothing', row.revision, `${row.kind} ${moveName(row.details)}`);
    }
    if (row.kind === 'bot-timeout') add('bot-timeout', row.revision, 'the bot ran out of time');
    if (MOVES.has(row.kind)) {
      const loop = hash(core(row.game, true));
      const entry = seen.get(loop) ?? { n: 0, first: row.revision };
      seen.set(loop, { ...entry, n: ++entry.n });
      if (entry.n === 5 && !loopReported) { add('repeating-state', row.revision, `same position 5 times since revision ${entry.first}`); loopReported = true; }
      if (row.kind === 'bot-move') count(stats.botMoves, moveName(row.details));
      if (row.kind === 'player-move') count(stats.humanMoves, moveName(row.details));
      if (row.kind === 'stand-in-move') stats.standIns++;
    }
    for (const seat of [...seatsOf(row), ...list(inner(row.game).players).filter(isObj)]) {
      const bad = Object.entries(seat).find(([key, value]) => /^(coins|lives|chips|tokens|cards?|cardCount|diceCount)$/.test(key) && typeof value === 'number' && value < 0);
      if (bad && !findings.some((f) => f.match === match && f.check === 'negative-count')) add('negative-count', row.revision, `${bad[0]} = ${String(bad[1])}`);
    }
    previous = row;
    previousCore = now;
  }

  const first = rows[0];
  const last = rows[rows.length - 1];
  const seats = seatsOf(first).map((seat) => String(seat.id));
  const bots = seats.filter(isBot).length;
  stats.matches++;
  stats.humanSeats += seats.length - bots;
  stats.botSeats += bots;
  stats.activeMs.push(activeMs);
  stats.events.push({ match, n: rows.length });
  if (first.state.sharedScreen === true) stats.screen++;
  count(stats.rooms, `${first.roomCode}:${String(first.state.createdAt)}`);

  const due = dueAt(last.game);
  if (!over(last) && !CLOSING.has(last.kind) && due !== null && pulledAt - due > 60_000 &&
      seatsOf(last).some((seat) => !isBot(String(seat.id)) && seat.connected !== false)) {
    add('left-hanging', last.revision, `a step was due ${minutes(pulledAt - due)} min before the pull and never happened`);
  }
  if (!over(last)) {
    count(stats.quitPhases, phaseOf(last.game));
    return;
  }
  stats.finished++;
  if (!lastView) return;
  const outcome = outcomeOf(lastView);
  if (outcome) count(stats.outcomes, outcome);
  const winners = winnersOf(lastView);
  if (!winners) return;
  if (!winners.length) { add('finished-without-winner', last.revision, 'game over, but no winner'); return; }
  // Ties share one win. Expected wins assume every seat is equally strong.
  seats.forEach((id, seat) => {
    count(stats.seatExpected, seat, winners.length > 1 ? 0 : 1 / seats.length);
    if (winners.length === 1 && winners[0] === id) count(stats.seatWins, seat);
  });
  if (bots && bots < seats.length) {
    stats.mixed++;
    stats.botWins += winners.filter(isBot).length / winners.length;
    stats.botExpected += bots / seats.length;
  }
}

async function report() {
  const db = open();
  ({ gameRecovery } = await import('../../../../apps/parlor/src/lib/server/db/gameRecovery.js'));
  const hasPull = db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'pull'").get();
  const newest = db.prepare('SELECT min(committed_at_ms) AS first, max(committed_at_ms) AS last, count(*) AS rows FROM room_snapshot_history')
    .get() as { first: number | null; last: number | null; rows: number };
  if (!newest.rows) { console.log('The audit history is empty.'); return; }
  const pulledAt = hasPull ? (db.prepare('SELECT pulled_at_ms AS at FROM pull').get() as { at: number }).at : newest.last!;
  const matches = db.prepare('SELECT match_id AS id FROM room_snapshot_history GROUP BY match_id ORDER BY min(committed_at_ms)').all() as { id: string }[];
  const games = new Map<string, GameStats>();
  const findings: Finding[] = [];
  const hours = new Map<number, number>();
  const builds = new Set<string>();
  let tests = 0;

  for (const { id } of matches) {
    const rows = readMatch(db, id);
    const game = String(rows[0].state.gameId);
    if (flags.game && flags.game !== game) continue;
    const isTest = list(rows[0].state.players).some((player) => isObj(player) && /^deploy test$/i.test(String(player.name)));
    if (isTest && !flags['include-tests']) { tests++; continue; }
    if (!games.has(game)) games.set(game, newStats());
    rows.forEach((row) => builds.add(row.build.slice(0, 7)));
    count(hours, new Date(rows[0].at).getHours());
    inspect(rows, pulledAt, games.get(game)!, findings);
  }

  const ranked = [...games].sort(([, a], [, b]) => b.matches - a.matches || b.humanSeats - a.humanSeats);
  const total = ranked.reduce((sum, [, s]) => sum + s.matches, 0);
  for (const [game, stats] of ranked) {
    const usual = median(stats.events.map(({ n }) => n));
    if (stats.events.length < 5) continue;
    for (const { match, n } of stats.events) if (n > usual * 3) findings.push({ check: 'unusually-long', game, match, revision: n, note: `${n} events; the median is ${usual}` });
  }

  console.log(`# Parlor audit\n\n${total} matches, ${newest.rows} events, ${new Date(newest.first!).toLocaleString()} to ${new Date(newest.last!).toLocaleString()}.`);
  console.log(`Pulled ${new Date(pulledAt).toLocaleString()}. Builds: ${[...builds].join(', ') || 'none'}.${tests ? ` Skipped ${tests} deploy-test match${tests > 1 ? 'es' : ''}.` : ''}`);
  if (!total) return;

  console.log('\n## Popularity\n');
  console.log(table(['Game', 'Matches', 'Finished', 'Human seats', 'Bot seats', 'Median active min', 'Total active hours', 'Rematches', 'Shared screen', 'Unfinished: last phase'],
    ranked.map(([game, s]) => [game, s.matches, pct(s.finished, s.matches), s.humanSeats, s.botSeats, minutes(median(s.activeMs)),
      (s.activeMs.reduce((a, b) => a + b, 0) / 3_600_000).toFixed(1), [...s.rooms.values()].reduce((sum, n) => sum + n - 1, 0), s.screen,
      [...s.quitPhases].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([phase, n]) => `${phase} ×${n}`).join(', ') || '–'])));
  console.log(`\nMatches by local start hour: ${[...hours].sort(([a], [b]) => a - b).map(([hour, n]) => `${hour}h ×${n}`).join(', ')}`);

  console.log('\n## Bots\n\n"Expected" is the bots\' share of seats. Only finished matches with both humans and bots count.\n');
  console.log(table(['Game', 'Mixed matches', 'Bot wins', 'Expected', 'Stand-in moves', 'Wins by seat (expected)', 'Outcomes'],
    ranked.map(([game, s]) => [game, s.mixed, s.mixed ? s.botWins.toFixed(1) : '–', s.mixed ? s.botExpected.toFixed(1) : '–', s.standIns,
      [...s.seatExpected].map(([seat, expected]) => `${s.seatWins.get(seat) ?? 0} (${expected.toFixed(1)})`).join(', ') || '–',
      [...s.outcomes].map(([outcome, n]) => `${outcome} ×${n}`).join(', ') || '–'])));

  console.log('\n### Move mix, bots vs humans\n');
  const mix = (moves: Map<string, number>) => {
    const all = [...moves.values()].reduce((a, b) => a + b, 0);
    return all ? `${all}: ${[...moves].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, n]) => `${name} ${pct(n, all)}`).join(', ')}` : '–';
  };
  console.log(table(['Game', 'Bot moves', 'Human moves'], ranked.map(([game, s]) => [game, mix(s.botMoves), mix(s.humanMoves)])));

  console.log('\n## Leads\n\nThese are places to look, not confirmed bugs.\n');
  const quarantined = db.prepare('SELECT reason, count(*) AS n FROM quarantined_room_snapshots GROUP BY reason').all() as { reason: string; n: number }[];
  if (quarantined.length) console.log(`Quarantined rooms: ${quarantined.map(({ reason, n }) => `${reason} ×${n}`).join(', ')}\n`);
  const grouped = new Map<string, Finding[]>();
  for (const finding of findings) grouped.set(`${finding.check}|${finding.game}`, [...grouped.get(`${finding.check}|${finding.game}`) ?? [], finding]);
  if (!grouped.size) { console.log('Nothing stood out.'); return; }
  console.log(table(['Check', 'Game', 'Count', 'Examples (match @ revision: note)'], [...grouped].sort(([a], [b]) => a.localeCompare(b)).map(([key, all]) =>
    [...key.split('|'), all.length, all.slice(0, Number(flags.limit ?? 3)).map((f) => `${f.match} @ ${f.revision}: ${f.note}`).join('; ')])));
}

// ---------------------------------------------------------------- one match

function findMatch(db: BetterSqlite.Database, prefix: string | undefined) {
  if (!prefix) throw new Error('Give a match id, or the start of one.');
  const found = db.prepare('SELECT DISTINCT match_id AS id FROM room_snapshot_history WHERE substr(match_id, 1, ?) = ?').all(prefix.length, prefix) as { id: string }[];
  if (found.length !== 1) throw new Error(`${found.length} matches start with "${prefix}".`);
  return readMatch(db, found[0].id);
}

type Label = (text: string) => string;
function changes(before: Json | undefined, after: Json | undefined, path: string, out: string[], label: Label) {
  if (JSON.stringify(before) === JSON.stringify(after)) return;
  if (isObj(before) && isObj(after)) {
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) if (!VOLATILE.test(key)) changes(before[key], after[key], path ? `${path}.${key}` : key, out, label);
  } else if (Array.isArray(before) && Array.isArray(after) && before.length === after.length && before.some((item) => isObj(item))) {
    before.forEach((item, at) => changes(item, after[at], `${path}[${at}]`, out, label));
  } else out.push(label(`${path}: `) + `${brief(before, label)} → ${brief(after, label)}`);
}
/** Replaces names before shortening, so a cut-off name or id can't slip through. */
const brief = (value: Json | undefined, label: Label) => {
  const text = label(JSON.stringify(value) ?? 'missing');
  return text.length > 160 ? `${text.slice(0, 157)}...` : text;
};

function timeline(prefix: string | undefined) {
  const rows = findMatch(open(), prefix);
  const who = labeller(rows);
  const from = Number(flags.from ?? 1);
  const to = Number(flags.to ?? Infinity);
  console.log(`${String(rows[0].state.gameId)} ${rows[0].matchId}, seats: ${seatsOf(rows[0]).map((seat) => who.id(String(seat.id))).join(', ')}`);
  rows.forEach((row, at) => {
    if (row.revision < from || row.revision > to || (flags.actor && who.id(row.actor) !== flags.actor)) return;
    const diff: string[] = [];
    if (at) changes(rows[at - 1].game, row.game, '', diff, who.text);
    console.log(`\n#${row.revision} +${((row.at - rows[0].at) / 1000).toFixed(1)}s ${row.kind} ${who.id(row.actor)} ${row.details === null ? '' : brief(row.details, who.text)}`);
    for (const line of diff.slice(0, 14)) console.log(`    ${line}`);
    if (diff.length > 14) console.log(`    …and ${diff.length - 14} more`);
  });
}

function state(prefix: string | undefined, revision: string | undefined) {
  const rows = findMatch(open(), prefix);
  const row = rows.find((entry) => entry.revision === Number(revision));
  if (!row) throw new Error(`No revision ${revision}; the match has 1 to ${rows[rows.length - 1].revision}.`);
  const who = labeller(rows);
  console.log(who.text(JSON.stringify({ kind: row.kind, actor: row.actor, details: row.details, houseRules: row.state.houseRules ?? null, game: row.game }, null, 1)));
}

const [command, ...args] = positionals;
try {
  if (command === 'pull') await pull();
  else if (command === 'report') await report();
  else if (command === 'timeline') timeline(args[0]);
  else if (command === 'state') state(args[0], args[1]);
  else throw new Error('Commands: pull, report, timeline <match>, state <match> <revision>. See SKILL.md.');
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
