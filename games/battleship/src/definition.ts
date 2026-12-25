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
} from "@parlor/multiplayer";
import { BattleshipEngine, chooseTarget } from "./engine.js";
import { validFleet } from "./rules.js";
import { battleshipMeta } from "./meta.js";
import type { BattleshipAction } from "./types.js";

export { BattleshipEngine, chooseTarget };

const { commit, hooks } = createPersistentTurnDriver<BattleshipEngine>(
  "battleship-step",
  850,
  () => undefined,
);

function act(game: PlayerContext<BattleshipEngine>, action: BattleshipAction) {
  game.state.act(game.playerId, action);
  commit(game, "player-move", game.playerId, action);
}

const game: TypedGameDefinition<"battleship", BattleshipEngine> = {
  meta: battleshipMeta,
  createState: (_room, players) =>
    new BattleshipEngine(
      players.map(({ id, name }) => ({
        id,
        name,
        bot: RoomManager.isBotPlayer(id),
      })),
    ),
  validateAction: (action) =>
    validateByType<BattleshipAction>(action, {
      deploy: (input) =>
        hasExactKeys(input, ["type", "ships"]) && validFleet(input.ships)
          ? valid<BattleshipAction>({ type: "deploy", ships: input.ships })
          : invalid("Invalid fleet."),
      fire: (input) =>
        hasExactKeys(input, ["type", "cell"]) && isIntInRange(input.cell, 0, 99)
          ? valid<BattleshipAction>({ type: "fire", cell: input.cell })
          : invalid("Invalid target."),
    }),
  actions: { deploy: act, fire: act },
  getPlayerView: (state, id) => state.view(id),
  getSpectatorView: (state) => state.view(),
  isGameOver: (state) => state.gameOver,
  ...hooks,
  onRoomDestroyed: () => undefined,
};

export const battleshipDefinition = defineGame(game);
