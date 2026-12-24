import { GameRuleError, hasExactKeys, isIntInRange, validTurnSnapshot } from '@parlor/multiplayer';
import { secureRandomInt, type RandomInt } from '@parlor/multiplayer/random';
import { challengeMs, goal, maxRounds, permitIds, permits, type Permit } from './rules.js';
import type { CouncilAction, CouncilView } from './types.js';

interface Seat { id: string; name: string; bot: boolean; connected: boolean; coins: number; standing: number }

export class CouncilLedgerEngine {
  private readonly seats: Seat[];
  private active: number;
  private permit: Permit;
  private phase: CouncilView['phase'] = 'proposal';
  private turn = 1;
  private claim: Permit | null = null;
  private endsAt: number | null = null;
  private responses = new Map<string, boolean>();
  private outcome: CouncilView['outcome'] = null;

  constructor(players: Pick<Seat, 'id' | 'name' | 'bot'>[], private readonly random: RandomInt = secureRandomInt,
    private readonly now: () => number = Date.now) {
    this.seats = players.map((player) => ({ ...player, connected: true, coins: 3, standing: 0 }));
    this.active = random(players.length);
    this.permit = permitIds[random(permitIds.length)];
  }

  private get player() { return this.seats[this.active]; }
  pendingAt: number | null = null;

  get currentPhase() { return this.phase; }

  hasConnectedHuman() {
    return this.seats.some((seat) => seat.connected && !seat.bot);
  }

  snapshot() {
    return structuredClone({
      seats: this.seats, active: this.active, permit: this.permit, phase: this.phase, turn: this.turn,
      claim: this.claim, endsAt: this.endsAt, responses: [...this.responses], outcome: this.outcome,
      pendingAt: this.pendingAt,
    });
  }

  static restore(data: unknown): CouncilLedgerEngine {
    const state = data as ReturnType<CouncilLedgerEngine['snapshot']>;
    if (!validTurnSnapshot(state, 6) || !isIntInRange(state.turn, 1, state.seats.length * maxRounds) ||
        !permitIds.includes(state.permit) || !['proposal', 'response', 'reveal', 'game-over'].includes(state.phase) ||
        !state.seats.every((seat) => Number.isSafeInteger(seat.coins) && seat.coins >= 0 &&
          Number.isSafeInteger(seat.standing) && seat.standing >= 0)) {
      throw new Error('Invalid Council Ledger snapshot');
    }
    const { phase, seats, active, claim, endsAt, responses, outcome } = state;
    if ((phase === 'response' ? !isIntInRange(endsAt, 0, Number.MAX_SAFE_INTEGER) || claim === null ||
          !permitIds.includes(claim) || seats[active].coins < permits[claim].cost : endsAt !== null) ||
        (phase === 'proposal' && claim !== null) || (claim !== null && !permitIds.includes(claim)) ||
        !Array.isArray(responses) || (claim === null && responses.length > 0) ||
        !responses.every((entry) => Array.isArray(entry) && entry.length === 2 && typeof entry[1] === 'boolean' &&
          seats.some((seat, i) => i !== active && seat.id === entry[0] && (phase !== 'response' || seat.coins > 0))) ||
        new Map(responses).size !== responses.length) {
      throw new Error('Invalid Council Ledger snapshot responses');
    }
    const challengers = responses.filter(([, challenge]) => challenge).map(([id]) => id);
    const resolved = phase === 'reveal' || phase === 'game-over';
    if (resolved ? !outcome || !Array.isArray(outcome.challengerIds) ||
        outcome.challengerIds.length !== challengers.length || !challengers.every((id) => outcome.challengerIds.includes(id)) ||
        outcome.shown !== (challengers.length ? state.permit : null) ||
        outcome.accepted !== (!challengers.length || claim === state.permit) : outcome !== null) {
      throw new Error('Invalid Council Ledger snapshot outcome');
    }
    const engine = new CouncilLedgerEngine(seats);
    if (!hasExactKeys(state, Object.keys(engine.snapshot()))) throw new Error('Invalid Council Ledger snapshot fields');
    Object.assign(engine, structuredClone(state), { responses: new Map(responses) });
    if (phase === 'response' && !engine.seats.some((seat) => engine.mayRespond(seat))) {
      throw new Error('Invalid Council Ledger snapshot challenge window');
    }
    return engine;
  }

  get revealing() { return this.phase === 'reveal'; }
  get gameOver() { return this.phase === 'game-over'; }
  get deadline() { return this.endsAt; }

  setConnected(id: string, connected: boolean) {
    const seat = this.seats.find((player) => player.id === id);
    if (seat) seat.connected = connected;
  }

  private mayRespond(seat: Seat) {
    return this.phase === 'response' && this.player !== seat && seat.coins > 0 && !this.responses.has(seat.id);
  }

