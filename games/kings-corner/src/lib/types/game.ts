import type { Card } from '@parlor/cards';

export { RANKS, SUITS, type Card, type Rank, type Suit } from '@parlor/cards';

export const CARDINAL_POSITIONS = ['north', 'south', 'east', 'west'] as const;
export const CORNER_POSITIONS = ['northeast', 'southeast', 'southwest', 'northwest'] as const;
export const ALL_POSITIONS = [...CARDINAL_POSITIONS, ...CORNER_POSITIONS] as const;
export type PilePosition = (typeof ALL_POSITIONS)[number];

export interface Pile {
  position: PilePosition;
  cards: Card[];
}

export type KingsCornerPhase = 'drawing' | 'playing' | 'game-over';

export type KingsCornerAction =
  | { type: 'play-card'; card: Card; target: PilePosition }
  | { type: 'move-pile'; from: PilePosition; to: PilePosition }
  | { type: 'draw-card' }
  | { type: 'end-turn' };

export interface KingsCornerPlayerInfo {
  id: string;
  name: string;
  cardCount: number;
  connected: boolean;
  isBot: boolean;
  /** Cards this seat has laid on the table. */
  played: number;
  /** Kings among them, opened in a corner. */
  kings: number;
  /** Piles this seat has moved. */
  moves: number;
}

/** What happened at the table, for the shared screen's move log. Draws stay face down. */
export type KingsCornerEvent = { seq: number; playerId: string } & (
  | { kind: 'draw' }
  | { kind: 'play'; card: Card; target: PilePosition }
  | { kind: 'move'; from: PilePosition; to: PilePosition; card: Card }
  | { kind: 'pass' }
);

export interface PlayableCard {
  card: Card;
  validTargets: PilePosition[];
}

export interface MovablePile {
  from: PilePosition;
  validTargets: PilePosition[];
}

export interface KingsCornerPlayerView {
  myHand: Card[];
  players: KingsCornerPlayerInfo[];
  myIndex: number;
  activePlayerIndex: number;
  isActivePlayer: boolean;
  piles: Pile[];
  drawPileCount: number;
  phase: KingsCornerPhase;
  winner: { id: string; name: string } | null;
  gameOver: boolean;
  /** Revealed only when an empty-stock impasse ends the hand. */
  penalties?: Record<string, number>;
  playableCards: PlayableCard[];
  movablePiles: MovablePile[];
  canEndTurn: boolean;
  mustPlayKing: boolean;
  /** The latest table events, oldest first. */
  log: KingsCornerEvent[];
}

export interface KingsCornerConfig {
  turnTimer: number | null;
}

export const DEFAULT_CONFIG: KingsCornerConfig = {
  turnTimer: null,
};

// Kings Corner's entries in the `game:state` and `game:action` wire maps (plans 3.1b, 3.5). Spectators get
// the same shape with `myIndex: -1` and an empty hand.
declare module '@parlor/game-types' {
  interface GameViewMap {
    'kings-corner': KingsCornerPlayerView;
  }
  interface GameActionMap {
    'kings-corner': KingsCornerAction;
  }
}
