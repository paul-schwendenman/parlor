export const grid = Array.from({ length: 36 }, (_, i) => i);
export function line(start: number, step: number, length: number) {
  const end = start + step * (length - 1);
  if (end >= 36 || (step === 1 && (start % 6) + length > 6)) return [];
  return Array.from({ length }, (_, i) => start + i * step);
}
export function placements(length: number) {
  return grid.flatMap((i) => [line(i, 1, length), line(i, 6, length)]).filter((a) => a.length);
}
const long = placements(3);
const short = placements(2);
export function validFleet(cells: unknown): cells is number[] {
  return (
    Array.isArray(cells) &&
    cells.length === 5 &&
    new Set(cells).size === 5 &&
    long.some((a) => a.every((v, i) => cells[i] === v)) &&
    short.some((a) => a.every((v, i) => cells[i + 3] === v))
  );
}
