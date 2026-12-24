import { RoomManager } from './RoomManager.js';
import type { GameContext } from './defineGame.js';

interface AutomatedTurns {
  advanceReveal(): void;
  automaticMove(): (() => unknown) | undefined;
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
  readonly activePlayerId: string;
  hasConnectedHuman(): boolean;
}

/** Compute the next deadline before saving each transition, including automated steps. */
export function createPersistentTurnDriver<State extends PersistentTurns>(
  key: string, botDelay: number, revealDelay: (state: State) => number | undefined,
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
            const id = state.activePlayerId;
            const action = move();
            commit(game, RoomManager.isBotPlayer(id) ? 'bot-move' : 'stand-in-move', id, action);
          }
          game.broadcast();
        }, Math.max(0, state.pendingAt - Date.now()), key);
      }
    }
    roomManager.commitRoom(roomCode, { kind, actorId, details });
  }
  return commit;
}
