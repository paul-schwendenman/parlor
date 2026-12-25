import { describe, expect, it } from 'vitest';
import { chooseLine, giveaway } from '../../../../../games/dots-and-boxes/src/bot.js';
import { dotsAndBoxesGame } from '../../../../../games/dots-and-boxes/src/definition.js';
import { DotsAndBoxesEngine } from '../../../../../games/dots-and-boxes/src/engine.js';
import {
  boxesBeside, boxSides, GRID_SIZES, lineCount, lineLabel, playerMarks, type GridSize,
} from '../../../../../games/dots-and-boxes/src/rules.js';

const people = (count: number, bot = false) => Array.from({ length: count }, (_, i) => ({ id: 'abcd'[i], name: `P${i}`, bot }));
const blank = (size: number) => Array<number | null>(lineCount(size)).fill(null);
const drawn = (size: number, ...lines: number[]) => blank(size).map((_, line) => lines.includes(line) ? 0 : null);

/** Seat 0 starts. */
const start = (count = 2, size: GridSize = 4) => new DotsAndBoxesEngine(people(count), () => 0, size);
const draw = (game: DotsAndBoxesEngine, ...lines: number[]) => {
  for (const line of lines) game.act(game.activePlayerId, { type: 'draw', line });
};

describe('grid', () => {
  it.each(GRID_SIZES)('agrees on which lines border which boxes at %i', (size) => {
    const borders = Array.from({ length: size * size }, (_, box) => boxSides(box, size));
    for (let line = 0; line < lineCount(size); line++) {
      const beside = borders.flatMap((sides, box) => sides.includes(line) ? [box] : []);
      expect(boxesBeside(line, size)).toEqual(beside);
      expect(beside.length).toBeGreaterThan(0);
    }
    expect(borders.every((sides) => new Set(sides).size === 4)).toBe(true);
  });

  it('names every line differently', () => {
    const labels = blank(5).map((_, line) => lineLabel(line, 5));
    expect(new Set(labels).size).toBe(labels.length);
    expect(labels[0]).toBe('Row 1, box 1, top');
    expect(labels.at(-1)).toBe('Row 5, box 5, right');
  });

  it('tells players with the same initial apart', () => {
    expect(playerMarks(['Alex', 'blair', 'Anna'])).toEqual(['A1', 'B', 'A3']);
  });
});

describe('turns', () => {
  it('passes after a line, and stays with whoever closes a box', () => {
    const game = start();
    const [top, bottom, left, right] = boxSides(0, 4);
    draw(game, top, bottom, left);
    expect(game.view()).toMatchObject({ activePlayerId: 'b', turnBoxes: 0 });
    draw(game, right);
    // Blair drew the last side, so the box is theirs whoever drew the rest.
    expect(game.view().owners[0]).toBe(1);
    expect(game.view()).toMatchObject({ activePlayerId: 'b', turnBoxes: 1, lastLine: right });
    draw(game, boxSides(15, 4)[1]);
    expect(game.view()).toMatchObject({ activePlayerId: 'a', turnBoxes: 0 });
    expect(game.view().log.at(-1)).toEqual({ seq: 4, playerId: 'b', boxes: 1 });
  });

  it('closes two boxes with one line', () => {
    const game = start();
    const shared = boxSides(0, 4)[3];
    const rest = [...boxSides(0, 4), ...boxSides(1, 4)].filter((line) => line !== shared);
    draw(game, ...rest);
    expect(game.activePlayerId).toBe('a');
    draw(game, shared);
    expect(game.view().players[0].boxes).toBe(2);
    expect(game.view().turnBoxes).toBe(2);
    expect(game.activePlayerId).toBe('a');
  });

  it('rejects bad moves without changing anything', () => {
    const game = start();
    draw(game, 0);
    const before = game.snapshot();
    expect(() => game.act('a', { type: 'draw', line: 1 })).toThrow('not your turn');
    expect(() => game.act('b', { type: 'draw', line: 0 })).toThrow('already drawn');
    // Valid on the 7 × 7 grid, but not on this one.
    expect(() => game.act('b', { type: 'draw', line: lineCount(4) })).toThrow('not on the grid');
    expect(game.snapshot()).toEqual(before);
  });

  it('only lets the active player act', () => {
    const game = start(3);
    expect(['a', 'b', 'c', undefined].map((id) => game.view(id).canAct)).toEqual([true, false, false, false]);
  });
});

