import type { Column, ColumnMap, Move, PairingOption } from './rules.js';

export type CantStopPhase = 'first-roll' | 'choosing' | 'deciding' | 'busted' | 'claimed' | 'game-over';
export type CantStopAction = { type: 'roll' } | { type: 'place'; columns: Move } | { type: 'stop' };

/** How a turn ended, for the shared screen's move log. Rolls and moves show on the board itself. */
export type CantStopEvent = { seq: number; playerId: string; rolls: number } & (
  | { kind: 'stop'; moved: Column[]; claimed: Column[] }
  | { kind: 'bust'; lost: number }
);

export interface CantStopPlayerView {
  id: string;
  name: string;
  bot: boolean;
  connected: boolean;
  seat: number;
  markers: ColumnMap<number>;
  claimed: Column[];
  busts: number;
}

export interface CantStopView {
  phase: CantStopPhase;
  goal: number;
  players: CantStopPlayerView[];
  activePlayerId: string | null;
  claimedBy: ColumnMap<string>;
  runners: ColumnMap<number>;
  dice: number[] | null;
  rollId: number;
  pairings: PairingOption[] | null;
  lastMove: Move | null;
  canAct: boolean;
  canStop: boolean;
  stopWins: boolean;
  certainBust: boolean;
  winnerId: string | null;
  turn: number;
  /** Rolls made so far this turn. */
  turnRolls: number;
  /** Oldest first, capped. */
  log: CantStopEvent[];
}

declare module '@parlor/game-types' {
  interface GameViewMap { 'cant-stop': CantStopView }
  interface GameActionMap { 'cant-stop': CantStopAction }
}
