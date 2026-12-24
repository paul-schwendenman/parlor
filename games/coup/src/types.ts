import type { Character, CourtAction } from './rules.js';

export type CourtPhase =
  | 'choose-action' | 'challenge-action' | 'block' | 'challenge-block' | 'answer-challenge' | 'reveal' | 'expose' | 'exchange' | 'game-over';
export type WindowKind = 'challenge-action' | 'block' | 'challenge-block';

export type CoupActionMsg =
  | { type: 'declare'; action: CourtAction; targetId?: string }
  | { type: 'challenge'; windowId: number }
  | { type: 'pass'; windowId: number }
  | { type: 'wait'; windowId: number }
  | { type: 'block'; windowId: number; character: Character }
  | { type: 'prove' }
  | { type: 'expose'; index: number }
  | { type: 'keep'; indices: number[] };

export interface LogEntry { id: number; text: string }
/** Why the awaited seat is losing a card in the expose phase. */
export type LoseReason = 'challenge' | 'coup' | 'assassinate';

export interface CoupView {
  phase: CourtPhase;
  turnNumber: number;
  actorId: string | null;
  awaitingId: string | null;
  players: {
    id: string;
    name: string;
    bot: boolean;
    connected: boolean;
    seat: number;
    coins: number;
    hiddenCount: number;
    exposed: Character[];
    out: boolean;
    /** Each character this player has claimed, how often, and whether a challenge caught it as a bluff. */
    claims: { character: Character; count: number; disproved: boolean }[];
    /** Only once the game is over: every card they held, and their bluffs. */
    final: null | { hand: { character: Character; exposed: boolean }[]; bluffs: number; caught: number };
  }[];
  deckCount: number;
  pending: null | {
    action: CourtAction;
    targetId: string | null;
    claim: Character | null;
    paid: number;
    challenge: null | { challengerId: string; claimantId: string; about: 'action' | 'block'; proved: boolean | null };
    block: null | { blockerId: string; character: Character };
  };
  window: null | {
    id: number;
    kind: WindowKind;
    claimantId: string | null;
    claim: Character | null;
    eligibleIds: string[];
    passedIds: string[];
    endsInMs: number | null;
  };
  reveal: null | { claimantId: string; claim: Character; proved: boolean; shown: Character | null };
  loseReason: LoseReason | null;
  log: LogEntry[];
  winnerId: string | null;
  outOrder: string[];
  me: null | {
    hand: { character: Character; exposed: boolean }[];
    actions: { action: CourtAction; targets: string[]; bluff: boolean; cost: number }[];
    mustCoup: boolean;
    respond: null | { challenge: boolean; canWait: boolean; blocks: { character: Character; bluff: boolean }[] };
    canProve: boolean;
    canExpose: boolean;
    exchangeOptions: Character[] | null;
    keepCount: number;
    /** The first this-many exchange options are the cards you already held; the rest were drawn. */
    exchangeOwn: number;
  };
}

declare module '@parlor/game-types' {
  interface GameViewMap { coup: CoupView }
  interface GameActionMap { coup: CoupActionMsg }
}
