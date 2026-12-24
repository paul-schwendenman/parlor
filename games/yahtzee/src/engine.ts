import { GameRuleError, hasExactKeys } from '@parlor/multiplayer';
import { secureRandomInt, type RandomInt } from '@parlor/multiplayer/random';
import { botStep } from './bot.js';
import {
  CATEGORIES, DEFAULT_OPTIONS, DICE_COUNT, emptyCard, LABELS, ROLL_LIMIT, ROUNDS, scoreOptions, totals, UPPER_TARGET,
  type Scorecard, type YahtzeeOptions,
} from './rules.js';
import type { LastScore, YahtzeeAction, YahtzeeView } from './types.js';

interface Seat { id: string; name: string; bot: boolean; connected: boolean; card: Scorecard; yahtzeeBonuses: number }

export class YahtzeeEngine {
  private readonly seats: Seat[];
  private readonly options: YahtzeeOptions;
  private phase: YahtzeeView['phase'] = 'turn';
  private active: number;
  private first: number;
  private round = 1;
  private dice: number[] | null = null;
  private held: boolean[] = Array<boolean>(DICE_COUNT).fill(false);
  private rollsUsed = 0;
  private rollId = 0;
  private rolledAt: number[] = Array<number>(DICE_COUNT).fill(0);
  private lastScore: LastScore | null = null;
  private winnerIds: string[] = [];

  constructor(
    players: Pick<Seat, 'id' | 'name' | 'bot'>[],
    private readonly random: RandomInt = secureRandomInt,
    options: Partial<YahtzeeOptions> = {},
  ) {
    if (players.length < 2 || players.length > 6) throw new GameRuleError('Yahtzee needs 2 to 6 players.');
    this.seats = players.map((player) => ({ ...player, connected: true, card: emptyCard(), yahtzeeBonuses: 0 }));
    this.options = { ...DEFAULT_OPTIONS, ...options };
    this.active = this.first = random(players.length);
  }

  pendingAt: number | null = null;

  hasConnectedHuman() {
    return this.seats.some((seat) => !seat.bot && seat.connected);
  }

  snapshot() {
    return structuredClone({
      seats: this.seats, options: this.options, phase: this.phase,
      active: this.active, first: this.first, round: this.round,
      dice: this.dice, held: this.held, rollsUsed: this.rollsUsed,
      rollId: this.rollId, rolledAt: this.rolledAt, lastScore: this.lastScore,
      winnerIds: this.winnerIds, pendingAt: this.pendingAt,
    });
  }

  static restore(data: unknown): YahtzeeEngine {
    const state = data as ReturnType<YahtzeeEngine['snapshot']>;
    const count = (n: number) => Number.isSafeInteger(n) && n >= 0;
    const die = (n: number) => count(n) && n >= 1 && n <= 6;
    if (!state || !Array.isArray(state.seats) || state.seats.length < 2 || state.seats.length > 6 ||
        !state.seats.every((seat) => seat && typeof seat.id === 'string' && seat.id && typeof seat.name === 'string' &&
          typeof seat.bot === 'boolean' && typeof seat.connected === 'boolean') ||
        new Set(state.seats.map((seat) => seat.id)).size !== state.seats.length ||
        !count(state.active) || state.active >= state.seats.length || !count(state.round) || !state.round ||
        (state.pendingAt !== null && !count(state.pendingAt)) ||
        !['turn', 'scored', 'game-over'].includes(state.phase) || state.round > ROUNDS ||
        !count(state.first) || state.first >= state.seats.length ||
        !state.options || !['forced', 'free', 'off'].includes(state.options.joker) || typeof state.options.yahtzeeBonus !== 'boolean' ||
        !state.seats.every((seat) => count(seat.yahtzeeBonuses) && seat.card &&
          CATEGORIES.every((key) => seat.card[key] === null || count(seat.card[key]))) ||
        !count(state.rollsUsed) || state.rollsUsed > ROLL_LIMIT || !count(state.rollId) ||
        (state.rollsUsed === 0 ? state.dice !== null :
          !Array.isArray(state.dice) || state.dice.length !== DICE_COUNT || !state.dice.every(die)) ||
        !Array.isArray(state.held) || state.held.length !== DICE_COUNT || !state.held.every((flag) => typeof flag === 'boolean') ||
        !Array.isArray(state.rolledAt) || state.rolledAt.length !== DICE_COUNT || !state.rolledAt.every(count) ||
        (state.phase === 'turn' ? state.lastScore !== null : !state.lastScore || !state.dice ||
          state.lastScore.playerId !== state.seats[state.active].id || !CATEGORIES.includes(state.lastScore.category) ||
          !count(state.lastScore.points) || state.seats[state.active].card[state.lastScore.category] !== state.lastScore.points ||
          typeof state.lastScore.bonus !== 'boolean' || typeof state.lastScore.joker !== 'boolean' ||
          typeof state.lastScore.upperBonusEarned !== 'boolean') ||
        !Array.isArray(state.winnerIds) || !state.winnerIds.every((winner) => state.seats.some(({ id }) => id === winner))) {
      throw new Error('Invalid Yahtzee snapshot');
    }
    const engine = new YahtzeeEngine(state.seats);
    if (!hasExactKeys(state, Object.keys(engine.snapshot()))) throw new Error('Invalid Yahtzee snapshot fields');
    return Object.assign(engine, structuredClone(state));
  }

