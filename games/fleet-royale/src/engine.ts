import { GameRuleError, validSeatSnapshot } from '@parlor/multiplayer';
import { chooseMove, lines, pick } from './tactics.js';
import { grid, label, area, distance, lengths, isAction, inside, oceanSize } from './rules.js';
import type { Captain, RoyaleAction, RoyaleView, Ability } from './types.js';

type Seat = Captain & { ships: number[][]; used: Ability[]; scan?: RoyaleView['scan']; place?: number };
function fit(size: number, request: number[], blocked: Set<number>, old?: number[]) {
  let best = old ?? [],
    score = Infinity;
  for (const option of lines[request.length - 2]) {
    if (!inside(option[option.length - 1], size)) continue;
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
  private size: number;
  private seats: Seat[];
  private shots = new Set<number>();
  private turn = 0;
  private collisionsEnabled = true;
  private last?: RoyaleView['last'];
  private dryTurns = 0;
  private log: string[] = [];
  private history: { id: string; action: RoyaleAction }[] = [];
  pendingAt: number | null = null;
  constructor(players: Omit<Captain, 'connected'>[]) {
    this.size = oceanSize(players.length);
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
        const shifted = fit(this.size, ship, new Set([...occupied, ...otherRequests]));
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
  // Only disclose the union of occupied sectors. Neither ship identities
  // nor the number of remaining sections in each sector is public.
  private search() {
    const turns = this.dryTurns;
    if (turns < 12) return { turns, cells: [] };
    const width = turns >= 18 ? 2 : 4;
    const sector = (c: number) => Math.floor((c % 16) / width) + 16 * Math.floor(c / 16 / width);
    const hot = new Set([...this.occupied()].filter((c) => !this.shots.has(c)).map(sector));
    return { turns, cells: grid.filter((c) => inside(c, this.size) && hot.has(sector(c))) };
  }
  act(id: string, a: RoyaleAction) {
    const p = this.seats.find((s) => s.id === id);
    if (!p || !isAction(a, this.size)) throw new GameRuleError('Choose a valid move.');
    if (a.type === 'deploy') {
      if (p.ships.length) throw new GameRuleError('Already deployed.');
      if (this.collisionsEnabled) this.deploy(p, a.ships);
      else {
        // Legacy snapshots replay their original non-overlapping placements.
        const blocked = this.occupied();
        p.ships = a.ships.map((ship) => {
          const placed = fit(this.size, ship, blocked);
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
        const region = area(a.cell, this.size);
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
        } else p.ships[a.ship] = fit(this.size, a.cells, new Set([...occupied, ...this.shots]), old);
      }
      if (a.type !== 'fire') p.used.push(a.type);
      this.last = {
        name: a.type === 'relocate' && cells.length ? undefined : p.name,
        type: a.type,
        cells: [...cells],
      };
      const afloat = this.seats.map((s) => s.ships.filter((ship) => !this.sunk(ship)).length);
      this.resolveHits(cells, a.type === 'relocate');
      const occupied = this.occupied();
      const results = cells.map((c) => label(c) + (occupied.has(c) ? ' hit' : ' miss')).join(', ');
      const event =
        a.type === 'sonar'
          ? p.name + ' scanned'
          : a.type === 'relocate'
            ? cells.length
              ? 'Collision at ' + cells.map(label).join(', ')
              : p.name + ' relocated'
            : p.name + (a.type === 'barrage' ? ' barrage' : '') + ' · ' + results;
      const sinks = this.seats.flatMap((s, i) => {
        const count = afloat[i] - s.ships.filter((ship) => !this.sunk(ship)).length;
        return count ? [s.name + ' lost ' + count + (count === 1 ? ' ship' : ' ships')] : [];
      });
      this.dryTurns =
        afloat.every((n) => n <= 1) && !cells.some((c) => occupied.has(c)) ? this.dryTurns + 1 : 0;
      const alert = this.dryTurns === 12 ? 'Sudden death' : this.dryTurns === 18 ? 'Search narrowed' : '';
      this.log.push([event, ...sinks, alert].filter(Boolean).join(' · '));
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
            const ship = pick(
              lines[n - 2].filter((l) => l.every((c) => inside(c, this.size) && !taken.has(c))),
            );
            ship.forEach((c) => taken.add(c));
            return ship;
          });
          a = { type: 'deploy', ships };
        } else {
          a = chooseMove(this.view(p.id));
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
      size: this.size,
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
      search: this.search(),
      log: this.log.slice(-12).reverse(),
      sunkShips:
        this.currentPhase === 'deploy'
          ? []
          : this.seats.flatMap((p) =>
              p.ships.filter((ship) => this.sunk(ship)).map((cells) => ({ owner: p.id, cells })),
            ),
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
      size: this.size,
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
    // All snapshots before adaptive sizing used the full chart.
    if (s.size !== undefined && s.size !== 16 && s.size !== game.size) throw new Error('Invalid ocean size');
    game.size = s.size ?? 16;
    game.collisionsEnabled = s.collisionsEnabled ?? false;
    for (const p of s.seats) game.setConnected(p.id, p.connected);
    for (const { id, action } of s.history) game.act(id, action);
    game.pendingAt = s.pendingAt;
    return game;
  }
}
