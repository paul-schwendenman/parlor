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
  private shots: number[] = [];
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
  private incoming(index: number) {
    return this.shots.filter((_, i) => i % 2 !== index);
  }
  get gameOver() {
    return this.seats.some(
      ({ fleet }, i) => fleet.length && fleet.every((c) => this.incoming(i).includes(c)),
    );
  }
  get currentPhase() {
    return this.gameOver ? 'game-over' : this.seats.every((s) => s.fleet.length) ? 'fire' : 'deploy';
  }
  get activePlayerId() {
    return this.currentPhase === 'fire' ? this.seats[this.shots.length % 2].id : undefined;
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
    if (
      this.activePlayerId !== id ||
      !grid.includes(action.cell) ||
      this.incoming(1 - (this.shots.length % 2)).includes(action.cell)
    )
      throw new GameRuleError('Choose an untried target on your turn.');
    this.shots.push(action.cell);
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
          const { shots } = this.view().players.find((p) => p.id !== seat.id)!;
          const open = grid.filter((c) => !shots.some((s) => s.cell === c));
          const score = (c: number) =>
            shots.reduce(
              (sum, s) =>
                sum + (!adjacent(c, s.cell) ? 0 : s.result === 0 ? -100 : s.result === -1 ? 2 : s.result),
              0,
            );
          const best = Math.max(...open.map(score));
          action = { type: 'fire', cell: pick(open.filter((c) => score(c) === best)) };
        }
        this.act(seat.id, action);
        return action;
      },
      { actorId: seat.id },
    );
  }
  view(id?: string): FleetView {
    return {
      phase: this.currentPhase,
      activePlayerId: this.activePlayerId,
      winner: this.gameOver ? this.seats[(this.shots.length - 1) % 2].id : undefined,
      players: this.seats.map(({ fleet, ...seat }, i) => ({
        ...seat,
        ready: !!fleet.length,
        fleet: id === seat.id || this.gameOver ? [...fleet] : [],
        shots: this.incoming(i).map((cell) => ({ cell, result: reading(fleet, cell) })),
      })),
    };
  }
  snapshot() {
    return structuredClone({ seats: this.seats, shots: this.shots, pendingAt: this.pendingAt });
  }
  static restore(data: unknown) {
    const state = data as ReturnType<FleetSignalEngine['snapshot']>;
    if (!validSeatSnapshot(state, 2) || !Array.isArray(state.shots) || state.shots.length > 72)
      throw new Error('Invalid Fleet Signal snapshot');
    const game = new FleetSignalEngine(state.seats);
    for (const { id, connected, fleet } of state.seats) {
      game.setConnected(id, connected);
      if (!Array.isArray(fleet) || fleet.length) game.act(id, { type: 'deploy', cells: fleet });
    }
    state.shots.forEach((cell, i) => game.act(state.seats[i % 2].id, { type: 'fire', cell }));
    game.pendingAt = state.pendingAt;
    return game;
  }
}
