import {
  createPersistentTurnDriver,
  defineGame,
  invalid,
  RoomManager,
  valid,
  type PlayerContext,
  type TypedGameDefinition,
} from '@parlor/multiplayer';
import { FleetRoyaleEngine } from './engine.js';
import { isAction } from './rules.js';
import { fleetRoyaleMeta } from './meta.js';
import type { RoyaleAction } from './types.js';

export { FleetRoyaleEngine };

const { commit, hooks } = createPersistentTurnDriver<FleetRoyaleEngine>(
  'fleet-royale-step',
  850,
  () => undefined,
);

function act(game: PlayerContext<FleetRoyaleEngine>, action: RoyaleAction) {
  game.state.act(game.playerId, action);
  commit(game, 'player-move', game.playerId, action);
}

const game: TypedGameDefinition<'fleet-royale', FleetRoyaleEngine> = {
  meta: fleetRoyaleMeta,
  createState: (_room, players) =>
    new FleetRoyaleEngine(
      players.map(({ id, name }) => ({
        id,
        name,
        bot: RoomManager.isBotPlayer(id),
      })),
    ),
  validateAction: (input) => (isAction(input) ? valid(input) : invalid('Choose a legal maneuver.')),
  actions: { deploy: act, fire: act, sonar: act, barrage: act, relocate: act },
  getPlayerView: (state, id) => state.view(id),
  getSpectatorView: (state) => state.view(),
  isGameOver: (state) => state.gameOver,
  ...hooks,
  onRoomDestroyed: () => undefined,
};

export const fleetRoyaleDefinition = defineGame(game);
