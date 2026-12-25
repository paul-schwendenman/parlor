# Letterbox: implementation brief

Status: brief, not built (2026-12-24). Package `@parlor/letterbox`, id `letterbox`. Order and shared work: [PAPER-GAMES-PLAN.md](../PAPER-GAMES-PLAN.md).

## Overview

Players take turns calling a letter. Everyone writes each letter into their own 5×5 grid, trying to spell words across and down. Letters can't be moved. **2–8 players**, about 10 minutes, bots supported. Peer mode and shared screen.

Traditional game, also called Wordsworth. David Parlett describes it as too old and well known to be his own, but credits himself with the scoring used here. Write the rules in our own words.

## Rules

1. A random player calls first, then play goes round the table.
2. The caller names any letter. Repeats are allowed.
3. Everyone, including the caller, writes it in any empty square of their own grid. The next caller goes once everyone has placed.
4. After 24 letters, each player fills their last square with any letter they like.
5. Score every row and column. Highest total wins, and ties share the win.

The published version is for two. Separate grids let it seat more. With 5 or 7 players, 24 calls don't divide evenly, so some players call once more than others. The random first caller settles who.

### Scoring

| Word length | Points |
|---|---|
| 5 | 10 |
| 4 | 4 |
| 3 | 3 |

- Words read left to right or top to bottom, in consecutive squares.
- Words in one line may overlap, and each scores.
- A word wholly inside another scoring word doesn't score.
- Two-letter words don't count. The most possible is 100.

Choose the best-scoring set for each line automatically. Example: `SPANY` scores SPA + PAN + ANY = 9, not SPAN + ANY = 7. A line has only six possible words, so checking all 64 combinations is enough.

## House rules

| id | Choices (first is default) |
|---|---|
| `clock` | `off`, `30` (seconds to call, and again to place) |

When a clock runs out, the stand-in makes that one move.

## State and actions

```ts
type LetterboxPhase = 'calling' | 'placing' | 'last-letter' | 'game-over';
type LetterboxAction =
  | { type: 'call'; turn: number; letter: string }              // A–Z
  | { type: 'place'; turn: number; cell: number }               // 0–24
  | { type: 'finish'; cell: number; letter: string };           // last-letter only
```

- `turn` rejects a delayed tap from an earlier letter.
- A placement is final. The client pencils it in first, so no undo action is needed.
- In `last-letter` only one square is empty. Still validate `cell`.
- **Hidden:** other players' grids until the game ends. The view shows who has placed, not where. The caller's letter is public.
- At game over, send every grid with its scoring words, their positions and points.

Use `createPersistentTurnDriver`. Bots place at once. An absent player's stand-in places after every present player has, and calls when it is their turn.

## Dictionary

Use the `word-list` package already used by Boggle and Word Split. It has 1,300 three-letter, 5,469 four-letter and 12,578 five-letter words. It accepts words many families won't know, so list the scored words at the end.

This would be the third package reading that list. Move the shared loading into one place as part of this work, if it can be done without the word list reaching the browser.

## Board

- `TurnBanner`: "Your call", "Mo called R. Place it." or "Waiting for Lu".
- 5×5 grid on paper, squares at least 60 px on a 390 px phone.
- Calling uses an on-screen A–Z pad: tap a letter, then **CALL R**. Physical keys work too.
- Placing: first tap pencils the letter in, second tap on that square writes it.
- Don't mark valid words during play. Spotting them is part of the game, and hints would give away the dictionary.
- Label squares for screen readers: "Row 2, column 3, empty".
- Shared screen: the current letter, letters called so far, who has placed, then all grids at the end.
- Game over: your grid with scoring words, and tabs for the others.

## Bots

- **Placing:** for each empty square, sum over the words that still fit its row and column, weighted by points and by how few letters are missing. Pick at random from the best few.
- **Calling:** try each letter with the placing score and call one of the best three.
- Cache pattern matches. Eight bots must not hold up the server, so time a worst-case call and placement.

## Tests

- Scoring: the `SPANY` example, a five-letter word hiding shorter ones, overlapping pairs, the same word twice, no words, and a full 10-point line.
- 24 calls at every player count from 2 to 8, with the turn order correct.
- Placement in a filled square, a second placement, calling out of turn, a stale `turn` and non-letters are rejected with state unchanged.
- No view reveals another grid before game over, including spectators.
- Absent caller, absent placer, player removed mid-letter, and all humans gone.
- Snapshot and restore in each phase, with some players placed.

## Source

- [Wordsworth, David Parlett](https://parlettgames.uk/wgames/wdsworth.html): play, scoring and origin.
