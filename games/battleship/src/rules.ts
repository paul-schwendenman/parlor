/** Board geometry and fleet rules, shared by the server and the board. */
export const SIZE = 10;
export const grid = Array.from({ length: SIZE * SIZE }, (_, i) => i);
export const rows = "ABCDEFGHIJ";

/** The five ships every admiral deploys, in deployment order. */
export const FLEET = [
  { name: "Carrier", length: 5 },
  { name: "Battleship", length: 4 },
  { name: "Cruiser", length: 3 },
  { name: "Submarine", length: 3 },
  { name: "Destroyer", length: 2 },
] as const;
export const FLEET_CELLS = FLEET.reduce((sum, s) => sum + s.length, 0);

export function coord(cell: number) {
  return rows[Math.floor(cell / SIZE)] + ((cell % SIZE) + 1);
}

/** A straight run of cells from start, stepping right (1) or down (SIZE); [] if it leaves the board. */
export function line(start: number, step: number, length: number): number[] {
  const end = start + step * (length - 1);
  if (
    start < 0 ||
    end >= SIZE * SIZE ||
    (step === 1 && (start % SIZE) + length > SIZE)
  )
    return [];
  return Array.from({ length }, (_, i) => start + i * step);
}

export function placements(length: number) {
  return grid
    .flatMap((i) => [line(i, 1, length), line(i, SIZE, length)])
    .filter((a) => a.length);
}

const byLength = new Map<number, number[][]>(
  FLEET.map(({ length }) => [length, placements(length)]),
);

function isPlacement(cells: unknown, length: number): cells is number[] {
  return (
    Array.isArray(cells) &&
    byLength
      .get(length)!
      .some(
        (p) => p.length === cells.length && p.every((v, i) => cells[i] === v),
      )
  );
}

/** Five straight ships, in FLEET order, none overlapping. Ships may touch. */
export function validFleet(ships: unknown): ships is number[][] {
  if (!Array.isArray(ships) || ships.length !== FLEET.length) return false;
  if (!ships.every((cells, i) => isPlacement(cells, FLEET[i].length)))
    return false;
  return new Set(ships.flat()).size === FLEET_CELLS;
}

/** A random legal fleet. randomInt(n) returns 0..n-1. */
export function randomFleet(randomInt: (max: number) => number): number[][] {
  const taken = new Set<number>();
  return FLEET.map(({ length }) => {
    const open = byLength
      .get(length)!
      .filter((p) => p.every((c) => !taken.has(c)));
    const pick = open[randomInt(open.length)];
    pick.forEach((c) => taken.add(c));
    return pick;
  });
}
