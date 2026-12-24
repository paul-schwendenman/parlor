import {
  defineGame,
  isGameRuleError,
  RoomManager,
  type GameContext,
  type TypedGameDefinition,
} from '@parlor/multiplayer';
import { KingsCornerEngine } from './game/KingsCornerEngine.js';
import type { KingsCornerAction } from '../types/game.js';
import { AIPlayer, ACTION_DELAY, THINK_DELAY } from './ai/AIPlayer.js';
import { DEFAULT_CONFIG } from '../types/game.js';
import { validateKingsCornerAction } from './validateAction.js';
import { kingsCornerMeta } from '../../meta.js';

export { KingsCornerEngine };

type Game = GameContext<KingsCornerEngine>;
const AI_TURN_TIMEOUT = 30_000;
// Runtime ownership is local to this process. Only the bot's progress is persisted.
const running = new WeakSet<NonNullable<KingsCornerEngine['botTurn']>>();

function commit(game: Game, kind: string, actorId?: string, details?: unknown) {
  const { state, instance, roomManager, roomCode } = game;
  instance.cancel('turn');
  const active = state.getActivePlayerId();
  if (state.isGameOver()) {
    state.botTurn = null;
    state.pendingAt = null;
    roomManager.finishGame(roomCode, state);
  } else if (RoomManager.isBotPlayer(active)) {
    state.botTurn ??= { until: Date.now() + AI_TURN_TIMEOUT, step: 'play' };
    state.pendingAt ??= Date.now() + (state.getPhase() === 'drawing' ? THINK_DELAY : ACTION_DELAY);
    if (!running.has(state.botTurn)) instance.schedule(() => handleAITurn(game, active), 0, 'turn');
  } else {
    state.botTurn = null;
    state.pendingAt = null;
    if (!state.isConnected(active) && state.hasConnectedPlayer()) {
      state.pendingAt = Date.now();
      instance.schedule(() => {
        if (state.isGameOver() || state.getActivePlayerId() !== active ||
            state.isConnected(active) || !state.hasConnectedPlayer()) return;
        state.takeAbsentTurn(active);
        commit(game, 'stand-in-move', active);
        game.broadcast();
      }, 0, 'turn');
    }
  }
  roomManager.commitRoom(roomCode, { kind, actorId, details });
}

async function handleAITurn(game: Game, botId: string): Promise<void> {
  const { state, instance } = game;
  const turn = state.botTurn;
  if (!turn || !instance.isCurrent() || state.isGameOver() || state.getActivePlayerId() !== botId) return;
  running.add(turn);
  const remaining = turn.until - Date.now();
  const result = remaining <= 0 ? 'timed-out' : await instance.runWithTimeout((signal) => {
    function applyMove(action: KingsCornerAction, move: () => void) {
      if (signal.aborted || !instance.isCurrent() || state.isGameOver() || state.botTurn !== turn) return false;
      try {
        move();
      } catch (err) {
        if (!isGameRuleError(err)) throw err;
        return false;
      }
      if (action.type === 'end-turn') {
        state.botTurn = null;
        state.pendingAt = null;
      } else {
        turn!.step = action.type === 'move-pile' ? 'after-pile' : 'play';
        state.pendingAt = Date.now() + ACTION_DELAY;
      }
      commit(game, 'bot-move', botId, action);
      game.broadcast();
      return true;
    }

    return new AIPlayer().takeTurn({
      onDrawCard: () => applyMove({ type: 'draw-card' }, () => state.drawCard(botId)),
      onPlayCard: (card, target) => applyMove({ type: 'play-card', card, target }, () => state.playCard(botId, card, target)),
      onMovePile: (from, to) => applyMove({ type: 'move-pile', from, to }, () => state.movePile(botId, from, to)),
      onEnding: () => {
        if (signal.aborted || !instance.isCurrent() || state.botTurn !== turn) return;
        turn.step = 'end';
        state.pendingAt = Date.now() + ACTION_DELAY;
        commit(game, 'bot-ending', botId);
      },
      onEndTurn: () => applyMove({ type: 'end-turn' }, () => state.endTurn(botId)),
      getView: () => state.getPlayerView(botId),
    }, signal, instance, { step: turn.step, at: state.pendingAt! });
  }, remaining);

  if (result !== 'timed-out' || !instance.isCurrent() || state.isGameOver() || state.botTurn !== turn) return;
  state.takeTimedOutTurn(botId);
  state.botTurn = null;
  state.pendingAt = null;
  commit(game, 'bot-timeout', botId);
  game.broadcast();
}

/** Kings Corner on the typed game contract (plan 3.1b). Servers use `kingsCornerDefinition`. */
export const kingsCornerGame: TypedGameDefinition<'kings-corner', KingsCornerEngine> = {
  meta: kingsCornerMeta,

  validateAction: validateKingsCornerAction,

  createState: (roomCode, players) =>
    new KingsCornerEngine(
      players.map((p) => ({ id: p.id, name: p.name })),
      roomCode,
      DEFAULT_CONFIG,
    ),

  beforeFirstBroadcast: (game) => commit(game, 'initial-deal'),

  actions: {
    'draw-card': (game, action) => {
      game.state.drawCard(game.playerId);
      commit(game, 'player-move', game.playerId, action);
    },
    'play-card': (game, action) => {
      game.state.playCard(game.playerId, action.card, action.target);
      commit(game, 'player-move', game.playerId, action);
    },
    'move-pile': (game, action) => {
      game.state.movePile(game.playerId, action.from, action.to);
      commit(game, 'player-move', game.playerId, action);
    },
    'end-turn': (game, action) => {
      game.state.endTurn(game.playerId);
      commit(game, 'player-move', game.playerId, action);
    },
  },

  getPlayerView: (engine, playerId) => engine.getPlayerView(playerId),
  getSpectatorView: (engine) => engine.getSpectatorView(),
  isGameOver: (engine) => engine.isGameOver(),

  onPlayerDisconnect: (game) => {
    game.state.handleDisconnect(game.playerId);
    commit(game, 'seat-disconnected', game.playerId);
  },
  onPlayerReconnect: (game) => {
    game.state.handleReconnect(game.playerId);
    // Stand-ins pause while nobody is connected; a return resumes them.
    commit(game, 'player-connected', game.playerId);
  },

  // The seat is gone for good: stand in for this turn if it is theirs, then
  // take it out of the turn order (the game ends if one seat is left).
  onPlayerRemoved: (game) => {
    game.state.removePlayer(game.playerId);
    commit(game, 'player-removed', game.playerId);
  },

  // Bot turns live on the game instance, which the core has already invalidated.
  onRoomDestroyed: () => undefined,
};

export const kingsCornerDefinition = defineGame(kingsCornerGame);