  act(id: string, action: CouncilAction) {
    this.apply(id, action, this.now());
  }

  private apply(id: string, action: CouncilAction, now: number) {
    if (action.turn !== this.turn) throw new GameRuleError('That council turn has ended.');
    if (action.type === 'respond') {
      const seat = this.seats.find((player) => player.id === id);
      if (!seat || !this.mayRespond(seat) || this.endsAt === null || now >= this.endsAt) {
        throw new GameRuleError('This challenge window is closed.');
      }
      this.responses.set(id, action.challenge);
      if (!this.seats.some((player) => this.mayRespond(player))) this.resolve();
      return;
    }
    if (this.phase !== 'proposal' || this.player.id !== id) throw new GameRuleError('Wait for your proposal.');
    if (action.type === 'service') {
      this.player.coins++;
      this.player.standing++;
      this.outcome = { accepted: true, challengerIds: [], shown: null };
      this.phase = 'reveal';
      return;
    }
    if (!Object.hasOwn(permits, action.permit) || this.player.coins < permits[action.permit].cost) {
      throw new GameRuleError('You cannot afford that proposal.');
    }
    this.claim = action.permit;
    this.phase = 'response';
    this.endsAt = now + challengeMs;
    if (!this.seats.some((player) => this.mayRespond(player))) this.resolve();
  }

  private resolve() {
    const choice = this.claim!;
    const challengers = this.seats.filter(({ id }) => this.responses.get(id));
    const accepted = !challengers.length || choice === this.permit;
    if (accepted) {
      const result = permits[choice];
      this.player.coins += result.coins - result.cost;
      this.player.standing += result.standing;
      for (const rival of challengers) rival.coins--;
    } else {
      this.player.coins = Math.max(0, this.player.coins - 1);
      for (const rival of challengers) rival.standing++;
    }
    this.outcome = { accepted, challengerIds: challengers.map(({ id }) => id),
      shown: challengers.length ? this.permit : null };
    this.endsAt = null;
    this.phase = 'reveal';
  }

  expire() {
    if (this.phase !== 'response' || this.endsAt === null || this.now() < this.endsAt) return false;
    this.resolve();
    return true;
  }

  advanceReveal() {
    if (!this.revealing) return;
    if (this.turn === this.seats.length * maxRounds || this.seats.some(({ standing }) => standing >= goal)) {
      this.phase = 'game-over';
      return;
    }
    this.turn++;
    this.active = (this.active + 1) % this.seats.length;
    this.pauseForProposal();
  }

  private pauseForProposal() {
    this.claim = null;
    this.outcome = null;
    this.responses.clear();
    this.permit = permitIds[this.random(permitIds.length)];
    this.phase = 'proposal';
  }

  automaticMove() {
    if (this.revealing || this.gameOver ||
      (!this.seats.every((seat) => seat.bot) && !this.seats.some((seat) => seat.connected && !seat.bot))) return;
    const now = this.now();
    if (this.phase === 'response') {
      if (this.endsAt === null || now >= this.endsAt) return;
      const rival = this.seats.find((seat) => (seat.bot || !seat.connected) && this.mayRespond(seat));
      if (!rival) return;
      return Object.assign(() => {
        const action: CouncilAction = { type: 'respond', turn: this.turn, challenge: rival.coins > 1 && this.random(3) === 0 };
        this.apply(rival.id, action, now);
        return action;
      }, { actorId: rival.id });
    }
    const player = this.player;
    if (!player.bot && player.connected) return;
    return Object.assign(() => {
      const suitable = this.permit === 'outreach' || (this.permit === 'works' && player.coins >= 2) ||
        (this.permit === 'contracts' && player.coins < 2);
      const action: CouncilAction = suitable || this.random(4) === 0
        ? { type: 'claim', turn: this.turn, permit: suitable ? this.permit : 'outreach' }
        : { type: 'service', turn: this.turn };
      this.apply(player.id, action, now);
      return action;
    }, { actorId: player.id });
  }

  view(id?: string): CouncilView {
    const me = this.seats.find((seat) => seat.id === id);
    const best = Math.max(...this.seats.map(({ standing }) => standing));
    return {
      phase: this.phase, turn: this.turn, round: Math.ceil(this.turn / this.seats.length),
      activePlayerId: this.gameOver ? null : this.player.id, deadline: this.endsAt,
      players: this.seats.map((seat) => ({ ...seat, answered: this.responses.has(seat.id) })),
      myPermit: me === this.player && this.phase !== 'game-over' ? this.permit : null,
      canRespond: !!me && this.mayRespond(me), claim: this.claim,
      outcome: this.outcome ? { ...this.outcome, challengerIds: [...this.outcome.challengerIds] } : null,
      winnerIds: this.gameOver ? this.seats.filter(({ standing }) => standing === best).map(({ id }) => id) : [],
    };
  }
}
