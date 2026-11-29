import { parseCard, SUITS } from '@parlor/cards';
import {
  defineGame, hasExactKeys, invalid, isOneOf, RoomManager, type ActionValidation,
  type GameContext, type TypedGameDefinition, typeOnly, valid, validateByType,
} from '@parlor/multiplayer';
import { EuchreEngine } from './engine.js';
import { euchreMeta, stickTheDealerRule } from './meta.js';
import type { EuchreAction } from './types.js';

const STEP = 'euchre-step';

function apply(state: EuchreEngine, id: string, action: EuchreAction): void {
  switch (action.type) {
    case 'pass': return state.pass(id);
    case 'order-up': return state.orderUp(id, action.alone);
    case 'name-trump': return state.nameTrump(id, action.suit, action.alone);
    case 'discard': return state.discard(id, action.card);
    case 'play-card': return state.playCard(id, action.card);
  }
}

function drive(game: GameContext<EuchreEngine>, resume = false): void {
  const { state, instance } = game;
  instance.cancel(STEP);
  if (!state.hasConnectedHuman()) return;
  const phase = state.currentPhase;
  const revealDelay = phase === 'round-scoring' ? 5500 : phase === 'trick-won' ? 1200 : 0;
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
      apply(state, move.id, move.action);
    }
    drive(game);
    commit(game, move ? (state.isBot(move.id) ? 'bot-move' : 'stand-in-move') : 'reveal',
      move?.id, move?.action ?? { phase });
    game.broadcast();
  }, Math.max(0, state.pendingAt - Date.now()), STEP);
}

function cardAction(type: 'discard' | 'play-card') {
  return (input: Record<string, unknown>): ActionValidation<EuchreAction> => {
    const card = hasExactKeys(input, ['type', 'card']) ? parseCard(input.card) : null;
    return card ? valid({ type, card }) : invalid('Invalid card.');
  };
}

function commit(game: GameContext<EuchreEngine>, kind: string, actorId?: string, details?: unknown): void {
  if (game.state.currentPhase === 'game-over') game.roomManager.finishGame(game.roomCode, game.state);
  game.roomManager.commitRoom(game.roomCode, { kind, actorId, details });
}

export { EuchreEngine };

export const euchreGame: TypedGameDefinition<'euchre', EuchreEngine> = {
  meta: euchreMeta,
  createState: (_room, players, houseRules) => new EuchreEngine(players.map(({ id, name }) => ({
    id, name, bot: RoomManager.isBotPlayer(id),
  })), undefined, undefined, houseRules?.[stickTheDealerRule.id] !== 'off'),
  validateAction: (action) => validateByType<EuchreAction>(action, {
    pass: typeOnly('pass'),
    'order-up': (input) => hasExactKeys(input, ['type', 'alone']) && typeof input.alone === 'boolean'
      ? valid({ type: 'order-up', alone: input.alone })
      : invalid('Choose whether to play alone.'),
    'name-trump': (input) => hasExactKeys(input, ['type', 'suit', 'alone']) &&
      isOneOf(input.suit, SUITS) && typeof input.alone === 'boolean'
      ? valid({ type: 'name-trump', suit: input.suit, alone: input.alone })
      : invalid('Choose a valid trump suit and whether to play alone.'),
    discard: cardAction('discard'),
    'play-card': cardAction('play-card'),
  }),
  actions: {
    pass: (game, action) => act(game, action),
    'order-up': (game, action) => act(game, action),
    'name-trump': (game, action) => act(game, action),
    discard: (game, action) => act(game, action),
    'play-card': (game, action) => act(game, action),
  },
  getPlayerView: (state, id) => state.view(id),
  getSpectatorView: (state) => state.view(),
  isGameOver: (state) => state.currentPhase === 'game-over',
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

function act(game: GameContext<EuchreEngine> & { playerId: string }, action: EuchreAction): void {
  apply(game.state, game.playerId, action);
  drive(game);
  commit(game, 'player-move', game.playerId, action);
}

export const euchreDefinition = defineGame(euchreGame);
