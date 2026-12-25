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
import { FleetSignalEngine } from './engine.js';
import { validFleet } from './rules.js';
import { fleetSignalMeta } from './meta.js';
import type { FleetAction } from './types.js';

export { FleetSignalEngine };

const { commit, hooks } = createPersistentTurnDriver<FleetSignalEngine>(
  'fleet-signal-step',
  850,
  () => undefined,
);

function act(game: PlayerContext<FleetSignalEngine>, action: FleetAction) {
  game.state.act(game.playerId, action);
  commit(game, 'player-move', game.playerId, action);
}

const game: TypedGameDefinition<'fleet-signal', FleetSignalEngine> = {
  meta: fleetSignalMeta,
  createState: (_room, players) =>
    new FleetSignalEngine(
      players.map(({ id, name }) => ({
        id,
        name,
        bot: RoomManager.isBotPlayer(id),
      })),
    ),
  validateAction: (action) =>
    validateByType<FleetAction>(action, {
      deploy: (input) =>
        hasExactKeys(input, ['type', 'cells']) && validFleet(input.cells)
          ? valid<FleetAction>({ type: 'deploy', cells: input.cells })
          : invalid('Invalid fleet.'),
      fire: (input) =>
        (hasExactKeys(input, ['type', 'cell']) ||
          (hasExactKeys(input, ['type', 'cell', 'target']) && typeof input.target === 'string')) &&
        isIntInRange(input.cell, 0, 35)
          ? valid<FleetAction>({
              type: 'fire',
              cell: input.cell,
              target: typeof input.target === 'string' ? input.target : undefined,
            })
          : invalid('Invalid target.'),
    }),
  actions: { deploy: act, fire: act },
  getPlayerView: (state, id) => state.view(id),
  getSpectatorView: (state) => state.view(),
  isGameOver: (state) => state.gameOver,
  ...hooks,
  onRoomDestroyed: () => undefined,
};

export const fleetSignalDefinition = defineGame(game);
