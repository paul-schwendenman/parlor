---
name: audit-logs
description: Pull Parlor's game audit history from the live server and analyze it - which games are popular, whether people finish them, how the bots play against humans, and signs of bugs such as stuck turns, bot loops or states the engine rejects. Use this whenever the user asks what people are playing, how games or bots are doing in production, whether the AI is too weak, too strong or doing something dumb, wants to investigate a report that a live game froze or acted strangely, or mentions audit logs, game history, match stats or usage - even if they don't name this skill.
---

# Parlor audit logs

Every committed step of every started game is saved in SQLite on the live pod for 14 days: who acted, the
move, and the full game state afterwards. This skill copies that history locally, summarizes it, and then
relies on you to read the interesting matches and the bot code and work out what is really going on.

## Run it

From the repo root. The report loads saved states through the repo's own game engines, so dependencies and
packages must be current first:

```bash
pnpm install --frozen-lockfile && pnpm turbo build --filter='./packages/*'
audit() { pnpm --silent --filter @parlor/app exec tsx ../../.claude/skills/audit-logs/scripts/audit.mts "$@"; }

audit pull                              # copy the live history (read-only on the server)
audit report                            # everything; add --game coup for one game
audit timeline <match> --from 20 --to 40 [--actor B1]   # moves and what each one changed
audit state <match> <revision>          # the full state after one step
```

Shell functions don't last between tool calls, so define `audit` in each one. A match can be given by the
8-character prefix the report prints. `--limit 20` lists more examples per lead. The copy lives at
`~/.cache/parlor-audit/audit.sqlite` and each pull replaces it. For questions the report doesn't answer, query
that file with `sqlite3 -readonly`: the table is `room_snapshot_history`, and `state_json` holds `gameId`,
`players` and `game` (the engine's snapshot).

If `pull` can't connect, the host is only reachable on the private innernet network. Ask the user to connect
rather than trying another route. `PARLOR_SSH_HOST` or `--host` overrides the host.

## Work out what it means

**Start with sample size.** This is a game night app, so there may be a handful of matches. Say how many a
claim rests on, and don't call a bot weak or a game unpopular on a few matches. Win counts next to expected
counts are for spotting big gaps, not for precision.

**Popularity.** Matches played is only part of it. Total active hours, rematches and the finish rate say
whether people enjoyed a game. A low finish rate with the same last phase each time suggests a confusing or
stuck spot. Lobbies, votes and games nobody started are not recorded, so "unplayed" doesn't mean "unwanted".

**Leads.** The report's leads are places to look, not bugs. For each one that matters, read the timeline
around that revision before drawing a conclusion:

| Lead | Often means | Innocent explanation |
| --- | --- | --- |
| `engine-rejects-state` | A bug, or a state that would be quarantined at the next restart | The state shape changed after that build. Compare its build with `git log` on the engine |
| `late-automatic-step`, `left-hanging` | A timer was lost and the table froze | A server restart, or everyone had really left |
| `repeating-state` | Bots looping without progress | Some games return to the same position naturally |
| `move-changed-nothing` | The move was accepted but ignored | A pass, or a harmless repeat such as re-locking locked dice |
| `change-after-game-over`, `missing-revisions`, `negative-count`, `finished-without-winner` | Nearly always a bug | – |
| `bot-timeout` | The bot's turn failed or took too long | – |
| `unusually-long` | A stalemate, or bots that can't close a game out | One long, close game |

**Bot logic.** Statistics only show where to look, so judge the decisions themselves:

1. Pick a few matches for a game, favouring losses, long games and odd move mixes (a bot that never challenges,
   always passes, or never uses an action humans use often).
2. Read the timeline with `--actor B1`. For a doubtful move, use `state` on the revision *before* it to see
   exactly what the bot had to work with.
3. Read the strategy code: `bot.ts`, `ai/AIStrategy.ts`, `botStrategy.ts` or `takeBotStep.ts` in the game's
   folder, or `automaticMove()` in its engine. `docs/games/` has the rules where they are written up.
4. Decide which it is: the code does something its author didn't intend, a legal but poor strategy, or a
   deliberate choice (bots are meant to be beatable, and stand-ins play it safe for a player who dropped).

`stand-in-move` is the server covering for a disconnected human, not a bot. Leave it out of bot judgements. And
check that a bot isn't using cards it shouldn't see: the state holds every hand, but a bot should decide only
from what its seat knows.

To confirm a suspected engine or bot bug, reproduce it in a test: every engine has a static `restore()` that
takes the `game` object from `state_json`, so a real position can become a failing test. Use invented names and
ids in the test, not the ones from the log.

## Report back

Lead with the answer to what was asked. For a general check-up, cover in this order: the period and number of
matches, what's popular, bugs you confirmed, bot problems, and leads you couldn't settle. For each bug or bot
problem give the match and revision, what happened, what should have happened, and the code responsible as
`file:line`. Say plainly which findings you confirmed and which are guesses. If the data is too thin to
answer, say so. Don't change game code unless the user asks.

## Privacy

The history holds players' names, room codes and private hands, and it is deleted from the server after 14 days.
The script labels players `H1` or `B1`, but raw SQL doesn't, so don't repeat real names in the reply. Never commit, upload or
publish the copy or excerpts from it. Delete `~/.cache/parlor-audit` when the user is finished with it, or if it
is more than 14 days old. Reconnect tokens are not pulled. Leave it that way, since they let anyone take over a seat.
