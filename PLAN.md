# Game restart recovery: handoff plan

Working notes for branch `game-restart-recovery` and draft PR
[#12](https://github.com/paul-schwendenman/parlor/pull/12). Delete this file before merging.

**Goal:** games in progress survive a server restart, with a 14-day audit history of moves.

## Where it stands (2026-12-23)

- `main` (`478114c`) is merged in as `776145a`.
- All 29 games recover including Hearts, Spades, Euchre, Oh Hell, Boggle, Word Split, Yahtzee, Farkle,
  Can't Stop, Harbor Dice, Ridge Run, Gin Rummy, Golf, Love Letter, Skull, Sushi Go, Night Market,
  Cipher Post, Fault Line, President, The Mind, Council Ledger, Signal Relay, Coup, Crazy Eights, Kings Corner,
  Quixx, Booty Dice and Liar's Dice.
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

## Pre-merge checks (2026-12-23)

- Read-only checks on donnie found no Parlor PVC or associated PV. The running
  deployment mounts only `/tmp`. The default `local-path` class uses ext4 and
  waits for the first consumer before binding.
- Older seated Hearts, Spades and Euchre rooms can resume with empty hand logs.
  Unreadable snapshots move to quarantine for 14 days. See `k8s/README.md`.
- Verified the shared-screen disconnect sequence during shutdown and the
  `room:closed` notification after restored rooms are abandoned.
- Passed 540 app tests, 256 multiplayer tests and 11 shared-screen browser tests.
  The built server passed a two-start SQLite quarantine and health check.

## Before merging

Review and publish the local branch changes, update draft PR #12, check CI,
delete this handoff file and mark the PR ready.

## Draft PR summary

- Restore started and finished games across server restarts for all 29 games.
  Players have 60 seconds to reclaim their seats.
- Save moves and resulting game state together in SQLite. Keep audit history
  for 14 days and isolate invalid snapshots so healthy rooms can resume.
- Use a single replica with a Recreate rollout and a persistent data volume.
  Verify binding, SQLite writes and pod replacement during rollout.

## Deploying

The rollout uses `Recreate` with one replica, so expect a short outage. Apply `k8s/pvc.yaml` as
well as the deployment. Then start a Hearts game, restart the pod, and check that the game resumes.

## Recovery checklist for future games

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
