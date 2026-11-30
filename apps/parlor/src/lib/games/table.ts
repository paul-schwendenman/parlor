/**
 * The lobby ballot's short list ("the table"): a few games everyone sees,
 * whatever the size of the shelf. The rest of the shelf is a private browse
 * sheet. See docs/DISCOVERY-PLAN.md, Phase 5.
 *
 * Rows never move under a finger, and never vanish while someone is talking
 * about them: the server deals the base rows (games played here, then a few
 * picks) once per round and keeps them, even as people join or leave. A row
 * the room outgrows stays and says why. Voting for a row leaves it where it
 * is; a game suggested from the sheet is added after them.
 */
import type { GameMeta } from '@parlor/game-types';
import { seats } from './discovery.js';

/** Rows the table aims for before suggestions from the sheet are added. */
export const TABLE_SIZE = 8;
/** At most this many "played here" rows, so the picks still offer something new. */
export const TABLE_PLAYED_MAX = 4;

type TableGame = Pick<GameMeta, 'id' | 'kind' | 'minPlayers' | 'maxPlayers' | 'supportsBots'> & {
  /** The game's shelf colour (catalog), so neighbours on the table can differ. */
  shelf?: string;
};

export interface TableOptions {
  /** Seated players, bots included. */
  seatCount: number;
  hasBots: boolean;
  /** The room's confirmed game on a reopened ballot; it has its own panel. */
  currentGameId: string | null;
  /** Most recently played first (`GameBallotSnapshot.played`). */
  played: readonly { gameId: string; count: number }[];
  /** Games with at least one vote. */
  suggested: ReadonlySet<string>;
  /** Seeds the picks so they hold still for the whole round. */
  roundId: string;
}

export interface TableRow<G> {
  game: G;
  /** How often this room has played it, 0 for a pick or a suggestion. */
  playedCount: number;
}

/** A small deterministic PRNG (mulberry32) seeded from a string. */
function seeded(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Shuffle with the round's seed, then deal one kind at a time (cards, dice,
 * word, …) so the picks aren't five card games in a row.
 */
function variedOrder<G extends TableGame>(games: readonly G[], seed: string): G[] {
  const random = seeded(seed);
  const shuffled = games
    .map((game) => ({ game, key: random() }))
    .sort((a, b) => a.key - b.key)
    .map(({ game }) => game);
  const byKind = new Map<string, G[]>();
  for (const game of shuffled) byKind.set(game.kind, [...(byKind.get(game.kind) ?? []), game]);
  const piles = [...byKind.values()];
  const out: G[] = [];
  while (piles.some((pile) => pile.length)) {
    for (const pile of piles) {
      const next = pile.shift();
      if (next) out.push(next);
    }
  }
  return out;
}

/**
 * Reorder picks so no two neighbouring rows share a shelf colour when the
 * picks allow it: with 29 games on five colours, colour can't tell games
 * apart, but a run of three mustard rows reads as one block. Each slot takes
 * a colour that differs from the row above, the one with the most picks left
 * (so none is stranded at the end), earliest pick first.
 */
function spreadColours<G extends TableGame>(picks: readonly G[], above?: string): G[] {
  const left = [...picks];
  const out: G[] = [];
  let previous = above;
  while (left.length) {
    const remaining = new Map<string | undefined, number>();
    for (const game of left) remaining.set(game.shelf, (remaining.get(game.shelf) ?? 0) + 1);
    let index = -1;
    left.forEach((game, i) => {
      if (game.shelf === previous && game.shelf !== undefined) return;
      if (index < 0 || (remaining.get(game.shelf) ?? 0) > (remaining.get(left[index].shelf) ?? 0)) index = i;
    });
    if (index < 0) index = 0;
    const [next] = left.splice(index, 1);
    out.push(next);
    previous = next.shelf;
  }
  return out;
}

/**
 * The table's rows, in display order: games played here (most recent first),
 * then picks that seat the room as it is, then any other suggested game.
 * Suggestions are never dropped, so the table can grow past TABLE_SIZE.
 */
/** The table a host on their own is dealt for: the friends they're about to invite. */
const LONE_HOST_TABLE = 4;

export function pickTableGames<G extends TableGame>(games: readonly G[], options: TableOptions): TableRow<G>[] {
  const { seatCount, hasBots, currentGameId, played, suggested, roundId } = options;
  const byId = new Map(games.map((game) => [game.id, game]));
  const fitsRoom = (game: G) => seatCount <= game.maxPlayers && (!hasBots || !!game.supportsBots);
  const rows: TableRow<G>[] = [];
  const listed = new Set<string>();
  const add = (game: G, playedCount = 0) => {
    rows.push({ game, playedCount });
    listed.add(game.id);
  };

  for (const { gameId, count } of played) {
    if (rows.length >= TABLE_PLAYED_MAX) break;
    const game = byId.get(gameId);
    if (game && game.id !== currentGameId && fitsRoom(game)) add(game, count);
  }

  // Picks seat the room exactly as it is: no surprise "needs a bot" rows on
  // the shared list. A host on their own is about to have company, and the
  // table holds still for the round, so they are dealt games that seat both
  // two and a usual table of four (a two-player game would be a dead row
  // once friends arrive); failing that, games for two or more; failing that,
  // anything the room could grow into.
  const open = games.filter((game) => game.id !== currentGameId && !listed.has(game.id) && fitsRoom(game));
  const roomy = seatCount === 1 ? open.filter((game) => seats(game, 2) && seats(game, LONE_HOST_TABLE)) : [];
  const exact = open.filter((game) => seats(game, Math.max(seatCount, 2)));
  const pool = roomy.length ? roomy : exact.length ? exact : open;
  const picks = variedOrder(pool, roundId).slice(0, Math.max(0, TABLE_SIZE - rows.length));
  for (const game of spreadColours(picks, rows.at(-1)?.game.shelf)) add(game);

  for (const game of games) {
    if (suggested.has(game.id) && !listed.has(game.id)) add(game);
  }
  return rows;
}

/**
 * The table as the lobby shows it: the round's dealt rows (from the ballot),
 * minus the current game, then any other suggested game in shelf order.
 */
export function tableFromDeal<G extends Pick<GameMeta, 'id'>>(
  games: readonly G[],
  dealt: readonly string[],
  options: Pick<TableOptions, 'currentGameId' | 'suggested'>,
): G[] {
  const byId = new Map(games.map((game) => [game.id, game]));
  const rows = dealt
    .filter((id) => id !== options.currentGameId)
    .map((id) => byId.get(id))
    .filter((game): game is G => !!game);
  const listed = new Set(rows.map((game) => game.id));
  for (const game of games) {
    if (options.suggested.has(game.id) && !listed.has(game.id)) rows.push(game);
  }
  return rows;
}
