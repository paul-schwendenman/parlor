import {
  createPersistentTurnDriver,
  defineGame,
  hasExactKeys,
  invalid,
  isIntInRange,
  RoomManager,
  valid,
  validateByType,
  type PlayerContext,
  type TypedGameDefinition,
} from '@parlor/multiplayer';
import { MinefieldEngine } from './engine.js';

import { minefieldMeta } from './meta.js';
import type { MineAction } from './types.js';

export { MinefieldEngine };

const { commit, hooks } = createPersistentTurnDriver<MinefieldEngine>('minefield-step', 850, () => undefined);

function cellAction(type: 'dig' | 'flag', input: Record<string, unknown>) {
  return hasExactKeys(input, ['type', 'cell']) && isIntInRange(input.cell, 0, 63)
    ? valid<MineAction>({ type, cell: input.cell })
    : invalid('Choose a tile.');
}

function act(game: PlayerContext<MinefieldEngine>, action: MineAction) {
  game.state.act(game.playerId, action);
  commit(game, 'player-move', game.playerId, action);
}

const game: TypedGameDefinition<'minefield', MinefieldEngine> = {
  meta: minefieldMeta,
  createState: (_room, players) =>
    new MinefieldEngine(
      players.map(({ id, name }) => ({
        id,
        name,
        bot: RoomManager.isBotPlayer(id),
      })),
    ),
  validateAction: (action) =>
    validateByType<MineAction>(action, {
      start: (input) =>
        hasExactKeys(input, ['type', 'mode', 'mines']) &&
        (input.mode === 'team' || input.mode === 'contest') &&
        (input.mines === 8 || input.mines === 12 || input.mines === 16)
          ? valid<MineAction>({ type: 'start', mode: input.mode, mines: input.mines })
          : invalid('Choose a field.'),
      dig: (input) => cellAction('dig', input),
      flag: (input) => cellAction('flag', input),
    }),
  actions: { start: act, dig: act, flag: act },
  getPlayerView: (state) => state.view(),
  getSpectatorView: (state) => state.view(),
  isGameOver: (state) => state.gameOver,
  ...hooks,
  onRoomDestroyed: () => undefined,
};

export const minefieldDefinition = defineGame(game);
