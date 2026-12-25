/**
 * A grid of size × size boxes. Lines are numbered with every horizontal line
 * first, row by row, then every vertical line, row by row.
 */
export const GRID_SIZES = [4, 5, 7] as const;
export type GridSize = (typeof GRID_SIZES)[number];
/** Drawn lines, by number. Anything but null counts as drawn. */
export type Lines = readonly (number | null)[];

export const lineCount = (size: number) => 2 * size * (size + 1);
export const MAX_LINES = lineCount(Math.max(...GRID_SIZES));

/** A line's top or left dot, and which way it runs from there. */
export function lineAt(line: number, size: number) {
  const across = size * (size + 1);
  return line < across
    ? { row: Math.floor(line / size), col: line % size, horizontal: true }
    : { row: Math.floor((line - across) / (size + 1)), col: (line - across) % (size + 1), horizontal: false };
}

/** A box's four sides: top, bottom, left, right. */
export function boxSides(box: number, size: number) {
  const row = Math.floor(box / size);
  const col = box % size;
  const left = size * (size + 1) + row * (size + 1) + col;
  return [row * size + col, (row + 1) * size + col, left, left + 1];
}

/** The one or two boxes a line borders. */
export function boxesBeside(line: number, size: number) {
  const { row, col, horizontal } = lineAt(line, size);
  const cells = horizontal ? [[row - 1, col], [row, col]] : [[row, col - 1], [row, col]];
  return cells.filter(([r, c]) => r >= 0 && c >= 0 && r < size && c < size).map(([r, c]) => r * size + c);
}

export const openSides = (box: number, lines: Lines, size: number) =>
  boxSides(box, size).filter((side) => lines[side] === null);

/** Boxes that drawing this (still open) line would close. */
export const boxesClosedBy = (line: number, lines: Lines, size: number) =>
  boxesBeside(line, size).filter((box) => openSides(box, lines, size).length === 1);

/** Where a line is, in words: "Row 2, box 3, top". */
export function lineLabel(line: number, size: number) {
  const { row, col, horizontal } = lineAt(line, size);
  const side = horizontal ? (row < size ? 'top' : 'bottom') : col < size ? 'left' : 'right';
  return `Row ${Math.min(row, size - 1) + 1}, box ${Math.min(col, size - 1) + 1}, ${side}`;
}

export const countBoxes = (count: number) => `${count} ${count === 1 ? 'box' : 'boxes'}`;

/** What each player writes in their boxes: an initial, with the seat number when two players share it. */
export function playerMarks(names: readonly string[]) {
  const initials = names.map((name) => ([...name.trim()][0] ?? '?').toUpperCase());
  return initials.map((letter, seat) =>
    initials.filter((other) => other === letter).length > 1 ? `${letter}${seat + 1}` : letter);
}
