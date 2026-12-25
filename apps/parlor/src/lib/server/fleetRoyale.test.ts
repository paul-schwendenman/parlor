import { expect, it } from 'vitest';
import { FleetRoyaleEngine } from '@parlor/fleet-royale/server-definition';

const fleet = [
  [0, 1, 2],
  [16, 17],
  [32, 33],
];
function gameWith(count = 2, bot = false) {
  return new FleetRoyaleEngine(
    Array.from({ length: count }, (_, i) => ({ id: String(i), name: 'Captain ' + i, bot })),
  );
}
function duel() {
  const game = gameWith();
  game.act('0', { type: 'deploy', ships: fleet });
  game.act('1', { type: 'deploy', ships: fleet.map((ship) => ship.map((c) => c + 64)) });
  return game;
}
it('resolves simultaneous overlap privately and deterministically', () => {
  const game = gameWith(6);
  for (let i = 0; i < 6; i++) {
    expect(game.view('0').ships).toEqual([]);
    game.act(String(i), { type: 'deploy', ships: fleet });
  }
  const cells = game.view().players.flatMap((p) => game.view(p.id).ships.flat());
  expect(new Set(cells).size).toBe(42);
  expect(game.view().ships).toEqual([]);
  const copy = FleetRoyaleEngine.restore(JSON.parse(JSON.stringify(game.snapshot())));
  for (const { id } of game.view().players) expect(copy.view(id)).toEqual(game.view(id));
});
it('keeps sonar private and historical after relocation', () => {
  const game = duel();
  game.act('0', { type: 'sonar', cell: 65 });
  expect(game.view('0').scan?.contacts).toEqual([64, 65, 66, 80, 81]);
  expect(game.view('1').scan).toBeUndefined();
  expect(game.view().last?.cells).toEqual([]);
  game.act('1', { type: 'relocate', ship: 0, cells: [128, 129, 130] });
  expect(game.view('1').ships[0]).toEqual([128, 129, 130]);
  expect(game.view('0').scan?.contacts).toContain(64);
  expect(() => game.act('0', { type: 'sonar', cell: 65 })).toThrow();
  game.act('0', { type: 'fire', cell: 64 });
  expect(game.view().shots[0].hit).toBe(false);
  expect(() => game.act('1', { type: 'relocate', ship: 1, cells: [150, 151] })).toThrow();
});
it('rejects friendly fire, wrapping, duplicates and moving a damaged ship', () => {
  const game = duel();
  expect(() => game.act('0', { type: 'fire', cell: 0 })).toThrow();
  expect(() => game.act('0', { type: 'barrage', cells: [15, 16, 17] })).toThrow();
  game.act('0', { type: 'fire', cell: 64 });
  expect(game.view().shots[0].wrecks).toEqual([]);
  expect(() => game.act('1', { type: 'relocate', ship: 0, cells: [128, 129, 130] })).toThrow();
  game.act('1', { type: 'fire', cell: 144 });
  expect(() => game.act('0', { type: 'fire', cell: 64 })).toThrow();
  game.act('0', { type: 'barrage', cells: [65, 66, 67] });
  expect(game.view().shots.filter((s) => s.wrecks.includes('1'))).toHaveLength(3);
  game.act('1', { type: 'fire', cell: 145 });
  expect(() => game.act('0', { type: 'barrage', cells: [80, 81, 82] })).toThrow();
});
it.each([2, 3, 6])('finishes and restores a %i-seat bot match', (count) => {
  const game = gameWith(count, true);
  for (let n = 0; n < 274 && !game.gameOver; n++) game.automaticMove()?.();
  expect(game.view().winner).toBeDefined();
  expect(
    game
      .view()
      .players.map((p) => p.place)
      .sort(),
  ).toEqual(Array.from({ length: count }, (_, i) => i + 1));
  expect(FleetRoyaleEngine.restore(game.snapshot()).view()).toEqual(game.view());
});

