import { RoomManager } from './RoomManager.js';
import type { GameContext, PlayerContext } from './defineGame.js';

interface AutomatedTurns {
  advanceReveal(): void;
  automaticMove(): ((() => unknown) & { actorId?: string }) | undefined;
}

/** Reschedule a game's single pending reveal or automated turn on its instance. */
export function createTurnDriver<State extends AutomatedTurns>(
  key: string,
  botDelay: number,
  revealDelay: (state: State) => number | undefined,
  afterStep?: (game: GameContext<State>) => void,
) {
  function drive(game: GameContext<State>) {
    const { state, instance } = game;
    instance.cancel(key);
    const reveal = revealDelay(state);
    if (reveal === undefined && !state.automaticMove()) return;
    instance.schedule(() => {
      if (reveal === undefined) state.automaticMove()?.();
      else state.advanceReveal();
      afterStep?.(game);
      game.broadcast();
      drive(game);
    }, reveal ?? botDelay, key);
  }
  return drive;
}

interface PersistentTurns extends AutomatedTurns {
  pendingAt: number | null;
  readonly currentPhase: string;
  readonly activePlayerId?: string | undefined;
  hasConnectedHuman(): boolean;
  setConnected(id: string, connected: boolean): void;
  remove?(id: string): void;
}

/** Compute the next deadline before saving each transition, including automated steps. */
export function createPersistentTurnDriver<State extends PersistentTurns>(
  key: string, botDelay: number, revealDelay: (state: State) => number | undefined,
  scheduleDeadline?: (game: GameContext<State>, afterExpire: () => void) => void,
) {
  function commit(game: GameContext<State>, kind: string, actorId?: string, details?: unknown) {
    const { state, instance, roomManager, roomCode } = game;
    instance.cancel(key);
    const phase = state.currentPhase;
    if (kind !== 'player-connected' && kind !== 'seat-disconnected') state.pendingAt = null;
    if (phase === 'game-over') {
      state.pendingAt = null;
      roomManager.finishGame(roomCode, state);
    } else if (state.hasConnectedHuman()) {
      const reveal = revealDelay(state);
      if (reveal === undefined && !state.automaticMove()) {
        state.pendingAt = null;
      } else {
        state.pendingAt ??= Date.now() + (reveal ?? botDelay);
        instance.schedule(() => {
          if (reveal !== undefined) {
            state.advanceReveal();
            commit(game, 'reveal', undefined, { phase });
          } else {
            const move = state.automaticMove();
            if (!move) return;
            const id = move.actorId ?? state.activePlayerId;
            if (id === undefined) throw new Error('Missing automated player');
            const action = move();
            commit(game, RoomManager.isBotPlayer(id) ? 'bot-move' : 'stand-in-move', id, action);
          }
          game.broadcast();
        }, Math.max(0, state.pendingAt - Date.now()), key);
      }
    }
    scheduleDeadline?.(game, () => commit(game, 'deadline', undefined, { phase }));
    roomManager.commitRoom(roomCode, { kind, actorId, details });
  }
  const hooks = {
    beforeFirstBroadcast: (game: GameContext<State>) => commit(game, 'initial-deal'),
    onPlayerDisconnect(game: PlayerContext<State>) {
      game.state.setConnected(game.playerId, false);
      commit(game, 'seat-disconnected', game.playerId);
    },
    onPlayerReconnect(game: PlayerContext<State>) {
      game.state.setConnected(game.playerId, true);
      commit(game, 'player-connected', game.playerId);
    },
    onPlayerRemoved(game: PlayerContext<State>) {
      if (game.state.remove) game.state.remove(game.playerId);
      else game.state.setConnected(game.playerId, false);
      commit(game, 'player-removed', game.playerId);
    },
  };
  return { commit, hooks };
}

/** Common seat and timer checks before reading game-specific turn data. */
interface SeatSnapshot {
  seats: { id: string; name: string; bot: boolean; connected: boolean }[];
  pendingAt: number | null;
}

export function validSeatSnapshot(state: SeatSnapshot, maxPlayers: number, minPlayers = 2): boolean {
  return !!state && Array.isArray(state.seats) && state.seats.length >= minPlayers && state.seats.length <= maxPlayers &&
    state.seats.every((seat) => seat && typeof seat.id === 'string' && seat.id && typeof seat.name === 'string' &&
      typeof seat.bot === 'boolean' && typeof seat.connected === 'boolean') &&
    new Set(state.seats.map(({ id }) => id)).size === state.seats.length &&
    (state.pendingAt === null || (Number.isSafeInteger(state.pendingAt) && state.pendingAt >= 0));
}

export function validTurnSnapshot(state: SeatSnapshot & { active: number }, maxPlayers: number): boolean {
  return validSeatSnapshot(state, maxPlayers) &&
    Number.isInteger(state.active) && state.active >= 0 && state.active < state.seats.length;
}
