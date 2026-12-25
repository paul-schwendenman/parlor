export type FleetAction =
  | { type: 'deploy'; cells: number[] }
  | { type: 'fire'; target?: string; cell: number };
export interface FleetView {
  phase: string;
  activePlayerId?: string;
  winner?: string;
  players: {
    id: string;
    name: string;
    bot: boolean;
    connected: boolean;
    ready: boolean;
    place?: number;
    fleet: number[];
    sunk: number[][];
    shots: { cell: number; result: number }[];
  }[];
}
declare module '@parlor/game-types' {
  interface GameViewMap {
    'fleet-signal': FleetView;
  }
  interface GameActionMap {
    'fleet-signal': FleetAction;
  }
}