it('keeps deployment collisions private until launch and protects the first two fleets from a third', () => {
  const g = gameWith(3);
  g.act('0', { type: 'deploy', ships: [fleet[0], fleet[1], [40, 41]] });
  g.act('1', {
    type: 'deploy',
    ships: [
      [2, 3, 4],
      [17, 18],
      [80, 81],
    ],
  });
  expect(g.view('0').shots).toEqual([]);
  expect(g.view().shots).toEqual([]);
  // 16 would sink the first captain's already damaged 16–17 ship.
  g.act('2', {
    type: 'deploy',
    ships: [
      [7, 8, 9],
      [16, 32],
      [128, 129],
    ],
  });
  const v = g.view();
  expect(v.shots.map((s) => s.cell)).toEqual([2, 17]);
  expect(v.shots.every((s) => s.collision && s.hit && !s.wrecks.length)).toBe(true);
  expect(v.players.every((p) => p.remaining === 3)).toBe(true);
  expect(g.view('2').ships[1]).not.toContain(16);
  expect(() => g.act('0', { type: 'relocate', ship: 0, cells: [85, 86, 87] })).toThrow();
  g.act('0', { type: 'fire', cell: 18 });
  expect(g.view().shots.find((s) => s.cell === 17)?.wrecks).toEqual(['1']);
  expect(g.view().shots.find((s) => s.cell === 17)?.unresolved).toBe(true);
  g.act('1', { type: 'fire', cell: 16 });
  expect(g.view().shots.find((s) => s.cell === 17)?.wrecks).toEqual(['0', '1']);
  expect(FleetRoyaleEngine.restore(g.snapshot()).view()).toEqual(g.view());
});

it('publishes only the impact squares of a move and damages both ships', () => {
  const g = duel();
  g.act('0', { type: 'relocate', ship: 1, cells: [66, 67] });
  expect(g.view().last?.cells).toEqual([66]);
  expect(g.view().last?.name).toBeUndefined();
  expect(g.view().shots).toEqual([{ cell: 66, collision: true, hit: true, wrecks: [], unresolved: true }]);
  expect(g.view('0').ships[1]).toEqual([66, 67]);
  expect(() => g.act('1', { type: 'relocate', ship: 0, cells: [85, 86, 87] })).toThrow();
  expect(g.view('1').ships.flat()).not.toContain(67);
});

it('awards a draw when a ram sinks the last two fleets', () => {
  const g = duel();
  for (const cell of [0, 1, 2, 16, 17]) {
    g.act('0', { type: 'fire', cell: cell + 64 });
    g.act('1', { type: 'fire', cell });
  }
  g.act('0', { type: 'relocate', ship: 2, cells: [96, 97] });
  expect(g.gameOver).toBe(true);
  expect(g.activePlayerId).toBeUndefined();
  expect(g.view().winner).toBeUndefined();
  expect(g.view().players.map((p) => p.place)).toEqual([1, 1]);
  expect(g.view().shots.at(-1)?.wrecks).toEqual(['0', '1']);
  expect(FleetRoyaleEngine.restore(g.snapshot()).view()).toEqual(g.view());
});

it('replays pre-collision saves without moving ships onto old shots', () => {
  const g = gameWith();
  g.act('0', { type: 'deploy', ships: fleet });
  g.act('1', {
    type: 'deploy',
    ships: [
      [2, 3, 4],
      [17, 18],
      [80, 81],
    ],
  });
  const legacy = FleetRoyaleEngine.restore({ ...g.snapshot(), collisionsEnabled: undefined });
  expect(legacy.view().shots).toEqual([]);
  expect(legacy.view('1').ships.flat()).not.toContain(2);
  legacy.act('0', { type: 'relocate', ship: 1, cells: [80, 81] });
  expect(legacy.view('0').ships[1]).not.toEqual([80, 81]);
  expect(FleetRoyaleEngine.restore(legacy.snapshot()).view()).toEqual(legacy.view());
});

