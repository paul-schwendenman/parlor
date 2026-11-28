import type { ActionResult, GameAction, GameId, GameStateEnvelope, LobbyPlayer } from '@parlor/game-types';
import {
  createGameClient,
  saveSession,
  loadSession,
  clearSession,
  type GameSocket,
} from './client.js';

/**
 * Adapter interfaces describe the minimal surface the runtime needs from each
 * app's runes-based stores. The concrete store classes (per app / per game)
 * satisfy these structurally.
 */
export interface RuntimeConnectionState {
  setConnected(): void;
  setDisconnected(): void;
  setReconnecting(): void;
  setError(message: string): void;
  /**
   * Optional: flip while a `player:reconnect` handshake is in flight so pages
   * can defer their "room not found" decision until the ack resolves.
   */
  setReconnectPending?(pending: boolean): void;
  /** Optional: surface a transient action failure (ack timeout / server reject). */
  setActionError?(message: string | null): void;
}

export interface RuntimeLobbyState {
  gameStarting: boolean;
  setLobbyState(players: LobbyPlayer[], canStart: boolean): void;
  setHost(hostId: string): void;
  setGameStarting(): void;
  setSelectedGame?(gameId: string | null): void;
  /** Optional: flip a single player's connected flag (grey out / restore during grace). */
  setPlayerConnected?(playerId: string, connected: boolean): void;
  reset(): void;
}

export interface RuntimeGameState {
  readonly view: unknown;
  setGameId?(gameId: string | null): void;
  reset(): void;
}

export interface RuntimePlayerState {
  set(data: { id: string; name: string; roomCode: string; hostOnly?: boolean }): void;
  reset(): void;
}

export interface ParlorRuntimeAdapter {
  /** Whether we are running in the browser (SvelteKit `$app/environment` `browser`). */
  browser: boolean;
  connectionState: RuntimeConnectionState;
  lobbyState: RuntimeLobbyState;
  gameState: RuntimeGameState;
  playerState: RuntimePlayerState;
  /**
   * Receives each `game:state` envelope. Narrow on `state.gameId` to get the
   * game's typed view (plan 3.1b).
   */
  onGameState: (state: GameStateEnvelope) => void;
  /**
   * When true, restore `playerState` on a successful `player:reconnect`
   * (parlor / liars-dice / booty-dice behavior). When false/omitted, a
   * successful reconnect leaves `playerState` untouched (crazy-eights / quixx /
   * kings-corner behavior).
   */
  restorePlayerOnReconnect?: boolean;
  /**
   * When true, wire multi-game selection: register the `lobby:gameSelected`
   * handler, honor the optional `gameId` in `createRoomAction`, and make
   * `selectGameAction` emit. Parlor only.
   */
  enableGameSelection?: boolean;
}

/**
 * `Id` is the game(s) this client sends actions for: one game id in a
 * standalone app, every game (the default) in the parlor app.
 */
export interface ParlorRuntime<Id extends GameId = GameId> {
  getSocket(): GameSocket<Id>;
  createRoomAction(playerName: string, gameId?: string, hostOnly?: boolean): Promise<string>;
  joinRoomAction(
    roomCode: string,
    playerName: string,
  ): Promise<{ success: boolean; error?: string }>;
  selectGameAction(gameId: string | null): void;
  readyAction(isReady: boolean): void;
  startGameAction(): void;
  /**
   * Send a `game:action` and wait for the server's verdict. Never rejects:
   * resolves `{ ok: false, code: 'TIMEOUT' }` if no ack arrives in time.
   * Failures are also surfaced through `connectionState.setActionError`.
   */
  sendAction(action: GameAction<Id>): Promise<ActionResult>;
  disconnectSocket(): void;
  /** HMR-safe teardown: drop the socket without clearing the persisted session. */
  teardown(): void;
}

/** Ack timeout (ms) applied to reconnect + lobby action emits. */
const ACK_TIMEOUT = 5000;

