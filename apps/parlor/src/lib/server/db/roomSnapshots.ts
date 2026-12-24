import { randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';
import { and, desc, eq, lt } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { gameRecovery } from './gameRecovery.js';
import { emitExpiry, type AppServer, type GameRoom, type RoomChange, RoomManager } from '@parlor/multiplayer';
import { quarantinedSnapshots, roomHistory, roomSnapshots } from './schema.js';

const FORMAT_VERSION = 1;
const RETENTION_MS = 14 * 24 * 60 * 60 * 1000;

function roomState(room: GameRoom, engine: { snapshot(): unknown }) {
  return {
    gameId: room.gameId,
    hostId: room.hostId,
    sharedScreen: room.sharedScreen,
    players: [...room.players.values()],
    participants: [...room.gameParticipants],
    houseRules: room.houseRules,
    playHistory: room.playHistory,
    defaultMaxPlayers: room.defaultMaxPlayers,
    maxPlayers: room.maxPlayers,
    status: room.status,
    createdAt: room.createdAt,
    game: engine.snapshot(),
  };
}

function decode(row: typeof roomSnapshots.$inferSelect) {
  if (row.formatVersion !== FORMAT_VERSION) throw new Error('Unsupported room snapshot version');
  const snapshot = JSON.parse(row.snapshotJson) as ReturnType<typeof roomState> & {
    reconnectTokens: [string, string][];
  };
  // Existing Hearts snapshots predate the game identifier.
  const codec = gameRecovery(Object.hasOwn(snapshot, 'gameId') ? snapshot.gameId : 'hearts');
  if (!codec) throw new Error('Unsupported snapshot game');
  // The pre-merge card games had neither a play history nor a hand log.
  // A separate display host cannot be converted into a seated host safely.
  if (!Object.hasOwn(snapshot, 'sharedScreen') && !Object.hasOwn(snapshot, 'playHistory') &&
      !Object.hasOwn(snapshot, 'displayHost') && ['hearts', 'spades', 'euchre'].includes(codec.meta.id)) {
    snapshot.sharedScreen = false;
    snapshot.playHistory = [codec.meta.id];
    snapshot.players.forEach((player, index) => { player.tone ??= index; });
    snapshot.game = { hands: [], log: [], seq: 0, ...(snapshot.game as object) };
  }
  const { engine, install } = codec.decode(snapshot.game);
  const players = new Map(snapshot.players.map((player) => {
    if (typeof player.id !== 'string' || typeof player.name !== 'string' ||
        typeof player.isBot !== 'boolean' || player.isBot !== RoomManager.isBotPlayer(player.id) ||
        typeof player.isReady !== 'boolean') {
      throw new Error('Invalid saved player');
    }
    return [player.id, player] as const;
  }));
  const tokens = new Map(snapshot.reconnectTokens);
  const identities = new Set([...players.values()].filter((player) => !player.isBot).map((player) => player.id));
  const seats = new Set(engine.snapshot().seats.map(({ id }) => id));
  if (players.size !== snapshot.players.length || !Array.isArray(snapshot.participants) ||
      snapshot.participants.length !== seats.size || new Set(snapshot.participants).size !== seats.size ||
      snapshot.participants.some((id) => !seats.has(id)) || !identities.has(snapshot.hostId) ||
      tokens.size !== identities.size || [...identities].some((id) => typeof tokens.get(id) !== 'string') ||
      !['playing', 'finished'].includes(snapshot.status) ||
      (snapshot.status === 'finished') !== (engine.currentPhase === 'game-over') ||
      !Number.isSafeInteger(snapshot.createdAt) || !Number.isSafeInteger(snapshot.defaultMaxPlayers) ||
      !Number.isSafeInteger(snapshot.maxPlayers) || typeof snapshot.sharedScreen !== 'boolean' ||
      !Array.isArray(snapshot.playHistory) || snapshot.playHistory.some((id) => typeof id !== 'string')) {
    throw new Error('Invalid room snapshot');
  }
  for (const seat of engine.snapshot().seats) engine.setConnected(seat.id, seat.bot, 'restore');
  const room: GameRoom = {
    code: row.roomCode,
    hostId: snapshot.hostId,
    sharedScreen: snapshot.sharedScreen,
    players,
    spectators: new Set(),
    gameData: engine,
    gameId: codec.meta.id,
    houseRules: snapshot.houseRules,
    playHistory: snapshot.playHistory,
    gameRules: codec.meta,
    gameParticipants: new Set(snapshot.participants),
    defaultMaxPlayers: snapshot.defaultMaxPlayers,
    maxPlayers: snapshot.maxPlayers,
    status: snapshot.status,
    createdAt: snapshot.createdAt,
    reconnectTokens: tokens,
  };
  return { room, engine, install, callbacks: codec.callbacks };
}

export function openRoomSnapshots(path: string, migrationsFolder: string, buildVersion: string) {
  const connection = new Database(path);
  const db = drizzle(connection);
  try {
    connection.pragma('journal_mode = WAL');
    connection.pragma('synchronous = FULL');
    migrate(db, { migrationsFolder });
  } catch (error) {
    connection.close();
    throw error;
  }

  const versions = new Map<string, { matchId: string; revision: number }>();

  function history(room: GameRoom, matchId: string, revision: number, committedAtMs: number,
    change: RoomChange, state: ReturnType<typeof roomState>) {
    return {
      matchId, revision, committedAtMs, roomCode: room.code, buildVersion,
      formatVersion: FORMAT_VERSION, eventKind: change.kind, actorId: change.actorId,
      detailsJson: change.details === undefined ? null : JSON.stringify(change.details),
      stateJson: JSON.stringify(state),
    };
  }

  return {
    loadAll() {
      const rooms: ReturnType<typeof decode>[] = [];
      const claimed = new Set<string>();
      // Prefer the most recently committed room if two rows claim the same human.
      const rows = db.select().from(roomSnapshots)
        .orderBy(desc(roomSnapshots.updatedAtMs), roomSnapshots.roomCode).all();
      for (const row of rows) {
        let restored: ReturnType<typeof decode> | undefined;
        let reason = 'invalid-snapshot';
        try {
          restored = decode(row);
        } catch {
          // Engine and JSON errors can contain private data. Log only metadata.
          if (row.formatVersion !== FORMAT_VERSION) reason = 'unsupported-version';
        }
        if (restored) {
          const ids = [...restored.room.reconnectTokens.keys()];
          if (!ids.some(id => claimed.has(id))) {
            for (const id of ids) claimed.add(id);
            versions.set(row.roomCode, { matchId: row.matchId, revision: row.revision });
            rooms.push(restored);
            continue;
          }
          reason = 'duplicate-seat';
        }

        // Free the room code only if the rejected revision was safely preserved.
        // Database errors still abort startup.
        db.transaction((tx) => {
          tx.insert(quarantinedSnapshots).values({ ...row, reason, quarantinedAtMs: Date.now() }).run();
          const result = tx.delete(roomSnapshots).where(and(
            eq(roomSnapshots.roomCode, row.roomCode), eq(roomSnapshots.matchId, row.matchId),
            eq(roomSnapshots.revision, row.revision),
          )).run();
          if (result.changes !== 1) throw new Error('Stale room snapshot during quarantine');
        });
        versions.delete(row.roomCode);
        console.warn('[room-persistence] quarantined snapshot', {
          roomCode: row.roomCode, revision: row.revision, formatVersion: row.formatVersion, reason,
        });
      }
      return rooms;
    },
    has: (room: GameRoom) => versions.has(room.code),
    position: (roomCode: string) => versions.get(roomCode),
    save(room: GameRoom, change: RoomChange) {
      const codec = gameRecovery(room.gameId);
      if (!codec || room.gameData == null) return;
      const previous = versions.get(room.code);
      const newMatch = change.kind === 'initial-deal';
      if (!previous && !newMatch) throw new Error('Missing previous room snapshot');
      const matchId = newMatch ? randomUUID() : previous!.matchId;
      const revision = newMatch ? 1 : previous!.revision + 1;
      const now = Date.now();
      const state = roomState(room, codec.capture(room.gameData));
      const row = {
        roomCode: room.code, matchId, revision, updatedAtMs: now, formatVersion: FORMAT_VERSION,
        snapshotJson: JSON.stringify({ ...state, reconnectTokens: [...room.reconnectTokens] }),
      };
      db.transaction((tx) => {
        const result = previous
          ? tx.update(roomSnapshots).set(row).where(and(
              eq(roomSnapshots.roomCode, room.code), eq(roomSnapshots.matchId, previous.matchId),
              eq(roomSnapshots.revision, previous.revision),
            )).run()
          : tx.insert(roomSnapshots).values(row).run();
        if (result.changes !== 1) throw new Error('Stale room snapshot revision');
        tx.insert(roomHistory).values(history(room, matchId, revision, now, change, state)).run();
      });
      versions.set(room.code, { matchId, revision });
    },
    delete(room: GameRoom, change: RoomChange) {
      const previous = versions.get(room.code);
      if (!previous) return;
      db.transaction((tx) => {
        const result = tx.delete(roomSnapshots).where(and(
          eq(roomSnapshots.roomCode, room.code), eq(roomSnapshots.matchId, previous.matchId),
          eq(roomSnapshots.revision, previous.revision),
        )).run();
        if (result.changes !== 1) throw new Error('Stale room snapshot revision on deletion');
        const codec = gameRecovery(room.gameId);
        if (codec && room.gameData != null) {
          tx.insert(roomHistory).values(history(room, previous.matchId, previous.revision + 1,
            Date.now(), change, roomState(room, codec.capture(room.gameData)))).run();
        }
      });
      versions.delete(room.code);
    },
    prune(now = Date.now()) {
      db.delete(quarantinedSnapshots).where(lt(quarantinedSnapshots.quarantinedAtMs, now - RETENTION_MS)).run();
      db.delete(roomHistory).where(lt(roomHistory.committedAtMs, now - RETENTION_MS)).run();
    },
    close: () => connection.close(),
  };
}

export function restoreRooms(store: ReturnType<typeof openRoomSnapshots>, rooms: RoomManager, io: AppServer) {
  for (const { room, install, callbacks } of store.loadAll()) {
    const roomCallbacks = callbacks(rooms, io);
    const closeRoom = () => {
      io.to(room.code).emit('room:closed', room.code);
      io.in(room.code).socketsLeave(room.code);
    };
    rooms.restoreRoom(room, (outcome) => {
      if (outcome.roomDestroyed) closeRoom();
      emitExpiry(io, rooms, outcome, roomCallbacks);
    }, closeRoom);
    install(rooms, room.code);
  }
}
