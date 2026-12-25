import { GameRuleError, hasExactKeys, isIntInRange, validTurnSnapshot } from '@parlor/multiplayer';
import { secureRandomInt, type RandomInt } from '@parlor/multiplayer/random';
import { categories, DICE_COUNT, ROLL_LIMIT, scores, type Scorecard } from './rules.js';
import type { HarborAction, HarborView } from './types.js';

type Seat = HarborView['players'][number];

export class HarborDiceEngine {
  private readonly players: Seat[];
  private active: number;
  private turns = 0;
  private dice: number[] = [];
  private rollsLeft = ROLL_LIMIT;
  private rollId = 0;
  /** The roll each die last landed on, so a kept die is not shown tumbling again. */
  private rolledAt: number[] = [];
  private phase: HarborView['phase'] = 'rolling';
  private lastScore: HarborView['lastScore'] = null;

  constructor(players: Pick<Seat, 'id' | 'name' | 'bot'>[], private readonly random: RandomInt = secureRandomInt) {
    this.players = players.map((player) => ({ ...player, connected: true, total: 0, scorecard: {} }));
    this.active = random(players.length);
  }


  pendingAt: number | null = null;

  get activePlayerId() { return this.players[this.active].id; }
  get currentPhase() { return this.phase; }

  hasConnectedHuman() {
    return this.players.some((seat) => !seat.bot && seat.connected);
  }

  snapshot() {
    return structuredClone({
      seats: this.players, active: this.active, turns: this.turns,
      dice: this.dice, rollsLeft: this.rollsLeft, rollId: this.rollId, rolledAt: this.rolledAt,
      phase: this.phase, lastScore: this.lastScore, pendingAt: this.pendingAt,
    });
  }

  static restore(data: unknown): HarborDiceEngine {
    type Snapshot = ReturnType<HarborDiceEngine['snapshot']>;
    const saved = data as Omit<Snapshot, 'rolledAt'> & { rolledAt?: number[] };
    // Games saved before rolledAt existed: treat every die as fresh from the last roll.
    const state = (saved && typeof saved === 'object' && saved.rolledAt === undefined && Array.isArray(saved.dice)
      ? { ...saved, rolledAt: saved.dice.map(() => saved.rollId) } : saved) as Snapshot;
    const die = (value: number) => isIntInRange(value, 1, 6);
    const count = (value: number) => Number.isSafeInteger(value) && value >= 0;
    const validCard = (seat: Seat) => seat.scorecard && typeof seat.scorecard === 'object' &&
      !Array.isArray(seat.scorecard) && Object.entries(seat.scorecard).every(([key, points]) =>
        categories.some(({ id }) => id === key) && count(points)) &&
      seat.total === Object.values(seat.scorecard).reduce((sum, points) => sum + points, 0);
    if (!validTurnSnapshot(state, 6) || !count(state.rollId) || !count(state.turns) ||
        !['rolling', 'scored', 'game-over'].includes(state.phase) ||
        !state.seats.every(validCard) ||
        state.turns !== state.seats.reduce((sum, seat) => sum + Object.keys(seat.scorecard).length, 0) ||
        !isIntInRange(state.rollsLeft, 0, ROLL_LIMIT) || !Array.isArray(state.dice) ||
        state.dice.length !== (state.rollsLeft === ROLL_LIMIT ? 0 : DICE_COUNT) || !state.dice.every(die) ||
        !Array.isArray(state.rolledAt) || state.rolledAt.length !== state.dice.length ||
        !state.rolledAt.every((at) => count(at) && at >= 1 && at <= state.rollId) ||
        (state.phase === 'rolling' ? state.lastScore !== null ||
          Object.keys(state.seats[state.active].scorecard).length === categories.length :
          !state.lastScore || !state.dice.length || !count(state.lastScore.points) ||
          state.seats[state.active].scorecard[state.lastScore.category] !== state.lastScore.points ||
          scores(state.dice)[state.lastScore.category] !== state.lastScore.points)) {
      throw new Error('Invalid HarborDice snapshot');
    }
    const engine = new HarborDiceEngine(state.seats);
    if (!hasExactKeys(state, Object.keys(engine.snapshot()))) throw new Error('Invalid HarborDice snapshot fields');
    const { seats, ...rest } = structuredClone(state);
    return Object.assign(engine, rest, { players: seats });
  }