export function createParlorRuntime<Id extends GameId = GameId>(adapter: ParlorRuntimeAdapter): ParlorRuntime<Id> {
  const { browser, connectionState, lobbyState, gameState, playerState } = adapter;

  let socket: GameSocket | null = null;
  // Per-connection auth latch: true once *this* connection has completed a
  // successful (or definitively-rejected) reconnect. Reset on every disconnect
  // and whenever a brand-new socket is built, so a fresh connection re-attempts.
  let authedForConnection = false;
  // Guards the connect/ack race: a second `connect` firing while an emit is
  // still awaiting its ack must not fire a duplicate `player:reconnect`.
  let reconnectInFlight = false;

  function attemptReconnect(): void {
    if (!socket) return;
    if (authedForConnection || reconnectInFlight) return;

    const session = loadSession();
    if (!session || !session.roomCode || !session.playerId) return;

    reconnectInFlight = true;
    connectionState.setReconnectPending?.(true);

    // Manual ack timeout so we can distinguish "no ack" (transient, retry) from
    // an explicit server rejection (room/player gone, clear). socket.io's
    // `.timeout()` typing does not decorate optional-callback events reliably.
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reconnectInFlight = false;
      connectionState.setReconnectPending?.(false);
      // Timeout: leave the session intact and the per-connection latch open so
      // the next `connect` retries.
    }, ACK_TIMEOUT);

    socket.emit(
      'player:reconnect',
      session.roomCode,
      session.playerId,
      session.reconnectToken ?? '',
      (success: boolean, reconnectToken?: string) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reconnectInFlight = false;
        connectionState.setReconnectPending?.(false);

        if (success) {
          authedForConnection = true;
          // playerId is stable; re-persist to refresh the stored session.
          saveSession({ ...session, reconnectToken: reconnectToken ?? session.reconnectToken });
          if (adapter.restorePlayerOnReconnect) {
            playerState.set({
              id: session.playerId,
              name: session.playerName,
              roomCode: session.roomCode,
              ...(session.hostOnly && { hostOnly: true }),
            });
          }
        } else {
          // Room/player genuinely gone: clear and stop retrying this room.
          authedForConnection = true;
          clearSession();
          playerState.reset();
          lobbyState.reset();
          gameState.reset();
        }
      },
    );
  }

  function getSocket(): GameSocket {
    if (!browser) {
      throw new Error('Socket can only be used in browser');
    }

    if (!socket) {
      socket = createGameClient({ autoReconnect: true });
      authedForConnection = false;
      reconnectInFlight = false;

      socket.on('connect', () => {
        connectionState.setConnected();
        // Attempt reconnect on EVERY connect (initial + every auto-reconnect),
        // guarded by the per-connection latch + in-flight flag above.
        attemptReconnect();
      });

      socket.on('disconnect', () => {
        // New connection coming: allow it to re-attempt reconnect.
        authedForConnection = false;
        reconnectInFlight = false;
        connectionState.setDisconnected();
      });

      // connect_error fires during reconnection attempts; it must NOT clobber
      // the 'reconnecting' status. Only reconnect_failed is terminal.
      socket.on('connect_error', () => {
        /* intentionally no status change */
      });

      socket.io.on('reconnect_attempt', () => {
        connectionState.setReconnecting();
      });

      socket.io.on('reconnect_failed', () => {
        connectionState.setError('Failed to reconnect to server');
      });

      // Lobby events
      socket.on('lobby:state', (players, canStart) => {
        lobbyState.setLobbyState(players, canStart);
      });

      socket.on('lobby:returned', (gameId) => {
        gameState.reset();
        lobbyState.gameStarting = false;
        lobbyState.setSelectedGame?.(gameId);
        gameState.setGameId?.(gameId);
      });

      socket.on('lobby:hostChanged', (newHostId) => {
        lobbyState.setHost(newHostId);
      });

      // Grace-window signals: authoritative connected flags also arrive via
      // `lobby:state`; these let a store grey a player out immediately.
      socket.on('player:disconnected', (playerId) => {
        lobbyState.setPlayerConnected?.(playerId, false);
      });

      socket.on('player:reconnected', (playerId) => {
        lobbyState.setPlayerConnected?.(playerId, true);
      });

      socket.on('lobby:gameStarting', () => {
        lobbyState.setGameStarting();
      });

      // Game selection event (multi-game apps only)
      if (adapter.enableGameSelection) {
        socket.on('lobby:gameSelected', (gameId) => {
          lobbyState.setSelectedGame?.(gameId);
          gameState.setGameId?.(gameId);
        });
      }

      // Game views arrive as `{ gameId, view }`.
      socket.on('game:state', (state) => {
        if (typeof state !== 'object' || state === null) return;
        adapter.onGameState(state);
      });

      socket.on('error', (message) => {
        console.error('Server error:', message);
      });
    }

    return socket;
  }

  /**
   * Emit a lobby action with a manual ack timeout. Surfaces a timeout message
   * if no ack arrives, or the server's error if it rejects. `doEmit` receives
   * the ack callback to attach to its `socket.emit(...)` call.
   */
  function ackAction(
    label: string,
    doEmit: (s: GameSocket, ack: (success: boolean, error?: string) => void) => void,
  ): void {
    const s = getSocket();
    connectionState.setActionError?.(null);

    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      connectionState.setActionError?.(`${label} timed out — check your connection.`);
    }, ACK_TIMEOUT);

    doEmit(s, (success: boolean, error?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (!success) {
        connectionState.setActionError?.(error ?? `${label} failed.`);
      }
    });
  }

  function createRoomAction(playerName: string, gameId?: string, hostOnly?: boolean): Promise<string> {
    const s = getSocket();
    return new Promise((resolve, reject) => {
      s.emit('lobby:create', hostOnly ? { name: playerName, hostOnly: true } : playerName, (result, error) => {
        if (!result) {
          reject(new Error(error ?? 'Failed to create room'));
          return;
        }

        const { roomCode, playerId, reconnectToken } = result;
        const name = playerName.normalize('NFC').trim();
        gameState.reset();
        lobbyState.reset();
        playerState.set({ id: playerId, name, roomCode, ...(hostOnly && { hostOnly: true }) });
        lobbyState.setHost(playerId);
        saveSession({ playerId, playerName: name, roomCode, reconnectToken, ...(hostOnly && { hostOnly: true }) });

        // If a game was pre-selected, select it
        if (adapter.enableGameSelection && gameId) {
          s.emit('lobby:selectGame', gameId);
          lobbyState.setSelectedGame?.(gameId);
          gameState.setGameId?.(gameId);
        }

        resolve(roomCode);
      });
    });
  }

  function joinRoomAction(
    roomCode: string,
    playerName: string,
  ): Promise<{ success: boolean; error?: string }> {
    const s = getSocket();
    return new Promise((resolve) => {
      s.emit('lobby:join', roomCode, playerName, (result) => {
        const { success, error } = result;
        if (success && result.playerId) {
          const normalizedCode = result.roomCode ?? roomCode.toUpperCase();
          const name = playerName.normalize('NFC').trim();
          gameState.reset();
          lobbyState.reset();
          playerState.set({ id: result.playerId, name, roomCode: normalizedCode });
          saveSession({
            playerId: result.playerId,
            playerName: name,
            roomCode: normalizedCode,
            reconnectToken: result.reconnectToken,
          });
        }
        resolve({ success, error });
      });
    });
  }

  function selectGameAction(gameId: string | null): void {
    ackAction('Game selection', (s, ack) => s.emit('lobby:selectGame', gameId, ack));
  }

  function readyAction(isReady: boolean): void {
    ackAction('Ready', (s, ack) => s.emit('lobby:ready', isReady, ack));
  }

  function startGameAction(): void {
    ackAction('Start game', (s, ack) => s.emit('lobby:startGame', ack));
  }

  function sendAction(action: GameAction<Id>): Promise<ActionResult> {
    const s = getSocket();
    connectionState.setActionError?.(null);

    return new Promise((resolve) => {
      let settled = false;
      const finish = (result: ActionResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (!result.ok) connectionState.setActionError?.(result.message);
        resolve(result);
      };
      const timer = setTimeout(
        () => finish({ ok: false, code: 'TIMEOUT', message: 'Server did not respond' }),
        ACK_TIMEOUT,
      );

      s.emit('game:action', action, (result: ActionResult) => {
        // Defend against a malformed ack from an older server.
        if (result && typeof result === 'object' && typeof result.ok === 'boolean') {
          finish(result);
        } else {
          finish({ ok: false, code: 'INTERNAL', message: 'Something went wrong' });
        }
      });
    });
  }

  function teardown(): void {
    if (socket) {
      socket.disconnect();
      socket = null;
      authedForConnection = false;
      reconnectInFlight = false;
    }
  }

  function disconnectSocket(): void {
    teardown();
    clearSession();
    playerState.reset();
    lobbyState.reset();
    gameState.reset();
  }

  return {
    getSocket,
    createRoomAction,
    joinRoomAction,
    selectGameAction,
    readyAction,
    startGameAction,
    sendAction,
    disconnectSocket,
    teardown,
  };
}
