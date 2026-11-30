export type WordSplitAction =
  | { type: 'submit'; round: number; word: string }
  | { type: 'finish'; round: number };

/** One revealed round, as the score pad and the round recap record it. */
export interface WordSplitRound {
  round: number;
  /** Each seat's points and scoring words this round. */
  scores: { playerId: string; points: number; words: number }[];
  /** The longest word only one player found (ties: alphabetical first); null when nothing scored. */
  best: { word: string; playerId: string; points: number } | null;
  /** Words more than one player found, which score zero. */
  shared: string[];
}

export interface WordSplitView {
  phase: 'writing' | 'reveal' | 'game-over';
  round: number;
  totalRounds: number;
  letters: string[];
  deadline: number;
  serverNow: number;
  /** `found`: how many words each player has this round, never which ones. */
  players: { id: string; name: string; connected: boolean; ready: boolean; score: number; found: number }[];
  myWords: string[];
  canWrite: boolean;
  results: { word: string; playerIds: string[]; points: number }[];
  /** Every revealed round, oldest first. */
  rounds: WordSplitRound[];
}

declare module '@parlor/game-types' {
  interface GameViewMap { 'word-split': WordSplitView }
  interface GameActionMap { 'word-split': WordSplitAction }
}
