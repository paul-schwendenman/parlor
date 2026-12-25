# Fictionary: implementation brief

Status: brief, not built (2026-12-24). Package `@parlor/fictionary`, id `fictionary`. Order and shared work: [PAPER-GAMES-PLAN.md](../PAPER-GAMES-PLAN.md).

## Overview

Everyone sees a strange but real word and invents a definition. The fakes are shuffled with the true one, and players vote for the one they believe. Score by finding the truth and by fooling others. **3–8 players**, about 15–20 minutes, no bots. Best with a shared screen, and playable in peer mode.

A traditional parlour game. Balderdash is the commercial version: don't use its name, words or cards.

## Rules

1. Play five rounds, each with a new word.
2. **Write (90 seconds):** everyone writes a believable definition.
3. **Vote (45 seconds):** all definitions appear in one shuffled order, the same for everyone. Vote for one that isn't yours.
4. **Reveal:** show each definition with its votes and author, and the true one last.
5. Score:

| | Points |
|---|---|
| You picked the true definition | 2 |
| Each vote for your fake | 1 |

6. Highest total wins. Ties share the win.

On paper one player each round picks the word and collects the answers. Here the server does that, so everyone writes every round.

### Special cases

- Identical fakes, ignoring case, spacing and punctuation, become one entry. Every author scores its votes, and none of them can vote for it.
- A fake identical to the true definition is rejected with "Too close to the real thing. Try another." This does give the writer a clue, but an exact match should be very rare.
- A player who writes nothing can still vote.
- If nobody writes anything, skip the vote and show the true definition.
- If everyone is done early, move on.

## House rules

| id | Choices (first is default) |
|---|---|
| `rounds` | `5`, `3`, `8` |
| `writing` | `90`, `60`, `120` seconds |

## Content

This is the main cost of the game. The `word-list` package has words but no definitions.

- Write at least 200 entries in `words.ts`: `{ word, partOfSpeech, definition }`. At eight words a game, that is 25 games without a repeat.
- Choose real words that few people know and whose meaning can't be guessed from their parts. Check each in two dictionaries.
- **Write the definitions ourselves.** Dictionary text is copyrighted, and Wiktionary's licence requires attribution and share-alike.
- Keep them to one sentence of 4–15 words, in the plain style a player would use.
- Keep words and definitions family friendly.
- Store entries on the server only. The true definition must not be in the browser bundle.

## State and actions

```ts
type FictionaryPhase = 'writing' | 'voting' | 'reveal' | 'game-over';
type FictionaryAction =
  | { type: 'write'; round: number; text: string }     // 1–120 characters
  | { type: 'done'; round: number; done: boolean }
  | { type: 'vote'; round: number; entry: number };
```

- Save drafts as they're typed, as Categories does.
- **Make every entry look alike.** Trim it, collapse spaces, lower-case the first letter unless the word is all capitals, and drop a final full stop. Store true definitions in the same form.
- Give entries random numbers after shuffling. Never send an author, a "true" flag or an order that hints at either before the reveal.
- `myEntry` tells a player which entry is theirs so the client can disable it. The server enforces it too.
- **Hidden:** drafts while writing, authors and the true entry until the reveal, and votes until the reveal. Show only who is done.
- Reveal is timed by the server and scales with the number of entries.

Use Boggle's timed definition as the model and commit after every change. Disconnected players don't hold up a phase, and their saved text stays in. If a player is removed, keep their entry until the round ends.

The game starts with at least three players. If fewer than two connected players remain, wait for a reconnection rather than playing on.

## Board

- Writing: the word in large type, its part of speech, a text box with a character count, and **DONE**.
- Voting: definitions as large buttons. First tap selects, second confirms. Your own is labelled "Yours".
- Reveal: fakes first with voters and author, then the true definition, then scores.
- Phones show the same reveal when there is no shared screen.
- Shared screen: word and clock, then all definitions, then the full reveal. It never shows drafts or live votes.
- Announce phase changes and results to screen readers in order.

## Tests

- Scoring: truth found, votes on fakes, merged fakes, nobody finds it, no entries.
- Voting for your own or a shared entry, voting twice and late voting are handled by the server.
- No pre-reveal view contains authors, votes or the truth, including spectators and the shared screen.
- True and fake entries pass through the same formatting.
- Words don't repeat within a game.
- Players leaving in each phase, and a deadline that passes during a restart.
- Content check: unique words, length limits and correct style for every entry.

## Open questions

- Should a second vote replace the first until time runs out? Suggested: yes, until everyone has voted.
- Should rooms remember which words they've seen between games? Worth adding if groups play it repeatedly.

## Source

- [Fictionary, Wikipedia](https://en.wikipedia.org/wiki/Fictionary): play and scoring. Published scoring varies between groups. The 2-and-1 split here is our choice.
