import type { RandomInt } from '@parlor/multiplayer/random';
import { boxesBeside, boxesClosedBy, openSides, type Lines } from './rules.js';

/** How many boxes the next player could run through if this line were drawn. */
export function giveaway(line: number, lines: Lines, size: number) {
  const after = [...lines];
  after[line] = 0;
  const queue = boxesBeside(line, size);
  let taken = 0;
  while (queue.length) {
    const open = openSides(queue.pop()!, after, size);
    if (open.length !== 1) continue;
    taken += boxesClosedBy(open[0], after, size).length;
    after[open[0]] = 0;
    queue.push(...boxesBeside(open[0], size));
  }
  return taken;
}

/** Close a box if possible, else give away as little as possible. Equal choices are picked at random. */
export function chooseLine(lines: Lines, size: number, random: RandomInt) {
  const open = lines.flatMap((seat, line) => seat === null ? [line] : []);
  const closing = open.map((line) => boxesClosedBy(line, lines, size).length);
  const most = Math.max(...closing);
  // Only one of these scores is ever compared: closing more, or giving away less.
  const scores = most > 0 ? closing : open.map((line) => -giveaway(line, lines, size));
  const best = Math.max(...scores);
  const choices = open.filter((_, index) => scores[index] === best);
  return choices[random(choices.length)];
}
