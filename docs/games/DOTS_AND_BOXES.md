# Dots and Boxes

The traditional pencil-and-paper game, and Parlor's first "Pen & paper" game (`kind: 'paper'`).

| | |
|---|---|
| Id | `dots-and-boxes` |
| Players | 2–4, bots can fill seats |
| Time | 5–15 min |
| Display | `peer` and `jackbox` (the shared screen shows the grid, scores and latest turns) |
| Hidden info | None |
| Name | Traditional, no IP concern |

## Rules

1. A random player starts. On your turn, draw one line between two neighbouring dots.
2. Drawing the fourth side of a box claims it, whoever drew the other sides. One line can claim two boxes.
3. After claiming, you must draw again. Your turn ends with a line that claims nothing.
4. You are never forced to claim a box.
5. The game ends when every line is drawn. Most boxes wins, and a tie is shared.

**House rule, grid size:** 5 × 5 boxes (default), 4 × 4 or 7 × 7.

## State

Lines are numbered horizontals first, then verticals (`rules.ts`). The engine stores the seat that drew each line and the seat that claimed each box. The one action is `{ type: 'draw', line }`. There are two phases, `drawing` and `game-over`, and the phase follows from the lines.

## Bots and stand-ins

A bot closes any box it can, two at once if possible. Otherwise it plays the line that gives away the fewest boxes, so it avoids third sides until none are safe and then opens the shortest chain. It does not leave the last two boxes of a chain to keep control (the "double-cross"), so a player who learns that trick can beat it. A stand-in plays the same way for a dropped player, and pauses when nobody is connected.

## Board

- A sheet of graph paper. Each player has a pen in their seat colour and writes their initial in their boxes. Players who share an initial also get their seat number (`A1`, `A3`).
- **First tap pencils a line in, second tap inks it**, like the second tap that plays a card. Each line's tap area is the diamond reaching the middle of the boxes beside it, so the whole sheet is tappable.
- The latest line has a mustard highlight, so you can find a move you missed.
- Keyboard: Tab reaches the grid, arrows move between open lines, Enter pencils and then inks, Escape rubs the pencil out.
