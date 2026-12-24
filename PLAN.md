# Game restart recovery: handoff plan

Working notes for branch `game-restart-recovery` and draft PR
[#12](https://github.com/paul-schwendenman/parlor/pull/12). Delete this file before merging.

**Goal:** games in progress survive a server restart, with a 14-day audit history of moves.

## Where it stands (2026-12-23)

- `main` (`478114c`) is merged in as `776145a`.
- Six games recover: Hearts, Spades, Euchre, Oh Hell, Boggle, Word Split.
- Passing on the merge: type checks, lint (warnings only), all unit tests, all 70 Playwright
  tests, and a Docker image that boots with a read-only root filesystem.
- Nothing from this branch has been deployed as part of this work.

## How it works

- Set `PARLOR_DB_PATH` to turn persistence on. Without it, everything stays in memory.
- `apps/parlor/server/index.ts` opens the store, restores rooms, then accepts connections.
- `apps/parlor/src/lib/server/db/roomSnapshots.ts` saves the latest snapshot and a history row
  in one transaction. A failed write exits the process.
- `apps/parlor/src/lib/server/db/gameRecovery.ts` lists the recoverable games.
- Each engine has `snapshot()` and a validating static `restore()`. Its definition calls
  `roomManager.commitRoom(...)` after each state change.
- Only started or finished games are saved. Lobbies and ballots are not.
- After a restart, players have 60 seconds to reconnect.

## Before merging

1. **Check production storage.** Follow "Game recovery and audit history" in `k8s/README.md`:
   the default storage class must support SQLite locking and durable writes, `parlor-data` must
   bind, and the app must be able to write to `/data`.
2. **Check for an existing database.** Snapshots written before the merge do not load, and the
   server will not start with one. If the Hearts pilot ever used the cluster volume, add a
   fallback or clear the old data (look at it first). Locally, use a new database file.
3. **Decide what one bad snapshot should do.** `loadAll()` throws on the first invalid row, so a
   single bad room stops the whole server from starting. Suggested: log and set aside that room,
   then restore the rest.
4. **Add two missing tests:** draining clears the empty shared-screen timers, and an abandoned
   restored shared-screen room sends `room:closed`.
5. Update the PR description, delete this file, and mark the PR ready.

Suggested scope: merge with the six supported games, then add the others in smaller PRs.

## Deploying

The rollout uses `Recreate` with one replica, so expect a short outage. Apply `k8s/pvc.yaml` as
well as the deployment. Then start a Hearts game, restart the pod, and check that the game resumes.

## Remaining games (23)

- **Cards:** Crazy Eights, Kings Corner, Gin Rummy, Golf, President, Love Letter, Sushi Go,
  The Mind, Coup, Skull
- **Dice:** Quixx, Yahtzee, Farkle, Can't Stop, Booty Dice, Liar's Dice, Harbor Dice
- **Other:** Cipher Post, Council Ledger, Fault Line, Night Market, Ridge Run, Signal Relay

For each game, using `games/spades/src/{engine,definition}.ts` as the model:

1. Add `snapshot()` and `restore()`. Include every state field, and validate on restore.
   Convert Sets and Maps to arrays.
2. Save pending timers as timestamps, so bot turns, reveals and deadlines resume.
3. Commit after every change: the first deal, player and bot moves, reveals, deadlines, and
   players disconnecting, reconnecting or being removed.
4. Make the first commit in `beforeFirstBroadcast`, before anyone sees the state.
5. Register the game in `gameRecovery.ts`.
6. Add it to the tests in `roomSnapshots.test.ts`, including "saves every state field".
7. Update the supported games in `k8s/README.md`.

**Watch for:** new engine or `GameRoom` fields arriving from `main`. The field test covers
registered engines, but not `GameRoom`; check `roomState()` and `decode()` by hand.

## Picking it up

```bash
git fetch && git switch game-restart-recovery
pnpm install
pnpm turbo build --filter='./packages/*'
pnpm --filter @parlor/app exec svelte-kit sync   # a fresh checkout's app tests need this
pnpm turbo check test
pnpm --filter @parlor/app test:e2e
```

To try recovery by hand, from the repo root:

```bash
pnpm turbo build --only --filter='./packages/*' --filter=@parlor/app
PARLOR_DB_PATH=/tmp/parlor.sqlite pnpm --filter @parlor/app start
```

Start a supported game, stop the server with Ctrl-C, start it again, and reconnect within 60 seconds.
