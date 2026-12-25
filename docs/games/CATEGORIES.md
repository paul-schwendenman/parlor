# Categories: implementation brief

Status: brief, not built (2026-12-24). Package `@parlor/categories`, id `categories`. Order and shared work: [PAPER-GAMES-PLAN.md](../PAPER-GAMES-PLAN.md).

## Overview

One letter, six categories, 90 seconds. Write something for each category that starts with the letter. Answers nobody else wrote score double. **2–8 players**, about 10–15 minutes, no bots. Peer mode and shared screen.

A traditional game, known in Germany as Stadt, Land, Fluss. Scattergories is a commercial relative: don't use its name, category lists or 20-sided die.

## Rules

1. Play three rounds. Each has a new letter and six new categories. Nothing repeats within a game.
2. Everyone writes at most one answer per category before time runs out. The round ends early if everyone is done.
3. All answers are shown, and players may challenge any that don't fit.
4. Score the round:

| Answer | Points |
|---|---|
| Valid, and nobody else wrote it | 2 |
| Valid, but shared | 1 |
| Blank, wrong letter or struck out | 0 |

5. Highest total wins. Ties share the win.

### Letters

Draw from A–Z without Q, U, V, X, Y and Z.

### Matching answers

- Before comparing, ignore case, accents, punctuation, extra spaces and a leading "the", "a" or "an".
- The first letter of what remains must be the round's letter. "The Beatles" counts for B.
- Identical answers are shared automatically. Spelling variants and plurals are not. Players settle those out loud.

### Challenges

- During review, anyone except the author can vote to strike an answer. Votes can be taken back until review ends.
- An answer is struck when **more than half of the connected players other than the author** vote against it.
- With two players that means the other player decides alone. Accept this: it matches how two people play on paper.
- When several players share an answer, treat it as one entry. None of its authors can vote on it. If everyone wrote it, it stands.
- Struck answers are removed before scoring.
- Review ends when every connected player is ready, or after 90 seconds. Any vote clears everyone's ready mark.

## House rules

| id | Choices (first is default) |
|---|---|
| `rounds` | `3`, `5` |
| `clock` | `90`, `60`, `120` seconds |

## Content

- Write at least 120 of our own categories in `categories.ts`. Five-round games use 30.
- Keep them short, family friendly and possible for almost every letter: "Something in a kitchen", "A place you'd visit", "Something that smells".
- Avoid categories that need specialist knowledge or go out of date.
- Tag broad and tricky ones so each round gets a mix.

## State and actions

```ts
type CategoriesPhase = 'writing' | 'review' | 'scores' | 'game-over';
type CategoriesAction =
  | { type: 'answer'; round: number; category: number; text: string } // 0–5, at most 40 characters
  | { type: 'done'; round: number; done: boolean }
  | { type: 'strike'; round: number; entry: number; strike: boolean }
  | { type: 'ready'; round: number; ready: boolean };
```

- **Save answers as they're typed**, about half a second after the last keystroke and when leaving a field. The server then has the latest text when time runs out or a phone drops.
- Send acknowledged saves in order, so an old draft can't overwrite a newer one.
- The server owns the deadline and rejects late answers. The client flushes any unsaved field shortly before zero.
- Reject control characters. Render answers as text, never HTML.
- **Hidden:** other players' answers while writing. The view shows only who is done. Everything is public from review on.
- Strike votes are shown as a count, without names.

Boggle's `definition.ts` is the model: a server deadline, a `done` flag, and its own `commit`. Save a commit for each answer so a restart loses nothing.

A disconnected player keeps the answers already saved and doesn't hold up `done` or `ready`. There is no stand-in. A removed player's saved answers still count in the current round's comparison, then the seat drops out.

## Board

- Writing: the letter large at the top with `Countdown`, then six labelled text fields. Return moves to the next field.
- Fields must stay usable above a phone keyboard. Keep the letter and clock visible.
- Warn, but don't block, when an answer has the wrong first letter.
- Review: one category at a time under tabs, with each answer, its authors and a **Doesn't count** toggle. Shared and struck answers are labelled in words, not just colour.
- Announce time left at 30 and 10 seconds, not every second.
- Shared screen: letter, categories and clock while writing, then answers by category. It never shows drafts.

## Tests

- Normalising: accents, articles, punctuation, emoji-only and an answer that is only "the".
- Scoring for unique, shared, blank, wrong letter and struck answers.
- Strike thresholds at 2, 3, 4 and 8 players, with a shared answer, and after someone disconnects.
- An author can't strike their own or a shared answer.
- Late, over-long and stale-round answers are rejected.
- No draft reaches another player, a spectator or the shared screen.
- A deadline that passes during a restart resumes once.
- Five rounds never repeat a letter or category.

## Open questions

- Should players see who voted to strike? Anonymous is gentler, but the group is usually on a call.

## Sources

- [Categories, Wikipedia](https://en.wikipedia.org/wiki/Categories_(game)): 2 points for a unique answer and 1 for a shared one. It gives no rule for disputes, so the challenge vote is ours.
- [City, country, river](https://germangirlinamerica.com/stadt-land-flus-city-country-river): the German game.
