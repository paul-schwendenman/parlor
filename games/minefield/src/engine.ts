import { GameRuleError, validSeatSnapshot } from '@parlor/multiplayer';
import { secureRandomInt } from '@parlor/multiplayer/random';
import type { MineAction, MineView, Tile } from './types.js';

const grid = Array.from({ length: 64 }, (_, i) => i);
const around = grid.map((i) =>
  grid.filter(
    (j) =>
      i !== j && Math.abs((i % 8) - (j % 8)) <= 1 && Math.abs(Math.floor(i / 8) - Math.floor(j / 8)) <= 1,
  ),
);
type Seat = MineView['players'][number];

function chooseDig(tiles: Tile[]) {
  const open = grid.filter((i) => tiles[i] === 'hidden');
  const known = new Set(grid.filter((i) => tiles[i] === 'mine'));
  // Deduce mines before using them to clear neighboring clues. Flags may be wrong.
  for (const i of grid) {
    const clue = tiles[i];
    if (typeof clue !== 'number') continue;
    const covered = around[i].filter((j) => typeof tiles[j] !== 'number');
    if (clue === covered.length) covered.forEach((j) => known.add(j));
  }
  for (const i of grid) {
    const clue = tiles[i];
    if (typeof clue !== 'number' || around[i].filter((j) => known.has(j)).length !== clue) continue;
    const safe = around[i].find((j) => tiles[j] === 'hidden' && !known.has(j));
    if (safe !== undefined) return safe;
  }
  const options = open.filter((i) => !known.has(i));
  return options.length ? options[secureRandomInt(options.length)] : undefined;
}

