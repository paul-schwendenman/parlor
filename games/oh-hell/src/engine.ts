import { aceHighRankValue, cardEquals, createDeck, parseCard, type Card, type Suit } from '@parlor/cards';
import { GameRuleError } from '@parlor/multiplayer';
import { fisherYatesShuffle, secureRandomInt, type RandomInt } from '@parlor/multiplayer/random';
import { OH_HELL_HAND_SIZES as HAND_SIZES, ohHellMeta, type OhHellScoring } from './meta.js';
import type { OhHellAction, OhHellEvent, OhHellHand, OhHellPhase, OhHellView, TrickPlay } from './types.js';

const LOG_LENGTH = 16;

/** An event without its sequence number; `record` assigns one. */
type NewEvent = OhHellEvent extends infer E ? E extends OhHellEvent ? Omit<E, 'seq'> : never : never;

interface Seat {
  id: string;
  name: string;
  bot: boolean;
  connected: boolean;
  hand: Card[];
  bid: number | null;
  tricks: number;
  score: number;
  roundPoints: number | null;
}

function beats(card: Card, winner: Card, trump: Suit): boolean {
  return card.suit === winner.suit
    ? aceHighRankValue(card.rank) > aceHighRankValue(winner.rank)
    : card.suit === trump;
}

export class OhHellEngine {
  private readonly seats: Seat[];
  private round = 0;
  private dealer = 0;
  private active = 0;
  private phase: OhHellPhase = 'bidding';
  private trumpCard: Card;
  private trick: TrickPlay[] = [];
  private trickWinnerId: string | null = null;
  private readonly hands: OhHellHand[] = [];
  private log: OhHellEvent[] = [];
  private seq = 0;

  constructor(
    players: Pick<Seat, 'id' | 'name' | 'bot'>[],
    private readonly randomInt: RandomInt = secureRandomInt,
    private readonly scoring: OhHellScoring = 'exact-plus-tricks',
    restoredTrump?: Card,
  ) {
    if (players.length < ohHellMeta.minPlayers || players.length > ohHellMeta.maxPlayers) {
      throw new GameRuleError('Oh Hell requires three to six players.');
    }
    this.seats = players.map((player) => ({
      ...player, connected: true, hand: [], bid: null, tricks: 0, score: 0, roundPoints: null,
    }));
    this.trumpCard = restoredTrump ?? this.deal();
  }

  pendingAt: number | null = null;

  snapshot() {
    const { seats, round, dealer, active, phase, trumpCard, trick, trickWinnerId, scoring, pendingAt,
      hands, log, seq } = this;
    return { seats, round, dealer, active, phase, trumpCard, trick, trickWinnerId, scoring, pendingAt,
      hands, log, seq };
  }

  static restore(data: unknown): OhHellEngine {
    const state = data as ReturnType<OhHellEngine['snapshot']>;
    const integer = (value: unknown) => Number.isSafeInteger(value);
    if (!state || !Array.isArray(state.seats) ||
      state.seats.length < ohHellMeta.minPlayers || state.seats.length > ohHellMeta.maxPlayers ||
      new Set(state.seats.map((seat) => seat?.id)).size !== state.seats.length ||
      !state.seats.every((seat) => seat && typeof seat.id === 'string' && typeof seat.name === 'string' &&
        typeof seat.bot === 'boolean' && typeof seat.connected === 'boolean' && Array.isArray(seat.hand) &&
        seat.hand.every((card) => !!parseCard(card)) && (seat.bid === null || integer(seat.bid)) &&
        integer(seat.tricks) && integer(seat.score) && (seat.roundPoints === null || integer(seat.roundPoints))) ||
      !integer(state.round) || state.round < 0 || state.round >= HAND_SIZES.length ||
      ![state.dealer, state.active].every((index) => integer(index) && index >= 0 && index < state.seats.length) ||
      !['bidding', 'playing', 'trick-won', 'round-scoring', 'game-over'].includes(state.phase) ||
      !parseCard(state.trumpCard) || !Array.isArray(state.trick) || state.trick.length > state.seats.length ||
      !state.trick.every((play) => play && state.seats.some(({ id }) => id === play.playerId) && !!parseCard(play.card)) ||
      (state.trickWinnerId !== null && !state.seats.some(({ id }) => id === state.trickWinnerId)) ||
      !['exact-plus-tricks', 'tricks-plus-bonus', 'exact-with-penalty'].includes(state.scoring) ||
      (state.pendingAt !== null && !integer(state.pendingAt)) ||
      !Array.isArray(state.hands) || !Array.isArray(state.log) || !integer(state.seq)) {
      throw new Error('Invalid Oh Hell snapshot');
    }

    const { seats, round, dealer, active, phase, trumpCard, trick, trickWinnerId, scoring, pendingAt,
      hands, log, seq } = structuredClone(state);
    const engine = new OhHellEngine(seats, secureRandomInt, scoring, trumpCard);
    engine.seats.splice(0, engine.seats.length, ...seats);
    engine.hands.push(...hands);
    Object.assign(engine, { round, dealer, active, phase, trick, trickWinnerId, pendingAt, log, seq });
    return engine;
  }

