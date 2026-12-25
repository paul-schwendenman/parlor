export type MineAction =
  | { type: 'start'; mode: 'team' | 'contest'; mines: number }
  | { type: 'dig'; cell: number }
  | { type: 'flag'; cell: number };
export type Tile = number | 'mine' | 'flag' | 'hidden';
export interface MineView {
  players: { id: string; name: string; connected: boolean; bot: boolean; score: number }[];
  phase: 'setup' | 'playing' | 'game-over';
  mode: 'team' | 'contest';
  activePlayerId?: string;
  lives: number;
  mines: number;
  remaining: number;
  last?: number;
  tiles: Tile[];
}
declare module '@parlor/game-types' {
  interface GameViewMap {
    minefield: MineView;
  }
  interface GameActionMap {
    minefield: MineAction;
  }
}
