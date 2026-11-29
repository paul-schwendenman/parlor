import type { Card } from '@parlor/cards';

export type PassDirection = 'left' | 'right' | 'across' | 'hold';
export type HeartsPhase = 'passing' | 'playing' | 'trick-won' | 'round-scoring' | 'game-over';

export type HeartsAction =
  | { type: 'pass-cards'; cards: Card[] }
  | { type: 'play-card'; card: Card };

export interface TrickPlay {
  playerId: string;
  card: Card;
}

/** One finished hand, as the score pad records it. */
export interface HeartsHand {
  round: number;
  passDirection: PassDirection;
  moonShooterId: string | null;
  /** Points each player took this hand, after a moon is shot. */
  results: { playerId: string; points: number }[];
}

/** What happened at the table, for the shared screen's move log. Ordinary card plays show on the table itself. */
export type HeartsEvent = { seq: number } & (
  | { kind: 'passed'; direction: PassDirection }
  | { kind: 'hold'; round: number }
  | { kind: 'broken'; playerId: string }
  | { kind: 'points'; playerId: string; hearts: number; queen: boolean }
  | { kind: 'moon'; playerId: string }
  | { kind: 'hand'; round: number; cleanIds: string[] }
);

export interface HeartsView {
  phase: HeartsPhase;
  round: number;
  trickNumber: number;
  passDirection: PassDirection;
  goal: number;
  heartsBroken: boolean;
  players: {
    id: string;
    name: string;
    bot: boolean;
    connected: boolean;
    cardCount: number;
    passed: boolean;
    roundScore: number;
    totalScore: number;
  }[];
  activePlayerId: string | null;
  trick: TrickPlay[];
  trickWinnerId: string | null;
  moonShooterId: string | null;
  winnerIds: string[];
  /** Every finished hand, oldest first. */
  hands: HeartsHand[];
  /** The latest table events, oldest first. */
  log: HeartsEvent[];
  myHand: Card[];
  receivedCards: Card[];
  playableCards: Card[];
  canPass: boolean;
}

declare module '@parlor/game-types' {
  interface GameViewMap {
    hearts: HeartsView;
  }
  interface GameActionMap {
    hearts: HeartsAction;
  }
}
