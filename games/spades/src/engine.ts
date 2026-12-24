import { aceHighRankValue, cardEquals, createDeck, parseCard, SUITS, type Card } from '@parlor/cards';
import { GameRuleError } from '@parlor/multiplayer';
import { fisherYatesShuffle, secureRandomInt, type RandomInt } from '@parlor/multiplayer/random';
import { legalCards, scoreRound, winningPlay, winsAgainst } from './rules.js';
import type { RoundScore, SpadesAction, SpadesEvent, SpadesHand, SpadesPhase, SpadesView, TeamIndex, TrickPlay } from './types.js';

const LOG_LENGTH = 16;

/** An event without its sequence number; `record` assigns one. */
type NewEvent = SpadesEvent extends infer E ? E extends SpadesEvent ? Omit<E, 'seq'> : never : never;

const HAND_SIZE = 13;
const NUM_SEATS = 4;

interface Seat {
  id: string;
  name: string;
  bot: boolean;
  connected: boolean;
  team: TeamIndex;
  hand: Card[];
  bid: number | null;
  tricks: number;
}

function makeTeam(team: TeamIndex) {
  return { team, score: 0, bags: 0, roundScore: null as RoundScore | null };
}

export class SpadesEngine {
  private readonly seats: Seat[];
  private readonly teams = [makeTeam(0), makeTeam(1)];
  private phase: SpadesPhase = 'bidding';
  private dealer = -1;
  private active = 0;
  private round = 0;
  private trickNumber = 1;
  private trick: TrickPlay[] = [];
  private trickWinnerId: string | null = null;
  private spadesBroken = false;
  private winningTeam: TeamIndex | null = null;
  private readonly hands: SpadesHand[] = [];
  private log: SpadesEvent[] = [];
  private seq = 0;

  constructor(
    players: Pick<Seat, 'id' | 'name' | 'bot'>[],
    private readonly randomInt: RandomInt = secureRandomInt,
    private readonly goal = 500,
    deal = true,
  ) {
    if (players.length !== NUM_SEATS) throw new GameRuleError('Spades requires four players.');
    this.seats = players.map((player, index) => ({
      ...player, team: index % 2 === 0 ? 0 : 1, connected: true, hand: [], bid: null, tricks: 0,
    }));
    if (deal) this.deal();
  }

  pendingAt: number | null = null;

  snapshot() {
    const { seats, teams, phase, dealer, active, round, trickNumber, trick, trickWinnerId,
      winningTeam, pendingAt, spadesBroken, goal, hands, log, seq } = this;
    return { seats, teams, phase, dealer, active, round, trickNumber, trick, trickWinnerId,
      winningTeam, pendingAt, spadesBroken, goal, hands, log, seq };
  }