  hasConnectedHuman(): boolean {
    return this.seats.some((seat) => seat.connected && !seat.bot);
  }

  isBot(id: string): boolean {
    return this.seats.some((seat) => seat.id === id && seat.bot);
  }

  private record(event: NewEvent): void {
    this.log = [...this.log, { ...event, seq: ++this.seq }].slice(-LOG_LENGTH);
  }

  get currentPhase(): OhHellPhase { return this.phase; }

  setConnected(id: string, connected: boolean): void {
    const seat = this.seats.find((player) => player.id === id);
    if (seat) seat.connected = connected;
  }

  act(id: string, action: OhHellAction): void {
    const seat = this.seats[this.active];
    const phase = action.type === 'bid' ? 'bidding' : 'playing';
    if (seat.id !== id || this.phase !== phase) throw new GameRuleError('That action is unavailable now.');

    if (action.type === 'bid') {
      if (!this.legalBids().includes(action.tricks)) throw new GameRuleError('Choose an available bid.');
      seat.bid = action.tricks;
      this.record({ kind: 'bid', playerId: id, tricks: action.tricks });
      if (this.active === this.dealer) this.phase = 'playing';
      this.active = this.next(this.active);
      return;
    }

    const choice = this.legalCards(seat).find((card) => cardEquals(card, action.card));
    if (!choice) throw new GameRuleError('That card cannot be played on this trick.');
    seat.hand.splice(seat.hand.indexOf(choice), 1);
    this.trick.push({ playerId: id, card: choice });
    if (this.trick.length < this.seats.length) {
      this.active = this.next(this.active);
      return;
    }

    const winner = this.trick.reduce((best, play) => beats(play.card, best.card, this.trumpCard.suit) ? play : best);
    this.active = this.seats.findIndex((player) => player.id === winner.playerId);
    this.seats[this.active].tricks++;
    this.trickWinnerId = winner.playerId;
    this.phase = 'trick-won';
    this.record({ kind: 'trick', playerId: winner.playerId, card: winner.card });
  }

  advanceReveal(): void {
    if (this.phase === 'trick-won') {
      if (this.seats[this.active].hand.length) {
        this.trick = [];
        this.trickWinnerId = null;
        this.phase = 'playing';
        return;
      }
      for (const seat of this.seats) {
        seat.roundPoints = this.scoreHand(seat.bid ?? 0, seat.tricks);
        seat.score += seat.roundPoints;
      }
      this.hands.push({
        round: this.round + 1,
        handSize: HAND_SIZES[this.round],
        trump: this.trumpCard.suit,
        results: this.seats.map((seat) => ({ playerId: seat.id, bid: seat.bid ?? 0, tricks: seat.tricks, points: seat.roundPoints ?? 0 })),
      });
      this.record({ kind: 'hand', round: this.round + 1, made: this.seats.filter((seat) => seat.bid === seat.tricks).map((seat) => seat.id) });
      this.phase = 'round-scoring';
    } else if (this.phase === 'round-scoring') {
      if (this.round === HAND_SIZES.length - 1) {
        this.phase = 'game-over';
      } else {
        this.round++;
        this.dealer = this.next(this.dealer);
        this.trumpCard = this.deal();
      }
    }
  }

