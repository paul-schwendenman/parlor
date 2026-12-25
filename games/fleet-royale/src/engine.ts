import { GameRuleError, validSeatSnapshot } from '@parlor/multiplayer';
import { secureRandomInt } from '@parlor/multiplayer/random';
import { grid, area, distance, line, lengths, isAction } from './rules.js';
import type { Captain, RoyaleAction, RoyaleView, Ability } from './types.js';

type Seat = Captain & { ships: number[][]; used: Ability[]; scan?: RoyaleView['scan']; place?: number };
const lines = [2, 3].map((n) =>
  grid.flatMap((i) => [line(i, false, n), line(i, true, n)]).filter((c) => c.length),
);
function pick<T>(choices: T[]) {
  return choices[secureRandomInt(choices.length)];
}
function fit(request: number[], blocked: Set<number>, old?: number[]) {
  let best = old ?? [],
    score = Infinity;
  for (const option of lines[request.length - 2]) {
    if (option.some((i) => blocked.has(i)) || option.every((c, i) => old?.[i] === c)) continue;
    const cost =
      distance(request[0], option[0]) * 2 + Number(request[1] - request[0] !== option[1] - option[0]);
    if (cost < score) {
      best = option;
      score = cost;
    }
    if (!cost) break;
  }
  return [...best];
}
export class FleetRoyaleEngine {
  private seats: Seat[];
  private shots = new Set<number>();
  private turn = 0;
  private collisionsEnabled = true;
  private last?: RoyaleView['last'];
  private history: { id: string; action: RoyaleAction }[] = [];
  pendingAt: number | null = null;
  constructor(players: Omit<Captain, 'connected'>[]) {
    this.seats = players.map(({ id, name, bot }) => ({
      id,
      name,
      bot,
      connected: true,
      ships: [],
      used: [],
    }));
  }
  get gameOver() {
    return this.seats.filter((p) => !p.place).length <= 1;
  }
  get currentPhase(): RoyaleView['phase'] {
    return this.gameOver ? 'game-over' : this.seats.every((p) => p.ships.length) ? 'battle' : 'deploy';
  }
  get activePlayerId() {
    return this.currentPhase === 'battle' ? this.seats[this.turn].id : undefined;
  }
  hasConnectedHuman() {
    return this.seats.some((p) => p.connected && !p.bot);
  }
  setConnected(id: string, connected: boolean) {
    const p = this.seats.find((p) => p.id === id);
    if (p) p.connected = connected;
  }
  advanceReveal() {}
  private sunk(ship: number[]) {
    return ship.every((c) => this.shots.has(c));
  }
  private occupied(except?: number[]) {
    return new Set(this.seats.flatMap((p) => p.ships.filter((s) => s !== except).flat()));
  }
  private deploy(p: Seat, requested: number[][]) {
    const rivals = this.seats.flatMap((seat) => seat.ships);
    const occupied = this.occupied();
    // Reserve this captain's other requests so a protective shift cannot steal one.
    const reserved = new Set(requested.flat());
    for (const ship of requested) {
      const overlaps = ship.filter((c) => occupied.has(c));
      const wouldSink =
        overlaps.length === ship.length ||
        rivals.some((other) => other.every((c) => this.shots.has(c) || overlaps.includes(c)));
      if (wouldSink) {
        const otherRequests = [...reserved].filter((c) => !ship.includes(c));
        const shifted = fit(ship, new Set([...occupied, ...otherRequests]));
        p.ships.push(shifted);
        shifted.forEach((c) => reserved.add(c));
      } else {
        p.ships.push([...ship]);
        overlaps.forEach((c) => this.shots.add(c));
      }
    }
  }
  private resolveHits(cells: number[], simultaneous: boolean) {
    for (const cell of cells) {
      this.shots.add(cell);
      if (simultaneous) continue;
      // A barrage retains its original shot order.
      const out = this.seats.find((s) => !s.place && s.ships.every((ship) => this.sunk(ship)));
      if (out) out.place = this.seats.filter((s) => !s.place).length;
    }
    if (simultaneous) {
      const alive = this.seats.filter((s) => !s.place);
      const out = alive.filter((s) => s.ships.every((ship) => this.sunk(ship)));
      for (const seat of out) seat.place = alive.length - out.length + 1;
    }
  }
  act(id: string, a: RoyaleAction) {
    const p = this.seats.find((s) => s.id === id);
    if (!p || !isAction(a)) throw new GameRuleError('Choose a valid move.');
    if (a.type === 'deploy') {
      if (p.ships.length) throw new GameRuleError('Already deployed.');
      if (this.collisionsEnabled) this.deploy(p, a.ships);
      else {
        // Legacy snapshots replay their original non-overlapping placements.
        const blocked = this.occupied();
        p.ships = a.ships.map((ship) => {
          const placed = fit(ship, blocked);
          placed.forEach((c) => blocked.add(c));
          return placed;
        });
      }
    } else {
      if (id !== this.activePlayerId) throw new GameRuleError('Wait for your turn.');
      if (a.type !== 'fire' && p.used.includes(a.type)) throw new GameRuleError('Already used.');
      const cells = a.type === 'fire' ? [a.cell] : a.type === 'barrage' ? a.cells : [];
      if (cells.some((c) => this.shots.has(c) || p.ships.flat().includes(c)))
        throw new GameRuleError('Choose fresh water away from your fleet.');
      if (a.type === 'sonar') {
        const region = area(a.cell);
        const enemies = this.seats.filter((s) => s !== p).flatMap((s) => s.ships.flat());
        p.scan = { area: region, contacts: region.filter((c) => enemies.includes(c) && !this.shots.has(c)) };
      } else if (a.type === 'relocate') {
        const old = p.ships[a.ship];
        if (
          old.some((c) => this.shots.has(c)) ||
          a.cells.some((c) => this.shots.has(c) || p.ships.some((s) => s !== old && s.includes(c))) ||
          old.every((v, i) => a.cells[i] === v)
        )
          throw new GameRuleError('Move an intact ship to fresh water.');
        const occupied = this.occupied(old);
        if (this.collisionsEnabled) {
          cells.push(...a.cells.filter((c) => occupied.has(c)));
          p.ships[a.ship] = [...a.cells];
        } else p.ships[a.ship] = fit(a.cells, new Set([...occupied, ...this.shots]), old);
      }
      if (a.type !== 'fire') p.used.push(a.type);
      this.last = {
        name: a.type === 'relocate' && cells.length ? undefined : p.name,
        type: a.type,
        cells: [...cells],
      };
      this.resolveHits(cells, a.type === 'relocate');
      if (!this.gameOver) {
        do {
          this.turn = (this.turn + 1) % this.seats.length;
        } while (this.seats[this.turn].place);
      }
    }
    this.history.push({ id, action: structuredClone(a) });
  }
  automaticMove() {
    const p = this.seats.find(
      (s) => (s.bot || !s.connected) && (!s.ships.length || s.id === this.activePlayerId),
    );
    if (!p) return;
    return Object.assign(
      () => {
        let a: RoyaleAction;
        if (!p.ships.length) {
          const taken = new Set<number>();
          const ships = lengths.map((n) => {
            const ship = pick(lines[n - 2].filter((l) => l.every((c) => !taken.has(c))));
            ship.forEach((c) => taken.add(c));
            return ship;
          });
          a = { type: 'deploy', ships };
        } else {
          const v = this.view(p.id);
          const open = grid.filter((c) => !this.shots.has(c) && !v.ships.flat().includes(c));
          const targets = open.filter((c) => v.shots.some((s) => s.unresolved && distance(s.cell, c) === 1));
          const contacts = open.filter((c) => v.scan?.contacts.includes(c));
          const runs = lines[1].filter((l) => l.every((c) => open.includes(c)));
          if (contacts.length || targets.length)
            a = { type: 'fire', cell: pick(contacts.length ? contacts : targets) };
          else if (!p.used.includes('sonar'))
            a = { type: 'sonar', cell: pick(grid.filter((c) => area(c).length)) };
          else if (!p.used.includes('barrage') && runs.length) a = { type: 'barrage', cells: pick(runs) };
          else a = { type: 'fire', cell: pick(open) };
        }
        this.act(p.id, a);
        return a;
      },
      { actorId: p.id },
    );
  }
  view(id?: string): RoyaleView {
    const me = this.seats.find((s) => s.id === id);
    const winner = this.gameOver ? this.seats.find((s) => !s.place)?.id : undefined;
    return structuredClone({
      phase: this.currentPhase,
      activePlayerId: this.activePlayerId,
      winner,
      collisionsEnabled: this.collisionsEnabled,
      players: this.seats.map(({ ships, scan, used, ...s }) => ({
        ...s,
        ready: !!ships.length,
        remaining: this.currentPhase === 'deploy' ? 3 : 3 - ships.filter((ship) => this.sunk(ship)).length,
        place: s.id === winner ? 1 : s.place,
      })),
      ships: this.currentPhase === 'deploy' ? [] : (me?.ships ?? []),
      used: me?.used ?? [],
      scan: me?.scan,
      last: this.last,
      shots:
        this.currentPhase === 'deploy'
          ? []
          : [...this.shots].map((cell) => {
              const owners = this.seats.filter((s) => s.ships.some((ship) => ship.includes(cell)));
              const wrecks = owners
                .filter((s) => s.ships.some((ship) => ship.includes(cell) && this.sunk(ship)))
                .map((s) => s.id);
              return {
                cell,
                hit: owners.length > 0,
                collision: owners.length > 1,
                wrecks,
                unresolved: wrecks.length < owners.length,
              };
            }),
    });
  }
  snapshot() {
    const seats = this.seats.map(({ id, name, bot, connected }) => ({ id, name, bot, connected }));
    return {
      seats,
      collisionsEnabled: this.collisionsEnabled,
      history: structuredClone(this.history),
      pendingAt: this.pendingAt,
    };
  }
  static restore(data: unknown) {
    const s = data as ReturnType<FleetRoyaleEngine['snapshot']>;
    if (!validSeatSnapshot(s, 6) || !Array.isArray(s.history) || s.history.length > 274)
      throw new Error('Invalid Fleet Royale snapshot');
    const game = new FleetRoyaleEngine(s.seats);
    if (s.collisionsEnabled !== undefined && typeof s.collisionsEnabled !== 'boolean')
      throw new Error('Invalid Fleet Royale rules');
    game.collisionsEnabled = s.collisionsEnabled ?? false;
    for (const p of s.seats) game.setConnected(p.id, p.connected);
    for (const { id, action } of s.history) game.act(id, action);
    game.pendingAt = s.pendingAt;
    return game;
  }
}
