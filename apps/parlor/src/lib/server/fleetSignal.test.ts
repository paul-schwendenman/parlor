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
