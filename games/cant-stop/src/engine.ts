import { GameRuleError, hasExactKeys, isIntInRange, validTurnSnapshot } from '@parlor/multiplayer';
import { secureRandomInt, type RandomInt } from '@parlor/multiplayer/random';
import { chooseMove, shouldStop } from './bot.js';
import {
  COLUMNS, HEIGHT, isColumn, MAX_RUNNERS, legalMoves, moveKey, pairingOptions, tryPlace,
  type Board, type Column, type ColumnMap, type Move,
} from './rules.js';
import type { CantStopAction, CantStopPhase, CantStopView } from './types.js';

interface Seat { id: string; name: string; bot: boolean; connected: boolean; markers: ColumnMap<number> }
export interface CantStopOptions { goal: number }

export class CantStopEngine {
  private readonly seats: Seat[];
  private phase: CantStopPhase = 'first-roll';
  private active: number;
  private claimedBy: ColumnMap<string> = {};
  private runners: ColumnMap<number> = {};
  private dice: number[] | null = null;
  private rollId = 0;
  private turn = 1;
  private lastMove: Move | null = null;
  private winnerId: string | null = null;
  private readonly goal: number;

  constructor(
    players: Pick<Seat, 'id' | 'name' | 'bot'>[],
    private readonly random: RandomInt = secureRandomInt,
    options: CantStopOptions = { goal: 3 },
  ) {
    if (players.length < 2 || players.length > 4) throw new GameRuleError("Can't Stop needs 2 to 4 players.");
    this.seats = players.map((player) => ({ ...player, connected: true, markers: {} }));
    this.active = random(players.length);
    this.goal = options.goal;
  }


  pendingAt: number | null = null;

  get activePlayerId() { return this.seats[this.active].id; }

  hasConnectedHuman() {
    return this.seats.some((seat) => !seat.bot && seat.connected);
  }

  snapshot() {
    return structuredClone({
      seats: this.seats, phase: this.phase, active: this.active,
      claimedBy: this.claimedBy, runners: this.runners, dice: this.dice,
      rollId: this.rollId, turn: this.turn, lastMove: this.lastMove,
      winnerId: this.winnerId, goal: this.goal, pendingAt: this.pendingAt,
    });
  }

  static restore(data: unknown): CantStopEngine {
    const state = data as ReturnType<CantStopEngine['snapshot']>;
    const die = (value: number) => isIntInRange(value, 1, 6);
    const count = (value: number) => Number.isSafeInteger(value) && value >= 0;
    const positions = (map: ColumnMap<number>) => map && typeof map === 'object' && !Array.isArray(map) &&
      Object.entries(map).every(([key, value]) => COLUMNS.some((col) =>
        String(col) === key && isIntInRange(value, 1, HEIGHT[col])));
    if (!validTurnSnapshot(state, 4) || !count(state.rollId) || !count(state.turn) || !state.turn ||
        !isIntInRange(state.goal, 1, COLUMNS.length) ||
        !['first-roll', 'choosing', 'deciding', 'busted', 'game-over'].includes(state.phase) ||
        !state.seats.every((seat) => positions(seat.markers)) || !positions(state.runners) ||
        Object.keys(state.runners).length > MAX_RUNNERS ||
        !state.claimedBy || typeof state.claimedBy !== 'object' || Array.isArray(state.claimedBy) ||
        !Object.entries(state.claimedBy).every(([key, owner]) => COLUMNS.some((col) => String(col) === key) &&
          state.seats.some(({ id }) => id === owner)) ||
        (state.phase === 'first-roll' ? state.dice !== null :
          !Array.isArray(state.dice) || state.dice.length !== 4 || !state.dice.every(die)) ||
        (state.phase === 'deciding' || state.phase === 'game-over' ?
          !Array.isArray(state.lastMove) || !isIntInRange(state.lastMove.length, 1, 2) || !state.lastMove.every(isColumn)
          : state.lastMove !== null) ||
        (state.phase === 'game-over' ? state.winnerId !== state.seats[state.active].id : state.winnerId !== null) ||
        (state.phase === 'choosing' && !legalMoves(state.dice!, {
          claimed: state.claimedBy, runners: state.runners, markers: state.seats[state.active].markers,
        }).length)) {
      throw new Error('Invalid CantStop snapshot');
    }
    const engine = new CantStopEngine(state.seats);
    if (!hasExactKeys(state, Object.keys(engine.snapshot()))) throw new Error('Invalid CantStop snapshot fields');
    return Object.assign(engine, structuredClone(state));
  }

  get currentPhase() { return this.phase; }
  get revealing() { return this.phase === 'busted'; }
  private get seat() { return this.seats[this.active]; }
  private get board(): Board {
    return { runners: this.runners, markers: this.seat.markers, claimed: this.claimedBy };
  }

