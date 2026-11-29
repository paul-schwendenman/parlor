import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { Server } from 'socket.io';
import { io, type Socket } from 'socket.io-client';
import { expect, it } from 'vitest';
import { heartsDefinition } from '@parlor/hearts/server-definition';
import type { GameClientEvents, ServerToClientEvents } from '@parlor/game-types';
import { RoomManager, type AppServer } from '@parlor/multiplayer';
import { setupParlorSocketHandlers } from '../socketServer.js';
import { openRoomSnapshots } from './roomSnapshots.js';

const migrations = fileURLToPath(new URL('../../../../drizzle', import.meta.url));

async function start(path: string) {
  const store = openRoomSnapshots(path, migrations, 'test-build');
  const rooms = new RoomManager();
  rooms.persistence = store;
  for (const { room, install } of store.loadAll()) {
    rooms.restoreRoom(room, () => undefined);
    install(rooms, room.code);
  }
  const http = createServer();
  const server: AppServer = new Server(http);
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
    audit.exec("UPDATE room_snapshots SET snapshot_json = json_remove(snapshot_json, '$.gameId')");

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

it.each(['spades', 'euchre', 'oh-hell'] as const)('restores %s private views and resumes a pending bot action', async (gameId) => {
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
  } finally {
    await app?.close();
    audit.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
