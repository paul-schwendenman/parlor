export type BattleshipAction =
  { type: "deploy"; ships: number[][] } | { type: "fire"; cell: number };

export interface BattleshipShot {
  cell: number;
  hit: boolean;
  /** Index into FLEET of the ship this shot sank. */
  sank?: number;
}

export interface BattleshipView {
  phase: "deploy" | "fire" | "game-over";
  activePlayerId?: string;
  winner?: string;
  /** The most recent shot, with who fired it. */
  lastShot?: BattleshipShot & { by: string };
  players: {
    id: string;
    name: string;
    bot: boolean;
    connected: boolean;
    ready: boolean;
    /** This seat's ships: only for its owner, or everyone once the game ends. */
    fleet: number[][];
    /** Shots fired at this seat's waters. */
    shots: BattleshipShot[];
    /** Ships of this seat that have sunk, revealed to everyone. */
    sunk: { ship: number; cells: number[] }[];
  }[];
}

declare module "@parlor/game-types" {
  interface GameViewMap {
    battleship: BattleshipView;
  }
  interface GameActionMap {
    battleship: BattleshipAction;
  }
}
