import type { RoyaleAction } from './types.js';
// Keep a 16-cell stride so coordinates and persisted actions never change.
export function oceanSize(players: number) {
  return Math.min(16, 6 + 2 * players);
}
export function inside(cell: number, size: number) {
  return Number.isInteger(cell) && cell >= 0 && cell % 16 < size && Math.floor(cell / 16) < size;
}
export const grid = Array.from({ length: 256 }, (_, i) => i);
export const lengths = [3, 2, 2];
export function label(i: number) {
  return 'ABCDEFGHIJKLMNOP'[Math.floor(i / 16)] + ((i % 16) + 1);
}
export function distance(i: number, j: number) {
  return Math.abs((i % 16) - (j % 16)) + Math.abs(Math.floor(i / 16) - Math.floor(j / 16));
}
export function line(start: number, vertical: boolean, length: number, size = 16) {
  if (!inside(start, size) || (vertical ? Math.floor(start / 16) : start % 16) + length > size) return [];
  return Array.from({ length }, (_, i) => start + i * (vertical ? 16 : 1));
}
export function area(center: number, size = 16) {
  const x = center % 16,
    y = Math.floor(center / 16);
  if (!inside(center, size) || x === 0 || x === size - 1 || y === 0 || y === size - 1) return [];
  return [-17, -16, -15, -1, 0, 1, 15, 16, 17].map((d) => center + d);
}
function straight(cells: unknown, n: number, size: number): cells is number[] {
  if (!Array.isArray(cells) || cells.length !== n) return false;
  const expected = line(cells[0], cells[1] - cells[0] === 16, n, size);
  return expected.length === n && expected.every((v, i) => cells[i] === v);
}
export function isAction(value: unknown, size = 16): value is RoyaleAction {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const a = value as RoyaleAction;
  const count = Object.keys(a).length;
  if (count !== (a.type === 'relocate' ? 3 : 2)) return false;
  switch (a.type) {
    case 'deploy':
      return (
        Array.isArray(a.ships) &&
        a.ships.length === 3 &&
        lengths.every((n, i) => straight(a.ships[i], n, size)) &&
        new Set(a.ships.flat()).size === 7
      );
    case 'fire':
      return inside(a.cell, size);
    case 'sonar':
      return area(a.cell, size).length === 9;
    case 'barrage':
      return straight(a.cells, 3, size);
    case 'relocate':
      return [0, 1, 2].includes(a.ship) && straight(a.cells, lengths[a.ship], size);
    default:
      return false;
  }
}
