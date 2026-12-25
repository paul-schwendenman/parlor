import { expect, it } from 'vitest';
import { MinefieldEngine } from '@parlor/minefield/server-definition';

function create(n: number, mode: 'team' | 'contest' = 'team', bot = false) {
  const game = new MinefieldEngine(
    Array.from({ length: n }, (_, i) => ({ id: String(i), name: String(i), bot })),
  );
  game.act('0', { type: 'start', mode, mines: 16 });
  game.act('0', { type: 'dig', cell: 27 });
  return game;
}
it('protects the opening, clears neighbors and hides the field until a solo loss', () => {
  const game = create(1);
  const { tiles } = game.view();
  expect(tiles[27]).toBe(0);
  for (const i of [18, 19, 20, 26, 28, 34, 35, 36]) expect(typeof tiles[i]).toBe('number');
  const saved = game.snapshot();
  expect(saved.field).toHaveLength(16);
  expect(saved.field.every((i) => tiles[i] === 'hidden')).toBe(true);
  const restored = MinefieldEngine.restore(JSON.parse(JSON.stringify(saved)));
  expect(restored.view()).toEqual(game.view());
  restored.act('0', { type: 'dig', cell: saved.field[0] });
  expect(restored.gameOver).toBe(true);
  expect(restored.view().tiles.filter((t) => t === 'mine')).toHaveLength(16);
  expect(() => MinefieldEngine.restore({ ...saved, field: Array(16).fill(1) })).toThrow();
});
it('shares flags and lives, blocking invalid turns and flagged digs', () => {
  const game = create(2);
  const field = game.snapshot().field;
  const flag = { type: 'flag', cell: field[0] } as const;
  expect(() => game.act('0', flag)).toThrow();
  game.act('1', flag);
  expect(game.view().tiles[field[0]]).toBe('flag');
  expect(() => game.act('1', { ...flag, type: 'dig' })).toThrow();
  game.act('1', flag);
  for (const cell of field.slice(0, 3)) game.act(game.activePlayerId!, { type: 'dig', cell });
  expect(game.view().lives).toBe(0);
  expect(game.gameOver).toBe(true);
});
it('scores one per dig and penalizes mines without ending a contest', () => {
  const game = create(2, 'contest');
  game.act('1', { type: 'dig', cell: game.snapshot().field[0] });
  expect(game.view().players.map((p) => p.score)).toEqual([1, -2]);
  expect(game.activePlayerId).toBe('0');
});
it.each(['team', 'contest'] as const)('finishes a six-seat %s match across restores', (mode) => {
  let game = create(6, mode, true);
  for (let n = 0; n < 100 && !game.gameOver; n++) {
    game = MinefieldEngine.restore(game.snapshot());
    game.automaticMove()?.();
  }
  expect(game.gameOver).toBe(true);
  if (mode === 'contest') expect(game.view().remaining).toBe(0);
});
