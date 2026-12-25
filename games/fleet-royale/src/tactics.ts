import { secureRandomInt } from '@parlor/multiplayer/random';
import { area, distance, grid, inside, line } from './rules.js';
import type { RoyaleAction, RoyaleView } from './types.js';

export const lines = [2, 3].map((n) =>
  grid.flatMap((i) => [line(i, false, n), line(i, true, n)]).filter((c) => c.length),
);
export function pick<T>(choices: T[]) {
  return choices[secureRandomInt(choices.length)];
}

function best<T>(choices: T[], score: (choice: T) => number) {
  let high = -Infinity;
  const ties: T[] = [];
  for (const choice of choices) {
    const value = score(choice);
    if (value > high) {
      ties.length = 0;
      high = value;
    }
    if (value === high) ties.push(choice);
  }
  return pick(ties);
}

// The bot receives exactly the same chart as a seated player.
export function chooseMove(v: RoyaleView): RoyaleAction {
  const own = new Set(v.ships.flat());
  const tried = new Set(v.shots.map((s) => s.cell));
  const open = new Set(grid.filter((c) => inside(c, v.size) && !own.has(c) && !tried.has(c)));
  const hits = new Set(
    v.shots.filter((s) => s.unresolved && (!own.has(s.cell) || s.collision)).map((s) => s.cell),
  );
  const contacts = new Set(v.scan?.contacts.filter((c) => open.has(c)));
  const scores = new Float64Array(256);
  const runs: number[][] = [];
  // Count compatible ship positions. A line through two hits is stronger
  // evidence than isolated hits, especially near a board edge.
  for (const options of lines)
    for (const cells of options) {
      if (!cells.every((c) => open.has(c) || hits.has(c))) continue;
      const count = cells.filter((c) => hits.has(c)).length;
      if (!count && cells.length === 3) runs.push(cells);
      for (const c of cells) if (open.has(c)) scores[c] += count === 2 ? 90 : count ? 16 : 1;
    }
  for (const c of open) {
    if (contacts.has(c)) scores[c] += 300;
    else if (v.scan?.area.includes(c)) scores[c] *= 0.25;
  }
  const candidates = v.search.cells.length ? v.search.cells.filter((c) => open.has(c)) : [...open];
  const target = best(candidates, (c) => scores[c]);
  if (v.search.cells.length) return { type: 'fire', cell: target };
  if (!v.used.includes('sonar') && scores[target] < 16) {
    const centers = grid.filter((c) => area(c, v.size).length);
    return {
      type: 'sonar',
      cell: best(centers, (c) => area(c, v.size).reduce((sum, i) => sum + scores[i], 0)),
    };
  }
  if (!v.used.includes('barrage') && runs.length) {
    const cells = best(runs, (l) => l.reduce((sum, c) => sum + scores[c], 0));
    if (cells.filter((c) => scores[c] >= 16).length >= 2 || scores[target] < 16)
      return { type: 'barrage', cells };
  }
  if (!v.used.includes('relocate') && v.collisionsEnabled) {
    // Evade follow-up shots near damaged sections. Ram a sonar contact
    // only if the rest of the destination was clear at scan time.
    const threatened = v.ships.findIndex(
      (ship) =>
        ship.every((c) => !tried.has(c)) &&
        ship.some((c) => v.shots.some((s) => s.unresolved && distance(c, s.cell) === 1)),
    );
    if (threatened >= 0) {
      const options = lines[v.ships[threatened].length - 2].filter(
        (l) =>
          l.every((c) => open.has(c) && v.scan?.area.includes(c)) &&
          l.filter((c) => contacts.has(c)).length <= 1,
      );
      const rams = options.filter((l) => l.some((c) => contacts.has(c)));
      if (rams.length) return { type: 'relocate', ship: threatened, cells: pick(rams) };
      if (options.length && scores[target] < 16)
        return {
          type: 'relocate',
          ship: threatened,
          cells: best(options, (l) => -l.reduce((sum, c) => sum + scores[c], 0)),
        };
    }
  }
  return { type: 'fire', cell: target };
}
