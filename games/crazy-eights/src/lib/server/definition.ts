import {
  defineGame,
  RoomManager,
  type GameContext,
  type TypedGameDefinition,
} from '@parlor/multiplayer';
import { CrazyEightsEngine } from './game/CrazyEightsEngine.js';
import { DEFAULT_CONFIG } from '../types/game.js';
import { takeBotStep } from './game/takeBotStep.js';
import { validateCrazyEightsAction } from './validateAction.js';
import { crazyEightsMeta } from '../../meta.js';

export { CrazyEightsEngine };

function commit(game: GameContext<CrazyEightsEngine>, kind: string, actorId?: string, details?: unknown) {
  const { state, instance, roomManager, roomCode } = game;
  instance.cancel('turn');
  const active = state.getActivePlayerId();
  const bot = RoomManager.isBotPlayer(active);
  if (state.isGameOver()) {
    state.pendingAt = null;
    roomManager.finishGame(roomCode, state);
  } else if (bot || (!state.isConnected(active) && state.hasConnectedPlayer())) {
    state.pendingAt ??= Date.now() + (bot ? 450 : 0);
    instance.schedule(() => {
      if (state.isGameOver() || state.getActivePlayerId() !== active) return;
      state.pendingAt = null;
      if (bot) {
        const action = takeBotStep(state, active);
        commit(game, 'bot-move', active, action);
      } else {
        if (state.isConnected(active) || !state.hasConnectedPlayer()) return;
        state.takeAbsentTurn(active);
        commit(game, 'stand-in-move', active);
      }
      game.broadcast();
    }, Math.max(0, state.pendingAt - Date.now()), 'turn');
  } else state.pendingAt = null;
  roomManager.commitRoom(roomCode, { kind, actorId, details });
}

/** Crazy Eights on the typed game contract (plan 3.1b). Exported for tests; servers use `crazyEightsDefinition`. */
export const crazyEightsGame: TypedGameDefinition<'crazy-eights', CrazyEightsEngine> = {
  meta: crazyEightsMeta,

  validateAction: validateCrazyEightsAction,

  createState: (roomCode, players) =>
    new CrazyEightsEngine(
      players.map((p) => ({ id: p.id, name: p.name })),
      roomCode,
      DEFAULT_CONFIG,
    ),

  beforeFirstBroadcast: (game) => commit(game, 'initial-deal'),

  actions: {
    'play-card': (game, action) => {
      game.state.playCard(game.playerId, action.card);
      commit(game, 'player-move', game.playerId, action);
    },
    'draw-card': (game, action) => {
      game.state.drawCard(game.playerId);
      commit(game, 'player-move', game.playerId, action);
    },
    pass: (game, action) => {
      game.state.pass(game.playerId);
      commit(game, 'player-move', game.playerId, action);
    },
    'choose-suit': (game, action) => {
      game.state.chooseSuit(game.playerId, action.suit);
      commit(game, 'player-move', game.playerId, action);
    },
  },

  getPlayerView: (engine, playerId) => engine.getPlayerView(playerId),
  getSpectatorView: (engine) => engine.getSpectatorView(),
  isGameOver: (engine) => engine.isGameOver(),

  // A disconnected player keeps their seat for the grace window: their turn
  // gets a stand-in move now and each time it comes round until they return.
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

  // The game instance cancels pending bot and stand-in turns on destruction.
  onRoomDestroyed: () => undefined,
};

export const crazyEightsDefinition = defineGame(crazyEightsGame);
