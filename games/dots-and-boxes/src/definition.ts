import {
  createPersistentTurnDriver, defineGame, hasExactKeys, invalid, isIntInRange, RoomManager, valid, validateByType,
  type TypedGameDefinition,
} from '@parlor/multiplayer';
import { DotsAndBoxesEngine } from './engine.js';
import { dotsAndBoxesMeta, gridSizeRule } from './meta.js';
import { GRID_SIZES, MAX_LINES } from './rules.js';
import type { DotsAndBoxesAction } from './types.js';

export { DotsAndBoxesEngine };

const { commit, hooks } = createPersistentTurnDriver<DotsAndBoxesEngine>('dots-and-boxes-step', 700, () => undefined);

export const dotsAndBoxesGame: TypedGameDefinition<'dots-and-boxes', DotsAndBoxesEngine> = {
  meta: dotsAndBoxesMeta,
  createState: (_room, players, houseRules) => new DotsAndBoxesEngine(players.map(({ id, name }) => ({
    id, name, bot: RoomManager.isBotPlayer(id),
  })), undefined, GRID_SIZES.find((size) => String(size) === houseRules?.[gridSizeRule.id])),
  validateAction: (action) => validateByType<DotsAndBoxesAction>(action, {
    draw: (input) => hasExactKeys(input, ['type', 'line']) && isIntInRange(input.line, 0, MAX_LINES - 1)
      ? valid({ type: 'draw', line: input.line }) : invalid('Choose a line.'),
  }),
  actions: {
    draw: (game, action) => {
      game.state.act(game.playerId, action);
      commit(game, 'player-move', game.playerId, action);
    },
  },
  getPlayerView: (state, id) => state.view(id),
  getSpectatorView: (state) => state.view(),
  isGameOver: (state) => state.currentPhase === 'game-over',
  ...hooks,
  onRoomDestroyed: () => undefined,
};

export const dotsAndBoxesDefinition = defineGame(dotsAndBoxesGame);