  get revealing() { return this.phase === 'scored'; }
  get gameOver() { return this.phase === 'game-over'; }

  setConnected(id: string, connected: boolean) {
    const seat = this.players.find((player) => player.id === id);
    if (seat) seat.connected = connected;
  }

  act(id: string, action: HarborAction) {
    const player = this.players[this.active];
    if (id !== player.id || this.phase !== 'rolling') throw new GameRuleError('Wait for your turn.');
    if (action.type === 'roll') {
      const held = new Set(action.held);
      if (!this.rollsLeft || held.size !== action.held.length || held.size >= DICE_COUNT ||
        action.held.some((index) => !Number.isInteger(index) || index < 0 || index >= this.dice.length)) {
        throw new GameRuleError('Leave at least one available die to roll.');
      }
      this.dice = Array.from({ length: DICE_COUNT }, (_, index) => held.has(index) ? this.dice[index] : this.random(6) + 1);
      this.rollsLeft--;
      this.rollId++;
      this.rolledAt = Array.from({ length: DICE_COUNT }, (_, index) => held.has(index) ? this.rolledAt[index] : this.rollId);
      return;
    }
    const { category } = action;
    if (!this.dice.length || !categories.some(({ id }) => id === category) || player.scorecard[category] !== undefined) {
      throw new GameRuleError('Roll the dice, then choose an open category.');
    }
    const points = scores(this.dice)[category];
    player.scorecard[category] = points;
    player.total += points;
    this.lastScore = { category, points };
    this.phase = 'scored';
    this.turns++;
  }

  advanceReveal() {
    if (!this.revealing) return;
    if (this.turns === this.players.length * categories.length) {
      this.phase = 'game-over';
      return;
    }
    this.active = (this.active + 1) % this.players.length;
    this.dice = [];
    this.rolledAt = [];
    this.rollsLeft = ROLL_LIMIT;
    this.lastScore = null;
    this.phase = 'rolling';
  }

  private preview(): Scorecard {
    if (!this.dice.length || this.phase !== 'rolling') return {};
    const available: Scorecard = {};
    const points = scores(this.dice);
    for (const { id } of categories) {
      if (this.players[this.active].scorecard[id] === undefined) available[id] = points[id];
    }
    return available;
  }

  automaticMove() {
    const play = (action: HarborAction) => () => {
      this.act(this.activePlayerId, action);
      return action;
    };
    const player = this.players[this.active];
    if (this.phase !== 'rolling' || (!player.bot && player.connected) ||
      (!this.players.every((seat) => seat.bot) && !this.players.some((seat) => seat.connected && !seat.bot))) return;
    if (!this.dice.length) return play({ type: 'roll', held: [] });
    const preview = this.preview();
    const best = categories.filter(({ id }) => preview[id] !== undefined)
      .sort((a, b) => (preview[b.id] ?? 0) - (preview[a.id] ?? 0))[0].id;
    if (!this.rollsLeft || (preview[best] ?? 0) >= 18) return play({ type: 'score', category: best });
    const focus = [...new Set(this.dice)].sort((a, b) =>
      this.dice.filter((die) => die === b).length - this.dice.filter((die) => die === a).length || b - a)[0];
    const held = this.dice.flatMap((die, index) => die === focus ? [index] : []);
    if (held.length === DICE_COUNT) return play({ type: 'score', category: best });
    return play({ type: 'roll', held });
  }

  view(): HarborView {
    const best = Math.max(...this.players.map(({ total }) => total));
    return {
      activePlayerId: this.gameOver ? null : this.players[this.active].id,
      phase: this.phase, dice: [...this.dice], rollsLeft: this.rollsLeft, rollId: this.rollId,
      rolledAt: [...this.rolledAt],
      round: Math.min(categories.length, Math.floor((this.turns - Number(this.revealing)) / this.players.length) + 1),
      players: this.players.map((player) => ({ ...player, scorecard: { ...player.scorecard } })),
      preview: this.preview(), lastScore: this.lastScore && { ...this.lastScore },
      winnerIds: this.gameOver ? this.players.filter(({ total }) => total === best).map(({ id }) => id) : [],
    };
  }
}
