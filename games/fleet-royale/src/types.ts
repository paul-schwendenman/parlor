export type RoyaleAction =
  | { type: 'deploy'; ships: number[][] }
  | { type: 'fire'; cell: number }
  | { type: 'sonar'; cell: number }
  | { type: 'barrage'; cells: number[] }
  | { type: 'relocate'; ship: number; cells: number[] };
export type Ability = 'sonar' | 'barrage' | 'relocate';
export type Captain = { id: string; name: string; bot: boolean; connected: boolean };
export interface RoyaleView {
  phase: 'deploy' | 'battle' | 'game-over';
  activePlayerId?: string;
  winner?: string;
  size: number;
  sunkShips: { owner: string; cells: number[] }[];
  collisionsEnabled: boolean;
  players: (Captain & { ready: boolean; remaining: number; place?: number })[];
  ships: number[][];
  used: Ability[];
  scan?: { area: number[]; contacts: number[] };
  shots: { cell: number; hit: boolean; collision: boolean; wrecks: string[]; unresolved: boolean }[];
  log: string[];
  search: { turns: number; cells: number[] };
  last?: { name?: string; type: Exclude<RoyaleAction['type'], 'deploy'>; cells: number[] };
}
declare module '@parlor/game-types' {
  interface GameViewMap {
    'fleet-royale': RoyaleView;
  }
  interface GameActionMap {
    'fleet-royale': RoyaleAction;
  }
}
