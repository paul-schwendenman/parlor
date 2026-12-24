import type { Card, Suit } from '@parlor/cards';

export type EuchreAction =
  | { type: 'pass' }
  | { type: 'order-up'; alone: boolean }
  | { type: 'name-trump'; suit: Suit; alone: boolean }
  | { type: 'discard'; card: Card }
  | { type: 'play-card'; card: Card };

export type EuchrePhase = 'order-up' | 'name-trump' | 'discard' | 'playing' | 'trick-won' | 'round-scoring' | 'game-over';
export type Team = 0 | 1;

export interface TrickPlay {
  playerId: string;
  card: Card;
}

export interface RoundResult {
  team: Team;
  points: number;
  outcome: 'made' | 'march' | 'euchred' | 'lone-march';
}

/** One finished hand, as the score pad records it. */
export interface EuchreHand {
  round: number;
  dealerId: string;
  makerId: string;
  lonerId: string | null;
  trump: Suit;
  tricks: [number, number];
  result: RoundResult;
}

/** What happened at the table, for the shared screen's move log. Card plays show on the table itself. */
export type EuchreEvent = { seq: number } & (
  | { kind: 'deal'; round: number; dealerId: string; upCard: Card }
  | { kind: 'order-up'; playerId: string; card: Card; alone: boolean }
  | { kind: 'name-trump'; playerId: string; suit: Suit; alone: boolean }
  | { kind: 'redeal'; dealerId: string }
  | { kind: 'trick'; playerId: string }
  | { kind: 'hand'; round: number; makers: Team; result: RoundResult }
);

export interface EuchreView {
  stickTheDealer: boolean;
  phase: EuchrePhase;
  round: number;
  trickNumber: number;
  dealerId: string;
  activePlayerId: string | null;
  players: { id: string; name: string; bot: boolean; connected: boolean; team: Team; sittingOut: boolean }[];
  teams: [number, number];
  tricks: [number, number];
  goal: number;
  trump: Suit | null;
  makerId: string | null;
  lonerId: string | null;
  upCard: Card | null;
  turnedSuit: Suit;
  trick: TrickPlay[];
  trickWinnerId: string | null;
  result: RoundResult | null;
  winningTeam: Team | null;
  /** Every finished hand, oldest first. */
  hands: EuchreHand[];
  /** The latest table events, oldest first. */
  log: EuchreEvent[];
  myHand: Card[];
  playableCards: Card[];
  canPass: boolean;
}

declare module '@parlor/game-types' {
  interface GameViewMap { euchre: EuchreView }
  interface GameActionMap { euchre: EuchreAction }
}
