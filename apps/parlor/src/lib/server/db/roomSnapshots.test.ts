import { LiarsDiceEngine, createPlayer as createLiarsDicePlayer } from '@parlor/liars-dice/server-definition';
import { BootyDiceEngine, createPlayer as createBootyDicePlayer } from '@parlor/booty-dice/server-definition';
import { QuixxEngine } from '@parlor/quixx/server-definition';
import { KingsCornerEngine } from '@parlor/kings-corner/server-definition';
import { CrazyEightsEngine } from '@parlor/crazy-eights/server-definition';
import { CoupEngine } from '@parlor/coup/server-definition';
import { SignalRelayEngine } from '@parlor/signal-relay/server-definition';
import { CouncilLedgerEngine } from '@parlor/council-ledger/server-definition';
import { TheMindEngine } from '@parlor/the-mind/server-definition';
import { PresidentEngine } from '@parlor/president/server-definition';
import { FaultLineEngine } from '@parlor/fault-line/server-definition';
import { CipherPostEngine } from '@parlor/cipher-post/server-definition';
import { NightMarketEngine } from '@parlor/night-market/server-definition';
import { SushiGoEngine } from '@parlor/sushi-go/server-definition';
import { LoveLetterEngine } from '@parlor/love-letter/server-definition';
import { SkullEngine } from '@parlor/skull/server-definition';
import { GolfEngine } from '@parlor/golf/server-definition';
import { GinEngine } from '@parlor/gin-rummy/server-definition';
import { HarborDiceEngine } from '@parlor/harbor-dice/server-definition';
import { RidgeRunEngine } from '@parlor/ridge-run/server-definition';
import { DotsAndBoxesEngine } from '@parlor/dots-and-boxes/server-definition';
import { CantStopEngine } from '@parlor/cant-stop/server-definition';
import { YahtzeeEngine } from '@parlor/yahtzee/server-definition';
import { FarkleEngine } from '@parlor/farkle/server-definition';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { Server } from 'socket.io';
import { io, type Socket } from 'socket.io-client';
import { expect, it, vi } from 'vitest';
import { heartsDefinition, HeartsEngine } from '@parlor/hearts/server-definition';
import { OhHellEngine } from '@parlor/oh-hell/server-definition';
import { SpadesEngine } from '@parlor/spades/server-definition';
import { EuchreEngine } from '@parlor/euchre/server-definition';
import { BoggleEngine } from '@parlor/boggle/server-definition';
import { wordSplitDefinition, WordSplitEngine } from '@parlor/word-split/server-definition';
import type { GameAction, GameClientEvents, ServerToClientEvents } from '@parlor/game-types';
import { RoomManager, type AppServer } from '@parlor/multiplayer';
import { setupParlorSocketHandlers } from '../socketServer.js';
import { catalog } from '../../games/catalog.js';
import { gameRecovery } from './gameRecovery.js';
import { openRoomSnapshots, restoreRooms } from './roomSnapshots.js';

const migrations = fileURLToPath(new URL('../../../../drizzle', import.meta.url));

async function start(path: string, rooms = new RoomManager()) {
  const store = openRoomSnapshots(path, migrations, 'test-build');
  rooms.persistence = store;
  const http = createServer();
  const server: AppServer = new Server(http);
  restoreRooms(store, rooms, server);
  setupParlorSocketHandlers(server, rooms);
  await new Promise<void>((resolve, reject) => {
    http.once('error', reject);
    http.listen(0, '127.0.0.1', resolve);
  });
  const address = http.address();
  if (!address || typeof address === 'string') throw new Error('Expected TCP address');
  const { port } = address;
  const sockets: Socket<ServerToClientEvents, GameClientEvents>[] = [];
  async function connect() {
    const socket: Socket<ServerToClientEvents, GameClientEvents> = io(
      `http://127.0.0.1:${port}`, { reconnection: false },
    );
    sockets.push(socket);
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('connect_error', reject);
    });
    return socket;
  }
  return {
    rooms, store, socket: await connect(), connect,
    async close() {
      rooms.drain();
      for (const socket of sockets) socket.close();
      await server.close();
      store.close();
    },
  };
}

it('restores a committed pass and its pending bot work through a new Socket.IO server', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'parlor-hearts-'));
  const path = join(directory, 'parlor.sqlite');
  const audit = new Database(path);


  let app: Awaited<ReturnType<typeof start>> | undefined;
  try {
    app = await start(path);
    const seat = await app.socket.timeout(1000).emitWithAck('lobby:create', 'Host');
    if (!seat) throw new Error('Expected a host seat');
    expect(await app.socket.timeout(1000).emitWithAck('lobby:selectGame', 'hearts')).toBe(true);
    for (let i = 0; i < 3; i++) {
      expect(await app.socket.timeout(1000).emitWithAck('lobby:addBot')).toBe(true);
    }
    expect(await app.socket.timeout(1000).emitWithAck('lobby:startGame')).toBe(true);
    const engine = heartsDefinition.typed.getState(app.rooms, seat.roomCode)!;
    const before = engine.view(seat.playerId);
    const cards = before.myHand.slice(0, 3);
    expect(await app.socket.timeout(1000).emitWithAck('game:action', { type: 'pass-cards', cards }))
      .toEqual({ ok: true });
    await app.close();
    app = undefined;
    // The pilot predated the game ID, shared screens, play history and hand log.
    audit.exec(`UPDATE room_snapshots SET snapshot_json = json_remove(snapshot_json,
      '$.gameId', '$.sharedScreen', '$.playHistory', '$.game.hands', '$.game.log', '$.game.seq', '$.players[0].tone')`);

    app = await start(path);
    const view = new Promise<Parameters<ServerToClientEvents['game:state']>[0]>((resolve) => {
      app!.socket.once('game:state', resolve);
    });
    expect(await app.socket.timeout(1000).emitWithAck('player:reconnect', seat.roomCode, seat.playerId, seat.reconnectToken))
      .toBe(true);
    const restored = await view;
    expect(restored.gameId).toBe('hearts');
    if (restored.gameId !== 'hearts') throw new Error('Expected Hearts view');
    expect(restored.view.myHand).toEqual(before.myHand);
    expect(restored.view.canPass).toBe(false);
    expect(await app.socket.timeout(1000).emitWithAck('player:reconnect', seat.roomCode, seat.playerId, seat.reconnectToken))
      .toBe(true);
    await expect.poll(() => (audit.prepare(
      "SELECT count(*) AS count FROM room_snapshot_history WHERE event_kind = 'bot-move' AND json_extract(details_json, '$.type') = 'pass-cards'",
    ).get() as { count: number }).count, { timeout: 3500 }).toBe(3);

    const table = heartsDefinition.typed.getState(app.rooms, seat.roomCode)!;
    await expect.poll(() => table.view().activePlayerId, { timeout: 3500 }).toBe(seat.playerId);
    const [card] = table.view(seat.playerId).playableCards;
    expect(await app.socket.timeout(1000).emitWithAck('game:action', { type: 'play-card', card }))
      .toEqual({ ok: true });
    await expect.poll(() => table.currentPhase, { timeout: 3500 }).toBe('trick-won');
    const revealCount = () => (audit.prepare(
      "SELECT count(*) AS count FROM room_snapshot_history WHERE event_kind = 'reveal'",
    ).get() as { count: number }).count;
    expect(revealCount()).toBe(0);
    await app.close();
    app = undefined;
    app = await start(path);
    expect(await app.socket.timeout(1000).emitWithAck('player:reconnect', seat.roomCode, seat.playerId, seat.reconnectToken))
      .toBe(true);
    await expect.poll(revealCount, { timeout: 3500 }).toBe(1);
    expect(heartsDefinition.typed.getState(app.rooms, seat.roomCode)?.view().trickNumber).toBe(2);

    const history = audit.prepare('SELECT state_json, event_kind FROM room_snapshot_history ORDER BY revision').all();
    expect(history).toEqual(expect.arrayContaining([
      expect.objectContaining({ event_kind: 'initial-deal' }),
      expect.objectContaining({ event_kind: 'player-move' }),
    ]));
    expect(JSON.stringify(history)).not.toContain(seat.reconnectToken);
    const current = audit.prepare('SELECT revision, match_id FROM room_snapshots').get();
    const persisted = app.rooms.getRoom(seat.roomCode)!;
    audit.exec(`CREATE TRIGGER fail_history BEFORE INSERT ON room_snapshot_history
      BEGIN SELECT RAISE(ABORT, 'audit write failed'); END`);
    expect(() => app!.store.save(persisted, { kind: 'test-failure' })).toThrow();
    expect(audit.prepare('SELECT revision, match_id FROM room_snapshots').get()).toEqual(current);
    audit.exec('DROP TRIGGER fail_history');
    const competitors = openRoomSnapshots(path, migrations, 'competing-build');
    try {
      competitors.loadAll();
      app.store.save(persisted, { kind: 'test-commit' });
      expect(() => competitors.save(persisted, { kind: 'stale' })).toThrow('Stale room snapshot');
    } finally {
      competitors.close();
    }
    app.store.save(persisted, { kind: 'initial-deal' });
    expect(audit.prepare('SELECT count(DISTINCT match_id) AS count FROM room_snapshot_history').get())
      .toEqual({ count: 2 });
    app.rooms.resetGame(seat.roomCode);
    expect(app.store.loadAll()).toEqual([]);
    expect(audit.prepare('SELECT * FROM room_snapshot_history').all().length).toBeGreaterThan(0);
    app.store.prune(Date.now() + 15 * 24 * 60 * 60 * 1000);
    expect(audit.prepare('SELECT * FROM room_snapshot_history').all()).toEqual([]);
  } finally {
    await app?.close();
    audit.close();
    rmSync(directory, { recursive: true, force: true });
  }
}, 12000);

