import { describe, expect, it } from 'vitest';
import { catalog } from './catalog.js';
import { seats } from './discovery.js';
import { pickTableGames, tableFromDeal, TABLE_PLAYED_MAX, TABLE_SIZE, type TableOptions } from './table.js';

const base: TableOptions = {
  seatCount: 4,
  hasBots: false,
  currentGameId: null,
  played: [],
  suggested: new Set(),
  roundId: 'round-1',
};
const ids = (options: Partial<TableOptions> = {}) =>
  pickTableGames(catalog, { ...base, ...options }).map((row) => row.game.id);

describe('pickTableGames', () => {
  it('fills a fresh table with games that seat the room as it is', () => {
    const rows = pickTableGames(catalog, base);
    expect(rows).toHaveLength(TABLE_SIZE);
    for (const { game, playedCount } of rows) {
      expect(seats(game, 4)).toBe(true);
      expect(playedCount).toBe(0);
    }
  });

  it('mixes kinds rather than dealing one kind', () => {
    const kinds = new Set(pickTableGames(catalog, base).map((row) => row.game.kind));
    expect(kinds.size).toBeGreaterThan(2);
  });

  it('holds still for a round and changes with the next one', () => {
    expect(ids()).toEqual(ids());
    expect(ids({ roundId: 'round-2' })).not.toEqual(ids());
  });

  it('puts games played here first, most recent first, with their counts', () => {
    const rows = pickTableGames(catalog, { ...base, played: [{ gameId: 'quixx', count: 1 }, { gameId: 'hearts', count: 2 }] });
    expect(rows.slice(0, 2).map((row) => [row.game.id, row.playedCount])).toEqual([['quixx', 1], ['hearts', 2]]);
    expect(rows).toHaveLength(TABLE_SIZE);
    expect(new Set(rows.map((row) => row.game.id)).size).toBe(rows.length);
  });

  it('keeps room for something new after a long night', () => {
    const played = catalog.filter((game) => seats(game, 4)).slice(0, 7).map((game) => ({ gameId: game.id, count: 1 }));
    const rows = pickTableGames(catalog, { ...base, played });
    expect(rows.filter((row) => row.playedCount > 0)).toHaveLength(TABLE_PLAYED_MAX);
    expect(rows).toHaveLength(TABLE_SIZE);
  });

  it('leaves out the current game, which has its own panel', () => {
    expect(ids({ currentGameId: 'hearts', played: [{ gameId: 'hearts', count: 1 }] })).not.toContain('hearts');
  });

  it('does not move a row when someone votes for it', () => {
    const before = ids();
    expect(ids({ suggested: new Set([before[3]]) })).toEqual(before);
  });

  it('adds games suggested from the sheet after the rest, and never drops them', () => {
    const before = ids();
    const extra = catalog.filter((game) => !before.includes(game.id)).slice(0, 3).map((game) => game.id);
    const after = ids({ suggested: new Set(extra) });
    expect(after.slice(0, TABLE_SIZE)).toEqual(before);
    expect(after.slice(TABLE_SIZE).sort()).toEqual([...extra].sort());
  });

  it('shows a voted current game as a suggestion', () => {
    expect(ids({ currentGameId: 'hearts', suggested: new Set(['hearts']) })).toContain('hearts');
  });

  it('skips played games the room has outgrown, and games that cannot use its bots', () => {
    expect(ids({ seatCount: 6, played: [{ gameId: 'hearts', count: 1 }] })).not.toContain('hearts');
    const withBots = pickTableGames(catalog, { ...base, hasBots: true });
    for (const { game } of withBots) expect(game.supportsBots).toBe(true);
  });

  it('keeps neighbouring rows in different colours', () => {
    for (const roundId of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) {
      for (const seatCount of [1, 2, 4, 6]) {
        const shelves = pickTableGames(catalog, { ...base, seatCount, roundId }).map((row) => row.game.shelf);
        const runs = shelves.filter((shelf, i) => i > 0 && shelf === shelves[i - 1]);
        expect(runs, `${roundId}/${seatCount}: ${shelves.join(' ')}`).toEqual([]);
      }
    }
  });

  it('deals a host on their own games for two that still seat four', () => {
    const rows = pickTableGames(catalog, { ...base, seatCount: 1 });
    expect(rows).toHaveLength(TABLE_SIZE);
    for (const { game } of rows) {
      expect(seats(game, 2)).toBe(true);
      expect(seats(game, 4)).toBe(true);
    }
  });
});

describe('tableFromDeal', () => {
  const dealt = ['hearts', 'quixx', 'boggle'];
  const names = (options: Partial<Pick<TableOptions, 'currentGameId' | 'suggested'>> = {}) =>
    tableFromDeal(catalog, dealt, { currentGameId: null, suggested: new Set(), ...options }).map((game) => game.id);

  it('keeps the dealt rows in order, whoever has joined since', () => {
    expect(names()).toEqual(dealt);
  });

  it('leaves out the current game and unknown ids', () => {
    expect(tableFromDeal(catalog, [...dealt, 'no-such-game'], { currentGameId: 'quixx', suggested: new Set() }).map((game) => game.id))
      .toEqual(['hearts', 'boggle']);
  });

  it('adds suggestions after the deal, in shelf order, without repeating a dealt row', () => {
    const extra = catalog.filter((game) => !dealt.includes(game.id)).slice(0, 2).map((game) => game.id);
    expect(names({ suggested: new Set([...extra].reverse().concat('hearts')) })).toEqual([...dealt, ...extra]);
  });
});
