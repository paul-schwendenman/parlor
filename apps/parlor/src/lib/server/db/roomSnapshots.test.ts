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

it('restores a committed pass and its pending bot work through a new Socket.IO server', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'parlor-hearts-'));
  const path = join(directory, 'parlor.sqlite');
  const audit = new Database(path);
  const start = async () => {
    const store = openRoomSnapshots(path, migrations, 'test-build');
    const rooms = new RoomManager();
    rooms.persistence = store;
    for (const { room, engine } of store.loadAll()) {
      rooms.restoreRoom(room, () => undefined);
      heartsDefinition.restoreState(rooms, room.code, engine);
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
    const socket: Socket<ServerToClientEvents, GameClientEvents> = io(
      `http://127.0.0.1:${address.port}`, { reconnection: false },
    );
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('connect_error', reject);
    });
    return {
      rooms, store, socket,
      async close() {
        rooms.drain();
        socket.close();
        await server.close();
        store.close();
      },
    };
  };

  let app: Awaited<ReturnType<typeof start>> | undefined;
  try {
    app = await start();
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

    app = await start();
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
    app = await start();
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
      expect(() => competitors.save(persisted, { kind: 'stale' })).toThrow('Stale Hearts snapshot');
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
