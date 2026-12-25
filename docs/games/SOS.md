# SOS: implementation brief

Status: brief, not built (2026-12-24). Package `@parlor/sos`, id `sos`. Order and shared work: [PAPER-GAMES-PLAN.md](../PAPER-GAMES-PLAN.md).

## Overview

Take turns writing an S or an O anywhere on the grid. Spell SOS in a straight line to score a point and go again. **2–4 players**, about 5–10 minutes, bots supported. Peer mode and shared screen.

Traditional game with no known owner.

## Rules

1. A random player starts.
2. On your turn, write S or O in any empty square.
3. Each new S-O-S through that square scores one point: across, down or diagonal. One letter can complete several.
4. If you scored, take another turn. Otherwise play passes on.
5. The game ends when the grid is full. Most points wins, and ties share the win.

Letters belong to nobody, and any letter can be used in several SOSs. A line is credited to whoever completed it.

## House rules

| id | Choices (first is default) |
|---|---|
| `gridSize` | `6`, `5` (quick), `8` (long) |

## State and actions

```ts
type SosPhase = 'writing' | 'game-over';
type SosAction = { type: 'write'; cell: number; letter: 'S' | 'O' };

interface SosLine { seat: number; cells: [number, number, number] }
```

- Everything is public.
- New lines through a square: for **O**, check the four opposite pairs of neighbours. For **S**, check the next two squares in all eight directions.
- The view needs the grid, scored lines, scores, last move, `canAct` and `winnerIds`.
- Follow the Dots and Boxes engine and definition closely: the turn flow, go-again rule, random start, stand-ins and recovery are the same.

## Board

- Graph-paper grid. On an 8×8 board squares are about 43 px at 390 px wide, so keep the margins tight.
- An **S / O** switch sits under the grid. Tap a square to pencil the letter, then tap it again to write it. Changing the switch updates the pencilled letter.
- Rule each scored line through in the player's pen. Offset lines that overlap, and list points on the `SeatChip`s.
- Keyboard: arrows move between squares, S or O pencils, Enter writes.
- Screen reader labels: "Row 2, column 4, empty. S scores 1."
- Shared screen: grid, lines, scores and whose turn it is.

Dots and Boxes keeps its paper, pen colours and arrow-key movement in its own package. SOS is the second user, so move the common parts into `@parlor/ui` when building it, and not before.

## Bots

1. Take the move that scores most.
2. Otherwise avoid moves that let the next player score.
3. If every move gives something away, give away the least.

Look one reply ahead, break ties at random, and let the bot miss an opportunity now and then.

## Tests

- S and O completions in every direction, at edges and corners.
- One letter completing several lines, up to eight for an S.
- No scored line counted twice.
- Scoring keeps the turn, and not scoring passes it.
- Filled square, wrong turn, bad cell and bad letter are rejected with state unchanged.
- Full games at 2 and 4 seats on each size, including a tie and a 0–0 finish.
- Snapshot and restore mid-turn.

## Source

- [SOS, Wikipedia](https://en.wikipedia.org/wiki/SOS_(paper-and-pencil_game)): rules and player count.
