import express from 'express';
import { createServer } from 'http';
import { fileURLToPath } from 'node:url';
import { heartsDefinition } from '@parlor/hearts/server-definition';
import { openRoomSnapshots } from '../src/lib/server/db/roomSnapshots.js';
import { RoomManager, emitExpiry, createSocketServer, registerHealthCheck, setupFatalProcessHandlers, setupGracefulShutdown } from '@parlor/multiplayer';
import { handler } from '../build/handler.js';
import { setupParlorSocketHandlers } from '../src/lib/server/socketServer.js';

setupFatalProcessHandlers();

const app = express();
const server = createServer(app);

const io = createSocketServer(server);

const rooms = new RoomManager();
const databasePath = process.env.PARLOR_DB_PATH;
if (databasePath) {
  const store = openRoomSnapshots(databasePath,
    fileURLToPath(new URL('../drizzle', import.meta.url)), process.env.PARLOR_BUILD_VERSION ?? 'development');
  const fatalWrite = (error: unknown, roomCode: string) => {
    console.error('[room-persistence] write failed', { roomCode, ...store.position(roomCode) }, error);
    process.exit(1);
  };
  rooms.persistence = {
    has: store.has,
    save(room, change) {
      try { store.save(room, change); } catch (error) { fatalWrite(error, room.code); }
    },
    delete(room, change) {
      try { store.delete(room, change); } catch (error) { fatalWrite(error, room.code); }
    },
  };
  const callbacks = heartsDefinition.createLobbyCallbacks(rooms, io);
  for (const { room, engine } of store.loadAll()) {
    rooms.restoreRoom(room, (outcome) => {
      if (outcome.roomDestroyed) {
        io.to(room.code).emit('room:closed', room.code);
        io.in(room.code).socketsLeave(room.code);
      }
      emitExpiry(io, rooms, outcome, callbacks);
    });
    heartsDefinition.restoreState(rooms, room.code, engine);
  }
  store.prune();
  setInterval(() => {
    try { store.prune(); } catch (error) { console.error('[room-persistence] history prune failed', error); }
  }, 60 * 60 * 1000).unref();
}
setupParlorSocketHandlers(io, rooms);

// Probe route must be registered before the SvelteKit catch-all handler.
registerHealthCheck(app);

app.use(handler);

const PORT = process.env.PORT || 3010;
server.listen(PORT, () => {
  console.log(`Parlor server running on http://localhost:${PORT}`);
});

setupGracefulShutdown({ io, httpServer: server, beforeClose: () => rooms.drain() });
