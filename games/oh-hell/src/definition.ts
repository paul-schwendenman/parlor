import { houseRuleChoice } from '@parlor/game-types';
import { parseCard } from '@parlor/cards';
import {
  defineGame, hasExactKeys, invalid, RoomManager, type GameContext,
  type TypedGameDefinition, valid, validateByType,
} from '@parlor/multiplayer';
import { OhHellEngine } from './engine.js';
import { ohHellMeta, ohHellScoringRule } from './meta.js';
import type { OhHellAction } from './types.js';

const STEP = 'oh-hell-step';

function drive(game: GameContext<OhHellEngine>, resume = false): void {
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
      state.act(move.id, move.action);
    }
    drive(game);
    commit(game, move ? (state.isBot(move.id) ? 'bot-move' : 'stand-in-move') : 'reveal',
      move?.id, move?.action ?? { phase });
    game.broadcast();
  }, Math.max(0, state.pendingAt - Date.now()), STEP);
}

function commit(game: GameContext<OhHellEngine>, kind: string, actorId?: string, details?: unknown): void {
  if (game.state.currentPhase === 'game-over') game.roomManager.finishGame(game.roomCode, game.state);
  game.roomManager.commitRoom(game.roomCode, { kind, actorId, details });
}

export { OhHellEngine };

export const ohHellGame: TypedGameDefinition<'oh-hell', OhHellEngine> = {
  meta: ohHellMeta,
  createState: (_room, players, houseRules) => new OhHellEngine(players.map(({ id, name }) => ({
    id, name, bot: RoomManager.isBotPlayer(id),
  })), undefined, houseRuleChoice(ohHellScoringRule, houseRules?.[ohHellScoringRule.id]).value),
  validateAction: (action) => validateByType<OhHellAction>(action, {
    bid: (input) => hasExactKeys(input, ['type', 'tricks']) &&
      typeof input.tricks === 'number' && Number.isInteger(input.tricks) && input.tricks >= 0
      ? valid({ type: 'bid', tricks: input.tricks })
      : invalid('Choose a whole number of tricks.'),
    'play-card': (input) => {
      const card = hasExactKeys(input, ['type', 'card']) ? parseCard(input.card) : null;
      return card ? valid({ type: 'play-card', card }) : invalid('Invalid card.');
    },
  }),
  actions: { bid: act, 'play-card': act },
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

function act(game: GameContext<OhHellEngine> & { playerId: string }, action: OhHellAction): void {
  game.state.act(game.playerId, action);
  drive(game);
  commit(game, 'player-move', game.playerId, action);
}

export const ohHellDefinition = defineGame(ohHellGame);
