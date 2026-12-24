// Dice types
export type DiceFace =
  | 'doubloon'
  | 'x_marks_spot'
  | 'jolly_roger'
  | 'cutlass'
  | 'walk_plank'
  | 'shield';

export interface Die {
  id: number;
  face: DiceFace;
  locked: boolean;
  rolling: boolean;
}

export type ComboType = 'mutiny' | 'shipwreck' | 'blackbeards_curse' | null;

export interface DiceResult {
  dice: Die[];
  combo: ComboType;
  bonusCount: number;
}

export const DICE_FACES: DiceFace[] = [
  'doubloon',
  'x_marks_spot',
  'jolly_roger',
  'cutlass',
  'walk_plank',
  'shield',
];

export const FACE_NAMES: Record<DiceFace, string> = {
  doubloon: 'Doubloon',
  x_marks_spot: 'X Marks the Spot',
  jolly_roger: 'Jolly Roger',
  cutlass: 'Cutlass',
  walk_plank: 'Walk the Plank',
  shield: 'Shield',
};

export const FACE_EMOJI: Record<DiceFace, string> = {
  doubloon: '\u{1FA99}',
  x_marks_spot: '\u274C',
  jolly_roger: '\u2620\uFE0F',
  cutlass: '\u2694\uFE0F',
  walk_plank: '\u{1F30A}',
  shield: '\u{1F6E1}\uFE0F',
};

// Player types
export interface BootyDicePlayer {
  id: string;
  name: string;
  doubloons: number;
  lives: number;
  shields: number;
  isAI: boolean;
  isConnected: boolean;
  isEliminated: boolean;
}

export interface PlayerAction {
  type: 'attack' | 'steal';
  targetPlayerId: string;
}

export function createPlayer(id: string, name: string, isAI: boolean = false): BootyDicePlayer {
  return {
    id,
    name,
    doubloons: 5,
    lives: 10,
    shields: 0,
    isAI,
    isConnected: true,
    isEliminated: false,
  };
}

// Game state types
export type GamePhase = 'waiting' | 'playing' | 'ended';

export type TurnPhase = 'rolling' | 'selecting_targets' | 'resolving';

export interface PendingAction {
  dieIndex: number;
  face: 'cutlass' | 'jolly_roger';
  resolved: boolean;
  targetPlayerId?: string;
}

export interface LogEntry {
  /** Increases by one per entry, for a stable key once old entries scroll off. */
  seq?: number;
  timestamp: number;
  playerId: string;
  message: string;
  type: 'roll' | 'action' | 'combo' | 'elimination' | 'win' | 'summary';
}

export interface GameState {
  roomCode: string;
  phase: GamePhase;
  players: BootyDicePlayer[];
  currentPlayerIndex: number;
  turnNumber: number;
  rollsRemaining: number;
  dice: Die[];
  turnPhase: TurnPhase;
  pendingActions: PendingAction[];
  gameLog: LogEntry[];
  winnerId: string | null;
  /** Each crew's tally for the score pad. */
  tallies: Record<string, CrewTally>;
}

/** What a crew did over the game, for the shared screen's score pad. */
export interface CrewTally {
  /** Lives other crews lost to their attacks (cutlass, mutiny, curse). */
  hits: number;
  /** Doubloons taken from other crews (Jolly Roger steals and plunder). */
  stolen: number;
  /** The turn they went down on, or null while still afloat. */
  outOnTurn: number | null;
}

export interface ResolvedEffect {
  type: 'damage' | 'coins_lost' | 'coins_gained' | 'shield_gained' | 'life_lost' | 'stolen';
  targetId: string;
  sourceId?: string;
  amount: number;
  description: string;
}

export interface TurnResolution {
  effects: ResolvedEffect[];
  eliminations: string[];
  winner: string | null;
}

// Player view type for game:state broadcasts
export interface BootyDicePlayerView {
  roomCode: string;
  phase: GamePhase;
  players: BootyDicePlayer[];
  currentPlayerIndex: number;
  turnNumber: number;
  rollsRemaining: number;
  dice: Die[];
  turnPhase: TurnPhase;
  pendingActions: PendingAction[];
  gameLog: LogEntry[];
  winnerId: string | null;
  tallies: Record<string, CrewTally>;
  myIndex: number;
  isMyTurn: boolean;
}

// Action types for game:action events
export type BootyDiceAction =
  | { type: 'roll' }
  | { type: 'lockDice'; diceIndices: number[] }
  | { type: 'finishRolling' }
  | { type: 'selectTarget'; dieIndex: number; targetPlayerId: string }
  | { type: 'endTurn' };

// Booty Dice's entries in the `game:state` and `game:action` wire maps (plans 3.1b, 3.5). All game state
// is public; spectators get the same shape with `myIndex: -1`.
declare module '@parlor/game-types' {
  interface GameViewMap {
    'booty-dice': BootyDicePlayerView;
  }
  interface GameActionMap {
    'booty-dice': BootyDiceAction;
  }
}
