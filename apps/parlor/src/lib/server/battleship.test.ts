import { describe, expect, it } from "vitest";
import {
  BattleshipEngine,
  chooseTarget,
} from "@parlor/battleship/server-definition";
import { randomFleet, validFleet } from "@parlor/battleship/rules";

const seats = ["a", "b"].map((id) => ({ id, name: id, bot: false }));
// Carrier A1-A5, Battleship C1-C4, Cruiser E1-E3, Submarine G1-G3, Destroyer J9-J10.
const fleet = [
  [0, 1, 2, 3, 4],
  [20, 21, 22, 23],
  [40, 41, 42],
  [60, 61, 62],
  [98, 99],
];

function deployed() {
  const game = new BattleshipEngine(seats);
  for (const { id } of seats) game.act(id, { type: "deploy", ships: fleet });
  return game;
}

describe("fleet rules", () => {
  it("needs five straight, non-overlapping ships of the right lengths in order", () => {
    expect(validFleet(fleet)).toBe(true);
    expect(validFleet([...fleet].reverse())).toBe(false);
    expect(validFleet([[8, 9, 10, 11, 12], ...fleet.slice(1)])).toBe(false); // wraps a row
    expect(validFleet([fleet[0], [1, 11, 21, 31], ...fleet.slice(2)])).toBe(
      false,
    ); // overlaps
    expect(validFleet([fleet[0], [20, 22, 21, 23], ...fleet.slice(2)])).toBe(
      false,
    );
    for (let i = 0; i < 50; i++)
      expect(
        validFleet(randomFleet((n) => Math.floor(Math.random() * n))),
      ).toBe(true);
  });
});

describe("BattleshipEngine", () => {
  it("keeps fleets private, alternates shots and announces sinkings", () => {
    const game = deployed();
    expect(() => game.act("a", { type: "deploy", ships: fleet })).toThrow();
    expect(game.view("a").players.map((p) => p.fleet.length)).toEqual([5, 0]);
    expect(game.view().players.map((p) => p.fleet.length)).toEqual([0, 0]);
    expect(() => game.act("b", { type: "fire", cell: 0 })).toThrow();
    game.act("a", { type: "fire", cell: 98 });
    expect(game.view().lastShot).toEqual({ cell: 98, hit: true, by: "a" });
    game.act("b", { type: "fire", cell: 50 });
    expect(game.view().lastShot).toEqual({ cell: 50, hit: false, by: "b" });
    game.act("a", { type: "fire", cell: 99 });
    expect(game.view().lastShot).toEqual({
      cell: 99,
      hit: true,
      sank: 4,
      by: "a",
    });
    expect(game.view("a").players[1].sunk).toEqual([
      { ship: 4, cells: [98, 99] },
    ]);
    expect(game.view("a").players[1].fleet).toEqual([]);
    expect(() => game.act("b", { type: "fire", cell: 50 })).toThrow();
  });

  it("ends when a fleet is gone and survives a snapshot round trip", () => {
    const game = deployed();
    game.act("a", { type: "fire", cell: 0 });
    const copy = BattleshipEngine.restore(
      JSON.parse(JSON.stringify(game.snapshot())),
    );
    expect(copy.view("b")).toEqual(game.view("b"));
    const targets = fleet.flat().slice(1);
    const misses = [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 24];
    targets.forEach((cell, i) => {
      copy.act("b", { type: "fire", cell: misses[i] });
      copy.act("a", { type: "fire", cell });
    });
    expect(copy.gameOver).toBe(true);
    expect(copy.view().winner).toBe("a");
    expect(copy.view().players[1].fleet).toEqual(fleet);
    expect(() => copy.act("b", { type: "fire", cell: 30 })).toThrow();
  });

  it("lets stand-ins finish a game", () => {
    const game = new BattleshipEngine(seats);
    for (const { id } of seats) game.setConnected(id, false);
    for (let i = 0; i < 202 && !game.gameOver; i++) game.automaticMove()?.();
    expect(game.gameOver).toBe(true);
    expect(BattleshipEngine.restore(game.snapshot()).view()).toEqual(
      game.view(),
    );
  });
});

describe("bot targeting", () => {
  it("follows up a hit on an adjacent square", () => {
    const board = { shots: [{ cell: 44, hit: true }], sunk: [] } as never;
    for (let i = 0; i < 20; i++)
      expect([34, 43, 45, 54]).toContain(chooseTarget(board));
  });

  it("extends a line of hits instead of probing its sides", () => {
    const board = {
      shots: [
        { cell: 44, hit: true },
        { cell: 45, hit: true },
      ],
      sunk: [],
    } as never;
    for (let i = 0; i < 20; i++)
      expect([43, 46]).toContain(chooseTarget(board));
  });

  it("sinks a random fleet in far fewer shots than random fire", () => {
    let total = 0;
    for (let g = 0; g < 10; g++) {
      const game = new BattleshipEngine([
        { id: "a", name: "a", bot: true },
        { id: "b", name: "b", bot: false },
      ]);
      game.act("b", {
        type: "deploy",
        ships: randomFleet((n) => Math.floor(Math.random() * n)),
      });
      game.automaticMove()!();
      let shots = 0;
      while (!game.gameOver) {
        game.automaticMove()!();
        shots++;
        if (!game.gameOver)
          game.act("b", {
            type: "fire",
            cell: game.view().players[0].shots.length,
          });
      }
      total += shots;
    }
    expect(total / 10).toBeLessThan(70);
  });
});
