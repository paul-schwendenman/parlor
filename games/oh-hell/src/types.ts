import type { Card } from '@parlor/cards';
import type { OhHellScoring } from './meta.js';

export type OhHellAction = { type: 'bid'; tricks: number } | { type: 'play-card'; card: Card };
export type OhHellPhase = 'bidding' | 'playing' | 'trick-won' | 'round-scoring' | 'game-over';

export interface TrickPlay {
  playerId: string;
  card: Card;
}

/** One finished hand, as the score pad records it. */
export interface OhHellHand {
  round: number;
  handSize: number;
  trump: Card['suit'];
  results: { playerId: string; bid: number; tricks: number; points: number }[];
}

/** What happened at the table, for the shared screen's move log. Card plays show on the table itself. */
export type OhHellEvent = { seq: number } & (
  | { kind: 'deal'; round: number; handSize: number; dealerId: string; trump: Card }
  | { kind: 'bid'; playerId: string; tricks: number }
  | { kind: 'trick'; playerId: string; card: Card }
  | { kind: 'hand'; round: number; made: string[] }
);

export interface OhHellView {
  scoring: OhHellScoring;
  phase: OhHellPhase;
  round: number;
  rounds: number;
  handSize: number;
  dealerId: string;
  activePlayerId: string | null;
  trumpCard: Card;
  trick: TrickPlay[];
  trickWinnerId: string | null;
  players: {
    id: string;
    name: string;
    bot: boolean;
    connected: boolean;
    bid: number | null;
    tricks: number;
    score: number;
    roundPoints: number | null;
  }[];
  winnerIds: string[];
  /** Every finished hand, oldest first. */
  hands: OhHellHand[];
  /** The latest table events, oldest first. */
  log: OhHellEvent[];
  myHand: Card[];
  playableCards: Card[];
  legalBids: number[];
}

declare module '@parlor/game-types' {
  interface GameViewMap { 'oh-hell': OhHellView }
  interface GameActionMap { 'oh-hell': OhHellAction }
}
