import { parseCard } from '@parlor/cards';
import {
  defineGame, hasExactKeys, invalid, isIntInRange, RoomManager, valid, validateByType,
  type GameContext, type TypedGameDefinition,
} from '@parlor/multiplayer';
import { SpadesEngine } from './engine.js';
import { spadesMeta } from './meta.js';
import type { SpadesAction } from './types.js';

const STEP = 'spades-step';

function drive(game: GameContext<SpadesEngine>, resume = false): void {
  const { state, instance } = game;
  instance.cancel(STEP);
  if (!state.hasConnectedHuman()) return;

  const phase = state.currentPhase;
  const revealDelay = phase === 'round-scoring' ? 6500 : phase === 'trick-won' ? 1200 : 0;
  if (!revealDelay && !state.automaticAction()) {
    state.pendingAt = null;
    return;
  }
  state.pendingAt = (resume ? state.pendingAt : null) ?? Date.now() + (revealDelay || 450);

  instance.schedule(() => {
    const move = revealDelay ? undefined : state.automaticAction();
    if (revealDelay) {
      state.advanceReveal();
    } else {
      if (!move) return;
      const { id, action } = move;
      if (action.type === 'bid') state.bid(id, action.amount);
      else state.playCard(id, action.card);
    }
    drive(game);
    commit(game, move ? (state.isBot(move.id) ? 'bot-move' : 'stand-in-move') : 'reveal',
      move?.id, move?.action ?? { phase });
    game.broadcast();
  }, Math.max(0, state.pendingAt - Date.now()), STEP);
}

function commit(game: GameContext<SpadesEngine>, kind: string, actorId?: string, details?: unknown): void {
  if (game.state.currentPhase === 'game-over') game.roomManager.finishGame(game.roomCode, game.state);
  game.roomManager.commitRoom(game.roomCode, { kind, actorId, details });
}

export { SpadesEngine };

export const spadesGame: TypedGameDefinition<'spades', SpadesEngine> = {
  meta: spadesMeta,
  createState: (_room, players) => new SpadesEngine(players.map(({ id, name }) => ({
    id, name, bot: RoomManager.isBotPlayer(id),
  }))),
  validateAction: (action) => validateByType<SpadesAction>(action, {
    bid: (input) => hasExactKeys(input, ['type', 'amount']) && isIntInRange(input.amount, 0, 13)
      ? valid({ type: 'bid', amount: input.amount })
      : invalid('Choose a bid from 0 to 13.'),
    'play-card': (input) => {
      const card = hasExactKeys(input, ['type', 'card']) ? parseCard(input.card) : null;
      return card ? valid({ type: 'play-card', card }) : invalid('Invalid card.');
    },
  }),
  actions: {
    bid: (game, { amount }) => {
      game.state.bid(game.playerId, amount);
      drive(game);
      commit(game, 'player-move', game.playerId, { type: 'bid', amount });
    },
    'play-card': (game, { card }) => {
      game.state.playCard(game.playerId, card);
      drive(game);
      commit(game, 'player-move', game.playerId, { type: 'play-card', card });
    },
  },
  getPlayerView: (engine, id) => engine.view(id),
  getSpectatorView: (engine) => engine.view(),
  isGameOver: (engine) => engine.currentPhase === 'game-over',
  beforeFirstBroadcast: (game) => {
    drive(game);
    commit(game, 'initial-deal');
  },
  onPlayerDisconnect: (game) => {
    game.state.setConnected(game.playerId, false);
    drive(game);
    commit(game, 'seat-disconnected', game.playerId);
  },
  onPlayerReconnect: (game) => {
    game.state.setConnected(game.playerId, true);
    drive(game, true);
    commit(game, 'player-connected', game.playerId);
  },
  onPlayerRemoved: (game) => {
    game.state.setConnected(game.playerId, false);
    drive(game);
    commit(game, 'player-removed', game.playerId);
  },
  onRoomDestroyed: () => undefined,
};

export const spadesDefinition = defineGame(spadesGame);
