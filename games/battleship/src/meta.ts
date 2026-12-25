import type { GameMeta } from "@parlor/game-types";
import type {} from "./types.js";

export const battleshipMeta: GameMeta & { id: "battleship" } = {
  id: "battleship",
  name: "Battleship",
  description:
    "Hide five ships on a 10×10 grid, then trade shots until one fleet is sunk.",
  minPlayers: 2,
  maxPlayers: 2,
  minutes: { min: 10, max: 20 },
  kind: "board",
  weight: "light",
  format: "individual",
  tags: ["classic", "naval", "family"],
  displayModes: ["peer"],
  supportsBots: true,
};