export class MinefieldEngine {
  private seats: Seat[];
  private field: number[] = [];
  private tiles: Tile[] = grid.map(() => 'hidden');
  private mode: MineView['mode'] = 'team';
  private mines = 0;
  private lives: number;
  private turn = 0;
  private last?: number;
  pendingAt: number | null = null;
  constructor(players: Pick<Seat, 'id' | 'name' | 'bot'>[]) {
    this.seats = players.map(({ id, name, bot }) => ({ id, name, bot, score: 0, connected: true }));
    this.lives = players.length === 1 ? 1 : 3;
  }
  private get remaining() {
    return 64 - this.mines - this.tiles.filter((t) => typeof t === 'number').length;
  }
  get gameOver() {
    return this.remaining === 0 || this.lives === 0;
  }
  get currentPhase(): MineView['phase'] {
    return this.gameOver ? 'game-over' : this.mines ? 'playing' : 'setup';
  }
  get activePlayerId() {
    return this.gameOver ? undefined : this.seats[this.turn].id;
  }
  hasConnectedHuman() {
    return this.seats.some((s) => s.connected && !s.bot);
  }
  setConnected(id: string, connected: boolean) {
    const seat = this.seats.find((s) => s.id === id);
    if (seat) seat.connected = connected;
  }
  advanceReveal() {}
  private plant(first: number) {
    const available = grid.filter((i) => i !== first && !around[first].includes(i));
    while (this.field.length < this.mines)
      this.field.push(...available.splice(secureRandomInt(available.length), 1));
  }
  private reveal(cell: number) {
    const queue = [cell];
    while (queue.length) {
      const i = queue.pop()!;
      if (this.tiles[i] !== 'hidden') continue;
      const count = around[i].filter((j) => this.field.includes(j)).length;
      this.tiles[i] = count;
      if (!count) queue.push(...around[i]);
    }
  }
  act(id: string, a: MineAction) {
    if (this.activePlayerId !== id) throw new GameRuleError('Wait for your turn.');
    if (a.type === 'start') {
      if (
        this.mines ||
        ![8, 12, 16].includes(a.mines) ||
        !['team', 'contest'].includes(a.mode) ||
        (this.seats.length === 1 && a.mode === 'contest')
      )
        throw new GameRuleError('Choose a valid field.');
      this.mines = a.mines;
      this.mode = a.mode;
      return;
    }
    const i = a.cell;
    if (!this.mines || !grid.includes(i) || !['hidden', 'flag'].includes(String(this.tiles[i])))
      throw new GameRuleError('Choose a covered tile.');
    if (a.type === 'flag') {
      if (!this.field.length) throw new GameRuleError('Dig first.');
      this.tiles[i] = this.tiles[i] === 'flag' ? 'hidden' : 'flag';
      return;
    }
    if (this.tiles[i] === 'flag') throw new GameRuleError('Remove the flag first.');
    if (!this.field.length) this.plant(i);
    this.last = i;
    const hit = this.field.includes(i);
    if (hit) this.tiles[i] = 'mine';
    else this.reveal(i);
    if (this.mode === 'contest') this.seats[this.turn].score += hit ? -2 : 1;
    else if (hit) this.lives--;
    this.turn = (this.turn + 1) % this.seats.length;
  }
  automaticMove() {
    const seat = this.seats[this.turn];
    if (this.gameOver || (!seat.bot && seat.connected)) return;
    return () => {
      let a: MineAction;
      if (!this.mines) a = { type: 'start', mode: 'team', mines: 8 };
      else {
        const cell = chooseDig(this.tiles);
        a = cell === undefined ? { type: 'flag', cell: this.tiles.indexOf('flag') } : { type: 'dig', cell };
      }
      this.act(seat.id, a);
      return a;
    };
  }
  view(): MineView {
    return {
      players: structuredClone(this.seats),
      phase: this.currentPhase,
      activePlayerId: this.activePlayerId,
      mode: this.mode,
      lives: this.lives,
      mines: this.mines,
      remaining: this.remaining,
      last: this.last,
      tiles: this.tiles.map((t, i) => (this.gameOver && this.field.includes(i) ? 'mine' : t)),
    };
  }
  snapshot() {
    return structuredClone({
      seats: this.seats,
      field: this.field,
      tiles: this.tiles,
      mode: this.mode,
      lives: this.lives,
      mines: this.mines,
      turn: this.turn,
      last: this.last ?? null,
      pendingAt: this.pendingAt,
    });
  }
  static restore(data: unknown) {
    const s = data as ReturnType<MinefieldEngine['snapshot']>;
    if (
      !validSeatSnapshot(s, 6, 1) ||
      !Number.isInteger(s.turn) ||
      !s.seats[s.turn] ||
      !s.seats.every((p) => Number.isInteger(p.score)) ||
      ![0, 8, 12, 16].includes(s.mines) ||
      !['team', 'contest'].includes(s.mode) ||
      !Number.isInteger(s.lives) ||
      s.lives < 0 ||
      s.lives > 3 ||
      !Array.isArray(s.field) ||
      s.field.length !== (s.last === null ? 0 : s.mines) ||
      new Set(s.field).size !== s.field.length ||
      !s.field.every((i) => grid.includes(i)) ||
      !Array.isArray(s.tiles) ||
      s.tiles.length !== 64 ||
      (s.last !== null && (!grid.includes(s.last) || !s.mines)) ||
      !grid.every((i) => {
        const t = s.tiles[i];
        if (s.last === null) return t === 'hidden';
        if (t === 'hidden' || t === 'flag') return i !== s.last;
        return s.field.includes(i) ? t === 'mine' : t === around[i].filter((j) => s.field.includes(j)).length;
      })
    )
      throw new Error('Invalid Minefield snapshot');
    const game = new MinefieldEngine(s.seats);
    Object.assign(
      game,
      structuredClone({
        seats: s.seats,
        field: s.field,
        tiles: s.tiles,
        mode: s.mode,
        lives: s.lives,
        mines: s.mines,
        turn: s.turn,
        last: s.last ?? undefined,
        pendingAt: s.pendingAt,
      }),
    );
    return game;
  }
}
