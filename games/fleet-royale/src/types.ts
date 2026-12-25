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
  collisionsEnabled: boolean;
  players: (Captain & { ready: boolean; remaining: number; place?: number })[];
  ships: number[][];
  used: Ability[];
  scan?: { area: number[]; contacts: number[] };
  shots: { cell: number; hit: boolean; collision: boolean; wrecks: string[]; unresolved: boolean }[];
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
