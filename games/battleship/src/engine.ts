import { GameRuleError, validSeatSnapshot } from "@parlor/multiplayer";
import { secureRandomInt } from "@parlor/multiplayer/random";
import { FLEET, grid, placements, randomFleet, validFleet } from "./rules.js";
import type {
  BattleshipAction,
  BattleshipShot,
  BattleshipView,
} from "./types.js";

type Admiral = { id: string; name: string; bot: boolean };
type Board = BattleshipView["players"][number];

/**
 * Two seats, strict alternation: shot n is fired by seat n % 2 into the other
 * seat's waters. Seat 0 fires first.
 */
export class BattleshipEngine {
  private seats;
  private shots: number[] = [];
  pendingAt: number | null = null;

  constructor(players: Admiral[]) {
    this.seats = players.map(({ id, name, bot }) => ({
      id,
      name,
      bot,
      connected: true,
      fleet: [] as number[][],
    }));
  }

  /** Shots fired at seat index's waters, in order. */
  private incoming(index: number) {
    return this.shots.filter((_, i) => i % 2 !== index);
  }

  /** Each shot at seat index, scored against its fleet. */
  private scored(index: number): BattleshipShot[] {
    const fleet = this.seats[index].fleet;
    const seen = new Set<number>();
    return this.incoming(index).map((cell) => {
      seen.add(cell);
      const ship = fleet.findIndex((s) => s.includes(cell));
      if (ship < 0) return { cell, hit: false };
      return fleet[ship].every((c) => seen.has(c))
        ? { cell, hit: true, sank: ship }
        : { cell, hit: true };
    });
  }

  get gameOver() {
    return this.seats.some(
      ({ fleet }, i) =>
        fleet.length > 0 &&
        fleet.flat().every((c) => this.incoming(i).includes(c)),
    );
  }

  get currentPhase(): BattleshipView["phase"] {
    if (this.gameOver) return "game-over";
    return this.seats.every((s) => s.fleet.length) ? "fire" : "deploy";
  }

  get activePlayerId() {
    return this.currentPhase === "fire"
      ? this.seats[this.shots.length % 2].id
      : undefined;
  }

  hasConnectedHuman() {
    return this.seats.some((s) => s.connected && !s.bot);
  }

  setConnected(id: string, connected: boolean) {
    const seat = this.seats.find((s) => s.id === id);
    if (seat) seat.connected = connected;
  }

  advanceReveal() {}

  act(id: string, action: BattleshipAction) {
    const seat = this.seats.find((s) => s.id === id);
    if (!seat) throw new GameRuleError("Join the table first.");
    if (action.type === "deploy") {
      if (seat.fleet.length)
        throw new GameRuleError("Your fleet is already deployed.");
      if (!validFleet(action.ships)) throw new GameRuleError("Invalid fleet.");
      seat.fleet = action.ships.map((s) => [...s]);
      return;
    }
    if (this.activePlayerId !== id)
      throw new GameRuleError("Wait for your turn to fire.");
    const target = 1 - (this.shots.length % 2);
    if (
      !grid.includes(action.cell) ||
      this.incoming(target).includes(action.cell)
    )
      throw new GameRuleError("Choose a square you have not fired at.");
    this.shots.push(action.cell);
  }

  automaticMove() {
    const seat = this.seats.find(
      (s) =>
        (s.bot || !s.connected) &&
        (!s.fleet.length || s.id === this.activePlayerId),
    );
    if (!seat) return;
    return Object.assign(
      () => {
        const action: BattleshipAction = seat.fleet.length
          ? {
              type: "fire",
              cell: chooseTarget(
                this.view().players.find((p) => p.id !== seat.id)!,
              ),
            }
          : { type: "deploy", ships: randomFleet(secureRandomInt) };
        this.act(seat.id, action);
        return action;
      },
      { actorId: seat.id },
    );
  }

  view(id?: string): BattleshipView {
    const over = this.gameOver;
    const last = this.shots.length - 1;
    const players = this.seats.map(({ fleet, ...seat }, i) => {
      const shots = this.scored(i);
      return {
        ...seat,
        ready: fleet.length > 0,
        fleet: id === seat.id || over ? fleet.map((s) => [...s]) : [],
        shots,
        sunk: shots.flatMap((s) =>
          s.sank === undefined
            ? []
            : [{ ship: s.sank, cells: [...fleet[s.sank]] }],
        ),
      };
    });
    const lastShot =
      last < 0
        ? undefined
        : {
            ...players[1 - (last % 2)].shots.at(-1)!,
            by: this.seats[last % 2].id,
          };
    return {
      phase: this.currentPhase,
      activePlayerId: this.activePlayerId,
      winner: over ? this.seats[last % 2].id : undefined,
      lastShot,
      players,
    };
  }

  snapshot() {
    return structuredClone({
      seats: this.seats,
      shots: this.shots,
      pendingAt: this.pendingAt,
    });
  }

  static restore(data: unknown) {
    const state = data as ReturnType<BattleshipEngine["snapshot"]>;
    if (
      !validSeatSnapshot(state, 2) ||
      !Array.isArray(state.shots) ||
      state.shots.length > 2 * grid.length
    )
      throw new Error("Invalid Battleship snapshot");
    const game = new BattleshipEngine(state.seats);
    for (const { id, connected, fleet } of state.seats) {
      game.setConnected(id, connected);
      if (!Array.isArray(fleet) || fleet.length)
        game.act(id, { type: "deploy", ships: fleet });
    }
    state.shots.forEach((cell, i) =>
      game.act(state.seats[i % 2].id, { type: "fire", cell }),
    );
    game.pendingAt = state.pendingAt;
    return game;
  }
}

/**
 * Probability-density targeting: count every way each ship still afloat could
 * lie, given misses and sunk ships. While a hit is unexplained, only count
 * placements through those hits, weighted by how many they cover.
 */
export function chooseTarget(board: Board, randomInt = secureRandomInt) {
  const fired = new Set(board.shots.map((s) => s.cell));
  const sunkCells = new Set(board.sunk.flatMap((s) => s.cells));
  const misses = new Set(board.shots.filter((s) => !s.hit).map((s) => s.cell));
  const open = board.shots
    .filter((s) => s.hit && !sunkCells.has(s.cell))
    .map((s) => s.cell);
  const afloat = FLEET.map((_, i) => i).filter(
    (i) => !board.sunk.some((s) => s.ship === i),
  );
  const score = new Map<number, number>();
  for (const i of afloat) {
    for (const p of placements(FLEET[i].length)) {
      if (p.some((c) => misses.has(c) || sunkCells.has(c))) continue;
      const covered = p.filter((c) => open.includes(c)).length;
      if (open.length && !covered) continue;
      const weight = open.length ? covered ** 3 : 1;
      for (const c of p)
        if (!fired.has(c)) score.set(c, (score.get(c) ?? 0) + weight);
    }
  }
  const candidates = grid.filter((c) => !fired.has(c));
  const best = Math.max(0, ...candidates.map((c) => score.get(c) ?? 0));
  const top = candidates.filter((c) => (score.get(c) ?? 0) === best);
  return top[randomInt(top.length)];
}
