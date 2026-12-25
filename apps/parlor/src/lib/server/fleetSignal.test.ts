import { expect, it } from 'vitest';
import { FleetSignalEngine } from '@parlor/fleet-signal/server-definition';

const seats = ['a', 'b'].map((id) => ({ id, name: id, bot: false }));
const cells = [0, 1, 2, 6, 12];
it('keeps fleets private and counts only orthogonal echoes through recovery', () => {
  const game = new FleetSignalEngine(seats);
  expect(() => game.act('a', { type: 'deploy', cells: [5, 6, 7, 9, 10] })).toThrow();
  for (const { id } of seats) game.act(id, { type: 'deploy', cells });
  expect(game.view('a').players.map((p) => p.fleet)).toEqual([cells, []]);
  expect(game.view().players.map((p) => p.fleet)).toEqual([[], []]);
  game.act('a', { type: 'fire', cell: 7 });
  expect(game.view().players[1].shots[0].result).toBe(2);
  const copy = FleetSignalEngine.restore(JSON.parse(JSON.stringify(game.snapshot())));
  expect(copy.view()).toEqual(game.view());
  expect(() => copy.act('a', { type: 'fire', cell: 0 })).toThrow();
  copy.act('b', { type: 'fire', cell: 7 });
  expect(() => copy.act('a', { type: 'fire', cell: 7 })).toThrow();
  for (const cell of cells) {
    copy.act('a', { type: 'fire', cell });
    if (!copy.gameOver) copy.act('b', { type: 'fire', cell });
  }
  expect(copy.view().winner).toBe('a');
  expect(copy.view().players[1].fleet).toEqual(cells);
  expect(() => copy.act('b', { type: 'fire', cell: 12 })).toThrow();
});
it('lets stand-ins complete a game', () => {
  const game = new FleetSignalEngine(seats);
  for (const { id } of seats) game.setConnected(id, false);
  for (let i = 0; i < 74 && !game.gameOver; i++) game.automaticMove()?.();
  expect(game.gameOver).toBe(true);
  expect(FleetSignalEngine.restore(game.snapshot()).view()).toEqual(game.view());
});

it('shares shots, skips a sunk rival and restores the next turn', () => {
  const game = new FleetSignalEngine([...seats, { id: 'c', name: 'c', bot: false }]);
  for (const id of ['a', 'b', 'c']) game.act(id, { type: 'deploy', cells });
  const fire = (id: string, target: string, cell: number) => game.act(id, { type: 'fire', target, cell });
  expect(() => fire('a', 'a', 0)).toThrow();
  expect(() => game.act('a', { type: 'fire', cell: 0 })).toThrow();
  fire('a', 'b', 0);
  fire('b', 'a', 0);
  expect(() => fire('c', 'b', 0)).toThrow();
  fire('c', 'b', 1);
  fire('a', 'b', 2);
  fire('b', 'c', 0);
  fire('c', 'b', 6);
  fire('a', 'b', 12);
  expect(game.activePlayerId).toBe('c');
  expect(game.view().players[1].place).toBe(3);
  expect(() => fire('c', 'b', 3)).toThrow();
  expect(FleetSignalEngine.restore(game.snapshot()).view()).toEqual(game.view());
});
it.each([3, 4, 5, 6])('finishes a %i-player bot match with distinct places', (count) => {
  const game = new FleetSignalEngine(
    Array.from({ length: count }, (_, i) => ({ id: String(i), name: String(i), bot: true })),
  );
  for (let i = 0; i < 37 * count && !game.gameOver; i++) game.automaticMove()?.();
  expect(game.view().winner).toBeDefined();
  expect(
    game
      .view()
      .players.map((p) => p.place)
      .sort(),
  ).toEqual(Array.from({ length: count }, (_, i) => i + 1));
  expect(FleetSignalEngine.restore(game.snapshot()).view()).toEqual(game.view());
});
it('restores legacy duel shots', () => {
  const game = new FleetSignalEngine(seats);
  for (const { id } of seats) game.act(id, { type: 'deploy', cells });
  game.act('a', { type: 'fire', cell: 2 });
  expect(FleetSignalEngine.restore({ ...game.snapshot(), shots: [2] }).view()).toEqual(game.view());
});

it('reveals a sunk outline but leaves the touching ship hidden', () => {
  const g = new FleetSignalEngine(seats);
  for (const { id } of seats) g.act(id, { type: 'deploy', cells });
  g.act('a', { type: 'fire', cell: 6 });
  expect(g.view().players[1].sunk).toEqual([]);
  g.act('b', { type: 'fire', cell: 35 });
  g.act('a', { type: 'fire', cell: 12 });
  expect(g.view('a').players[1]).toMatchObject({ fleet: [], sunk: [[6, 12]] });
  expect(g.view().players[1].sunk).toEqual([[6, 12]]);
});
