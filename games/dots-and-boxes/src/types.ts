export type DotsAndBoxesPhase = 'drawing' | 'game-over';
export type DotsAndBoxesAction = { type: 'draw'; line: number };

/** A finished turn: how many boxes the player closed before play moved on. */
export interface DotsAndBoxesEvent { seq: number; playerId: string; boxes: number }

export interface DotsAndBoxesPlayerView {
  id: string;
  name: string;
  bot: boolean;
  connected: boolean;
  seat: number;
  boxes: number;
}

export interface DotsAndBoxesView {
  phase: DotsAndBoxesPhase;
  /** Boxes along each side of the grid. */
  size: number;
  /** The seat that drew each line, or null. See rules.ts for the numbering. */
  lines: (number | null)[];
  /** The seat that claimed each box, row by row, or null. */
  owners: (number | null)[];
  players: DotsAndBoxesPlayerView[];
  activePlayerId: string | null;
  lastLine: number | null;
  /** Boxes closed so far this turn. */
  turnBoxes: number;
  canAct: boolean;
  /** Everyone tied for the most boxes, once the grid is full. */
  winnerIds: string[];
  /** Oldest first, capped. */
  log: DotsAndBoxesEvent[];
}

declare module '@parlor/game-types' {
  interface GameViewMap { 'dots-and-boxes': DotsAndBoxesView }
  interface GameActionMap { 'dots-and-boxes': DotsAndBoxesAction }
}