  static restore(data: unknown): SpadesEngine {
    const state = data as ReturnType<SpadesEngine['snapshot']>;
    const integer = (value: unknown) => Number.isSafeInteger(value);
    const seatIndex = (index: number) => integer(index) && index >= 0 && index < 4;
    if (!state || !Array.isArray(state.seats) || state.seats.length !== 4 ||
      new Set(state.seats.map((seat) => seat?.id)).size !== 4 ||
      !state.seats.every((seat, index) => seat && typeof seat.id === 'string' &&
        typeof seat.name === 'string' && typeof seat.bot === 'boolean' &&
        typeof seat.connected === 'boolean' && seat.team === index % 2 &&
        Array.isArray(seat.hand) && seat.hand.every((card) => !!parseCard(card))) ||
      !['bidding', 'playing', 'trick-won', 'round-scoring', 'game-over'].includes(state.phase) ||
      !seatIndex(state.dealer) || !seatIndex(state.active) || !integer(state.round) || state.round < 1 ||
      !integer(state.trickNumber) || state.trickNumber < 1 || state.trickNumber > HAND_SIZE ||
      !Array.isArray(state.trick) || state.trick.length > 4 ||
      !state.trick.every((play) => play && state.seats.some((seat) => seat.id === play.playerId) && !!parseCard(play.card)) ||
      (state.trickWinnerId !== null && !state.seats.some((seat) => seat.id === state.trickWinnerId)) ||
      (state.winningTeam !== null && ![0, 1].includes(state.winningTeam)) ||
      !integer(state.goal) || state.goal <= 0 || (state.pendingAt !== null && !integer(state.pendingAt)) ||
      !Array.isArray(state.teams) || state.teams.length !== 2 ||
      typeof state.spadesBroken !== 'boolean' ||
      !Array.isArray(state.hands) || !Array.isArray(state.log) || !integer(state.seq) ||
      !state.teams.every((team, index) => team?.team === index && integer(team.score) && integer(team.bags) &&
        (team.roundScore === null || ['bidPoints', 'bagPoints', 'nilPoints', 'bagPenalty', 'total', 'bags']
          .every((key) => integer(team.roundScore?.[key as keyof RoundScore])))) ||
      !state.seats.every(({ bid, tricks }) => (bid === null || integer(bid) && bid >= 0 && bid <= HAND_SIZE) &&
        integer(tricks) && tricks >= 0 && tricks <= HAND_SIZE)) {
      throw new Error('Invalid Spades snapshot');
    }

    const engine = new SpadesEngine(state.seats, secureRandomInt, state.goal, false);
    const { seats, teams, phase, dealer, active, round, trickNumber, trick, trickWinnerId,
      winningTeam, pendingAt, spadesBroken, hands, log, seq } = structuredClone(state);
    engine.seats.splice(0, engine.seats.length, ...seats);
    engine.hands.push(...hands);
    engine.teams[0] = teams[0];
    engine.teams[1] = teams[1];
    Object.assign(engine, { phase, dealer, active, round, trickNumber, trick, trickWinnerId,
      winningTeam, pendingAt, spadesBroken, log, seq });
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

  get currentPhase(): SpadesPhase {
    return this.phase;
  }

  setConnected(id: string, connected: boolean): void {
    const seat = this.seats.find((player) => player.id === id);
    if (seat) seat.connected = connected;
  }

  bid(id: string, amount: number): void {
    const seat = this.assertTurn(id, 'bidding');
    if (!Number.isInteger(amount) || amount < 0 || amount > HAND_SIZE) {
      throw new GameRuleError('Choose a bid from 0 to 13.');
    }
    seat.bid = amount;
    this.record({ kind: 'bid', playerId: id, amount });
    this.active = this.next(this.active);
    if (this.seats.every((player) => player.bid !== null)) this.phase = 'playing';
  }

  playCard(id: string, card: Card): void {
    const seat = this.assertTurn(id, 'playing');
    const chosen = this.playable().find((candidate) => cardEquals(candidate, card));
    if (!chosen) throw new GameRuleError('That card cannot be played on this trick.');

    seat.hand.splice(seat.hand.indexOf(chosen), 1);
    this.trick.push({ playerId: id, card: chosen });
    if (chosen.suit === 'spades' && !this.spadesBroken) {
      this.spadesBroken = true;
      this.record({ kind: 'broken', playerId: id });
    }
    const winner = this.trick.length === NUM_SEATS ? winningPlay(this.trick) : undefined;
    if (!winner) {
      this.active = this.next(this.active);
      return;
    }

    this.active = this.seats.findIndex((player) => player.id === winner.playerId);
    const taker = this.seats[this.active];
    taker.tricks++;
    if (taker.bid === 0 && taker.tricks === 1) this.record({ kind: 'nil-broken', playerId: taker.id });
    this.trickWinnerId = winner.playerId;
    this.phase = 'trick-won';
  }

  advanceReveal(): void {
    if (this.phase === 'round-scoring') {
      this.deal();
      return;
    }
    if (this.phase !== 'trick-won') return;
    if (this.trickNumber === HAND_SIZE) {
      this.finishRound();
      return;
    }
    this.trickNumber++;
    this.trick = [];
    this.trickWinnerId = null;
    this.phase = 'playing';
  }

  automaticAction(): { id: string; action: SpadesAction } | undefined {
    const seat = this.seats[this.active];
    if ((seat.connected && !seat.bot) || !this.seats.some((player) => player.connected && !player.bot)) return;
    if (this.phase === 'bidding') {
      const estimate = seat.hand.reduce((total, card) => {
        const rank = aceHighRankValue(card.rank);
        const strength = card.suit === 'spades'
          ? (rank >= 12 ? 0.9 : 0.5)
          : (rank === 14 ? 0.85 : rank === 13 ? 0.4 : 0);
        return total + strength;
      }, 0);
      return { id: seat.id, action: { type: 'bid', amount: Math.max(1, Math.round(estimate)) } };
    }
    if (this.phase !== 'playing') return;

    const choices = this.playable().sort((a, b) => this.strength(a) - this.strength(b));
    const currentWinner = winningPlay(this.trick);
    const partner = this.seats[(this.active + 2) % NUM_SEATS];
    const teamNeedsTricks = seat.tricks + (partner.bid ? partner.tricks : 0) < (seat.bid ?? 0) + (partner.bid ?? 0);
    const avoidingTricks = seat.bid === 0 || !teamNeedsTricks;
    let card = choices[0];
    if (currentWinner) {
      const canDuck = choices.filter((choice) => !winsAgainst(choice, currentWinner.card));
      const partnerCovered = currentWinner.playerId === partner.id && partner.bid !== 0;
      if (avoidingTricks || partnerCovered) card = canDuck.at(-1) ?? card;
      else card = choices.find((choice) => winsAgainst(choice, currentWinner.card)) ?? card;
    } else if (!avoidingTricks) {
      card = choices.at(-1) ?? card;
    }
    return { id: seat.id, action: { type: 'play-card', card } };
  }

  view(id?: string): SpadesView {
    const seat = this.seats.find((player) => player.id === id);
    const activePlayerId = this.phase === 'bidding' || this.phase === 'playing' ? this.seats[this.active].id : null;
    return {
      phase: this.phase,
      round: this.round,
      trickNumber: this.trickNumber,
      spadesBroken: this.spadesBroken,
      goal: this.goal,
      dealerId: this.seats[this.dealer].id,
      activePlayerId,
      trickWinnerId: this.trickWinnerId,
      winningTeam: this.winningTeam,
      trick: [...this.trick],
      players: this.seats.map(({ id, name, bot, connected, team, bid, tricks }) => ({ id, name, bot, connected, team, bid, tricks })),
      teams: this.teams.map((team) => {
        const players = this.seats.filter((player) => player.team === team.team);
        return {
          ...team,
          bid: players.every((player) => player.bid !== null)
            ? players.reduce((sum, player) => sum + (player.bid ?? 0), 0)
            : null,
          tricks: players.reduce((sum, player) => sum + (player.bid ? player.tricks : 0), 0),
        };
      }),
      hands: this.hands.map((hand) => ({
        ...hand, teams: hand.teams.map((team) => ({ ...team, score: { ...team.score } })), nils: hand.nils.map((nil) => ({ ...nil })),
      })),
      log: [...this.log],
      myHand: seat ? [...seat.hand] : [],
      playableCards: seat && seat.id === activePlayerId && this.phase === 'playing' ? this.playable() : [],
    };
  }

  private deal(): void {
    this.round++;
    this.dealer = this.next(this.dealer);
    this.active = this.next(this.dealer);
    this.trickNumber = 1;
    this.trick = [];
    this.trickWinnerId = null;
    this.spadesBroken = false;
    this.phase = 'bidding';
    const deck = fisherYatesShuffle(createDeck(), this.randomInt);
    for (const [index, seat] of this.seats.entries()) {
      seat.hand = deck.slice(index * HAND_SIZE, (index + 1) * HAND_SIZE)
        .sort((a, b) => SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit) || aceHighRankValue(a.rank) - aceHighRankValue(b.rank));
      seat.bid = null;
      seat.tricks = 0;
    }
    for (const team of this.teams) team.roundScore = null;
    this.record({ kind: 'deal', round: this.round, dealerId: this.seats[this.dealer].id });
  }

