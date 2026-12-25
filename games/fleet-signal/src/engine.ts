import { GameRuleError, validSeatSnapshot } from '@parlor/multiplayer';
import { secureRandomInt } from '@parlor/multiplayer/random';
import { grid, placements, validFleet } from './rules.js';
import type { FleetAction, FleetView } from './types.js';

type Captain = { id: string; name: string; bot: boolean };
function adjacent(a: number, b: number) {
  return Math.abs((a % 6) - (b % 6)) + Math.abs(Math.floor(a / 6) - Math.floor(b / 6)) === 1;
}
function reading(fleet: number[], cell: number) {
  return fleet.includes(cell) ? -1 : fleet.filter((i) => adjacent(i, cell)).length;
}

export class FleetSignalEngine {
  private seats;
  private shots: { actor: string; target: string; cell: number }[] = [];
  pendingAt: number | null = null;
  constructor(players: Captain[]) {
    this.seats = players.map(({ id, name, bot }) => ({
      id,
      name,
      bot,
      connected: true,
      fleet: [] as number[],
    }));
  }
  private incoming(id: string) {
    return this.shots.filter((s) => s.target === id).map((s) => s.cell);
  }
  private sunk(id: string) {
    const fleet = this.seats.find((s) => s.id === id)!.fleet;
    const hits = this.incoming(id);
    return fleet.length === 5 && fleet.every((c) => hits.includes(c));
  }
  get gameOver() {
    return this.seats.filter((s) => !this.sunk(s.id)).length === 1;
  }
  get currentPhase() {
    return this.gameOver ? 'game-over' : this.seats.every((s) => s.fleet.length) ? 'fire' : 'deploy';
  }
  get activePlayerId() {
    if (this.currentPhase !== 'fire') return;
    const previous = this.shots.at(-1)?.actor;
    const last = this.seats.findIndex((s) => s.id === previous);
    for (let offset = 1; offset <= this.seats.length; offset++) {
      const next = this.seats[(last + offset) % this.seats.length];
      if (!this.sunk(next.id)) return next.id;
    }
  }
  hasConnectedHuman() {
    return this.seats.some((s) => s.connected && !s.bot);
  }
  setConnected(id: string, connected: boolean) {
    const seat = this.seats.find((s) => s.id === id);
    if (seat) seat.connected = connected;
  }
  advanceReveal() {}
  act(id: string, action: FleetAction) {
    const seat = this.seats.find((s) => s.id === id);
    if (!seat) throw new GameRuleError('Join the table first.');
    if (action.type === 'deploy') {
      if (seat.fleet.length || !validFleet(action.cells)) throw new GameRuleError('Invalid fleet.');
      seat.fleet = [...action.cells];
      return;
    }
    const target =
      action.target ?? (this.seats.length === 2 ? this.seats.find((s) => s.id !== id)?.id : undefined);
    if (
      !target ||
      target === id ||
      !this.seats.some((s) => s.id === target) ||
      this.sunk(target) ||
      this.activePlayerId !== id ||
      !grid.includes(action.cell) ||
      this.incoming(target).includes(action.cell)
    )
      throw new GameRuleError('Choose an untried target on your turn.');
    this.shots.push({ actor: id, target, cell: action.cell });
  }
  automaticMove() {
    const seat = this.seats.find(
      (s) => (s.bot || !s.connected) && (!s.fleet.length || s.id === this.activePlayerId),
    );
    if (!seat) return;
    return Object.assign(
      () => {
        const pick = <T>(choices: T[]) => choices[secureRandomInt(choices.length)];
        let action: FleetAction;
        if (!seat.fleet.length) {
          const a = pick(placements(3));
          const b = pick(placements(2).filter((line) => line.every((c) => !a.includes(c))));
          action = { type: 'deploy', cells: [...a, ...b] };
        } else {
          const { shots, id: target } = pick(this.view().players.filter((p) => p.id !== seat.id && !p.place));
          const open = grid.filter((c) => !shots.some((s) => s.cell === c));
          const score = (c: number) =>
            shots.reduce(
              (sum, s) =>
                sum + (!adjacent(c, s.cell) ? 0 : s.result === 0 ? -100 : s.result === -1 ? 2 : s.result),
              0,
            );
          const best = Math.max(...open.map(score));
          action = { type: 'fire', target, cell: pick(open.filter((c) => score(c) === best)) };
        }
        this.act(seat.id, action);
        return action;
      },
      { actorId: seat.id },
    );
  }
  view(id?: string): FleetView {
    const targets = this.shots.map((s) => s.target);
    const sunk = this.seats
      .filter((s) => this.sunk(s.id))
      .sort((a, b) => targets.lastIndexOf(a.id) - targets.lastIndexOf(b.id));
    const winner = this.gameOver ? this.seats.find((s) => !sunk.includes(s))?.id : undefined;
    return {
      phase: this.currentPhase,
      activePlayerId: this.activePlayerId,
      winner,
      players: this.seats.map(({ fleet, ...seat }, i) => ({
        ...seat,
        place:
          seat.id === winner
            ? 1
            : sunk.includes(this.seats[i])
              ? this.seats.length - sunk.indexOf(this.seats[i])
              : undefined,
        ready: !!fleet.length,
        fleet: id === seat.id || this.gameOver ? [...fleet] : [],
        sunk: [fleet.slice(0, 3), fleet.slice(3)].filter(
          (ship) => ship.length && ship.every((c) => this.incoming(seat.id).includes(c)),
        ),
        shots: this.incoming(seat.id).map((cell) => ({ cell, result: reading(fleet, cell) })),
      })),
    };
  }
  snapshot() {
    return structuredClone({ seats: this.seats, shots: this.shots, pendingAt: this.pendingAt });
  }
  static restore(data: unknown) {
    const state = data as ReturnType<FleetSignalEngine['snapshot']>;
    if (
      !validSeatSnapshot(state, 6) ||
      !Array.isArray(state.shots) ||
      state.shots.length > 36 * state.seats.length
    )
      throw new Error('Invalid Fleet Signal snapshot');
    const game = new FleetSignalEngine(state.seats);
    for (const { id, connected, fleet } of state.seats) {
      game.setConnected(id, connected);
      if (!Array.isArray(fleet) || fleet.length) game.act(id, { type: 'deploy', cells: fleet });
    }
    for (const shot of state.shots) {
      const actor = game.activePlayerId;
      if (!actor || (typeof shot !== 'number' && shot.actor !== actor))
        throw new Error('Invalid Fleet Signal snapshot');
      // Original two-seat saves stored just the cell.
      const { target, cell } = typeof shot === 'number' ? { target: undefined, cell: shot } : shot;
      game.act(actor, { type: 'fire', target, cell });
    }
    game.pendingAt = state.pendingAt;
    return game;
  }
}