describe('the end', () => {
  it.each([2, 3, 4].flatMap((count) => GRID_SIZES.map((size) => [count, size] as const)))(
    'finishes a %i-player game at %i × %i with every box counted', (count, size) => {
      const game = new DotsAndBoxesEngine(people(count, true), (max) => max - 1, size);
      for (let left = lineCount(size); left > 0; left--) game.automaticMove()!();
      const { phase, players, winnerIds, activePlayerId } = game.view();
      expect(phase).toBe('game-over');
      expect(activePlayerId).toBeNull();
      expect(players.reduce((sum, { boxes }) => sum + boxes, 0)).toBe(size * size);
      const most = Math.max(...players.map(({ boxes }) => boxes));
      expect(winnerIds).toEqual(players.filter(({ boxes }) => boxes === most).map(({ id }) => id));
      expect(game.automaticMove()).toBeUndefined();
      expect(() => game.act('a', { type: 'draw', line: 0 })).toThrow('over');
    });

  it('shares the win on a tie', () => {
    const saved = start().snapshot();
    const tied = DotsAndBoxesEngine.restore({
      ...saved, lines: saved.lines.map(() => 0), owners: saved.owners.map((_, box) => box % 2), lastLine: 0,
    });
    expect(tied.view().winnerIds).toEqual(['a', 'b']);
  });
});

describe('bots and stand-ins', () => {
  it('closes a box when it can, preferring two', () => {
    const [top, bottom, left] = boxSides(0, 4);
    expect(chooseLine(drawn(4, top, bottom, left), 4, () => 0)).toBe(boxSides(0, 4)[3]);
    const shared = boxSides(5, 4)[3];
    const pair = [...boxSides(5, 4), ...boxSides(6, 4)].filter((line) => line !== shared);
    expect(chooseLine(drawn(4, top, bottom, left, ...pair), 4, () => 0)).toBe(shared);
  });

  it('never adds a third side while a safe line is left', () => {
    const lines = drawn(4, ...boxSides(0, 4).slice(0, 2));
    for (let pick = 0; pick < lineCount(4); pick++) {
      const line = chooseLine(lines, 4, (max) => pick % max);
      expect(boxesBeside(line, 4)).not.toContain(0);
    }
  });

  it('counts the whole chain it would hand over', () => {
    // A corridor along the top row: every box has its top and bottom drawn.
    const corridor = [0, 1, 2, 3].flatMap((box) => boxSides(box, 4).slice(0, 2));
    expect(giveaway(boxSides(0, 4)[2], drawn(4, ...corridor), 4)).toBe(4);
    expect(giveaway(boxSides(15, 4)[1], drawn(4, ...corridor), 4)).toBe(0);
  });

  it('gives away the shortest chain when it has to', () => {
    // Only the top row (4 boxes) and one side of the last box are open.
    const row = [0, 1, 2, 3].flatMap((box) => [boxSides(box, 4)[2], boxSides(box, 4)[3]]);
    const corner = [boxSides(15, 4)[1], boxSides(15, 4)[3]];
    const lines = blank(4).map((_, line) => row.includes(line) || corner.includes(line) ? null : 0);
    for (const pick of [0, 1]) expect(corner).toContain(chooseLine(lines, 4, () => pick));
  });

  it('plays for a dropped player, but not for an empty table', () => {
    const game = start();
    expect(game.automaticMove()).toBeUndefined();
    game.setConnected('a', false);
    game.automaticMove()!();
    expect(game.activePlayerId).toBe('b');
    game.setConnected('b', false);
    expect(game.automaticMove()).toBeUndefined();
  });
});

describe('setup', () => {
  const size = (houseRules?: Record<string, string>) => dotsAndBoxesGame.createState('ROOM', [
    { id: 'a', name: 'Alex', connected: true, isReady: true, isBot: false }, { id: 'b', name: 'Blair', connected: true, isReady: true, isBot: false },
  ], houseRules).view().size;

  it('uses the house rule for the grid, and 5 × 5 without one', () => {
    expect(size()).toBe(5);
    expect(size({ gridSize: '7' })).toBe(7);
    expect(size({ gridSize: '99' })).toBe(5);
  });

  it.each([{ type: 'draw' }, { type: 'draw', line: -1 }, { type: 'draw', line: 1.5 }, { type: 'draw', line: '3' },
    { type: 'draw', line: 112 }, { type: 'draw', line: 0, extra: 1 }])('refuses %j', (action) => {
    expect(dotsAndBoxesGame.validateAction(action)).toMatchObject({ ok: false });
  });

  it('refuses a damaged save', () => {
    const game = start();
    draw(game, ...boxSides(0, 4), 1);
    const saved = game.snapshot();
    expect(DotsAndBoxesEngine.restore(saved).snapshot()).toEqual(saved);
    for (const broken of [
      { size: 6 }, { lines: saved.lines.slice(1) }, { owners: saved.owners.map(() => null) }, { owners: saved.owners.map(() => 0) },
      { lastLine: null }, { lastLine: 39 }, { turnBoxes: 9 }, { seq: 1 }, { active: 2 }, { extra: 1 },
    ]) expect(() => DotsAndBoxesEngine.restore({ ...saved, ...broken }), JSON.stringify(broken)).toThrow(/snapshot/);
  });
});
