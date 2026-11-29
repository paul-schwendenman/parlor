import {
  defineGame, hasExactKeys, invalid, isIntInRange, RoomManager, valid, validateByType,
  type GameContext, type PlayerContext, type TypedGameDefinition,
} from '@parlor/multiplayer';
import { BoggleEngine } from './engine.js';
import { boggleMeta } from './meta.js';
import type { BoggleAction } from './types.js';

const STEP = 'boggle-step';

function commit(game: GameContext<BoggleEngine>, kind: string, actorId?: string, details?: unknown) {
  if (game.state.gameOver) game.roomManager.finishGame(game.roomCode, game.state);
  game.roomManager.commitRoom(game.roomCode, { kind, actorId, details });
}

export { BoggleEngine };

function drive(game: GameContext<BoggleEngine>) {
  const { state, instance } = game;
  instance.cancel(STEP);
  if (state.gameOver) return;
  instance.schedule(() => {
    const phase = state.currentPhase;
    state.advance();
    drive(game);
    if (phase !== state.currentPhase) {
      commit(game, 'deadline', undefined, { phase });
      game.broadcast();
    }
  }, Math.max(1, state.deadline - Date.now()), STEP);
}

function act(game: PlayerContext<BoggleEngine>, action: BoggleAction) {
  game.state.act(game.playerId, action);
  drive(game);
  commit(game, 'player-move', game.playerId, action);
}

const round = (value: unknown): value is number => isIntInRange(value, 1, 20);
const word = (value: unknown): value is string => typeof value === 'string' && /^[a-z]{1,16}$/i.test(value.trim());

const game: TypedGameDefinition<'boggle', BoggleEngine> = {
  meta: boggleMeta,
  createState: (_room, players) => new BoggleEngine(players.map(({ id, name }) => ({
    id, name, bot: RoomManager.isBotPlayer(id),
  }))),
  validateAction: (action) => validateByType<BoggleAction>(action, {
    submit: (input) => hasExactKeys(input, ['type', 'round', 'word']) && round(input.round) && word(input.word)
      ? valid({ type: 'submit', round: input.round, word: input.word }) : invalid('Type a word using letters only.'),
    remove: (input) => hasExactKeys(input, ['type', 'round', 'word']) && round(input.round) && word(input.word)
      ? valid({ type: 'remove', round: input.round, word: input.word }) : invalid('Choose a word.'),
    done: (input) => hasExactKeys(input, ['type', 'round', 'done']) && round(input.round) && typeof input.done === 'boolean'
      ? valid({ type: 'done', round: input.round, done: input.done }) : invalid('Invalid action.'),
  }),
  actions: { submit: act, remove: act, done: act },
  getPlayerView: (state, id) => state.view(id),
  getSpectatorView: (state) => state.view(),
  isGameOver: (state) => state.gameOver,
  beforeFirstBroadcast: (game) => {
    drive(game);
    commit(game, 'initial-deal');
  },
  onPlayerDisconnect: (game) => {
    game.state.setConnected(game.playerId, false);
    commit(game, 'seat-disconnected', game.playerId);
  },
  onPlayerReconnect: (game) => {
    game.state.setConnected(game.playerId, true);
    drive(game);
    commit(game, 'player-connected', game.playerId);
  },
  onPlayerRemoved: (game) => {
    game.state.remove(game.playerId);
    drive(game);
    commit(game, 'player-removed', game.playerId);
  },
  onRoomDestroyed: () => undefined,
};

export const boggleDefinition = defineGame(game);