  get activePlayerId() { return this.seat.id; }
  get currentPhase() { return this.phase; }
  get revealing() { return this.phase === 'scored'; }
  get revealDelay() {
    const last = this.lastScore;
    return last && (last.bonus || last.upperBonusEarned || (last.category === 'yahtzee' && last.points === 50)) ? 2400 : 1400;
  }
  private get seat() { return this.seats[this.active]; }

  setConnected(id: string, connected: boolean) {
    const seat = this.seats.find((player) => player.id === id);
    if (seat) seat.connected = connected;
  }

  act(id: string, action: YahtzeeAction) {
    if (this.phase === 'game-over') throw new GameRuleError('The game is over.');
    if (this.seat.id !== id || this.phase !== 'turn') throw new GameRuleError('It is not your turn.');
    switch (action.type) {
      case 'hold':
        if (!this.rollsUsed) throw new GameRuleError('Roll first.');
        if (this.rollsUsed >= ROLL_LIMIT) throw new GameRuleError('No rolls left. Pick a box.');
        this.held = [...action.held];
        return;
      case 'roll':
        if (this.rollsUsed >= ROLL_LIMIT) throw new GameRuleError('No rolls left. Pick a box.');
        if (this.rollsUsed && this.held.every(Boolean)) throw new GameRuleError('Release at least one die.');
        if (!this.dice) this.held = this.held.map(() => false);
        this.rollId++;
        this.rolledAt = this.rolledAt.map((at, i) => this.dice && this.held[i] ? at : this.rollId);
        this.dice = Array.from({ length: DICE_COUNT }, (_, i) => this.dice && this.held[i] ? this.dice[i] : this.random(6) + 1);
        this.rollsUsed++;
        return;
      case 'score': {
        if (!this.dice) throw new GameRuleError('Roll first.');
        const seat = this.seat;
        if (seat.card[action.category] !== null) throw new GameRuleError('That box is already filled.');
        const scoring = scoreOptions(seat.card, this.dice, this.options);
        const option = scoring.options.find(({ category }) => category === action.category)!;
        if (!option.legal) throw new GameRuleError(scoring.forced
          ? `Five alike must go in ${LABELS[scoring.forced]}.`
          : 'Five alike must go in an open lower box.');
        const before = totals(seat.card, seat.yahtzeeBonuses).upper;
        seat.card[action.category] = option.points;
        if (scoring.bonus) seat.yahtzeeBonuses++;
        this.lastScore = {
          playerId: seat.id, category: action.category, points: option.points, bonus: scoring.bonus, joker: option.joker,
          upperBonusEarned: before < UPPER_TARGET && totals(seat.card, 0).upper >= UPPER_TARGET,
        };
        this.phase = 'scored';
        return;
      }
    }
  }

  advanceReveal() {
    if (!this.revealing) return;
    if (this.seats.every(({ card }) => CATEGORIES.every((category) => card[category] !== null))) {
      const scores = this.seats.map(({ card, yahtzeeBonuses }) => totals(card, yahtzeeBonuses).total);
      const best = Math.max(...scores);
      this.winnerIds = this.seats.filter((_, i) => scores[i] === best).map(({ id }) => id);
      this.phase = 'game-over';
      return;
    }
    this.active = (this.active + 1) % this.seats.length;
    if (this.active === this.first) this.round++;
    this.dice = null;
    this.held = this.held.map(() => false);
    this.rollsUsed = 0;
    this.lastScore = null;
    this.phase = 'turn';
  }

  automaticMove() {
    const seat = this.seat;
    if (this.phase !== 'turn' || (!seat.bot && seat.connected)) return;
    if (!this.seats.every((player) => player.bot) && !this.seats.some((player) => player.connected && !player.bot)) return;
    return () => {
      const step = botStep(seat.card, this.dice, this.rollsUsed, this.options);
      if (step.type === 'score') this.act(seat.id, step);
      else {
        if (this.dice) this.act(seat.id, { type: 'hold', held: step.held });
        this.act(seat.id, { type: 'roll' });
      }
      return step;
    };
  }

  view(playerId?: string): YahtzeeView {
    const turn = this.phase === 'turn';
    const you = turn && this.seat.id === playerId && this.seat.connected;
    const scoring = this.dice && this.phase !== 'game-over' ? scoreOptions(this.seat.card, this.dice, this.options) : null;
    return {
      phase: this.phase,
      round: this.round,
      totalRounds: ROUNDS,
      players: this.seats.map(({ id, name, bot, connected, card, yahtzeeBonuses }) => ({
        id, name, bot, connected, card: { ...card }, yahtzeeBonuses, ...totals(card, yahtzeeBonuses),
      })),
      activePlayerId: this.phase === 'game-over' ? null : this.seat.id,
      myId: this.seats.some(({ id }) => id === playerId) ? playerId! : null,
      dice: this.dice ? [...this.dice] : null,
      held: [...this.held],
      rollId: this.rollId,
      rolledAt: [...this.rolledAt],
      rollsUsed: this.rollsUsed,
      rollsLeft: ROLL_LIMIT - this.rollsUsed,
      scoreOptions: turn && scoring ? scoring.options : [],
      yahtzeeRoll: scoring?.jokerActive || scoring?.bonus
        ? { bonus: scoring.bonus, joker: scoring.jokerActive, forced: scoring.forced } : null,
      canRoll: you && this.rollsUsed < ROLL_LIMIT && !(this.rollsUsed && this.held.every(Boolean)),
      canScore: you && this.rollsUsed > 0,
      lastScore: this.lastScore && { ...this.lastScore },
      options: { ...this.options },
      winnerIds: [...this.winnerIds],
    };
  }
}