it.each([
  [2, 10],
  [3, 12],
  [4, 14],
  [5, 16],
  [6, 16],
])('sizes the ocean for %i seats and restores its dimensions', (n, side) => {
  const game = gameWith(n);
  expect(game.view().size).toBe(side);
  expect(FleetRoyaleEngine.restore(game.snapshot()).view().size).toBe(side);
});

it('keeps shots and abilities in bounds, including along the cropped edge', () => {
  const game = duel();
  expect(() => game.act('0', { type: 'fire', cell: 10 })).toThrow();
  expect(() => game.act('0', { type: 'sonar', cell: 25 })).toThrow();
  expect(() => game.act('0', { type: 'barrage', cells: [8, 9, 10] })).toThrow();
  expect(() => game.act('0', { type: 'relocate', ship: 1, cells: [144, 160] })).toThrow();
  game.act('0', { type: 'fire', cell: 153 });
  const legacy = FleetRoyaleEngine.restore({ ...game.snapshot(), size: undefined });
  expect(legacy.view().size).toBe(16);
  legacy.act('1', { type: 'fire', cell: 255 });
  expect(FleetRoyaleEngine.restore(legacy.snapshot()).view().shots.at(-1)?.cell).toBe(255);
});

it('logs only public information and reveals whole wrecks, never partial enemy outlines', () => {
  const game = duel();
  game.act('0', { type: 'sonar', cell: 65 });
  game.act('1', { type: 'relocate', ship: 0, cells: [128, 129, 130] });
  expect(game.view().log).toEqual(['Captain 1 relocated', 'Captain 0 scanned']);
  game.act('0', { type: 'fire', cell: 80 });
  expect(game.view().sunkShips).toEqual([]);
  game.act('1', { type: 'fire', cell: 145 });
  game.act('0', { type: 'fire', cell: 81 });
  expect(game.view().sunkShips).toEqual([{ owner: '1', cells: [80, 81] }]);
  expect(game.view().log[0]).toContain('Captain 1 lost 1 ship');
  expect(FleetRoyaleEngine.restore(game.snapshot()).view().log).toEqual(game.view().log);
});

it('only highlights occupied sectors after a stalled final fleet fight, then resets on damage', () => {
  const game = duel();
  const fire = (cell: number) => game.act(game.activePlayerId!, { type: 'fire', cell });
  for (const cell of [0, 1, 2, 16, 17]) {
    fire(cell + 64);
    fire(cell);
  }
  const misses = [4, 5, 6, 7, 8, 9, 20, 21, 22, 23, 24, 25, 36, 37, 38, 39, 40, 41];
  misses.slice(0, 11).forEach(fire);
  expect(game.view().search.cells).toEqual([]);
  fire(misses[11]);
  const broad = game.view().search;
  expect(broad.turns).toBe(12);
  expect(broad.cells).toHaveLength(32);
  expect(game.view('0').search).toEqual(game.view('1').search);
  expect(FleetRoyaleEngine.restore(game.snapshot()).view().search).toEqual(broad);
  misses.slice(12).forEach(fire);
  expect(game.view().search.cells).toEqual([32, 33, 48, 49, 96, 97, 112, 113]);
  fire(96);
  expect(game.view().search).toEqual({ turns: 0, cells: [] });
});

it('lets a stand-in ram a scanned contact with a ship threatened by a neighboring hit', () => {
  const game = duel();
  game.act('0', { type: 'barrage', cells: [128, 129, 130] });
  game.act('1', { type: 'fire', cell: 50 });
  game.act('0', { type: 'sonar', cell: 82 });
  game.act('1', { type: 'fire', cell: 0 });
  game.setConnected('0', false);
  const move = game.automaticMove()?.();
  expect(move).toMatchObject({ type: 'relocate', ship: 1 });
  expect(game.view().last?.cells).toHaveLength(1);
});
