import type { RoyaleAction } from './types.js';
export const grid = Array.from({ length: 256 }, (_, i) => i);
export const lengths = [3, 2, 2];
export function label(i: number) {
  return 'ABCDEFGHIJKLMNOP'[Math.floor(i / 16)] + ((i % 16) + 1);
}
export function distance(i: number, j: number) {
  return Math.abs((i % 16) - (j % 16)) + Math.abs(Math.floor(i / 16) - Math.floor(j / 16));
}
export function line(start: number, vertical: boolean, length: number) {
  if (!grid.includes(start) || (vertical ? Math.floor(start / 16) : start % 16) + length > 16) return [];
  return Array.from({ length }, (_, i) => start + i * (vertical ? 16 : 1));
}
export function area(center: number) {
  const x = center % 16,
    y = Math.floor(center / 16);
  if (!grid.includes(center) || x === 0 || x === 15 || y === 0 || y === 15) return [];
  return [-17, -16, -15, -1, 0, 1, 15, 16, 17].map((d) => center + d);
}
function straight(cells: unknown, n: number): cells is number[] {
  if (!Array.isArray(cells) || cells.length !== n) return false;
  const expected = line(cells[0], cells[1] - cells[0] === 16, n);
  return expected.length === n && expected.every((v, i) => cells[i] === v);
}
export function isAction(value: unknown): value is RoyaleAction {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const a = value as RoyaleAction;
  const count = Object.keys(a).length;
  if (count !== (a.type === 'relocate' ? 3 : 2)) return false;
  switch (a.type) {
    case 'deploy':
      return (
        Array.isArray(a.ships) &&
        a.ships.length === 3 &&
        lengths.every((n, i) => straight(a.ships[i], n)) &&
        new Set(a.ships.flat()).size === 7
      );
    case 'fire':
      return grid.includes(a.cell);
    case 'sonar':
      return area(a.cell).length === 9;
    case 'barrage':
      return straight(a.cells, 3);
    case 'relocate':
      return [0, 1, 2].includes(a.ship) && straight(a.cells, lengths[a.ship]);
    default:
      return false;
  }
}
