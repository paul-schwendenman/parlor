import {
  defineGame, hasExactKeys, invalid, valid, validateByType,
  type GameContext, type PlayerContext, type TypedGameDefinition,
} from '@parlor/multiplayer';
import { ROUNDS, WordSplitEngine } from './engine.js';
import { wordSplitMeta } from './meta.js';
import type { WordSplitAction } from './types.js';

const STEP = 'word-split-step';

function commit(game: GameContext<WordSplitEngine>, kind: string, actorId?: string, details?: unknown) {
  if (game.state.gameOver) game.roomManager.finishGame(game.roomCode, game.state);
  game.roomManager.commitRoom(game.roomCode, { kind, actorId, details });
}

export { WordSplitEngine };

function drive(game: GameContext<WordSplitEngine>) {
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

function parseRound(round: unknown): number | null {
  return typeof round === 'number' && Number.isInteger(round) && round >= 1 && round <= ROUNDS ? round : null;
}

function act(game: PlayerContext<WordSplitEngine>, action: WordSplitAction) {
  game.state.act(game.playerId, action);
  drive(game);
  commit(game, 'player-move', game.playerId, action);
}

const game: TypedGameDefinition<'word-split', WordSplitEngine> = {
  meta: wordSplitMeta,
  createState: (_room, players) => new WordSplitEngine(players.map(({ id, name }) => ({ id, name }))),
  validateAction: (action) => validateByType<WordSplitAction>(action, {
    submit: (input) => {
      const round = parseRound(input.round);
      return round && hasExactKeys(input, ['type', 'round', 'word']) && typeof input.word === 'string' &&
        /^[a-z]{3,8}$/i.test(input.word) ? valid({ type: 'submit', round, word: input.word })
        : invalid('Enter a word with 3 to 8 letters.');
    },
    finish: (input) => {
      const round = parseRound(input.round);
      return round && hasExactKeys(input, ['type', 'round']) ? valid({ type: 'finish', round }) : invalid('Invalid round.');
    },
  }),
  actions: { submit: act, finish: act },
  getPlayerView: (engine, id) => engine.view(id),
  getSpectatorView: (engine) => engine.view(),
  isGameOver: (engine) => engine.gameOver,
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

export const wordSplitDefinition = defineGame(game);
