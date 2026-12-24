import { GameRuleError, hasExactKeys, isIntInRange, validSeatSnapshot } from '@parlor/multiplayer';
import { fisherYatesShuffle, secureRandomInt, type RandomInt } from '@parlor/multiplayer/random';
import { deck, faces, guessPoints, rounds, type Seal } from './rules.js';
import type { CipherAction, CipherView, Guess } from './types.js';

interface Seat {
  id: string; name: string; bot: boolean; connected: boolean; score: number;
  hand: Seal[]; exposed: Seal | null; sent: CipherView['sent']; choice: number | null; guess: Guess | null;
}

export class CipherPostEngine {
  private readonly seats: Seat[];
  private phase: CipherView['phase'] = 'pass';
  private round = 1;
  private results: CipherView['results'] = [];

  constructor(players: Pick<Seat, 'id' | 'name' | 'bot'>[], private readonly random: RandomInt = secureRandomInt) {
    this.seats = players.map((player) => ({
      ...player, connected: true, score: 0, hand: [], exposed: null, sent: null, choice: null, guess: null,
    }));
    this.deal();
  }

  pendingAt: number | null = null;

  get currentPhase() { return this.phase; }
  get activePlayerId() { return this.automatedSeat()?.id; }

  hasConnectedHuman() {
    return this.seats.some((seat) => !seat.bot && seat.connected);
  }

  snapshot() {
    return structuredClone({
      seats: this.seats, phase: this.phase, round: this.round, results: this.results, pendingAt: this.pendingAt,
    });
  }

  static restore(data: unknown): CipherPostEngine {
    const state = data as ReturnType<CipherPostEngine['snapshot']>;
    if (!validSeatSnapshot(state, 6) || !isIntInRange(state.round, 1, rounds) ||
        !['pass', 'expose', 'guess', 'reveal', 'game-over'].includes(state.phase) ||
        (state.phase === 'game-over' && state.round !== rounds)) {
      throw new Error('Invalid Cipher Post snapshot');
    }
    const { seats, phase, results } = state;
    const scored = phase === 'reveal' || phase === 'game-over';
    const exposed = scored || phase === 'guess';
    const cards = deck();
    const used = new Set<number>();
    function validSeal(seal: Seal) {
      if (!seal || !isIntInRange(seal.id, 0, cards.length - 1) ||
          cards[seal.id].face !== seal.face || used.has(seal.id)) return false;
      used.add(seal.id);
      return true;
    }
    for (const seat of seats) {
      const { hand, choice, guess, sent } = seat;
      if (!Number.isSafeInteger(seat.score) || seat.score < 0 ||
          !Array.isArray(hand) || hand.length !== (exposed ? 1 : 2) || !hand.every(validSeal) ||
          (exposed ? !seat.exposed || !validSeal(seat.exposed) : seat.exposed !== null) ||
          (choice !== null && (exposed || !hand.some(({ id }) => id === choice))) ||
          (phase === 'pass' ? sent !== null : !sent || !faces.includes(sent.face)) ||
          (guess === null ? scored : !exposed || !guess || !faces.includes(guess.face) ||
            !seats.some((other) => other !== seat && other.id === guess.target))) {
        throw new Error('Invalid Cipher Post snapshot seat');
      }
    }
    const engine = new CipherPostEngine(seats);
    if (!hasExactKeys(state, Object.keys(engine.snapshot()))) throw new Error('Invalid Cipher Post snapshot fields');
    Object.assign(engine, structuredClone(state));
    if ((!scored && engine.seats.every((seat) => engine.ready(seat))) ||
        !engine.seats.every((seat) => {
          if (!seat.sent) return true;
          const recipient = engine.recipient(seat);
          return seat.sent.to === recipient.id && (exposed
            ? [recipient.hand[0].face, recipient.exposed!.face].includes(seat.sent.face)
            : recipient.hand[1].face === seat.sent.face);
        }) ||
        !Array.isArray(results) || results.length !== (scored ? seats.length : 0) ||
        !results.every((result, i) => result && result.id === seats[i].id && result.sealed === seats[i].hand[0].face &&
          result.guess && result.guess.target === seats[i].guess?.target && result.guess.face === seats[i].guess?.face &&
          typeof result.right === 'boolean' && typeof result.guessed === 'boolean' &&
          result.points === (result.guessed ? 0 : result.sealed) + (result.right ? guessPoints : 0))) {
      throw new Error('Invalid Cipher Post snapshot round');
    }
    return engine;
  }

  get revealing() { return this.phase === 'reveal'; }
  get gameOver() { return this.phase === 'game-over'; }

  setConnected(id: string, connected: boolean) {
    const seat = this.seats.find((player) => player.id === id);
    if (seat) seat.connected = connected;
  }

  private deal() {
    const cards = fisherYatesShuffle(deck(), this.random);
    for (const seat of this.seats) {
      seat.hand = cards.splice(0, 2);
      seat.exposed = null;
      seat.sent = null;
      seat.choice = null;
      seat.guess = null;
    }
    this.results = [];
    this.phase = 'pass';
  }

