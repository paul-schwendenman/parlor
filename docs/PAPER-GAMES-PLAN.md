# Pen and paper games: plan (2026-12-24)

Which pen and paper games to add after Dots and Boxes, and in what order. Chosen for what the shelf lacks, whether they seat three or more, and whether they work on a phone.

## Build order

| # | Game | Players | Kind | Bots | Effort | Brief |
|---|---|---|---|---|---|---|
| 1 | Racetrack | 2–6 | paper | Yes | Medium | [RACETRACK.md](games/RACETRACK.md) |
| 2 | Letterbox | 2–8 | word | Yes | Small | [LETTERBOX.md](games/LETTERBOX.md) |
| 3 | Categories | 2–8 | word | No | Small to medium | [CATEGORIES.md](games/CATEGORIES.md) |
| 4 | SOS | 2–4 | paper | Yes | Small | [SOS.md](games/SOS.md) |
| 5 | Telestrations | 4–8 | drawing | No | Large | [TELESTRATIONS.md](games/TELESTRATIONS.md) |
| 6 | Fictionary | 3–8 | party | No | Medium, mostly content | [FICTIONARY.md](games/FICTIONARY.md) |

Progress:

- [ ] Racetrack
- [ ] Letterbox
- [ ] Categories
- [ ] SOS
- [ ] Telestrations
- [ ] Fictionary

The games don't depend on each other, except that Fictionary should reuse the draft saving built for Categories. Any of them can move up.

Fictionary's word list can be written at any time, before the game itself.

## Shared work

| Piece | First needed by | Also used by |
|---|---|---|
| `paper` game kind | Dots and Boxes | Racetrack, SOS |
| Graph paper, pen colours, pencil-then-ink taps | Dots and Boxes (in its own package) | SOS, Racetrack |
| Server-only dictionary loading | Boggle and Word Split (one copy each) | Letterbox |
| Saving text as it's typed, with a server deadline | Categories | Fictionary, Telestrations guesses |
| Drawing canvas | Telestrations | Any later drawing game |

Move a piece into a shared package when its second user is built, not in advance.

## For every game

Follow [ADDING_GAMES.md](ADDING_GAMES.md). It currently leaves out or misplaces three steps:

- Add `snapshot()` and `restore()`, and register the engine for recovery. See [GAME-RECOVERY.md](GAME-RECOVERY.md).
- For the shared screen, add a component in `apps/parlor/src/lib/components/watch/` and list it in `SharedGame.svelte`. Only then include `jackbox` in `displayModes`.
- Rules text goes in `RulesContent.svelte`.

## Telestrations: before starting

The existing spec predates the current platform. Update it first:

- It asks for a new name. The policy in [LEGAL.md](LEGAL.md) now allows real names while Parlor is private.
- Its state model predates server definitions, timed phases and recovery.
- Choose vector strokes over images. They are smaller, and they have to fit in room snapshots.
- Decide what happens at odd player counts, where the last step is a drawing nobody captions.

## Smaller extras

Not specced. Each is quick to build, but only two can play, so they do little for a group.

- **Ultimate Tic-Tac-Toe:** nine small boards inside one large one. The square you play in sends your opponent to the matching board. Win three small boards in a row. If you're sent to a finished board, play anywhere.
- **Paper Soccer:** move the ball one step to a neighbouring point, leaving a line that can't be reused. Reaching a point that already has a line gives another move. Get the ball into the other goal. Decide what happens when a player has no move.
- **A Fake Artist Goes to New York** (5–10 players): everyone adds lines to one drawing, and one player doesn't know the subject. Consider it once the drawing canvas exists. It's a commercial Oink Games title, so write our own rules text and prompts.

## Not planned

| Game | Why |
|---|---|
| Battleship, naval and mine-clearing games | Being built on the `add-battleship` branch |
| Hangman | One guesser and one word-setter, so most of the group watches |
| Sprouts | Freehand curves are awkward on a phone, and only two can play |
| Tic-Tac-Toe | Always a draw with good play |
| Bulls and Cows | Too close to the deduction games already on the shelf |

## Research

Player counts and rules come from the sources listed in each brief. Effort is an estimate. Also used:

- [Paper-and-pencil games, Wikipedia](https://en.wikipedia.org/wiki/Paper-and-pencil_game)
- [Paper Soccer, Wikipedia](https://en.wikipedia.org/wiki/Paper_soccer)
- [Sprouts, Wikipedia](https://en.wikipedia.org/wiki/Sprouts_(game))
- [A Fake Artist Goes to New York, Wikipedia](https://en.wikipedia.org/wiki/A_Fake_Artist_Goes_to_New_York)
