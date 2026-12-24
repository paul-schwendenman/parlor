import {
  defineGame, hasExactKeys, invalid, isIntInRange, RoomManager, valid, validateByType,
  type GameContext, type PlayerContext, type TypedGameDefinition,
} from '@parlor/multiplayer';
import { TheMindEngine } from './engine.js';
import { theMindMeta } from './meta.js';
import type { MindAction } from './types.js';

const TICK = 'the-mind-tick';

export { TheMindEngine };

function commit(game: GameContext<TheMindEngine>, kind: string, actorId?: string, details?: unknown) {
  const { state, instance, roomManager, roomCode } = game;
  instance.cancel(TICK);
  if (state.gameOver) roomManager.finishGame(roomCode, state);
  const at = state.nextDeadline();
  if (at !== null) {
    instance.schedule(() => {
      const phase = state.currentPhase;
      const move = state.tick();
      if (move) {
        commit(game, RoomManager.isBotPlayer(move.id) ? 'bot-move' : 'stand-in-move', move.id, move.action);
      } else {
        commit(game, 'deadline', undefined, { phase, at });
      }
      game.broadcast();
    }, Math.max(0, Math.ceil(at - Date.now())), TICK);
  }
  roomManager.commitRoom(roomCode, { kind, actorId, details });
}

function act(game: PlayerContext<TheMindEngine>, action: MindAction) {
  game.state.act(game.playerId, action);
  commit(game, 'player-move', game.playerId, action);
}

function connected(game: PlayerContext<TheMindEngine>, value: boolean) {
  game.state.setConnected(game.playerId, value);
  commit(game, value ? 'player-connected' : 'seat-disconnected', game.playerId);
}

const bare = (type: 'stop' | 'propose-star') => (input: Record<string, unknown>) =>
  hasExactKeys(input, ['type']) ? valid<MindAction>({ type }) : invalid('Invalid action.');

const game: TypedGameDefinition<'the-mind', TheMindEngine> = {
  meta: theMindMeta,
  createState: (_room, players) => new TheMindEngine(players.map(({ id, name }) => ({
    id, name, bot: RoomManager.isBotPlayer(id),
  }))),
  validateAction: (action) => validateByType<MindAction>(action, {
    play: (input) => hasExactKeys(input, ['type', 'card']) && isIntInRange(input.card, 1, 100)
      ? valid({ type: 'play', card: input.card }) : invalid('Choose a card.'),
    ready: (input) => hasExactKeys(input, ['type', 'ready']) && typeof input.ready === 'boolean'
      ? valid({ type: 'ready', ready: input.ready }) : invalid('Invalid ready.'),
    'vote-star': (input) => hasExactKeys(input, ['type', 'agree']) && typeof input.agree === 'boolean'
      ? valid({ type: 'vote-star', agree: input.agree }) : invalid('Invalid vote.'),
    stop: bare('stop'),
    'propose-star': bare('propose-star'),
  }),
  actions: { play: act, ready: act, stop: act, 'propose-star': act, 'vote-star': act },
  getPlayerView: (state, id) => state.view(id),
  getSpectatorView: (state) => state.view(),
  isGameOver: (state) => state.gameOver,
  beforeFirstBroadcast: (game) => commit(game, 'initial-deal'),
  onPlayerDisconnect: (game) => connected(game, false),
  onPlayerReconnect: (game) => connected(game, true),
  onPlayerRemoved: (game) => {
    game.state.remove(game.playerId);
    commit(game, 'player-removed', game.playerId);
  },
  onRoomDestroyed: () => undefined,
};

export const theMindDefinition = defineGame(game);