  private recipient(seat: Seat) {
    const direction = this.round % 2 ? 1 : -1;
    return this.seats[(this.seats.indexOf(seat) + direction + this.seats.length) % this.seats.length];
  }

  private ready(seat: Seat) {
    return this.phase === 'guess' ? !!seat.guess : seat.choice !== null;
  }

  act(id: string, action: CipherAction) {
    const seat = this.seats.find((player) => player.id === id);
    if (!seat || action.round !== this.round || this.phase !== action.type || this.ready(seat)) {
      throw new GameRuleError('That choice is unavailable.');
    }
    if (action.type === 'guess') {
      if (!faces.includes(action.face) || !this.seats.some((player) => player !== seat && player.id === action.target)) {
        throw new GameRuleError('Choose a rival and a seal value.');
      }
      seat.guess = { target: action.target, face: action.face };
    } else {
      if (!seat.hand.some(({ id }) => id === action.sealId)) throw new GameRuleError('Choose one of your seals.');
      seat.choice = action.sealId;
    }
    if (!this.seats.every((player) => this.ready(player))) return;
    if (this.phase === 'pass') this.passSeals();
    else if (this.phase === 'expose') this.exposeSeals();
    else this.reveal();
  }

  private takeChoice(seat: Seat) {
    const index = seat.hand.findIndex(({ id }) => id === seat.choice);
    seat.choice = null;
    return seat.hand.splice(index, 1)[0];
  }

  private passSeals() {
    const letters = this.seats.map((seat) => ({ from: seat, to: this.recipient(seat), seal: this.takeChoice(seat) }));
    for (const { from, to, seal } of letters) {
      from.sent = { face: seal.face, to: to.id };
      to.hand.push(seal);
    }
    this.phase = 'expose';
  }

  private exposeSeals() {
    for (const seat of this.seats) seat.exposed = this.takeChoice(seat);
    this.phase = 'guess';
  }

  private reveal() {
    this.results = this.seats.map((seat) => {
      const guess = seat.guess!;
      const sealed = seat.hand[0].face;
      const target = this.seats.find(({ id }) => id === guess.target)!;
      const right = target.hand[0].face === guess.face;
      const guessed = this.seats.some((player) => player.guess?.target === seat.id && player.guess.face === sealed);
      const points = (guessed ? 0 : sealed) + (right ? guessPoints : 0);
      seat.score += points;
      return { id: seat.id, sealed, guess: { ...guess }, right, guessed, points };
    });
    this.phase = 'reveal';
  }

  advanceReveal() {
    if (!this.revealing) return;
    if (this.round === rounds) this.phase = 'game-over';
    else {
      this.round++;
      this.deal();
    }
  }

  private automatedSeat() {
    if (this.revealing || this.gameOver ||
      (!this.seats.every((seat) => seat.bot) && !this.seats.some((seat) => seat.connected && !seat.bot))) return;
    return this.seats.find((player) => (player.bot || !player.connected) && !this.ready(player));
  }

  automaticMove() {
    const seat = this.automatedSeat();
    if (!seat) return;
    const play = (action: CipherAction) => {
      this.act(seat.id, action);
      return action;
    };
    if (this.phase === 'pass') {
      const [seal] = [...seat.hand].sort((a, b) => a.face - b.face);
      return () => play({ type: 'pass', round: this.round, sealId: seal.id });
    }
    if (this.phase === 'expose') {
      const received = seat.hand[1];
      const own = seat.hand[0];
      const seal = own.face >= received.face - 1 ? received : own;
      return () => play({ type: 'expose', round: this.round, sealId: seal.id });
    }
    const recipient = this.recipient(seat);
    const sent = seat.sent!;
    return () => {
      const face = recipient.exposed?.face !== sent.face ? sent.face : faces[3 + this.random(3)];
      return play({ type: 'guess', round: this.round, target: recipient.id, face });
    };
  }

  view(id?: string): CipherView {
    const me = this.seats.find((seat) => seat.id === id);
    const best = Math.max(...this.seats.map(({ score }) => score));
    return {
      phase: this.phase, round: this.round,
      players: this.seats.map((seat) => ({
        id: seat.id, name: seat.name, bot: seat.bot, connected: seat.connected, score: seat.score,
        exposed: seat.exposed?.face ?? null, ready: this.ready(seat),
      })),
      hand: me?.hand.map((seal) => ({ ...seal })) ?? [],
      sent: me?.sent ? { ...me.sent } : null,
      sentTo: me ? this.recipient(me).id : null,
      choice: me?.choice ?? null,
      myGuess: me?.guess ? { ...me.guess } : null,
      results: this.results.map((result) => ({ ...result, guess: { ...result.guess } })),
      winnerIds: this.gameOver ? this.seats.filter(({ score }) => score === best).map(({ id }) => id) : [],
    };
  }
}
