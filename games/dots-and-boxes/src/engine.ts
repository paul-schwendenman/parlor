import { GameRuleError, hasExactKeys, isIntInRange, validTurnSnapshot } from '@parlor/multiplayer';
import { secureRandomInt, type RandomInt } from '@parlor/multiplayer/random';
import { chooseLine } from './bot.js';
import { boxesClosedBy, GRID_SIZES, lineCount, openSides, type GridSize } from './rules.js';
import type { DotsAndBoxesAction, DotsAndBoxesEvent, DotsAndBoxesPhase, DotsAndBoxesView } from './types.js';

const LOG_LENGTH = 12;

interface Seat { id: string; name: string; bot: boolean; connected: boolean }

export class DotsAndBoxesEngine {
  private readonly seats: Seat[];
  private active: number;
  private lines: (number | null)[];
  private owners: (number | null)[];
  private lastLine: number | null = null;
  private turnBoxes = 0;
  private log: DotsAndBoxesEvent[] = [];
  private seq = 0;
  pendingAt: number | null = null;

  constructor(
    players: Pick<Seat, 'id' | 'name' | 'bot'>[],
    private readonly random: RandomInt = secureRandomInt,
    private readonly size: GridSize = 5,
  ) {
    if (players.length < 2 || players.length > 4) throw new GameRuleError('Dots and Boxes needs 2 to 4 players.');
    this.seats = players.map(({ id, name, bot }) => ({ id, name, bot, connected: true }));
    this.active = random(players.length);
    this.lines = Array<null>(lineCount(size)).fill(null);
    this.owners = Array<null>(size * size).fill(null);
  }

  get activePlayerId() { return this.seats[this.active].id; }
  get currentPhase(): DotsAndBoxesPhase { return this.lines.includes(null) ? 'drawing' : 'game-over'; }
  /** Nothing is held on show: a claimed box stays on the page. */
  get revealing() { return false; }
  advanceReveal() { /* No reveals. */ }

  hasConnectedHuman() {
    return this.seats.some((seat) => !seat.bot && seat.connected);
  }

  setConnected(id: string, connected: boolean) {
    const seat = this.seats.find((player) => player.id === id);
    if (seat) seat.connected = connected;
  }

  snapshot() {
    return structuredClone({
      seats: this.seats, active: this.active, size: this.size, lines: this.lines, owners: this.owners,
      lastLine: this.lastLine, turnBoxes: this.turnBoxes, log: this.log, seq: this.seq, pendingAt: this.pendingAt,
    });
  }

  static restore(data: unknown): DotsAndBoxesEngine {
    const state = data as ReturnType<DotsAndBoxesEngine['snapshot']>;
    const seat = (value: number | null) => value === null || isIntInRange(value, 0, state.seats.length - 1);
    if (!validTurnSnapshot(state, 4) || !GRID_SIZES.includes(state.size) ||
        !Array.isArray(state.lines) || state.lines.length !== lineCount(state.size) || !state.lines.every(seat) ||
        !Array.isArray(state.owners) || state.owners.length !== state.size ** 2 || !state.owners.every(seat) ||
        // A box is claimed exactly when all four of its sides are drawn.
        !state.owners.every((owner, box) => (owner !== null) === !openSides(box, state.lines, state.size).length) ||
        (state.lastLine === null ? state.lines.some((line) => line !== null)
          : !isIntInRange(state.lastLine, 0, state.lines.length - 1) || state.lines[state.lastLine] === null) ||
        !isIntInRange(state.turnBoxes, 0, state.owners.filter((owner) => owner === state.active).length) ||
        !Number.isSafeInteger(state.seq) || state.seq < 0 ||
        !Array.isArray(state.log) || state.log.length !== Math.min(state.seq, LOG_LENGTH) ||
        !state.log.every((event, at) => event && event.seq === state.seq - state.log.length + 1 + at &&
          state.seats.some(({ id }) => id === event.playerId) && isIntInRange(event.boxes, 0, state.owners.length))) {
      throw new Error('Invalid DotsAndBoxes snapshot');
    }
    const engine = new DotsAndBoxesEngine(state.seats, secureRandomInt, state.size);
    if (!hasExactKeys(state, Object.keys(engine.snapshot()))) throw new Error('Invalid DotsAndBoxes snapshot fields');
    return Object.assign(engine, structuredClone(state));
  }

  act(id: string, { line }: DotsAndBoxesAction) {
    if (this.currentPhase === 'game-over') throw new GameRuleError('The game is over.');
    if (this.activePlayerId !== id) throw new GameRuleError('It is not your turn.');
    if (!isIntInRange(line, 0, this.lines.length - 1)) throw new GameRuleError('That line is not on the grid.');
    if (this.lines[line] !== null) throw new GameRuleError('That line is already drawn.');

    const closed = boxesClosedBy(line, this.lines, this.size);
    this.lines[line] = this.active;
    this.lastLine = line;
    for (const box of closed) this.owners[box] = this.active;
    this.turnBoxes += closed.length;

    const over = !this.lines.includes(null);
    if (closed.length && !over) return;
    this.log = [...this.log, { seq: ++this.seq, playerId: id, boxes: this.turnBoxes }].slice(-LOG_LENGTH);
    if (over) return;
    this.turnBoxes = 0;
    this.active = (this.active + 1) % this.seats.length;
  }

  automaticMove() {
    const seat = this.seats[this.active];
    if (this.currentPhase === 'game-over' || (!seat.bot && seat.connected)) return;
    if (!this.seats.every((player) => player.bot) && !this.hasConnectedHuman()) return;
    return () => {
      const action: DotsAndBoxesAction = { type: 'draw', line: chooseLine(this.lines, this.size, this.random) };
      this.act(seat.id, action);
      return action;
    };
  }

  view(playerId?: string): DotsAndBoxesView {
    const over = this.currentPhase === 'game-over';
    const boxes = this.seats.map((_, seat) => this.owners.filter((owner) => owner === seat).length);
    const most = Math.max(...boxes);
    const active = this.seats[this.active];
    return {
      phase: this.currentPhase,
      size: this.size,
      lines: [...this.lines],
      owners: [...this.owners],
      players: this.seats.map(({ id, name, bot, connected }, seat) => ({ id, name, bot, connected, seat, boxes: boxes[seat] })),
      activePlayerId: over ? null : active.id,
      lastLine: this.lastLine,
      turnBoxes: this.turnBoxes,
      canAct: !over && active.id === playerId && active.connected,
      winnerIds: over ? this.seats.filter((_, seat) => boxes[seat] === most).map(({ id }) => id) : [],
      log: [...this.log],
    };
  }
}