  private finishRound(): void {
    for (const team of this.teams) {
      const players = this.seats.filter((player) => player.team === team.team);
      const result = scoreRound(players.map(({ bid, tricks }) => ({ bid: bid ?? 0, tricks })), team.bags);
      team.score += result.total;
      team.bags = result.bags;
      team.roundScore = result;
    }
    const hand: SpadesHand = {
      round: this.round,
      teams: this.teams.map((team) => {
        const players = this.seats.filter((player) => player.team === team.team && player.bid !== 0);
        const bid = players.reduce((sum, player) => sum + (player.bid ?? 0), 0);
        const tricks = players.reduce((sum, player) => sum + player.tricks, 0);
        return { team: team.team, bid, tricks, made: tricks >= bid, score: { ...(team.roundScore as RoundScore) } };
      }),
      nils: this.seats.filter((player) => player.bid === 0).map((player) => ({ playerId: player.id, made: player.tricks === 0 })),
    };
    this.hands.push(hand);
    this.record({
      kind: 'hand', round: this.round,
      made: hand.teams.filter((team) => team.made && team.bid > 0).map((team) => team.team),
      bagPenalty: hand.teams.filter((team) => team.score.bagPenalty < 0).map((team) => team.team),
    });
    const [first, second] = this.teams;
    if (Math.max(first.score, second.score) >= this.goal && first.score !== second.score) {
      this.winningTeam = first.score > second.score ? first.team : second.team;
      this.phase = 'game-over';
    } else {
      this.phase = 'round-scoring';
    }
  }

  private next(index: number): number {
    return (index + 1) % NUM_SEATS;
  }

  private assertTurn(id: string, phase: SpadesPhase): Seat {
    const seat = this.seats[this.active];
    if (this.phase !== phase || seat.id !== id) {
      throw new GameRuleError('It is not your turn.', 'NOT_YOUR_TURN');
    }
    return seat;
  }

  private playable(): Card[] {
    return legalCards(this.seats[this.active].hand, this.trick[0]?.card, this.spadesBroken);
  }

  private strength(card: Card): number {
    return aceHighRankValue(card.rank) + (card.suit === 'spades' ? 14 : 0);
  }
}