  private claims(id: string) {
    return COLUMNS.filter((column) => this.claimedBy[column] === id);
  }

  /** Columns the active player would hold after stopping now. */
  private claimsAfterStop() {
    return this.claims(this.seat.id).length +
      COLUMNS.filter((column) => this.runners[column] === HEIGHT[column]).length;
  }

  setConnected(id: string, connected: boolean) {
    const seat = this.seats.find((player) => player.id === id);
    if (seat) seat.connected = connected;
  }

  act(id: string, action: CantStopAction) {
    if (this.phase === 'game-over') throw new GameRuleError('The game is over.');
    if (this.seat.id !== id || this.revealing) throw new GameRuleError('It is not your turn.');
    switch (action.type) {
      case 'roll': {
        if (this.phase !== 'first-roll' && this.phase !== 'deciding') throw new GameRuleError('Choose a move before rolling again.');
        this.dice = Array.from({ length: 4 }, () => this.random(6) + 1);
        this.rollId++;
        this.lastMove = null;
        this.phase = legalMoves(this.dice, this.board).length ? 'choosing' : 'busted';
        return;
      }
      case 'place': {
        if (this.phase !== 'choosing' || !this.dice) throw new GameRuleError('Roll before choosing a move.');
        const key = moveKey(action.columns);
        const move = legalMoves(this.dice, this.board).find((option) => moveKey(option) === key);
        if (!move) throw new GameRuleError('That move is not available for this roll.');
        this.runners = tryPlace(move, this.board)!;
        this.lastMove = move;
        this.phase = 'deciding';
        return;
      }
      case 'stop': {
        if (this.phase !== 'deciding') throw new GameRuleError(this.phase === 'first-roll'
          ? 'Roll to start your turn.' : 'Use this roll before stopping.');
        const seat = this.seat;
        for (const column of COLUMNS) {
          const at = this.runners[column];
          if (at === undefined) continue;
          seat.markers[column] = at;
          if (at === HEIGHT[column]) {
            this.claimedBy[column] = seat.id;
            for (const other of this.seats) delete other.markers[column];
          }
        }
        if (this.claims(seat.id).length >= this.goal) {
          this.winnerId = seat.id;
          this.phase = 'game-over';
          this.runners = {};
          return;
        }
        this.endTurn();
        return;
      }
    }
  }

  private endTurn() {
    this.runners = {};
    this.dice = null;
    this.lastMove = null;
    this.active = (this.active + 1) % this.seats.length;
    this.turn++;
    this.phase = 'first-roll';
  }

  advanceReveal() {
    if (this.revealing) this.endTurn();
  }

  automaticMove() {
    const play = (action: CantStopAction) => () => {
      this.act(this.activePlayerId, action);
      return action;
    };
    const seat = this.seat;
    if (this.phase === 'game-over' || this.revealing || (!seat.bot && seat.connected)) return;
    if (!this.seats.every((player) => player.bot) && !this.seats.some((player) => player.connected && !player.bot)) return;
    if (this.phase === 'first-roll') return play({ type: 'roll' });
    if (this.phase === 'choosing') {
      const move = chooseMove(legalMoves(this.dice!, this.board), this.board);
      return play({ type: 'place', columns: move });
    }
    // A stand-in for a dropped player banks at once so they keep their progress.
    const stop = !seat.bot || shouldStop(this.board, this.claimsAfterStop() >= this.goal);
    return play({ type: stop ? 'stop' : 'roll' });
  }

  view(playerId?: string): CantStopView {
    const runners = Object.entries<number>(this.runners);
    return {
      phase: this.phase,
      goal: this.goal,
      players: this.seats.map(({ id, name, bot, connected, markers }, seat) => ({
        id, name, bot, connected, seat, markers: { ...markers }, claimed: this.claims(id),
      })),
      activePlayerId: this.phase === 'game-over' ? null : this.seat.id,
      claimedBy: { ...this.claimedBy },
      runners: { ...this.runners },
      dice: this.dice ? [...this.dice] : null,
      rollId: this.rollId,
      pairings: (this.phase === 'choosing' || this.phase === 'busted') && this.dice ? pairingOptions(this.dice, this.board) : null,
      lastMove: this.lastMove,
      canAct: playerId !== undefined && this.phase !== 'game-over' && !this.revealing && this.seat.id === playerId && this.seat.connected,
      canStop: this.phase === 'deciding',
      stopWins: this.phase === 'deciding' && this.claimsAfterStop() >= this.goal,
      certainBust: this.phase === 'deciding' && runners.length === 3 &&
        runners.every(([column, at]) => at === HEIGHT[Number(column) as Column]),
      winnerId: this.winnerId,
      turn: this.turn,
    };
  }
}
