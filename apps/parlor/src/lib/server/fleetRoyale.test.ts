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
  expect(game.view().shots[0].owner).toBeUndefined();
  expect(() => game.act('1', { type: 'relocate', ship: 0, cells: [128, 129, 130] })).toThrow();
  game.act('1', { type: 'fire', cell: 200 });
  expect(() => game.act('0', { type: 'fire', cell: 64 })).toThrow();
  game.act('0', { type: 'barrage', cells: [65, 66, 67] });
  expect(game.view().shots.filter((s) => s.owner === '1')).toHaveLength(3);
  game.act('1', { type: 'fire', cell: 201 });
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