  automaticAction(): { id: string; action: OhHellAction } | null {
    const seat = this.seats[this.active];
    if (!seat.bot && seat.connected) return null;
    if (this.phase === 'bidding') {
      const estimated = seat.hand.filter((card) =>
        card.suit === this.trumpCard.suit || aceHighRankValue(card.rank) >= 13,
      ).length;
      const tricks = this.legalBids().reduce((best, bid) =>
        Math.abs(bid - estimated) < Math.abs(best - estimated) ? bid : best,
      );
      return { id: seat.id, action: { type: 'bid', tricks } };
    }
    if (this.phase !== 'playing') return null;
    const cards = this.legalCards(seat).sort((a, b) => this.strength(a) - this.strength(b));
    const winner = this.trick.reduce<TrickPlay | undefined>((best, play) =>
      !best || beats(play.card, best.card, this.trumpCard.suit) ? play : best, undefined,
    );
    const bid = seat.bid ?? 0;
    const wantsTrick = seat.tricks < bid || (this.scoring === 'tricks-plus-bonus' && seat.tricks > bid);
    let card = cards[0];
    if (winner) {
      const canBeat = (option: Card) => beats(option, winner.card, this.trumpCard.suit);
      const preferred = wantsTrick
        ? cards.find(canBeat)
        : cards.filter((option) => !canBeat(option)).at(-1);
      card = preferred ?? card;
    } else if (wantsTrick) {
      card = cards[cards.length - 1];
    }
    return { id: seat.id, action: { type: 'play-card', card } };
  }

  view(id?: string): OhHellView {
    const seat = this.seats.find((player) => player.id === id);
    const active = this.phase === 'bidding' || this.phase === 'playing' ? this.seats[this.active] : null;
    const highScore = Math.max(...this.seats.map((player) => player.score));
    return {
      scoring: this.scoring,
      phase: this.phase,
      round: this.round + 1,
      rounds: HAND_SIZES.length,
      handSize: HAND_SIZES[this.round],
      dealerId: this.seats[this.dealer].id,
      activePlayerId: active?.id ?? null,
      trumpCard: this.trumpCard,
      trick: [...this.trick],
      trickWinnerId: this.trickWinnerId,
      players: this.seats.map(({ id, name, bot, connected, bid, tricks, score, roundPoints }) => ({ id, name, bot, connected, bid, tricks, score, roundPoints })),
      winnerIds: this.phase === 'game-over'
        ? this.seats.filter((player) => player.score === highScore).map((player) => player.id)
        : [],
      hands: this.hands.map((hand) => ({ ...hand, results: hand.results.map((result) => ({ ...result })) })),
      log: [...this.log],
      myHand: seat ? [...seat.hand] : [],
      playableCards: seat && seat === active && this.phase === 'playing' ? this.legalCards(seat) : [],
      legalBids: seat && seat === active && this.phase === 'bidding' ? this.legalBids() : [],
    };
  }

  private deal(): Card {
    const deck = fisherYatesShuffle(createDeck(), this.randomInt);
    const size = HAND_SIZES[this.round];
    for (const [index, seat] of this.seats.entries()) {
      seat.hand = deck.slice(index * size, (index + 1) * size);
      seat.bid = null;
      seat.tricks = 0;
      seat.roundPoints = null;
    }
    this.active = this.next(this.dealer);
    this.trick = [];
    this.trickWinnerId = null;
    this.phase = 'bidding';
    const trump = deck[this.seats.length * size];
    this.record({ kind: 'deal', round: this.round + 1, handSize: size, dealerId: this.seats[this.dealer].id, trump });
    return trump;
  }

  private next(index: number): number {
    return (index + 1) % this.seats.length;
  }

  private scoreHand(bid: number, tricks: number): number {
    const exact = bid === tricks;
    if (this.scoring === 'exact-with-penalty') return exact ? 1 + tricks : -Math.abs(bid - tricks);

    const scoresTricks = this.scoring === 'tricks-plus-bonus' || (this.scoring === 'exact-plus-tricks' && exact);
    return (exact ? 10 : 0) + (scoresTricks ? tricks : 0);
  }

  private legalBids(): number[] {
    const size = HAND_SIZES[this.round];
    const bids = Array.from({ length: size + 1 }, (_, bid) => bid);
    if (this.active !== this.dealer || this.scoring === 'exact-with-penalty') return bids;
    const total = this.seats.reduce((sum, seat) => sum + (seat.bid ?? 0), 0);
    return bids.filter((bid) => total + bid !== size);
  }

  private legalCards(seat: Seat): Card[] {
    const following = seat.hand.filter((card) => card.suit === this.trick[0]?.card.suit);
    return following.length ? following : [...seat.hand];
  }

  private strength(card: Card): number {
    return aceHighRankValue(card.rank) + (card.suit === this.trumpCard.suit ? 13 : 0);
  }
}
