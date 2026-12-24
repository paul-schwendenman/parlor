# Game recovery

Started and finished games survive a server restart when `PARLOR_DB_PATH` is set.
Without it, everything stays in memory. Lobbies and ballots are never saved.
For deployment, quarantine and audit history, see [k8s/README.md](../k8s/README.md).

## How it works

- `apps/parlor/server/index.ts` opens the store, restores rooms, then accepts connections.
  Players have 60 seconds to reconnect.
- `apps/parlor/src/lib/server/db/roomSnapshots.ts` saves the latest snapshot and a history
  row in one transaction. A failed write exits the process.
- `apps/parlor/src/lib/server/db/gameRecovery.ts` lists the recoverable games.
- Each engine has `snapshot()` and a validating static `restore()`. A snapshot that fails
  validation is quarantined, and that room is not restored.
- The room is committed after every state change, through `roomManager.commitRoom(...)`.

## Adding a game

Use `games/cant-stop/src/{engine,definition}.ts` as the model for a turn-based game.
`createPersistentTurnDriver` handles its timers and commits. For a game that commits
for itself, see `games/spades/src/{engine,definition}.ts`.

1. Add `snapshot()` and `restore()`. Include every state field, and validate on restore.
2. Save pending timers as timestamps, so bot turns, reveals and deadlines resume.
3. Commit after every change: the first deal, player and bot moves, reveals, deadlines, and
   players disconnecting, reconnecting or being removed.
4. Make the first commit in `beforeFirstBroadcast`, before anyone sees the state.
5. Export the engine from the game's `server-definition` and register it in `gameRecovery.ts`.
6. Add it to the tests in `roomSnapshots.test.ts`, including "saves every state field".
7. Update the game count in `k8s/README.md`.

## Changing a game that already recovers

Any change to engine state needs a matching change to `snapshot()` and `restore()`.

- **New fields:** save and validate them. The "saves every state field" test catches a missing
  top-level engine field, but not one nested inside a seat, turn or window.
- **New phases:** add them to the phases `restore()` accepts, or games in that phase are
  quarantined at the next restart.
- **Sets and Maps:** convert them to arrays in `snapshot()` and back in `restore()`.
  JSON turns them into `{}`.
- **Callbacks:** don't keep "what happens next" in a function. Store a plain value, as Coup
  does with `afterExpose`.
- **Tests:** snapshot the game in each new state, pass it through JSON, restore it, compare
  the views, then keep playing.
- **Games already in progress:** `restore()` rejects a snapshot in the old shape, so deploying
  a changed shape quarantines that game's live rooms unless `restore()` also accepts the old one.

The field test doesn't cover `GameRoom` either. When it gains a field, check `roomState()` and
`decode()` in `roomSnapshots.ts` by hand.