it.each([
  ['spades', false], ['euchre', false], ['oh-hell', false], ['spades', true], ['euchre', true],
] as const)('restores %s private views and resumes a pending bot action (legacy %s)', async (gameId, legacy) => {
  const directory = mkdtempSync(join(tmpdir(), `parlor-${gameId}-`));
  const path = join(directory, 'parlor.sqlite');
  const audit = new Database(path);
  let app: Awaited<ReturnType<typeof start>> | undefined;
  try {
    app = await start(path);
    const seat = await app.socket.timeout(1000).emitWithAck('lobby:create', 'Host');
    if (!seat) throw new Error('Expected a host seat');
    expect(await app.socket.timeout(1000).emitWithAck('lobby:selectGame', gameId)).toBe(true);
    for (let i = 0; i < 3; i++) {
      expect(await app.socket.timeout(1000).emitWithAck('lobby:addBot')).toBe(true);
    }
    const initial = new Promise<Parameters<ServerToClientEvents['game:state']>[0]>((resolve) => {
      app!.socket.once('game:state', resolve);
    });
    expect(await app.socket.timeout(1000).emitWithAck('lobby:startGame')).toBe(true);
    const before = await initial;
    if (before.gameId !== gameId) throw new Error(`Expected ${gameId} view`);
    await app.close();
    app = undefined;
    if (legacy) {
      audit.exec(`UPDATE room_snapshots SET snapshot_json = json_remove(snapshot_json,
        '$.sharedScreen', '$.playHistory', '$.game.hands', '$.game.log', '$.game.seq')`);
    }

    app = await start(path);
    const restored = new Promise<Parameters<ServerToClientEvents['game:state']>[0]>((resolve) => {
      app!.socket.once('game:state', resolve);
    });
    expect(await app.socket.timeout(1000).emitWithAck('player:reconnect', seat.roomCode, seat.playerId, seat.reconnectToken))
      .toBe(true);
    const after = await restored;
    if (after.gameId !== gameId) throw new Error(`Expected restored ${gameId} view`);
    expect(after.view.myHand).toEqual(before.view.myHand);
    expect(after.view.phase).toBe(before.view.phase);
    expect(after.view.activePlayerId).toBe(before.view.activePlayerId);
    expect(after.view.players).toEqual(before.view.players);
    expect(before.view.log).not.toEqual([]);
    expect(after.view.log).toEqual(legacy ? [] : before.view.log);
    expect(app.rooms.getRoom(seat.roomCode)?.playHistory).toEqual([gameId]);
    const firstBotMove = audit.prepare(`
      SELECT actor_id, state_json, details_json FROM room_snapshot_history
      WHERE event_kind = 'bot-move' ORDER BY revision LIMIT 1
    `);
    await expect.poll(() => firstBotMove.get()).toMatchObject({
      actor_id: before.view.activePlayerId,
      state_json: expect.stringContaining(`"gameId":"${gameId}"`),
      details_json: expect.stringContaining('"type"'),
    });

    await app.close();
    app = undefined;
    app = await start(path);
    expect(await app.socket.timeout(1000).emitWithAck('player:reconnect', seat.roomCode, seat.playerId, seat.reconnectToken))
      .toBe(true);
    const duplicate = audit.prepare(`
      SELECT count(*) AS count FROM room_snapshot_history
      WHERE event_kind = 'bot-move' AND actor_id = ? AND details_json = ?
    `);
    const committed = firstBotMove.get() as { actor_id: string; details_json: string };
    expect(duplicate.get(committed.actor_id, committed.details_json)).toEqual({ count: 1 });
  } finally {
    await app?.close();
    audit.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

it.each(['boggle', 'word-split'] as const)('restores the %s deadline and scores the expired round once', async (gameId) => {
  const directory = mkdtempSync(join(tmpdir(), `parlor-${gameId}-`));
  const path = join(directory, 'parlor.sqlite');
  const audit = new Database(path);
  let app: Awaited<ReturnType<typeof start>> | undefined;
  try {
    app = await start(path);
    const seat = await app.socket.timeout(1000).emitWithAck('lobby:create', 'Host');
    if (!seat) throw new Error('Expected a host seat');
    expect(await app.socket.timeout(1000).emitWithAck('lobby:selectGame', gameId)).toBe(true);
    const guest = await app.connect();
    expect(await guest.timeout(1000).emitWithAck('lobby:join', seat.roomCode, 'Guest')).toMatchObject({ success: true });
    expect(await guest.timeout(1000).emitWithAck('lobby:ready', true)).toBe(true);
    expect(await app.socket.timeout(1000).emitWithAck('lobby:startGame')).toBe(true);
    expect(await app.socket.timeout(1000).emitWithAck('game:action', gameId === 'boggle'
      ? { type: 'done', round: 1, done: true }
      : { type: 'finish', round: 1 })).toEqual({ ok: true });
    await app.close();
    app = undefined;
    audit.prepare("UPDATE room_snapshots SET snapshot_json = json_set(snapshot_json, '$.game.deadline', ?)").run(Date.now() - 1);

    app = await start(path);
    const deadlineCount = () => audit.prepare(
      "SELECT count(*) AS count FROM room_snapshot_history WHERE event_kind = 'deadline'",
    ).get();
    expect(deadlineCount()).toEqual({ count: 0 });
    expect(await app.socket.timeout(1000).emitWithAck('player:reconnect', seat.roomCode, seat.playerId, seat.reconnectToken))
      .toBe(true);
    await expect.poll(deadlineCount).toEqual({ count: 1 });
    expect(audit.prepare(`SELECT json_extract(state_json, '$.game.phase') AS phase
      FROM room_snapshot_history WHERE event_kind = 'deadline'`).get()).toEqual({ phase: 'reveal' });
    await app.close();
    app = undefined;
    app = await start(path);
    expect(await app.socket.timeout(1000).emitWithAck('player:reconnect', seat.roomCode, seat.playerId, seat.reconnectToken))
      .toBe(true);
    expect(deadlineCount()).toEqual({ count: 1 });
    if (gameId === 'word-split') {
      expect(wordSplitDefinition.typed.getState(app.rooms, seat.roomCode)?.view().rounds).toHaveLength(1);
    }
  } finally {
    await app?.close();
    audit.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

it('registers restart recovery for every game in the catalog', () => {
  for (const game of catalog) expect(gameRecovery(game.id)?.meta.id).toBe(game.id);
});

const seats = ['a', 'b', 'c', 'd'].map((id) => ({ id, name: id, bot: false }));

it.each([
  ['farkle', new FarkleEngine(seats)],
  ['yahtzee', new YahtzeeEngine(seats)],
  ['cant-stop', new CantStopEngine(seats)],
  ['dots-and-boxes', new DotsAndBoxesEngine(seats)],
  ['ridge-run', new RidgeRunEngine(seats)],
  ['harbor-dice', new HarborDiceEngine(seats)],
  ['gin-rummy', new GinEngine(seats.slice(0, 2))],
  ['golf', new GolfEngine(seats)],
  ['skull', new SkullEngine(seats)],
  ['love-letter', new LoveLetterEngine(seats)],
  ['sushi-go', new SushiGoEngine(seats)],
  ['night-market', new NightMarketEngine(seats)],
  ['cipher-post', new CipherPostEngine(seats)],
  ['fault-line', new FaultLineEngine(seats)],
  ['president', new PresidentEngine(seats)],
  ['the-mind', new TheMindEngine(seats)],
  ['council-ledger', new CouncilLedgerEngine(seats)],
  ['signal-relay', new SignalRelayEngine(seats)],
  ['coup', new CoupEngine(seats)],
  ['quixx', new QuixxEngine(seats.map(p => ({ ...p, isBot: false })), 'TEST')],
  ['booty-dice', new BootyDiceEngine(seats.map(p => createBootyDicePlayer(p.id, p.name)), 'TEST')],
  ['liars-dice', new LiarsDiceEngine(seats.map(p => createLiarsDicePlayer(p.id, p.name)), 'TEST')],
  ['crazy-eights', new CrazyEightsEngine(seats, 'TEST')],
  ['kings-corner', new KingsCornerEngine(seats, 'TEST')],
  ['hearts', new HeartsEngine(seats)],
  ['spades', new SpadesEngine(seats)],
  ['euchre', new EuchreEngine(seats)],
  ['oh-hell', new OhHellEngine(seats)],
  ['boggle', new BoggleEngine(seats)],
  ['word-split', new WordSplitEngine(seats)],
] as const)('saves every %s state field, so a new one cannot be forgotten', (_, engine) => {
  // Injected dependencies are not state; the timed games save their players as seats.
  const dependencies = ['randomInt', 'random', 'now', 'diceRoller', 'actionResolver'];
  const fields = Object.keys(engine).filter((key) => !dependencies.includes(key))
    .map((key) => key === 'players' ? 'seats' : key);
  expect(Object.keys(engine.snapshot())).toEqual(expect.arrayContaining(fields));
});

it.each([
  ['hearts', HeartsEngine],
  ['spades', SpadesEngine],
  ['euchre', EuchreEngine],
  ['oh-hell', OhHellEngine],
] as const)('restores the %s score pad and move log', (_, Engine) => {
  const saved = {
    ...JSON.parse(JSON.stringify(new Engine(seats).snapshot())),
    hands: [{ round: 1 }], log: [{ seq: 7, kind: 'hand' }], seq: 7,
  };
  expect(JSON.parse(JSON.stringify(Engine.restore(saved).snapshot()))).toEqual(saved);
});

it('sends room:closed when a restored shared screen is abandoned', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'parlor-screen-'));
  const path = join(directory, 'parlor.sqlite');
  let app: Awaited<ReturnType<typeof start>> | undefined;
  try {
    app = await start(path);
    const { roomCode } = app.rooms.createScreenRoom('screen');
    expect(await app.socket.timeout(1000).emitWithAck('lobby:join', roomCode, 'Host')).toMatchObject({ success: true });
    expect(await app.socket.timeout(1000).emitWithAck('lobby:selectGame', 'oh-hell')).toBe(true);
    for (let i = 0; i < 3; i++) {
      expect(await app.socket.timeout(1000).emitWithAck('lobby:addBot')).toBe(true);
    }
    expect(await app.socket.timeout(1000).emitWithAck('lobby:startGame')).toBe(true);
    await app.close();
    app = undefined;
    app = await start(path, new RoomManager(500, undefined, undefined, 50));
    expect(app.rooms.getRoom(roomCode)).toMatchObject({ sharedScreen: true, playHistory: ['oh-hell'] });
    const closed = vi.fn();
    app.socket.on('room:closed', closed);
    expect(await app.socket.timeout(1000).emitWithAck('lobby:spectate', roomCode)).toBe(true);
    await expect.poll(() => closed.mock.calls, { timeout: 2500 }).toEqual([[roomCode]]);
    expect(app.rooms.getRoom(roomCode)).toBeUndefined();
    expect(app.store.position(roomCode)).toBeUndefined();
  } finally {
    await app?.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

it.each(['farkle', 'yahtzee'] as const)('resumes an expired %s reveal once and schedules the next bot', async (gameId) => {
  const directory = mkdtempSync(join(tmpdir(), 'parlor-dice-'));
  const path = join(directory, 'parlor.sqlite');
  const audit = new Database(path);
  let app: Awaited<ReturnType<typeof start>> | undefined;
  try {
    app = await start(path);
    const seat = await app.socket.timeout(1000).emitWithAck('lobby:create', 'Host');
    if (!seat) throw new Error('Expected a host seat');
    expect(await app.socket.timeout(1000).emitWithAck('lobby:selectGame', gameId)).toBe(true);
    expect(await app.socket.timeout(1000).emitWithAck('lobby:addBot')).toBe(true);
    expect(await app.socket.timeout(1000).emitWithAck('lobby:startGame')).toBe(true);
    await app.close();
    app = undefined;

    // Use the room's real identities and deterministic rolls to reproduce a restart mid-reveal.
    const row = audit.prepare('SELECT snapshot_json FROM room_snapshots').get() as { snapshot_json: string };
    const saved = JSON.parse(row.snapshot_json);
    const players = saved.game.seats as typeof seats;
    const host = players.findIndex(({ bot }) => !bot);
    const roll = (max: number) => max === 6 ? 0 : host;
    const engine = gameId === 'farkle' ? new FarkleEngine(players, roll) : new YahtzeeEngine(players, roll);
    engine.act(seat.playerId, { type: 'roll' });
    if (engine instanceof FarkleEngine) {
      engine.act(seat.playerId, { type: 'keep', indices: [0, 1, 2] });
      engine.act(seat.playerId, { type: 'bank' });
    } else {
      engine.act(seat.playerId, { type: 'score', category: 'ones' });
    }
    engine.pendingAt = Date.now() - 1000;
    saved.game = engine.snapshot();
    audit.prepare('UPDATE room_snapshots SET snapshot_json = ?').run(JSON.stringify(saved));
    app = await start(path);
    const restored = app.rooms.getRoom(seat.roomCode)?.gameData as typeof engine;
    engine.setConnected(seat.playerId, false);
    expect(restored.snapshot()).toEqual(engine.snapshot());
    expect(await app.socket.timeout(1000).emitWithAck('player:reconnect', seat.roomCode, seat.playerId, seat.reconnectToken))
      .toBe(true);
    const events = audit.prepare('SELECT count(*) AS n FROM room_snapshot_history WHERE event_kind = ?');
    await expect.poll(() => events.get('reveal'), { timeout: 1000 }).toEqual({ n: 1 });
    await expect.poll(() => events.get('bot-move'), { timeout: 2000 }).toEqual({ n: 1 });
    expect(events.get('reveal')).toEqual({ n: 1 });
  } finally {
    await app?.close();
    audit.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

const turnGames = [
  ['cant-stop', CantStopEngine],
  ['dots-and-boxes', DotsAndBoxesEngine],
  ['ridge-run', RidgeRunEngine],
  ['harbor-dice', HarborDiceEngine],
  ['farkle', FarkleEngine],
  ['yahtzee', YahtzeeEngine],
] as const;

it.each(turnGames)('rejects corrupt dice and deadlines in %s', (_, Engine) => {
  const saved = new Engine(seats).snapshot();
  expect(() => Engine.restore({ ...saved, dice: [7] })).toThrow(/snapshot/);
  expect(() => Engine.restore({ ...saved, pendingAt: 'later' })).toThrow(/snapshot/);
});

it.each([[3, 'first-roll', null], [1, 'game-over', 'a']] as const)(
  "resumes a Can't Stop claim after restart when %i columns win", (goal, phase, winnerId) => {
    const game = new CantStopEngine(seats, () => 0, { goal });
    game.act('a', { type: 'roll' });
    game.act('a', { type: 'place', columns: [2, 2] });
    game.act('a', { type: 'roll' });
    game.act('a', { type: 'place', columns: [2] });
    game.act('a', { type: 'stop' });
    expect(game.currentPhase).toBe('claimed');
    const saved = JSON.parse(JSON.stringify(game.snapshot()));
    const restored = CantStopEngine.restore(saved);
    expect(restored.view('a')).toEqual(game.view('a'));
    expect(restored.view().log).toEqual([{ seq: 1, kind: 'stop', playerId: 'a', rolls: 2, moved: [2], claimed: [2] }]);
    for (const broken of [
      { runners: { 7: 1 } }, { claimedBy: {} }, { turnRolls: 0 }, { seq: 5 },
      { log: [{ ...saved.log[0], playerId: 'nobody' }] }, { log: [{ ...saved.log[0], claimed: [13] }] },
      { seats: saved.seats.map((seat: object) => ({ ...seat, busts: -1 })) },
    ]) expect(() => CantStopEngine.restore({ ...saved, ...broken }), JSON.stringify(broken)).toThrow(/snapshot/);
    restored.advanceReveal();
    expect(restored.view()).toMatchObject({ phase, winnerId, claimedBy: { 2: 'a' } });
    expect(CantStopEngine.restore(restored.snapshot()).view()).toEqual(restored.view());
  });

it.each(turnGames)('round-trips every step through the final score in %s', (_, Engine) => {
  let seed = 1;
  const engine = new Engine(seats.map((seat) => ({ ...seat, bot: true })), (max) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor(seed / 0x100000000 * max);
  });
  for (let step = 0; step < 4000; step++) {
    const saved = JSON.parse(JSON.stringify(engine.snapshot()));
    const restored = Engine.restore(saved);
    expect(restored.snapshot()).toEqual(saved);
    expect(restored.view()).toEqual(engine.view());
    if (engine.currentPhase === 'game-over') return;
    if (engine.revealing) engine.advanceReveal();
    else engine.automaticMove()!();
  }
  throw new Error('Game did not finish');
});

it.each([
  ['cant-stop', /"roll"/],
  ['dots-and-boxes', /"draw"/],
  ['ridge-run', /"roll"/],
  ['harbor-dice', /"roll"/],
  ['gin-rummy', /pass-upcard|take-discard/],
  ['golf', /"reveal"/],
  ['love-letter', /"play"/],
  ['cipher-post', /"pass"/],
  ['fault-line', /"plant"/],
  ['fleet-signal', /"deploy"/],
  ['battleship', /"deploy"/],
  ['president', /"play"/],
  ['skull', /"ante"/],
  ['sushi-go', /"pick"/],
  ['night-market', /"pick"/],
] as const)('resumes the pending %s bot action after restart', async (gameId, action) => {
  const directory = mkdtempSync(join(tmpdir(), 'parlor-turn-'));
  const path = join(directory, 'parlor.sqlite');
  const audit = new Database(path);
  let app: Awaited<ReturnType<typeof start>> | undefined;
  try {
    app = await start(path);
    const seat = await app.socket.timeout(1000).emitWithAck('lobby:create', 'Host');
    if (!seat) throw new Error('Expected a host seat');
    expect(await app.socket.timeout(1000).emitWithAck('lobby:selectGame', gameId)).toBe(true);
    const bots = gameId === 'president' ? 3 : gameId === 'skull' || gameId === 'fault-line' ? 2 : 1;
    for (let i = 0; i < bots; i++) {
      expect(await app.socket.timeout(1000).emitWithAck('lobby:addBot')).toBe(true);
    }
    expect(await app.socket.timeout(1000).emitWithAck('lobby:startGame')).toBe(true);
    await app.close();
    app = undefined;

    // Let the opening bot action expire offline. Golf setup can precede a human turn.
    const row = audit.prepare('SELECT snapshot_json FROM room_snapshots').get() as { snapshot_json: string };
    const saved = JSON.parse(row.snapshot_json);
    const players = saved.game.seats as typeof seats;
    const bot = players.findIndex(({ bot }) => bot);
    if (gameId === 'love-letter' && saved.game.active !== bot) {
      const { seats, active } = saved.game;
      [seats[active].hand, seats[bot].hand] = [seats[bot].hand, seats[active].hand];
    }
    if ('active' in saved.game && gameId !== 'skull') saved.game.active = gameId === 'golf' ? 1 - bot : bot;
    if (gameId === 'gin-rummy' || gameId === 'golf') saved.game.dealer = 1 - saved.game.active;
    saved.game.pendingAt = Date.now() - 1000;
    audit.prepare('UPDATE room_snapshots SET snapshot_json = ?').run(JSON.stringify(saved));

    app = await start(path);
    const engine = app.rooms.getRoom(seat.roomCode)?.gameData;
    if (engine instanceof GinEngine) {
      expect(engine.view(seat.playerId).myHand).toEqual(saved.game.seats[1 - bot].hand);
      expect(engine.view().myHand).toEqual([]);
    } else if (engine instanceof GolfEngine) {
      expect(engine.view().players.every(({ grid }) => grid.every((card) => card === null))).toBe(true);
    }
    expect(await app.socket.timeout(1000).emitWithAck('player:reconnect', seat.roomCode, seat.playerId, seat.reconnectToken))
      .toBe(true);
    const firstMove = audit.prepare(
      "SELECT actor_id, details_json, state_json FROM room_snapshot_history WHERE event_kind = 'bot-move' ORDER BY revision LIMIT 1",
    );
    await expect.poll(() => firstMove.get(), { timeout: 500 }).toMatchObject({
      actor_id: players[bot].id,
      details_json: expect.stringMatching(action),
      state_json: expect.stringContaining('rollId' in saved.game ? '"rollId":1' : `"gameId":"${gameId}"`),
    });
  } finally {
    await app?.close();
    audit.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

it.each([
  ['president', PresidentEngine, 4],
  ['gin-rummy', GinEngine, 2],
  ['golf', GolfEngine, 5],
  ['love-letter', LoveLetterEngine, 4],
  ['sushi-go', SushiGoEngine, 5],
  ['night-market', NightMarketEngine, 5],
  ['cipher-post', CipherPostEngine, 6],
  ['fault-line', FaultLineEngine, 6],
  ['skull', SkullEngine, 4],
] as const)('restores %s cards, scores and seat views at every step', (_, Engine, count) => {
  let seed = 10;
  const players = Array.from({ length: count }, (_, i) => ({ id: String(i), name: String(i), bot: true }));
  const engine = new Engine(players, (max) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor(seed / 0x100000000 * max);
  });
  const initial = engine.snapshot();
  if ('stock' in initial) {
    expect(() => Engine.restore({ ...initial, stock: initial.stock.slice(1) })).toThrow(/snapshot/);
  }
  expect(() => Engine.restore({ ...initial, pendingAt: -1 })).toThrow(/snapshot/);
  for (let step = 0; step < 4000; step++) {
    const saved = JSON.parse(JSON.stringify(engine.snapshot()));
    const restored = Engine.restore(saved);
    expect(restored.snapshot()).toEqual(saved);
    expect(restored.view()).toEqual(engine.view());
    expect(restored.view(engine.activePlayerId)).toEqual(engine.view(engine.activePlayerId));
    if (engine.currentPhase === 'game-over') return;
    if (engine.revealing) engine.advanceReveal();
    else engine.automaticMove()!();
  }
  throw new Error('Game did not finish');
});

it('restores Priest knowledge only for the Love Letter player who looked', () => {
  const deal = new LoveLetterEngine(seats, (max) => max - 1).snapshot();
  const hand = deal.seats[deal.active].hand;
  const priest = deal.deck.indexOf(2);
  [hand[0], deal.deck[priest]] = [deal.deck[priest], hand[0]];
  const engine = LoveLetterEngine.restore(deal);
  const actor = engine.activePlayerId;
  engine.act(actor, { type: 'play', card: 2, target: 'a' });
  const saved = JSON.parse(JSON.stringify(engine.snapshot()));
  const restored = LoveLetterEngine.restore(saved);
  expect(restored.view(actor).known).toEqual([{ id: 'a', card: deal.seats[0].hand[0], source: 'priest' }]);
  expect(restored.view('b').known).toEqual([]);
  expect(restored.view().events[0].seen).toBeUndefined();
  saved.seats[deal.active].memory[0][0] = 'unknown';
  expect(() => LoveLetterEngine.restore(saved)).toThrow(/snapshot/);
});

it('keeps the blind Skull penalty in the same order across a restart', () => {
  const engine = new SkullEngine(seats, () => 0);
  for (const { id } of seats) engine.act(id, { type: 'ante', disc: id === 'b' ? 'skull' : 'flower' });
  engine.act('a', { type: 'open', amount: 4 });
  engine.act('a', { type: 'flip', targetId: 'a' });
  engine.act('a', { type: 'flip', targetId: 'b' });
  const saved = JSON.parse(JSON.stringify(engine.snapshot()));
  const restored = SkullEngine.restore(saved);
  expect(restored.view('b').penalty).toEqual({ kind: 'blind', slots: 4, challengerId: 'a' });
  expect(restored.view().penalty).toBeNull();
  expect(restored.snapshot().penaltyDiscs).toEqual(saved.penaltyDiscs);
  for (const game of [engine, restored]) game.act('b', { type: 'lose-disc', index: 2 });
  expect(restored.snapshot()).toEqual(engine.snapshot());
  expect(() => SkullEngine.restore({ ...saved, penaltyDiscs: [] })).toThrow(/snapshot/);
});

it.each(['sushi-go', 'night-market'] as const)('keeps a locked %s pick private across restart', async (gameId) => {
  const directory = mkdtempSync(join(tmpdir(), 'parlor-draft-'));
  const path = join(directory, 'parlor.sqlite');
  const audit = new Database(path);
  let app: Awaited<ReturnType<typeof start>> | undefined;
  try {
    app = await start(path);
    const host = await app.socket.timeout(1000).emitWithAck('lobby:create', 'Host');
    if (!host) throw new Error('Expected a host seat');
    expect(await app.socket.timeout(1000).emitWithAck('lobby:selectGame', gameId)).toBe(true);
    const guest = await app.connect();
    const joined = await guest.timeout(1000).emitWithAck('lobby:join', host.roomCode, 'Guest');
    if (!joined.success || !joined.playerId || !joined.reconnectToken) throw new Error('Expected a guest seat');
    expect(await guest.timeout(1000).emitWithAck('lobby:ready', true)).toBe(true);
    expect(await app.socket.timeout(1000).emitWithAck('lobby:startGame')).toBe(true);
    const before = app.rooms.getRoom(host.roomCode)?.gameData as SushiGoEngine | NightMarketEngine;
    const pick = (id: string): GameAction<'sushi-go' | 'night-market'> => before instanceof SushiGoEngine
      ? { type: 'pick', cardIds: [before.view(id).myHand[0].id] }
      : { type: 'pick', tileId: before.view(id).hand[0].id, use: 'display', season: 1, pickNumber: 1 };
    const hostPick = pick(host.playerId);
    const guestPick = pick(joined.playerId);
    expect(await app.socket.timeout(1000).emitWithAck('game:action', hostPick)).toEqual({ ok: true });
    await app.close();
    app = undefined;

    app = await start(path);
    expect(await app.socket.timeout(1000).emitWithAck('player:reconnect', host.roomCode, joined.playerId, joined.reconnectToken))
      .toBe(true);
    const restored = app.rooms.getRoom(host.roomCode)?.gameData as SushiGoEngine | NightMarketEngine;
    if (restored instanceof SushiGoEngine && 'cardIds' in hostPick) {
      expect(restored.view(host.playerId).myPick).toEqual(hostPick.cardIds);
      expect(restored.view(joined.playerId).myPick).toBeNull();
      expect(restored.view().myHand).toEqual([]);
    } else if (restored instanceof NightMarketEngine && 'tileId' in hostPick) {
      expect(restored.view(host.playerId).selection).toEqual({ tileId: hostPick.tileId, use: hostPick.use });
      expect(restored.view(joined.playerId).selection).toBeNull();
      expect(restored.view().hand).toEqual([]);
    } else throw new Error('Unexpected draft engine');
    expect(await app.socket.timeout(1000).emitWithAck('game:action', guestPick)).toEqual({ ok: true });
    expect(restored.currentPhase).toBe('reveal');
    expect(restored.pendingAt).toEqual(expect.any(Number));
    expect(audit.prepare("SELECT count(*) AS n FROM room_snapshot_history WHERE event_kind = 'player-move'").get())
      .toEqual({ n: 2 });
  } finally {
    await app?.close();
    audit.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

it('keeps Fault Line passes distinct from unanswered choices and resolves the round once', () => {
  const engine = new FaultLineEngine(seats);
  for (const { id } of seats) engine.act(id, { type: 'plant', round: 1, cache: 2, bounty: 1 });
  engine.act('a', { type: 'open', round: 1, target: null });
  engine.act('b', { type: 'open', round: 1, target: 'c' });
  const saved = JSON.parse(JSON.stringify(engine.snapshot()));
  const restored = FaultLineEngine.restore(saved);
  expect(restored.view().players.map(({ ready }) => ready)).toEqual([true, true, false, false]);
  expect(restored.view('b').myTarget).toBe('c');
  expect(restored.view().myTarget).toBeNull();
  expect(() => restored.act('a', { type: 'open', round: 1, target: 'd' })).toThrow();
  for (const game of [engine, restored]) {
    for (const id of ['c', 'd']) game.act(id, { type: 'open', round: 1, target: 'a' });
    expect(game.currentPhase).toBe('reveal');
    expect(game.view().players.every(({ history }) => history.length === 1)).toBe(true);
  }
  expect(restored.view()).toEqual(engine.view());
  saved.seats[1].target = 'b';
  expect(() => FaultLineEngine.restore(saved)).toThrow(/snapshot/);
});

it('restores private Cipher Post correspondence and a locked guess before scoring', () => {
  const engine = new CipherPostEngine(seats);
  for (const type of ['pass', 'expose'] as const) {
    for (const { id } of seats) engine.act(id, { type, round: 1, sealId: engine.view(id).hand[0].id });
  }
  engine.act('a', { type: 'guess', round: 1, target: 'b', face: 4 });
  const saved = JSON.parse(JSON.stringify(engine.snapshot()));
  const restored = CipherPostEngine.restore(saved);
  expect(restored.view('a')).toEqual(engine.view('a'));
  expect(restored.view('b').myGuess).toBeNull();
  expect(restored.view()).toMatchObject({ sent: null, hand: [], myGuess: null, results: [] });
  for (const game of [engine, restored]) {
    for (const id of ['b', 'c', 'd']) game.act(id, { type: 'guess', round: 1, target: 'a', face: 3 });
    expect(game.currentPhase).toBe('reveal');
  }
  expect(restored.view()).toEqual(engine.view());
  saved.seats[0].hand = saved.seats[1].hand;
  expect(() => CipherPostEngine.restore(saved)).toThrow(/snapshot/);
});

it('relinks President seats when restarting between two card returns', () => {
  const engine = new PresidentEngine(seats.map((seat) => ({ ...seat, bot: true })), () => 0, { exchange: 'two' });
  for (let step = 0; engine.currentPhase !== 'hand-scoring' && step < 500; step++) {
    if (engine.revealing) engine.advanceReveal();
    else engine.automaticMove()!();
  }
  const next = PresidentEngine.restore(JSON.parse(JSON.stringify(engine.snapshot())));
  next.advanceReveal();
  expect(next.snapshot().returns).toHaveLength(2);
  next.automaticMove()!();
  const saved = next.snapshot();
  const [owed] = saved.returns;
  const restored = PresidentEngine.restore(JSON.parse(JSON.stringify(saved)));
  expect(restored.view(owed.from).mustReturn).toBe(owed.count);
  const cards = restored.view(owed.from).myHand.slice(0, owed.count);
  restored.act(owed.from, { type: 'return-cards', cards });
  expect(restored.currentPhase).toBe('playing');
  expect(restored.view(owed.to).myHand).toEqual(expect.arrayContaining(cards));
  expect(restored.view().received).toEqual([]);
  owed.from = 'missing';
  expect(() => PresidentEngine.restore(saved)).toThrow(/snapshot/);
});

it.each(['vote', 'play'] as const)('settles an expired The Mind %s once after reconnecting', async (kind) => {
  const directory = mkdtempSync(join(tmpdir(), 'parlor-mind-'));
  const path = join(directory, 'parlor.sqlite');
  const audit = new Database(path);
  let app: Awaited<ReturnType<typeof start>> | undefined;
  try {
    app = await start(path);
    const host = await app.socket.timeout(1000).emitWithAck('lobby:create', 'Host');
    if (!host) throw new Error('Expected a host seat');
    expect(await app.socket.timeout(1000).emitWithAck('lobby:selectGame', 'the-mind')).toBe(true);
    const guest = await app.connect();
    const joined = await guest.timeout(1000).emitWithAck('lobby:join', host.roomCode, 'Guest');
    if (!joined.success || !joined.playerId) throw new Error('Expected a guest seat');
    expect(await guest.timeout(1000).emitWithAck('lobby:ready', true)).toBe(true);
    expect(await app.socket.timeout(1000).emitWithAck('lobby:startGame')).toBe(true);
    if (kind === 'vote') {
      expect(await app.socket.timeout(1000).emitWithAck('game:action', { type: 'propose-star' })).toEqual({ ok: true });
    }
    await app.close();
    app = undefined;
    if (kind === 'vote') {
      audit.prepare("UPDATE room_snapshots SET snapshot_json = json_set(snapshot_json, '$.game.starVote.endsAt', ?)").run(Date.now() - 1);
    } else {
      // Reproduce a restart inside the 150ms window without racing a real timer.
      const row = audit.prepare('SELECT snapshot_json FROM room_snapshots').get() as { snapshot_json: string };
      const saved = JSON.parse(row.snapshot_json);
      let now = Date.now() - 5000;
      const engine = new TheMindEngine(saved.game.seats, (max) => max - 1, () => now);
      for (const id of [host.playerId, joined.playerId]) engine.act(id, { type: 'ready', ready: true });
      now = engine.nextDeadline()!;
      engine.tick();
      const higher = engine.snapshot().seats.find(({ hand }) => hand[0] === 2)!;
      engine.act(higher.id, { type: 'play', card: 2 });
      engine.act(higher.id, { type: 'stop' });
      saved.game = engine.snapshot();
      audit.prepare('UPDATE room_snapshots SET snapshot_json = ?').run(JSON.stringify(saved));
    }
    app = await start(path);
    const restored = app.rooms.getRoom(host.roomCode)?.gameData as TheMindEngine;
    expect(restored.currentPhase).toBe(kind === 'vote' ? 'star-vote' : 'playing');
    if (kind === 'play') {
      expect(restored.snapshot().stopQueued?.kind).toBe('stop');
      expect(restored.snapshot().pending).toHaveLength(1);
    }
    expect(await app.socket.timeout(1000).emitWithAck('player:reconnect', host.roomCode, host.playerId, host.reconnectToken))
      .toBe(true);
    await expect.poll(() => restored.view().lastEvent?.kind).toBe(kind === 'vote' ? 'star-declined' : 'mistake');
    expect(restored.view().lives).toBe(kind === 'vote' ? 2 : 1);
    expect(audit.prepare("SELECT count(*) AS n FROM room_snapshot_history WHERE event_kind = 'deadline'").get())
      .toEqual({ n: 1 });
  } finally {
    await app?.close();
    audit.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

it('restores the settling deadline of the lowest pending card in The Mind', () => {
  let now = 1000;
  const players = seats.slice(0, 3);
  const engine = new TheMindEngine(players, (max) => max - 1, () => now);
  for (const { id } of players) engine.act(id, { type: 'ready', ready: true });
  now = engine.nextDeadline()!;
  engine.tick();
  engine.act('c', { type: 'play', card: 3 });
  now += 100;
  engine.act('b', { type: 'play', card: 2 });
  const saved = JSON.parse(JSON.stringify(engine.snapshot()));
  const restored = TheMindEngine.restore(saved);
  expect(restored.nextDeadline()).toBe(now + 150);
  expect(restored.view('b').myInFlight).toEqual([2]);
  expect(restored.view().myInFlight).toEqual([]);
  restored.tick();
  expect(restored.view('c').myReturned).toEqual([3]);
  expect(restored.view().lives).toBe(2);
  saved.pending[0].at = 'invalid';
  expect(() => TheMindEngine.restore(saved)).toThrow(/snapshot/);
});

it('preserves The Mind bot timing and reports the automated card for the audit history', () => {
  let now = 1000;
  const engine = new TheMindEngine([seats[0], { ...seats[1], bot: true }], (max) => max - 1, () => now);
  engine.act('a', { type: 'ready', ready: true });
  now = engine.nextDeadline()!;
  engine.tick();
  const restored = TheMindEngine.restore(JSON.parse(JSON.stringify(engine.snapshot())));
  expect(restored.nextDeadline()).toBe(engine.nextDeadline());
  expect(restored.tick()).toEqual({ id: 'b', action: { type: 'play', card: 2 } });
  expect(restored.view('b').myInFlight).toEqual([2]);
});

it.each([
  ['council-ledger', true], ['council-ledger', false],
  ['signal-relay', true], ['signal-relay', false],
] as const)('resumes %s with a pending bot and expired deadline = %s', async (gameId, expired) => {
  const directory = mkdtempSync(join(tmpdir(), 'parlor-timed-'));
  const path = join(directory, 'parlor.sqlite');
  const audit = new Database(path);
  let app: Awaited<ReturnType<typeof start>> | undefined;
  try {
    app = await start(path);
    const host = await app.socket.timeout(1000).emitWithAck('lobby:create', 'Host');
    if (!host) throw new Error('Expected a host seat');
    expect(await app.socket.timeout(1000).emitWithAck('lobby:selectGame', gameId)).toBe(true);
    for (let i = 0; i < 2; i++) expect(await app.socket.timeout(1000).emitWithAck('lobby:addBot')).toBe(true);
    expect(await app.socket.timeout(1000).emitWithAck('lobby:startGame')).toBe(true);
    await app.close();
    app = undefined;

    // Keep the real room and tokens, with a deterministic deal and a bot due while offline.
    const row = audit.prepare('SELECT snapshot_json FROM room_snapshots').get() as { snapshot_json: string };
    const saved = JSON.parse(row.snapshot_json);
    const players = saved.game.seats as typeof seats;
    const [first, second] = players.filter(({ bot }) => bot);
    const clock = () => Date.now() - (expired ? 60000 : 1000);
    if (gameId === 'council-ledger') {
      const game = new CouncilLedgerEngine(players, () => 0, clock);
      const proposer = game.view().activePlayerId!;
      game.act(proposer, { type: 'claim', turn: 1, permit: 'outreach' });
      const challenger = proposer === host.playerId ? first.id : host.playerId;
      game.act(challenger, { type: 'respond', turn: 1, challenge: true });
      saved.game = game.snapshot();
    } else {
      const game = new SignalRelayEngine(players, (max) => max - 1, clock);
      const [signal] = game.view(host.playerId).hand;
      game.act(host.playerId, { type: 'reroute', signal: signal.id, level: 1, antenna: 0, version: 0 });
      saved.game = game.snapshot();
    }
    saved.game.pendingAt = Date.now() - 500;
    audit.prepare('UPDATE room_snapshots SET snapshot_json = ?').run(JSON.stringify(saved));

    app = await start(path);
    const restored = app.rooms.getRoom(host.roomCode)?.gameData as CouncilLedgerEngine | SignalRelayEngine;
    expect(restored.deadline).toBe(saved.game.endsAt);
    if (restored instanceof CouncilLedgerEngine) {
      expect(restored.view().myPermit).toBeNull();
      expect(restored.view(players[0].id).myPermit).toBe('contracts');
      expect(restored.snapshot().responses).toEqual(saved.game.responses);
    } else {
      expect(restored.view().hand).toEqual([]);
      expect(restored.view().rerouteAvailable).toBe(false);
      expect(restored.view().antennas[0].version).toBe(1);
    }
    expect(await app.socket.timeout(1000).emitWithAck('player:reconnect', host.roomCode, host.playerId, host.reconnectToken))
      .toBe(true);
    const events = audit.prepare("SELECT event_kind, actor_id, details_json FROM room_snapshot_history WHERE event_kind IN ('bot-move', 'deadline') ORDER BY revision");
    await expect.poll(() => events.get()).toMatchObject(expired ? { event_kind: 'deadline' } : {
      event_kind: 'bot-move', actor_id: gameId === 'council-ledger' ? second.id : first.id,
      details_json: expect.stringContaining(gameId === 'council-ledger' ? '"respond"' : '"send"'),
    });
    if (expired) {
      expect(events.all()).toHaveLength(1);
      expect(restored.deadline).toBeNull();
      if (restored instanceof CouncilLedgerEngine) {
        expect(restored.view().outcome).toEqual({ accepted: false, challengerIds: [saved.game.responses[0][0]], shown: 'contracts' });
        expect(restored.pendingAt).toEqual(expect.any(Number));
      } else {
        expect(restored.view()).toMatchObject({ phase: 'game-over', won: false });
        expect(app.rooms.getRoom(host.roomCode)?.status).toBe('finished');
      }
    }
  } finally {
    await app?.close();
    audit.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

it('rejects duplicate Council Ledger responses and impossible Signal Relay versions', () => {
  const council = new CouncilLedgerEngine(seats, () => 0);
  council.act('a', { type: 'claim', turn: 1, permit: 'contracts' });
  council.act('b', { type: 'respond', turn: 1, challenge: false });
  const vote = council.snapshot();
  vote.responses.push(['b', true]);
  expect(() => CouncilLedgerEngine.restore(vote)).toThrow(/snapshot/);
  const relay = new SignalRelayEngine(seats).snapshot();
  relay.antennaState[0].version++;
  expect(() => SignalRelayEngine.restore(relay)).toThrow(/snapshot/);
});

it('resumes Coup challenges, reveals and exchanges through a full bot game', () => {
  let seed = 11;
  const game = new CoupEngine(seats.map((seat) => ({ ...seat, bot: true })), (max) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor(seed / 0x100000000 * max);
  }, { windowSeconds: null });
  for (let i = 0; i < 1000; i++) {
    const saved = JSON.parse(JSON.stringify(game.snapshot()));
    const restored = CoupEngine.restore(saved);
    expect(restored.snapshot()).toEqual(saved);
    expect(restored.view('a')).toEqual(game.view('a'));
    if (game.currentPhase === 'game-over') return;
    for (const engine of [game, restored]) {
      if (engine.revealing) engine.advanceReveal();
      else engine.automaticMove()!();
    }
  }
  throw new Error('Coup did not finish');
});

it('continues a proved Coup claim after restart and charges the challenger once', () => {
  const game = new CoupEngine(seats, (max) => max - 1);
  const actor = game.view().actorId!;
  const claimant = seats.find(({ id }) => game.view(id).me!.hand.some((card) => card.character === 'duke'))!.id;
  if (actor !== claimant) game.act(actor, { type: 'declare', action: 'income' });
  expect(game.view().actorId).toBe(claimant);
  game.act(claimant, { type: 'declare', action: 'tax' });
  game.act('b', { type: 'challenge', windowId: game.view().window!.id });
  game.act(claimant, { type: 'prove' });
  const reveal = CoupEngine.restore(JSON.parse(JSON.stringify(game.snapshot())));
  reveal.advanceReveal();
  const exposed = CoupEngine.restore(JSON.parse(JSON.stringify(reveal.snapshot())));
  exposed.act('b', { type: 'expose', index: 0 });
  expect(exposed.view().players[0].coins).toBe(5);
  expect(exposed.view().players[1].hiddenCount).toBe(1);
});

it('preserves Coup exchange choices and returns only the drawn cards when the actor leaves', () => {
  const game = new CoupEngine(seats);
  const actor = game.view().actorId!;
  game.act(actor, { type: 'declare', action: 'exchange' });
  const window = game.view().window!;
  for (const id of window.eligibleIds) game.act(id, { type: 'pass', windowId: window.id });
  const restored = CoupEngine.restore(JSON.parse(JSON.stringify(game.snapshot())));
  expect(restored.view(actor).me!.exchangeOptions).toEqual(game.view(actor).me!.exchangeOptions);
  expect(restored.view().me).toBeNull();
  restored.removePlayer(actor);
  expect(CoupEngine.restore(restored.snapshot()).view()).toEqual(restored.view());
});

function coupRestart(game: CoupEngine, now: () => number) {
  const saved = JSON.parse(JSON.stringify(game.snapshot()));
  const restored = CoupEngine.restore(saved);
  Object.assign(restored, { now });
  expect(restored.snapshot()).toEqual(saved);
  for (const viewer of ['a', 'b', 'c', 'd', undefined]) expect(restored.view(viewer)).toEqual(game.view(viewer));
  return restored;
}

function coupTable(hands: Parameters<CoupEngine['rig']>[0]['hands'], deck: Parameters<CoupEngine['rig']>[0]['deck']) {
  let clock = 1000;
  const now = () => clock;
  const game = new CoupEngine(seats, () => 0, {}, now);
  game.rig({ hands, deck, active: 'a' });
  return { game, now, tick: (ms: number) => { clock += ms; } };
}

it('keeps a Coup request for more time across a restart', () => {
  const { game, now, tick } = coupTable({
    a: ['duke', 'captain'], b: ['assassin', 'ambassador'], c: ['contessa', 'duke'], d: ['assassin', 'captain'],
  }, ['duke', 'assassin', 'captain', 'ambassador', 'ambassador', 'contessa', 'contessa']);
  game.act('a', { type: 'declare', action: 'tax' });
  const windowId = game.view().window!.id;
  game.act('b', { type: 'wait', windowId });
  const restored = coupRestart(game, now);
  expect(() => restored.act('b', { type: 'wait', windowId })).toThrow('already asked');
  tick(15_600);
  expect(restored.expire()).toBe(false);
  restored.act('c', { type: 'wait', windowId });
  restored.removePlayer('b');
  const again = coupRestart(restored, now);
  tick(30_000);
  expect(again.expire()).toBe(true);
  expect(again.view().players[0].coins).toBe(5);
});

it('keeps Coup claims, caught bluffs and the reason for a lost card across restarts', () => {
  const { game, now } = coupTable({
    a: ['captain', 'contessa'], b: ['duke', 'ambassador'], c: ['contessa', 'duke'], d: ['assassin', 'captain'],
  }, ['duke', 'assassin', 'assassin', 'captain', 'ambassador', 'ambassador', 'contessa']);
  game.act('a', { type: 'declare', action: 'tax' });
  game.act('c', { type: 'challenge', windowId: game.view().window!.id });
  let live = coupRestart(game, now);
  live.act('a', { type: 'expose', index: 0 });
  live = coupRestart(live, now);
  expect(live.view()).toMatchObject({ phase: 'reveal', pending: { challenge: { proved: false } } });
  live.advanceReveal();
  live.act('b', { type: 'declare', action: 'tax' });
  live.act('c', { type: 'challenge', windowId: live.view().window!.id });
  live.act('b', { type: 'prove' });
  live = coupRestart(live, now);
  live.advanceReveal();
  live = coupRestart(live, now);
  expect(live.view()).toMatchObject({
    phase: 'expose', awaitingId: 'c', loseReason: 'challenge', pending: { challenge: { proved: true } },
    players: [{ claims: [{ character: 'duke', count: 1, disproved: true }] }, { claims: [{ character: 'duke', count: 1, disproved: false }] }, {}, {}],
  });
  live.act('c', { type: 'expose', index: 0 });
  for (const id of ['b', 'c', 'd']) live.removePlayer(id);
  live = coupRestart(live, now);
  expect(live.view().players[0].final).toMatchObject({ bluffs: 1, caught: 1 });
});

it('rejects Coup snapshots with inconsistent claims, time requests, log lines or exchanges', () => {
  const { game } = coupTable({
    a: ['ambassador', 'captain'], b: ['assassin', 'contessa'], c: ['contessa', 'duke'], d: ['assassin', 'captain'],
  }, ['duke', 'duke', 'assassin', 'contessa', 'ambassador', 'captain', 'ambassador']);
  game.act('a', { type: 'declare', action: 'exchange' });
  const open = () => JSON.parse(JSON.stringify(game.snapshot()));
  const broken: [string, (saved: ReturnType<typeof open>) => void][] = [
    ['disproved as an object', (saved) => { saved.seats[0].disproved = {}; }],
    ['disproved without a claim', (saved) => { saved.seats[0].disproved = ['duke']; }],
    ['more catches than bluffs', (saved) => { saved.seats[0].caught = 1; }],
    ['unknown claim', (saved) => { saved.seats[0].claims = { jester: 1 }; }],
    ['request from an ineligible seat', (saved) => { saved.window.extended = [0]; }],
    ['old log format', (saved) => { saved.log = [{ id: 1, text: 'A claims.' }]; }],
    ['log line for a missing seat', (saved) => { saved.log[0].parts = [9]; }],
    ['unknown loss reason', (saved) => { saved.loseReason = 'boredom'; }],
  ];
  expect(() => CoupEngine.restore(open())).not.toThrow();
  for (const [name, change] of broken) {
    const saved = open();
    change(saved);
    expect(() => CoupEngine.restore(saved), name).toThrow('Invalid Coup snapshot');
  }

  const window = game.view().window!;
  for (const id of window.eligibleIds) game.act(id, { type: 'pass', windowId: window.id });
  const exchange = open();
  expect(() => CoupEngine.restore(exchange)).not.toThrow();
  [exchange.exchangeOptions[0], exchange.exchangeOptions[1]] = [exchange.exchangeOptions[1], exchange.exchangeOptions[0]];
  expect(() => CoupEngine.restore(exchange)).toThrow('Invalid Coup snapshot exchange');
});

it('expires a partially passed Coup window once after a server restart', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'parlor-coup-'));
  const path = join(directory, 'parlor.sqlite');
  const audit = new Database(path);
  let app: Awaited<ReturnType<typeof start>> | undefined;
  try {
    app = await start(path);
    const host = await app.socket.timeout(1000).emitWithAck('lobby:create', 'Host');
    if (!host) throw new Error('Expected host');
    expect(await app.socket.timeout(1000).emitWithAck('lobby:selectGame', 'coup')).toBe(true);
    for (let i = 0; i < 2; i++) expect(await app.socket.timeout(1000).emitWithAck('lobby:addBot')).toBe(true);
    expect(await app.socket.timeout(1000).emitWithAck('lobby:startGame')).toBe(true);
    await app.close();
    app = undefined;
    const row = audit.prepare('SELECT snapshot_json FROM room_snapshots').get() as { snapshot_json: string };
    const saved = JSON.parse(row.snapshot_json);
    const game = new CoupEngine(saved.game.seats, () => 0);
    game.act(game.view().actorId!, { type: 'declare', action: 'tax' });
    const window = game.view().window!;
    game.act(window.eligibleIds[0], { type: 'pass', windowId: window.id });
    saved.game = game.snapshot();
    saved.game.window.deadlineAt = Date.now() - 1;
    audit.prepare('UPDATE room_snapshots SET snapshot_json = ?').run(JSON.stringify(saved));
    app = await start(path);
    const restored = app.rooms.getRoom(host.roomCode)?.gameData as CoupEngine;
    expect(restored.view().window!.passedIds).toEqual([window.eligibleIds[0]]);
    expect(await app.socket.timeout(1000).emitWithAck('player:reconnect', host.roomCode, host.playerId, host.reconnectToken)).toBe(true);
    await expect.poll(() => restored.view().turnNumber).toBe(2);
    expect(restored.view().players[0].coins).toBe(5);
    expect(audit.prepare("SELECT count(*) AS n FROM room_snapshot_history WHERE event_kind = 'deadline'").get()).toEqual({ n: 1 });
  } finally {
    await app?.close();
    audit.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

it.each(['crazy-eights', 'kings-corner'] as const)('restores a private %s turn before the next bot move', async (gameId) => {
  const directory = mkdtempSync(join(tmpdir(), 'parlor-table-'));
  const path = join(directory, 'parlor.sqlite');
  const audit = new Database(path);
  let app: Awaited<ReturnType<typeof start>> | undefined;
  try {
    app = await start(path);
    const host = await app.socket.timeout(1000).emitWithAck('lobby:create', 'Host');
    if (!host) throw new Error('Expected a host');
    expect(await app.socket.timeout(1000).emitWithAck('lobby:selectGame', gameId)).toBe(true);
    expect(await app.socket.timeout(1000).emitWithAck('lobby:addBot')).toBe(true);
    expect(await app.socket.timeout(1000).emitWithAck('lobby:startGame')).toBe(true);
    const { playerId, roomCode, reconnectToken } = host;
    const reconnect = async () => {
      expect(await app!.socket.timeout(1000).emitWithAck('player:reconnect', roomCode, playerId, reconnectToken)).toBe(true);
    };
    const moves = audit.prepare("SELECT details_json FROM room_snapshot_history WHERE event_kind = 'bot-move' ORDER BY revision");
    if (gameId === 'crazy-eights') {
      await app.close();
      app = undefined;
      // Put an eight in the host's hand without adding a duplicate card.
      const row = audit.prepare('SELECT snapshot_json FROM room_snapshots').get() as { snapshot_json: string };
      const saved = JSON.parse(row.snapshot_json);
      const deal = saved.game as ReturnType<CrazyEightsEngine['snapshot']>;
      const hand = deal.seats[0].hand;
      const piles = [hand, deal.seats[1].hand, deal.drawPile];
      const source = piles.find((cards) => cards.some(({ rank }) => rank === '8'))!;
      const index = source.findIndex(({ rank }) => rank === '8');
      [hand[0], source[index]] = [source[index], hand[0]];
      const game = CrazyEightsEngine.restore(deal);
      game.playCard(playerId, hand[0]);
      saved.game = game.snapshot();
      audit.prepare('UPDATE room_snapshots SET snapshot_json = ?').run(JSON.stringify(saved));
      app = await start(path);
      await reconnect();
      const restored = app.rooms.getRoom(roomCode)?.gameData as CrazyEightsEngine;
      expect(restored.getPlayerView(playerId)).toEqual(game.getPlayerView(playerId));
      expect(restored.getSpectatorView().myHand).toEqual([]);
      expect(await app.socket.timeout(1000).emitWithAck('game:action', { type: 'choose-suit', suit: 'clubs' })).toEqual({ ok: true });
      expect(restored.pendingAt).toEqual(expect.any(Number));
      await expect.poll(() => moves.get()).toBeDefined();
    } else {
      const game = app.rooms.getRoom(roomCode)?.gameData as KingsCornerEngine;
      expect(await app.socket.timeout(1000).emitWithAck('game:action', { type: 'draw-card' })).toEqual({ ok: true });
      while (game.getPlayerView(playerId).mustPlayKing) {
        const king = game.getPlayerView(playerId).playableCards.find(({ card }) => card.rank === 'K')!;
        expect(await app.socket.timeout(1000).emitWithAck('game:action',
          { type: 'play-card', card: king.card, target: king.validTargets[0] })).toEqual({ ok: true });
      }
      expect(await app.socket.timeout(1000).emitWithAck('game:action', { type: 'end-turn' })).toEqual({ ok: true });
      await expect.poll(() => moves.get(), { timeout: 2500 }).toMatchObject({ details_json: '{"type":"draw-card"}' });
      const before = game.snapshot();
      await app.close();
      app = undefined;
      app = await start(path);
      await reconnect();
      const restored = app.rooms.getRoom(roomCode)?.gameData as KingsCornerEngine;
      expect(restored.snapshot()).toEqual(before);
      expect(restored.getSpectatorView().myHand).toEqual([]);
      await expect.poll(() => moves.all().length, { timeout: 3000 }).toBeGreaterThan(1);
      expect(moves.all().filter((row) => (row as { details_json: string }).details_json === '{"type":"draw-card"}')).toHaveLength(1);
    }
  } finally {
    await app?.close();
    audit.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

it.each([
  ['crazy-eights', CrazyEightsEngine],
  ['kings-corner', KingsCornerEngine],
] as const)('restores removed seats and rejects damaged %s decks', (_, Engine) => {
  const engine = new Engine(seats, 'TEST');
  engine.removePlayer('b');
  const saved = JSON.parse(JSON.stringify(engine.snapshot()));
  const restored = Engine.restore(saved);
  expect(restored.snapshot()).toEqual(saved);
  restored.takeAbsentTurn('a');
  expect(restored.getActivePlayerId()).toBe('c');
  saved.drawPile.pop();
  expect(() => Engine.restore(saved)).toThrow(/snapshot/);
});

it('keeps Crazy Eights draw restrictions after reconnect and amended log entries after a pass', () => {
  const saved = new CrazyEightsEngine(seats, 'TEST', undefined, (max) => max - 1).snapshot();
  const eight = saved.drawPile.findIndex(({ rank }) => rank === '8');
  const last = saved.drawPile.length - 1;
  [saved.drawPile[eight], saved.drawPile[last]] = [saved.drawPile[last], saved.drawPile[eight]];
  const game = CrazyEightsEngine.restore(saved);
  game.drawCard('a');
  const restored = CrazyEightsEngine.restore(JSON.parse(JSON.stringify(game.snapshot())));
  expect(restored.getPlayerView('a').playableCards).toEqual([saved.drawPile[last]]);
  expect(() => restored.drawCard('a')).toThrow();
  restored.pass('a');
  expect(CrazyEightsEngine.restore(restored.snapshot()).getSpectatorView()).toEqual(restored.getSpectatorView());
});

it.each(['quixx', 'booty-dice', 'liars-dice'] as const)('resumes pending %s work after a server restart', async (gameId) => {
  const directory = mkdtempSync(join(tmpdir(), 'parlor-dice-'));
  const path = join(directory, 'parlor.sqlite');
  const audit = new Database(path);
  let app: Awaited<ReturnType<typeof start>> | undefined;
  try {
    app = await start(path);
    const host = await app.socket.timeout(1000).emitWithAck('lobby:create', 'Host');
    if (!host) throw new Error('Expected a host');
    const { playerId, roomCode, reconnectToken } = host;
    expect(await app.socket.timeout(1000).emitWithAck('lobby:selectGame', gameId)).toBe(true);
    expect(await app.socket.timeout(1000).emitWithAck('lobby:addBot')).toBe(true);
    expect(await app.socket.timeout(1000).emitWithAck('lobby:startGame')).toBe(true);
    const game = app.rooms.getRoom(roomCode)!.gameData;
    const history = audit.prepare('SELECT details_json FROM room_snapshot_history WHERE event_kind = ? ORDER BY revision');
    expect(history.all('initial-deal')).toHaveLength(1);
    if (game instanceof QuixxEngine) {
      await expect.poll(() => game.getPhase()).toBe('phase1');
      expect(await app.socket.timeout(1000).emitWithAck('game:action', { type: 'phase1-pass' })).toEqual({ ok: true });
      expect(game.botAt).toEqual(expect.any(Number));
    } else if (game instanceof BootyDiceEngine) {
      // Seat order is shuffled. Start the fixture just after the bot's mandatory roll.
      if (!game.getCurrentPlayer().isAI) game.endTurn();
      game.roll();
      game.botTurn = { step: 'decide', due: Date.now() - 1, expires: Date.now() + 30_000 };
      app.rooms.commitRoom(roomCode, { kind: 'fixture' });
    } else if (game instanceof LiarsDiceEngine) {
      game.placeBid(game.getActivePlayerId(), 1, 2);
      game.challenge(game.getActivePlayerId());
      game.botTurn = null;
      game.revealAt = Date.now() - 1;
      app.rooms.commitRoom(roomCode, { kind: 'fixture' });
    } else throw new Error('Unexpected dice engine');

    await app.close();
    app = undefined;
    app = await start(path);
    const restored = app.rooms.getRoom(roomCode)!.gameData;
    expect(await app.socket.timeout(1000).emitWithAck('player:reconnect', roomCode, playerId, reconnectToken)).toBe(true);
    if (restored instanceof QuixxEngine && game instanceof QuixxEngine) {
      expect(restored.getDice()).toEqual(game.getDice());
      expect(restored.getPlayers().find(p => p.id === playerId)?.phase1Decision).toEqual({ type: 'pass' });
      await expect.poll(() => restored.getPhase(), { timeout: 2000 }).toBe('phase2');
      expect(history.all('bot-move')).toHaveLength(1);
    } else if (restored instanceof BootyDiceEngine && game instanceof BootyDiceEngine) {
      await expect.poll(() => history.get('bot-move')).toMatchObject({ details_json: expect.stringContaining('lockDice') });
      expect(restored.getState().rollsRemaining).toBe(2);
      expect(restored.getState().dice.map(d => d.face)).toEqual(game.getState().dice.map(d => d.face));
    } else if (restored instanceof LiarsDiceEngine && game instanceof LiarsDiceEngine) {
      await expect.poll(() => restored.getState().round).toBe(2);
      expect(restored.getState().rounds).toEqual(game.getState().rounds);
      expect(restored.getSpectatorView().players.every(p => p.dice === null)).toBe(true);
      expect(history.all('next-round')).toHaveLength(1);
    } else throw new Error('Unexpected restored dice engine');
  } finally {
    await app?.close();
    audit.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

it("keeps the final Liar's Dice challenge visible in a finished room", () => {
  const game = new LiarsDiceEngine(seats.slice(0, 2).map(p => createLiarsDicePlayer(p.id, p.name)), 'TEST');
  for (let i = 0; i < 5; i++) {
    game.placeBid(game.getActivePlayerId(), 20, 2);
    game.challenge(game.getActivePlayerId());
    if (!game.getState().gameOver) game.startNextRound();
  }
  const restored = LiarsDiceEngine.restore(JSON.parse(JSON.stringify(game.snapshot())));
  expect(restored.currentPhase).toBe('game-over');
  expect(restored.getSpectatorView().phase).toBe('challenge');
  expect(restored.getSpectatorView()).toEqual(game.getSpectatorView());
});

it('rejects invalid scoresheets, dice and bot deadlines', () => {
  const quixx = new QuixxEngine(seats.map(p => ({ ...p, isBot: false })), 'TEST').snapshot();
  quixx.seats[0].sheet.blue.pop();
  expect(() => QuixxEngine.restore(quixx)).toThrow();
  const liar = new LiarsDiceEngine(seats.map(p => createLiarsDicePlayer(p.id, p.name)), 'TEST').snapshot();
  liar.state.players[0].dice[0] = 7;
  expect(() => LiarsDiceEngine.restore(liar)).toThrow();
  const booty = new BootyDiceEngine(seats.map(p => createBootyDicePlayer(p.id, p.name, true)), 'TEST').snapshot();
  booty.botTurn = { step: 'roll', due: NaN, expires: Date.now() };
  expect(() => BootyDiceEngine.restore(booty)).toThrow();
});

it('isolates rejected rows once, preserves the newest valid room and never logs private state', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'parlor-quarantine-'));
  const path = join(directory, 'parlor.sqlite');
  const audit = new Database(path);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  let app: Awaited<ReturnType<typeof start>> | undefined;
  try {
    app = await start(path);
    const host = await app.socket.timeout(1000).emitWithAck('lobby:create', 'Host');
    if (!host) throw new Error('Expected a host');
    expect(await app.socket.timeout(1000).emitWithAck('lobby:selectGame', 'quixx')).toBe(true);
    expect(await app.socket.timeout(1000).emitWithAck('lobby:addBot')).toBe(true);
    expect(await app.socket.timeout(1000).emitWithAck('lobby:startGame')).toBe(true);
    await app.close();
    app = undefined;
    const copy = audit.prepare(`INSERT INTO room_snapshots
      (room_code, match_id, format_version, revision, updated_at_ms, snapshot_json)
      SELECT ?, ?, ?, revision, updated_at_ms + ?, COALESCE(?, snapshot_json)
      FROM room_snapshots WHERE room_code = ?`);
    const bad = JSON.stringify({ gameId: 'quixx', game: { private: host.reconnectToken } });
    copy.run('invalid', 'bad', 1, 2, bad, host.roomCode);
    copy.run('future', 'future', 99, 1, null, host.roomCode);
    copy.run('duplicate', 'old', 1, -1, null, host.roomCode);
    app = await start(path);
    expect(await app.socket.timeout(1000).emitWithAck('player:reconnect',
      host.roomCode, host.playerId, host.reconnectToken)).toBe(true);
    expect(app.store.position('invalid')).toBeUndefined();
    const rejected = audit.prepare('SELECT reason, snapshot_json FROM quarantined_room_snapshots ORDER BY id');
    expect(rejected.all()).toEqual([
      { reason: 'invalid-snapshot', snapshot_json: bad },
      { reason: 'unsupported-version', snapshot_json: expect.any(String) },
      { reason: 'duplicate-seat', snapshot_json: expect.any(String) },
    ]);
    expect(app.store.loadAll().map(({ room }) => room.code)).toEqual([host.roomCode]);
    expect(rejected.all()).toHaveLength(3);
    expect(warn.mock.calls.filter(([message]) => message === '[room-persistence] quarantined snapshot')).toHaveLength(3);
    expect(JSON.stringify(warn.mock.calls)).not.toContain(host.reconnectToken);
    app.store.prune(Date.now() + 15 * 24 * 60 * 60 * 1000);
    expect(rejected.all()).toEqual([]);
  } finally {
    warn.mockRestore();
    await app?.close();
    audit.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

it('rolls back quarantine and fails startup if the rejected revision cannot be moved', () => {
  const directory = mkdtempSync(join(tmpdir(), 'parlor-quarantine-'));
  const path = join(directory, 'parlor.sqlite');
  const store = openRoomSnapshots(path, migrations, 'test-build');
  const audit = new Database(path);
  try {
    audit.exec(`INSERT INTO room_snapshots VALUES ('FAIL', 'bad', 1, 1, 1, '{}');
      CREATE TRIGGER fail_move BEFORE DELETE ON room_snapshots
      BEGIN SELECT RAISE(ABORT, 'delete failed'); END`);
    expect(() => store.loadAll()).toThrow();
    expect(audit.prepare('SELECT room_code FROM room_snapshots').all()).toEqual([{ room_code: 'FAIL' }]);
    expect(audit.prepare('SELECT * FROM quarantined_room_snapshots').all()).toEqual([]);
  } finally {
    store.close();
    audit.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
