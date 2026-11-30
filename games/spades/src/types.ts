import type { Card } from '@parlor/cards';

export type SpadesAction = { type: 'bid'; amount: number } | { type: 'play-card'; card: Card };
export type SpadesPhase = 'bidding' | 'playing' | 'trick-won' | 'round-scoring' | 'game-over';
export type TeamIndex = 0 | 1;

export interface TrickPlay {
  playerId: string;
  card: Card;
}

export interface RoundScore {
  bidPoints: number;
  bagPoints: number;
  nilPoints: number;
  bagPenalty: number;
  total: number;
  bags: number;
}

/** One finished hand, as the score pad records it: each team's contract and what it earned. */
export interface SpadesHand {
  round: number;
  teams: { team: TeamIndex; bid: number; tricks: number; made: boolean; score: RoundScore }[];
  /** Every nil bid this hand and whether it held. */
  nils: { playerId: string; made: boolean }[];
}

/** What happened at the table, for the shared screen's move log. Card plays show on the table itself. */
export type SpadesEvent = { seq: number } & (
  | { kind: 'deal'; round: number; dealerId: string }
  | { kind: 'bid'; playerId: string; amount: number }
  | { kind: 'broken'; playerId: string }
  | { kind: 'nil-broken'; playerId: string }
  | { kind: 'hand'; round: number; made: TeamIndex[]; bagPenalty: TeamIndex[] }
);

export interface SpadesView {
  phase: SpadesPhase;
  round: number;
  trickNumber: number;
  spadesBroken: boolean;
  goal: number;
  dealerId: string;
  activePlayerId: string | null;
  trickWinnerId: string | null;
  winningTeam: TeamIndex | null;
  trick: TrickPlay[];
  players: {
    id: string;
    name: string;
    bot: boolean;
    connected: boolean;
    team: TeamIndex;
    bid: number | null;
    tricks: number;
  }[];
  teams: {
    team: TeamIndex;
    score: number;
    bags: number;
    bid: number | null;
    tricks: number;
    roundScore: RoundScore | null;
  }[];
  /** Every finished hand, oldest first. */
  hands: SpadesHand[];
  /** The latest table events, oldest first. */
  log: SpadesEvent[];
  myHand: Card[];
  playableCards: Card[];
}

declare module '@parlor/game-types' {
  interface GameViewMap {
    spades: SpadesView;
  }
  interface GameActionMap {
    spades: SpadesAction;
  }
}
