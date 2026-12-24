# Lobby Fix Plan

Started: 2026-11-27. Source: the Impeccable critique of the lobby, which scored 21/40. The full report is at `apps/parlor/.impeccable/critique/2026-11-27T15-11-04Z__src-routes-lobby-roomcode-page-svelte.md`.

Target: `apps/parlor/src/routes/lobby/[roomCode]/+page.svelte` (about 950 lines), plus `lib/components/lobby/` and the lobby handlers in `packages/multiplayer`.

## Decisions already made

- **Seats model.** Once a game is confirmed, the lobby shows **seats**, not just a list of players. If the room has fewer people than the game needs, the missing seats appear as dashed "Open seat" rows. Each one offers *Add bot* and a reminder to share the code. This replaces the current dead end where everyone is ready but nothing explains why START is off.
- **Scope: all issues.** That covers P0 to P2 plus the minor observations (copy, dead code, QR/share sheet).
- **Order.** Work through the phases in the order below. Each phase is one PR-sized unit that leaves the lobby working.

## Workflow

- **One fresh subagent per phase.** Give it this file, the critique report path, `apps/parlor/DESIGN.md` and the phase number. Don't carry context between phases; the plan and the checkboxes are the shared state.
- **UI work:** the agent runs `/impeccable` setup with `--target "src/routes/lobby/[roomCode]/+page.svelte"` (cwd `apps/parlor`) and reads `craft-floor.md` before editing. Follow the DESIGN.md rules: One Lid, Deep Clay, Shout Once, No-Eyebrow, Ink Outline, and sentence-case labels.
- **Agents never commit.** The user commits after reviewing each phase.
- **Verification for every phase:**
  - Run `pnpm check`, `pnpm lint` and `pnpm test`.
  - Drive a fresh `pnpm dev --port 3020` with Playwright. Restart the server after any `packages/multiplayer` change, because server code doesn't hot-reload reliably.
  - Take screenshots at 390x844 and 1440x900 and look at them.
  - Use separate browser contexts for extra players.
  - Use `allTextContents()` for optional elements, to avoid 30-second waits.
- **Server changes come with tests.** Any `packages/multiplayer` change gets a Vitest test. A rejected request must leave the room state unchanged, and the server must still accept a valid request afterwards.
- **After each phase:** tick the boxes, add a row to the log, and note anything deferred under "Notes" at the bottom.

---

## Phase 1: Quick fixes and cleanup (P1 sticky vote, minor issues)

Small, low-risk changes that clear the way before the bigger work.

- [x] **1.1 Sticky "Voted ✓" on touch.**
  - **Cause:** `.pill:hover:not(:disabled)` (around `:863`) comes after the pressed-state rule (`:611`) at the same specificity, so the hover fill wins on touch screens, where hover sticks after a tap.
  - **Fix:** wrap pill hover styles in `@media (hover: hover)`, as `.copy` already does (around `:473`), and make the pressed rule win regardless.
  - **Check:** the voted pill and the Add Bot pill both look right after a tap with touch emulation.
  - **Done:** Pill hover is inside `@media (hover: hover)` and wrapped in `:where()` so it can never outrank the pressed/Confirm fill; the same gating was applied to the lobby's other hover fills, the home page pills/shelf buttons and LeaveRoomButton. Checked with touch emulation: the voted pill stays espresso and Add bot stays clear after a tap. (Playwright note: a `fullPage` screenshot drops Chromium's touch emulation and flips `(hover: none)` back to hover; take viewport shots on touch pages.)
- [x] **1.2 One game catalogue.**
  - **Problem:** the lobby (`:20-30`) and the home page (`routes/+page.svelte`) both hard-code the five older games and import the four newer ones. The home page also picks spine colours by list position (`spines[i % 5]`), so a game's colour isn't fixed.
  - **Fix:** give each older game a `src/meta.ts` and a `"./meta"` export, as Hearts, Spades, Euchre and Oh Hell already have. Then add one `apps/parlor/src/lib/games/catalog.ts` that both pages import. It lists the games in order and gives each its fixed shelf colour, matching the board colours recorded in memory and in DESIGN.md "Game boards":
    - Quixx: felt
    - Crazy Eights: mustard
    - Booty Dice: clay
    - Liar's Dice: espresso
    - Kings Corner: linen
    - The four trick-taking games: pick colours and record them in DESIGN.md.
  - **Note:** this unblocks Phase 3.
  - **Done:** Older games got `src/meta.ts` + `"./meta"` exports, and their server definitions now import the same meta, so client and server can't drift. Where the three copies disagreed, the home page's copy won (Liar's Dice: description, `15-25` min, `classic` tag; the server had `15-30` and `competitive`). Trick-game colours: Hearts clay, Spades espresso (ink), Euchre felt, Oh Hell mustard. None of the four sets `--card-back` (all use the default espresso back on felt), so the choice follows the suit (red hearts, black spades) and keeps neighbouring blocks different in both the one- and two-column shelf. Recorded in DESIGN.md (Collection Rule line) and design-full.md (Game boards → Its colour, Game shelf).
- [x] **1.3 Player-count copy.** Show "4 players" when min equals max, and "2–5 players" otherwise (`:224`, `:254`). Make "Need 1 more" say "Needs 1 more player".
  - **Done:** Formatters (`playerCount`, `playerRange`, `playersNeeded`, `minutesRange`) live in `catalog.ts`; the home shelf chip now shows "4 · 25–40m" instead of "4–4".
- [x] **1.4 Sentence-case labels.** "Ready Up" → "Ready", "Not Ready" → "Not ready", "Add Bot" → "Add bot". Keep uppercase only for the one main action (START GAME), per the Shout Once rule.
  - **Done:** Also sentence-cased the home shelf "Start Game" → "Start game" and the create dialog ("Create room", "Create a Hearts room"). E2E selectors updated (`'Ready', exact: true`; `'Add bot'`).
- [x] **1.5 Delete `lib/components/lobby/GamePicker.svelte`.** Nothing imports it. Deleting it clears most of the detector's off-system colour, font-size and radius advisories.
- [x] **1.6 Tap targets.** The PARLOR wordmark (96x40) and "Leave room" (115x40) need to reach 44px tall without making the header look heavier.
  - **Done:** The wordmark link is `min-height: 44px` (lid top padding 18→16px to compensate). LeaveRoomButton is now a 44px transparent hit area holding the unchanged 40px pill, so the game-page lid padding went 10→8px and its height is unchanged (63px).
- [x] **1.7 Name length.** Check that the name field's limit matches the server's, and that 20-character names show in full or truncate deliberately with an ellipsis ("Bartholomew Fitzgera" is cut off today).
  - **Done:** The server allowed 24 characters and every input 20. Both now use `PLAYER_NAME_MAX_LENGTH = 20` from `@parlor/game-types` (server test added: 21 rejected with room unchanged, then 20 accepted). Lobby names truncate with an ellipsis and keep the full name in `title`; a 20-character "Bartholomew Fitzgera" fits in full at 390px, a 20×W name ellipsises.

## Phase 2: Seats and the start hint (P0)

The main fix. Hearts, Spades and Euchre need exactly 4 players, and Oh Hell needs 3 or more.

- [x] **2.1 Seat-count branch in `startHint`** (`:85-90`).
  - Check seat count before readiness, using `selectedGame.minPlayers` and `maxPlayers`. For example: "Hearts needs 4 players. Invite 1 more or add a bot." The too-many case already blocks start; its hint should say so too.
  - Ordering: seats, then bots the game doesn't support, then readiness.
  - **Done:** `startHint` goes seats → unsupported bots → reconnecting players → readiness. "Hearts needs 4 players. Invite 1 more or add a bot." (range games: "needs at least 3 players"); "or add a bot" drops when the game has no bots or the room is at `MAX_BOTS`. Too many: "Hearts seats 4. Remove a bot or choose another game." Readiness names up to two people ("Waiting for Joe and Ann to get ready"), else counts ("Waiting for 3 players…"). Added "Waiting for Joe to reconnect." and a "Reconnecting" role on disconnected rows, since a disconnected guest also blocks start.
- [x] **2.2 Seat rows.**
  - After a game is confirmed, show `max(players, minPlayers)` rows. Missing seats are dashed linen "Open seat" rows, styled like the current bot rows, and for the host each one has an *Add bot* button (hidden if the game has `supportsBots: false`).
  - If the room has fewer people than `maxPlayers`, add one quieter line: "Room for N more".
  - The header count shows "3 of 4" while seats are open.
  - **Done:** Open seats are `<li>`s in the same list: dashed linen row, dashed-ring avatar with the seat number, "Open seat" in Faded Ink; the host gets an outline "Add bot" pill per seat. Its accessible name is "Add bot to seat 4" rather than "Add a bot to seat 4" so the visible label stays inside the name (WCAG 2.5.3). Below the list one quiet line: "Room for N more" (everyone) or, for the host at a full table, "All 4 seats are taken" next to a disabled Add bot. Readiness chips now only show once a game is chosen and say "Not ready" instead of "Waiting". Recorded in design-full.md (Player rows, Spacing).
- [x] **2.3 Guest messaging.** Guests should see the real reason they're waiting: "Hearts needs 1 more player. Waiting for Margaret to invite someone or add a bot." That replaces the open-ended "Waiting for the host to start…".
  - **Done:** Guests see the seat / bots reason naming the host, then (once they're ready) "Waiting for Joe to get ready." or "Waiting for Margaret to start." No hint while their own Ready is the next step and nothing else blocks.
- [x] **2.4 Bots during voting.**
  - The server already allows `lobby:addBot` without a selected game. Only the client blocks it: the actions block only renders when a game is confirmed (`:328`).
  - Show *Add bot* while voting so a host on their own can fill seats first.
  - **Done:** The plan was wrong about the server: `RoomManager.addBot` refused with no game (`!room.gameRules?.supportsBots`). It now only refuses when the chosen game has `supportsBots: false` (test added). The client shows one quiet line under the player list for the host while voting: "Short on players? Bots can fill seats." + Add bot. It still sits below the nine ballot rows until Phase 3.2 moves players up. While voting, Add bot stops at the largest catalogue table (6) even though the room cap is 8.
- [x] **2.5 Add bot limits.**
  - Disable *Add bot* when the room is at `maxPlayers` or the bot limit (`MAX_BOTS = 4` in `RoomManager.ts`), and explain why inline ("Hearts seats 4").
  - Clear `botError` whenever the selected game or ballot round changes, since today it lingers after a re-vote.
  - Rewrite the server messages so they say what to do: "The room is full. Remove a bot or a player to make space."
  - **Done:** `MAX_BOTS` moved to `@parlor/game-types` so client and server share it. Disabled reasons: "Hearts seats 4, and every seat is taken." / "Rooms can have 4 bots at most. Invite someone for the next seat." / "No game here seats more than 6." `botError` now shows under the player list (next to the buttons that cause it) and clears when the selected game or ballot round changes. Server addBot messages rewritten (full, bot limit ×2, game in progress, game without bots); tests updated and added (rejections leave the room unchanged, a valid add afterwards succeeds). Join's "Room is full" was left alone.
- [x] **2.6 Host readiness.**
  - The host shouldn't need a separate "Ready" step, because pressing START already says they're ready.
  - Recommended change: `canStartGame` in `packages/multiplayer/src/RoomManager.ts` stops requiring the host to be ready, and the lobby hides the Ready button for the host.
  - Needs server tests: start succeeds when every non-host player is ready, and fails when any guest isn't.
  - **Done:** `canStartGame` requires every seat to be connected and every non-host seat ready. The host has no Ready button and no status chip ("Host" stays in the roles text). Tests in `lobbyHandlers.test.ts`: host never ready + guests ready starts; one guest not ready is rejected with the room unchanged, then starts once they ready; a ready guest who disconnects blocks start. E2E specs updated to stop clicking the host's Ready and to use "Add bot to seat N": hearts, spades, euchre, oh-hell, crazyEights, reconnect, gameOverSocket, smoke (not run here).

## Phase 3: Ballot redesign (P1 wall of options, P1 wrong leader)

Redesign the voting state. It should feel like pulling a box off the shelf, not filling in a form.

- [x] **3.1 Fix the "Leading" summary** (`:77-82`).
  - Today it filters out games the room can't play, so Hearts on 2 votes loses to Quixx on 1. Rank all games by votes and add the constraint: "Leading · Hearts (needs 1 more player)".
  - Ties: "Tied · Hearts, Quixx".
  - **Done:** All nine are ranked. Constraints read "(needs 1 more player)", "(too many players)" or "(no bots)". With no votes the line is empty (the explainer above it covers that); it is `aria-live="polite"` + `aria-atomic`, so it only speaks when the standing changes.
- [x] **3.2 Players before the ballot.** The player and seat list must be visible while voting:
  - Phone: compact avatars above the ballot.
  - Desktop: a side column.
  - Nobody should need to scroll past nine games to see who's in the room.
  - **Done:** Phone: a paper "player strip" above the ballot with overlapping seat-coloured avatars (`seatTone`, names in sr-only text and `title`), "3 players" and the host's Add bot, with the disabled reason / bot error under it. The full list (with remove-bot) still follows the ballot, minus its Add bot line, so bots can be removed while voting. Desktop (≥900px): the page opens to 920px with the ballot left and the full list in a sticky 320px side column; the lid's wordmark and Leave room spread to match and the code tiles stay 440px. The lobby now uses `seatTone`/`initial` from `@parlor/ui` instead of its own copy.
- [x] **3.3 Shelf-spine rows.** Each ballot row uses its game's catalogue colour (from 1.2) and shows its description and play time. Rows should be recognisable at a glance by colour, for kids and older relatives.
  - **Done:** The home page's spine tokens moved to shared `.spine-{shelf}` classes in `app.css` (home shelf unchanged, checked by computed colours). Each row is the spine block (name, "4 · 25–40m" chip, description clamped to two lines, "?" in the corner) and the whole block is the vote button. The footer only appears when there's a fit note, your vote or voters. A phone first view shows the strip, heading, explainer, standing and three rows above the host's Play bar.
- [x] **3.4 Collapse games the room can't play.**
  - Games the room has too many players for go into a muted group at the bottom: "Not for 6 players (3)". The group can be expanded.
  - Games that need more players stay in the main list, since a bot can fix that, but show "Needs 1 more player".
  - **Done:** Native `<details>` ("Not for 6 players (6)", drawn chevron), closed by default, holding one-line dashed linen rows with "Seats 4" / "Seats up to 5" and any votes. A crowded row stays a vote button only for someone whose vote is on it (so they can clear it); otherwise it's static with its "?".
- [x] **3.5 Who voted, not just how many.**
  - Show small seat-colour avatars of the voters on each row instead of "N votes". This needs `GameBallotSnapshot` (in `packages/game-types`) to include `votes: Record<playerId, gameId>`, which is fine in a private room.
  - Label each row's count for screen readers with the game name ("Hearts: 2 votes, Margaret and Joe").
  - Add a small acknowledgement when a vote arrives, honouring reduced motion.
  - **Done:** The ballot isn't in `packages/multiplayer`; it lives in `apps/parlor/src/lib/server/socketServer.ts`. `GameBallotSnapshot.votes: Partial<Record<playerId, gameId>>` is sent to every recipient, spectators included (stale votes are pruned first, as before); `myVote` stays per recipient. New test in `roomVoting.test.ts` asserts the exact snapshot host, two guests and a spectator receive, that clearing a vote removes the voter, and that the host can play a game nobody voted for; the migration test checks an expired seat's vote leaves `votes`. Rows show 26px voter avatars ringed in cream and a cream "Your vote" chip with a drawn SVG check (the "Voted ✓" glyph is gone). Each vote button has `aria-describedby` → "Hearts: 2 votes, Margaret and Joe. Needs 1 more player." New avatars pop in (0.32s overshoot), off under `prefers-reduced-motion`.
- [x] **3.6 One Confirm for the host.**
  - Remove the nine per-row Confirm buttons. The host gets a single bottom main button, "Play Hearts", tied to the leading game (or the host's own vote if there's a tie), plus a way to pick any other playable game, for example a long-press or a "Play this" button inside the rules modal.
  - Guests only ever see Vote.
  - This also removes most of the "what's the difference between Vote and Confirm" confusion.
  - **Done:** Per-row Confirm is gone. The host's PLAY HEARTS (the screen's one shouted action while voting) sits in a sticky bottom bar and follows the leader; a tie goes to the host's own vote if it's tied, else the first tied game the room fits. Disabled with a hint when nothing has votes ("Vote to pick a game.") or the leader can't be played ("Hearts seats 4. Remove a bot or vote for another game."); hints also explain ties ("Tied with Quixx. Your vote breaks the tie.") and short tables ("Hearts needs 1 more player. Invite someone or add a bot."). The rules sheet's footer gives the host Close / Vote / "Play this" (only for games the room fits); guests keep Close / Vote. `RulesModal` gained an optional outline `onsecondary`/`secondaryLabel`. The server's confirm handler needed no change (it already accepts any game the room fits).
- [x] **3.7 How the lobby works.** Add one short line under the ballot heading: "Tap to vote. Margaret picks the game." No tour, no modal.
  - **Done:** Guests: "Tap a game to vote. Margaret picks the game." Host: "Tap a game to vote, then play the winner." Spectators: "Margaret picks the game."

## Phase 4: Changing games safely (P2)

- [x] **4.1 "Vote for next game" → "Change game".**
  - Today one tap clears the confirmed game, even when everyone is ready.
  - The new flow reopens the ballot with the current game marked "Current" and leading by default, and the host can back out ("Keep Hearts").
  - Fix the label wrapping onto two lines on a phone in the green panel.
  - **Done:** Model: the server still clears `room.gameId` on reopen (so nothing can start mid-vote), but the new ballot remembers it as `currentGameId`, which is now on `GameBallotSnapshot`. A new `lobby:keepGame(roundId)` (host, seated, rate-limited, round-checked) puts that game back via `selectGame` and closes the ballot. In the UI the felt panel stays on top while the ballot is open: the current game's name, a line saying who is choosing, and for the host a "Keep Hearts" pill in the exact spot where "Change game" was, so undo is where the tap happened. The Hearts ballot row gets an outline "Current" tag (and "current game" in its screen-reader label). With no votes the standing reads "Leading · Hearts (current game)"; a vote for another game puts that game ahead; in a tie the host's own vote wins, then the current game. When the current game leads, the host's bottom button is a disabled PLAY ("Hearts stays unless another game takes the lead.") rather than a second Keep button. "Play this" on the current game from the rules sheet also keeps it. "Change game" (and "Keep Crazy Eights") are `white-space: nowrap` and fit one line at 390px.
- [x] **4.2 Readiness on reopen.** Decide whether reopening the ballot clears readiness, and say so in the UI. Test: reopen and then cancel leaves the room in exactly the state it was in before.
  - **Done:** Reopening doesn't touch readiness, and Keep restores the room exactly. Readiness is for a particular game, so when the room switches to a *different* game (confirm or select), every human seat is asked to get ready again (bots stay ready), via a new `RoomManager.clearReadiness`. The panel says so: host "Choosing again. Anyone ready stays ready if you keep it."; a ready guest "Margaret is choosing again. You stay ready if Hearts stays."; others "Margaret is choosing again. Hearts stays unless another game is played." Tests (`roomVoting.test.ts`): reopen → Keep leaves the room `toEqual` the confirmed snapshot (game, rules, maxPlayers, readiness, bot) with the ballot null for every recipient; guest/spectator reopen, guest/spectator Keep, Keep with a stale or non-string round, and Keep after it already closed are all rejected with the room unchanged; then a valid reopen + confirm of another game works and unreadies Host/Guest/Friend but not the bot; confirming the current game from a reopened ballot also restores the room exactly. `clearReadiness` has its own RoomManager test; `socketInputs.test.ts` fuzzes `lobby:keepGame` and `lobby:roomExists`.

## Phase 5: Address-bar links (P2)

- [x] **5.1 A pasted `/lobby/CODE` link with no session** currently shows "This lobby doesn't exist or has ended" while the room is live. Copy-link is fine because it uses `?join=`.
  - Fix: check whether the room exists. If it does, show the join-by-name prompt for that code, or redirect to `/?join=CODE`. Show not-found only when the room really is gone.
  - Needs a server check that doesn't reveal anything beyond what joining by code already reveals.
  - **Done:** New `lobby:roomExists(code, cb(exists, error?))` in `lobbyHandlers.ts`: yes/no only, spends the same room-lookup rate budget as join/spectate, emits nothing and joins no socket room (tests: live → true, case-insensitive; missing and malformed → false; no names in the reply, room unchanged, no broadcast; rate-limited → `false` + message, shared with join, refills). The lobby's not-found effect still waits for the connection and the reconnect handshake (a returning player is recognised there and never asked), then asks the server: a live room redirects (`replaceState`) to `/?join=CODE`, a gone room shows the old not-found page, and a failed check (offline, timeout, rate limit) shows "Couldn't open lobby CODE. Check your connection, then try again." with Try again, rather than claiming the room is gone. Redirect over an inline form because the home join card already has the filled code, the name field and "Watch as spectator"; it now focuses the name field and adds "Add your name to join room CODE." when `?join=` is set. E2E `lobbyLink.test.ts`: fresh context → join form → joins; same player reopening the link stays in the lobby; a bogus code is not found.

## Phase 6: Rules modal and sharing (minor)

- [x] **6.1 Rules modal on a phone.** Pin the footer (Close / Vote) so it doesn't scroll away. Add a line for player count and bots ("4 players · bots can fill seats"). Don't put the highlighted button on "Clear vote"; a voted state should read as plain toggled state.
  - **Done:** `RulesModal` footer is `position: sticky` at the bottom of the native dialog (paper fill, linen rule), so Esc, focus return and the focus trap are unchanged; on a phone the pills share the row and a third wraps full width. A Faded Ink line under the title comes from the catalogue ("4 players · bots can fill seats" / "… · no bots"). The props are now `onvote` + `voted` (a toggle: outline "Vote", or butter "Your vote" with a drawn check and `aria-pressed`, for host and guest alike) and `onplay`, labelled "Play Hearts" (sentence-case Deep Clay pill; the home shelf's reads "Play Quixx"). Title is "How to play Hearts"; section headings are sentence case. Guests no longer get a filled button at all.
- [x] **6.2 Rules jargon.** Add short inline explanations for trick-game terms ("led suit", "bags", "bowers") in the Hearts, Spades, Euchre and Oh Hell rules. These live in each game's meta or rules content.
  - **Done:** The rules live in `RulesModal.svelte`. Plain-language explanations where each term first appears: trick (all four), trump (Oh Hell, Euchre, Spades), led suit / follow suit, lead (Spades, Hearts), contract and bag (Spades), nil, penalty cards (Hearts: any heart or the queen of spades, matching `penalty()`), order up, bowers ("the two highest trumps"), makers and defenders (Euchre). No rule changed.
- [x] **6.3 QR code and native share.** `PRODUCT.md` promises a share link, a QR code and a room code.
  - Add `navigator.share` where the browser supports it, falling back to copy.
  - Add a "Show QR code" option, in a modal, for the shared-screen case.
  - Keep the header to one terracotta block (One Lid rule).
  - **Done:** The lid's link pill is "Share invite" (drawn share icon) where `navigator.share` exists, else "Copy invite link"; share sends title, text with the code, and `origin/?join=CODE`; AbortError is ignored, other failures copy. A second cream pill, "Show QR code", opens `QrModal` ("Scan to join"): an SVG QR drawn locally by `src/lib/qr.ts` from `qrcode-generator@2.0.4` (zero dependencies, error correction M, four-module quiet zone, espresso on paper, 360px wide / 298px at 390), the code in mustard tiles and "Scan with a phone camera to join." Both pills fit on one row at 390px; the lid stays 217px. Decoded with Chrome's BarcodeDetector to the exact invite URL. E2E `inviteQr.test.ts`; `roomVoting` / `gameOverSocket` use "Play Crazy Eights" / `Play ${game}` and check the guest's pressed "Your vote" and the fit line.

## Phase 7: Re-critique

- [x] **7.1** Run `/impeccable critique` on the lobby again and compare against 21/40. Then run `/impeccable polish` on whatever's left.
  - **Done:** the re-critique scored **28/40 (Good)**. The report is at `apps/parlor/.impeccable/critique/2026-11-27T17-25-23Z__src-routes-lobby-roomcode-page-svelte.md`. Polish hasn't been run yet; the remaining issues are below.
  - **Remaining issues:**
    - **[P1] Change game can keep a game the room can't seat.** With 6 players, it still shows "Leading · Hearts (current game)" and a live Keep Hearts (`leadSummary`, `playHint` and the Keep button ignore seat fit).
    - **[P1] Rules can't be opened once a game is confirmed.** The game panel needs a "?".
    - **[P2] A host alone sees nine "Needs 1 more player" notes** instead of an invite prompt.
    - **[P2] On a phone the ballot is about three screens long.** The leader is often out of view, and the summary has no vote counts.
    - **[P3] There's no "everyone's ready" moment,** and the Ready chips are hidden while the ballot is reopened.
  - **Decision needed (not a design issue):** reloading the host's tab hands the host role to a guest for good. This is the intended hand-off from core hardening 3.7, but nothing gives the role back when the host reconnects within the grace period.

## Phase 8: Re-critique follow-up (all five issues + host hand-off)

From the 7.1 re-critique (28/40). The user chose to fix all five issues and to keep today's host hand-off, adding a way to pass the host role on by hand.

- [x] **8.1 [P1] Change game respects seat count.**
  - If the room no longer fits the current game, it loses its default lead and its tie-break.
  - The standing line shows the real leader instead.
  - Keep becomes a disabled line explaining why, e.g. "Hearts seats 4. Remove 2 bots to keep it."
  - Code: `leadSummary`, `playHint` and the Keep button in the lobby page. If the server's `lobby:keepGame` doesn't already refuse a game the room can't seat, add that check with a test.
  - **Done:** a new `keepableGame` (the current game only while `canPlay` holds: not over its seat count, no bots it can't use; too few players still counts as keepable) drives the default lead, the tie-break, `playTarget` and `playKeeps`. With no votes the standing line reads "No votes yet" (Play's hint already says "Vote to pick a game."). The host's Keep pill is replaced by the panel line "Hearts seats 4. Remove 2 bots to keep it." ("…, and 5 people are here. Vote for another game." when bots alone can't fix it; "Hearts doesn't use bots. Remove them to keep it."); guests read "Margaret is choosing again. Hearts seats 4, so it can't stay as things are." The server already refused an over-seated keep; a Vitest test now covers it (rejected keep leaves the room and ballot unchanged, then removing two bots lets Keep restore Hearts with readiness intact). e2e covers six players and the reason.
- [x] **8.2 [P1] Rules from the confirmed game panel.** Add a cream "?" icon button on the green panel that opens `RulesModal`: Close only for guests, Close plus "Change game" for the host.
  - **Done:** a 44px cream "?" (`How to play Hearts`) sits beside Change game on the felt panel (alone at the right for guests). `RulesModal` gained an `onchange` prop rendering an outline "Change game" after Close, which closes the sheet and reopens the ballot. No vote or play button in this context. e2e covers both views.
- [x] **8.3 [P2] Invite first when the host is alone.**
  - While the host is the only player, show an invite prompt in place of the standing line: "Share the code so others can join. You can vote while you wait."
  - Hide the fit note on each row when every row's note is the same.
  - **Done:** with one seated player the standing line is "Share the code so others can join. You can vote while you wait." Row fit notes are hidden when every shelf game just needs more players (always true alone, where the notes differ only by count: the metadata chips already show it) or when every shelf row's note is identical; screen-reader row descriptions keep the note. The lid's share pills were not given extra emphasis: they're already the first thing on screen, a filled pill on the lid would break the "both pills are cream" rule, and the prompt points at them.
- [x] **8.4 [P2] Shorter ballot on phones.**
  - Pin the leading game above the list, or sort voted games to the top.
  - Cut descriptions to one line under 520px.
  - Add counts to the standing line, e.g. "Leading · Hearts, 2 of 3 votes".
  - **Done:** pinned, not sorted. Sorting would move rows whenever anyone else votes, so a row could slide under a finger mid-tap, and shelf order is how people find a game by colour. Under 520px a single leader's standing line becomes a compact status strip (paper, ink outline, like the player strip): a small spine swatch in the game's colour, the text and its voters' avatars. It is not a button. Descriptions clamp to one line under 520px. Counts: "Leading · Hearts, 2 of 3 votes (needs 1 more player)", "Leading · Booty Dice, 1 vote" (when it has every vote), "Tied · Quixx, Hearts, 1 vote each". Ties stay a plain line.
- [x] **8.5 [P3] The finish line.**
  - When everyone is ready, show an "Everyone's ready" line above START.
  - While the ballot is reopened and there's a current game, keep the Ready chips on player rows and a small check on the strip avatars.
  - **Done:** above START, when it is enabled, a quiet "Everyone's ready" in espresso Nunito 800 with a drawn check in a felt circle (no second shout; text stays ink per the Ink-Only rule). A ready guest whose wait is only on the host reads "Everyone's ready. Waiting for Margaret to start." On a reopened ballot the Ready / Not ready chips stay on player rows and ready non-host seats (bots included) get a 15px felt check badge on their strip avatar (", ready" in its screen-reader text).
- [x] **8.6 Pass the host role by hand.**
  - **Done:**
    - `lobby:transferHost` is host-only and rate-limited. It only works in the lobby; the game page has no player list, and the room comes back to the lobby when a game ends.
    - On success the room gets `lobby:hostChanged` and then `lobby:state`, because `canStart` can change once the host no longer needs Ready. The old host keeps their ready flag.
    - `MakeHostButton.svelte` shows on other connected humans' rows for the host, with a "Make Joe the host?" confirmation.
    - Tests: unit tests for every rejected case, real-socket tests, and the `hostTransfer` e2e.
  - The host keeps today's automatic hand-off on disconnect (core hardening 3.7). Add a host-only "Make host" action on each human player row.
  - New event `lobby:transferHost(playerId)`: host-only, target must be a connected, seated human, rate-limited. Emits `lobby:hostChanged`.
  - Server tests: a rejected transfer leaves the room unchanged, and a valid one still works afterwards.
  - The UI asks for confirmation before passing the role on.
- [x] **8.7 (Optional) The host gets the role back on a quick reconnect.** Choose one:
  - **Done, option (b):**
    - The automatic hand-off now waits `hostGraceMs`: 10s by default, and never longer than the seat's own grace.
    - Reconnecting, leaving, seat expiry, room teardown and a manual transfer all cancel the timer. Seat expiry does its own single reassignment.
    - While the window is open, a guest who reconnects or joins does not take the role.
    - There are 13 fake-timer tests, and `roomVoting.test.ts` now uses `hostGraceMs` 100.
  - (a) If the original host reconnects within the grace window, they become host again, unless the new host has already done something as host. Or:
  - (b) Wait about 10 seconds after the host disconnects before handing the role on.
  - Either needs server tests that include a host action racing the reconnect.

## Phase 9: Third-critique follow-up (29/40)

From the critique at `apps/parlor/.impeccable/critique/2026-11-27T20-03-47Z__src-routes-lobby-roomcode-page-svelte.md`. The user chose every item, with the three P1s together, and to keep guest Ready but make it clear.

- [x] **9.1 [P1] Invite first when the host is alone.** While the host is the only player, the bottom bar's main button is "Share invite" ("Copy invite link" where the browser has no share sheet), with "Show QR code" beside it. PLAY comes back once a second player joins. Keep the One Lid and Shout Once rules: this button is the screen's one shouted action.
  - Done: while voting and on a confirmed game (in place of START), a lone host's bar shows SHARE INVITE / COPY INVITE LINK (one `shareInvite()` shared with the lid pill) plus an outline "QR code" pill (named "Show QR code") beside it; a copy failure shows under whichever button was used. A bot counts as a second player, so the invite line now reads "…or add a bot." Bot-room e2e specs add a bot from the strip before PLAY.
- [x] **9.2 [P1] Make Ready unambiguous.**
  - The guest's button becomes a pressed toggle: "Ready" with a drawn check and `aria-pressed`, where tapping again undoes it.
  - The waiting state on rows is plain Faded Ink text ("Not ready yet"), not an outlined pill, so it never looks tappable.
  - Ready stays felt.
  - Done: one `aria-pressed` button: shouted READY unpressed; pressed it turns felt with a drawn check and sentence-case "Ready", with "Tap again if you're not ready." (Click on a mouse) below, linked by `aria-describedby`. Rows read plain Faded Ink "Not ready yet". e2e selectors use `pressed`.
- [x] **9.3 [P1] Host hand-off: room on the row, and everyone is told.**
  - **Done:**
    - A per-row "Options for Joe" button (44px, drawn dots icon) opens a small menu with "Make Joe the host", which leads to the existing confirmation (`PlayerActions.svelte`; `MakeHostButton.svelte` removed). It's a button rather than a tappable row: rows aren't interactive anywhere else, and bot rows already carry a remove button.
    - Short names now fit in the 320px column. A 20-character name still truncates next to a status chip.
    - `lobby:hostChanged` gains an optional reason (`transfer` / `handoff` / `left`). `RoomToast.svelte`, mounted in `+layout.svelte`, says "Margaret made Joe the host", "You're the host now", "Joe is the host while Margaret is away" or "Margaret left. Joe is the host now".
    - The toast is always-mounted polite live region at the top, disappears after 4s, and ignores taps.
  - Move "Make host" off the row into a tap-a-player sheet or per-row menu (choose one and explain why), so names aren't cut down in the 320px desktop column.
  - On `lobby:hostChanged`, show a short toast that screen readers also announce: "Margaret made Joe the host" to everyone, "You're the host now" to Joe. The delayed hand-off says "Joe is the host while Margaret reconnects".
- [x] **9.4 [P2] Voters stay visible on rows of the same colour.** Ring voter avatars in espresso, or put them on a paper chip, when their seat colour matches the row (mustard on Crazy Eights, felt on Quixx).
  - Done: voters always sit on a paper chip (1.5px ink outline), each a 22px seat-coloured coin with a 1.5px ink ring; checked all four seat tones on all five spine colours. The pinned leader strip uses the coins without the chip.
- [x] **9.5 [P2] Warn before replacing the current game.** On a reopened ballot, when PLAY would start a game other than the current one while people are ready, the hint says so ("Everyone gets ready again for Quixx.").
  - Done: appended to the PLAY hint when PLAY is enabled, the target isn't the current game and any guest is ready. A ready guest's panel line reads "Margaret is choosing again. If Crazy Eights is played, you'll get ready again." while a single playable leader isn't the current game. e2e covered.
- [x] **9.6 [P2] Confirm Leave room.** "Leave Margaret's room? You can rejoin with the code." The host's version also says the host role will pass to someone else. Used in the lobby and the game page.
  - **Done:**
    - `LeaveRoomButton.svelte` asks first. Guests see "Leave Margaret's room? You can rejoin with the code CODE." The host sees "Joe will become the host", or "No one else is here, so the room closes."
    - Spectators leave without a confirm.
    - New e2e specs: `hostNotice`, `leaveConfirm`. `hostTransfer.test.ts` (unit) widened its host window to 1.5s, because the 300ms one raced when the whole suite ran in parallel.
- [x] **9.7 [P3] Phone taglines.** Add a short `tagline` per game to the catalogue, and use it on phone rows instead of cutting the description mid-sentence.
  - Done: `tagline` is a required field on `CatalogGame` in `catalog.ts` (lobby presentation, like `shelf`, so `GameMeta` and the game packages are untouched); 29–37 characters each. Under 520px the row shows the tagline and hides the description (no clamp).
- [x] **9.8 Minor fixes:**
  - "Bot Alice · Bot" drops the repeated role.
  - Hide "Short on players? Bots can fill seats." when nothing more fits.
  - Turn "No game here seats more than 6." into a next step.
  - Hide a disabled Add bot when every seat is taken.
  - Close the blank gap above Players on a phone while voting.
  - Don't repeat "Change game" in the host's rules sheet.
  - Show the failed code on the not-found page, with a field to retype it.
  - Use "Tap" on touch devices and "Click" otherwise, or neutral wording.
  - Keep the desktop layout steady between voting and a confirmed game (no snap from two columns to one).
  - Make the vote summary announce only when the leader changes, not on every vote.
  - Make keyboard focus look different from the "your vote" ring.
  - Done: "Bot" role (and ", bot" in the strip's label) hidden when the name starts with "Bot"; at the seat cap the voting Add bot (strip and side line) is hidden and the reason is a next step ("That's a full table: no game here seats more than 6. Remove a bot to make room for a friend."); "Short on players?" hidden whenever Add bot is off; a confirmed game's full table hides Add bot; Change game removed from the rules sheet (the `onchange` prop is gone); not-found reads "There's no room QQQQQQ." with a prefilled code field + JOIN that re-checks the code (`/?join=` on success, an inline error otherwise) and an "Or start a new room" link; "Tap"/"Click" from `(hover: hover) and (pointer: fine)`; the confirmed state keeps the 920px two columns at ≥900px (panel with description + START left, players right; the lid stays wide too); standing line no longer `aria-live`, a separate sr-only region says "Quixx is leading." / "Tied: …" only when the leader set changes; ballot rows focus with a 3px Deep Clay ring offset 4px. The phone gap above Players was the sticky bar's empty slot in full-page screenshots; viewport shots show no gap, so no change.

## Fourth-critique follow-up

The critique at `apps/parlor/.impeccable/critique/2026-11-27T21-10-15Z__src-routes-lobby-roomcode-page-svelte.md` scored 28/40. The trend is 21 → 28 → 29 → 28. Each run uses a fresh, unanchored reviewer, so ±1 is noise. None of phase 9's P1s came back. The user initially deferred these findings and later asked to implement the five prioritized items. The minor notes and open questions below remain deferred.

**Decision: what voting is for.** Voting is a way to *suggest* a game. It's an optional step that helps the host choose, not a democracy, and the host's pick is final. Don't turn it into majority rule. Future copy and UI should frame it that way ("Suggest a game", "Margaret picks"), and Keep overriding the leader is expected. Guests should be told plainly rather than left to discover it.

- [x] **[P1] Join page from a pasted link.**
  - The problem: `/lobby/CODE` sends a new browser to `/?join=CODE`, the full home page. Below the join card sit "Or start a new room", Create a room and nine "Start game" buttons, so a relative can start their own room by mistake. The card never says whose room it is.
  - Done: the invite view shows the host and human player count from the rate-limited room lookup. Change unlocks the code, and “Not what you meant?” offers spectating and a link back to the full home page.
  - The idea: when `?join` is present, show a focused screen instead: "Join Margaret's room · 3 people here", the code read-only with "Change", the name field and JOIN. Put the shelf and spectating behind "Not what you meant?" This lives in `apps/parlor/src/routes/+page.svelte`, and may need `lobby:roomExists` to return the host's name and player count. Check that doesn't reveal more than joining by code already does.
- [x] **[P2] Phone chrome.**
  - The header (code tiles and two buttons) is about 215px for everyone in every state.
  - A lone host gets the invite controls twice: header buttons plus a two-row bar.
  - A guest's own vote was usually below the fold.
  - Done: the phone header uses a one-line code and a single Invite sheet with QR and share or copy. A lone host uses the existing bottom bar. The ballot summary shows the viewer’s vote.
  - The idea:
    - Shrink the header to a one-line code with a single "Invite" button (opening share and QR) once 2 or more people are seated, and for guests.
    - Keep only one set of invite controls when the host is alone.
    - Show "Your vote: Hearts" in the standing strip.
- [x] **[P2] Keep overriding the leader.** The current panel credits the leading suggestions, the button reads “Keep [game] anyway,” and guests receive a toast. This is allowed by the decision above, but it's currently silent. The idea: label it "Keep Hearts anyway" when another game leads, add a panel line ("Joe and Ana suggested Crazy Eights"), and send guests a toast, "Margaret kept Hearts", reusing `RoomToast`.
- [x] **[P2] Game colour on the panel.**
  - The problem: the confirmed and current-game panel is always felt, so Hearts, Booty Dice and Spades turn green. That breaks the Collection Rule's one fixed colour per game.
  - Done: both panels use the catalogue’s shelf colours, including the foreground for light spines.
  - The idea: paint the panel with the game's `spine-{shelf}` class, and keep felt for Ready.
- [x] **[P3] Copy and shorthand.**
  - Done: the copy explains that suggestions are optional and reversible and the host picks. The metadata spells out players and minutes, the play time stays together, and the folded group says “Games with too few seats.”
  - Write the chips out as "4 players · 25–40 min".
  - Rename "Not for 6 players (6)".
  - Keep the panel's play time on one line at 390px (it wraps "15–30 / min").
  - Tell guests that tapping their pick again takes the vote back, and that the host picks. Under the decision above, that means "Margaret picks", not "breaks ties".
- **Minor notes:**
  - The Kings Corner linen row looks like the dashed linen "doesn't fit" rows.
  - About half the desktop screen is empty below a confirmed lobby.
  - After a hand-off, the old host isn't hinted to ready up, and the new host isn't told "You start the game now".
  - The host can't remove a human player (a duplicate join or a stranger with the link); the "…" menu has only Make host.
  - The host-change toast covers the wordmark and "Leave room" on phones for 4s; taps still go through.
  - The design-system type scale is missing 0.9375rem, which is used in 10 places, so the detector flags it.
- **Open questions from the critique:**
  - Should the big room code shrink once the table is full?
  - Should the lobby show only the 3 best-fitting games, with "More games" behind them?

---

## Fifth-critique follow-up (27/40, 2026-11-29)

Critique: `apps/parlor/.impeccable/critique/2026-11-29T19-20-46Z__src-routes-lobby-roomcode-page-svelte.md`. Order agreed with the user: one commit per item, each green on CI.

1. **Host decides (P1).** **Done:** the host's ballot entry is their pick, not a vote: PLAY follows it, and only falls back to the most-suggested game when the host hasn't picked. Tallies, the standing line, voter coins and the "Keep X anyway" note count guests' suggestions only. Copy: "Pick a game" / "Suggest a game" / "Choosing a game" (spectators); rows are "Pick X" / "Suggest X"; "Your pick" / "You suggested" chips; guests see "Margaret's pick: X" and a "Margaret's pick" tag on the row. The host's rules sheet drops its vote toggle (Play is there); a guest's reads "Suggest" / "You suggested". The shared screen counts suggestions too. No protocol change.
2. **Stable table (P1).** **Done:** the server deals the table (`pickTableGames`) the first time a round's ballot is published and keeps it on the ballot (`GameBallotSnapshot.table`), so it holds still as people join and leave; the lobby adds suggestions after it (`tableFromDeal`). A row the room outgrows stays, crowded, with its "Seats 4" note. A host on their own is dealt games for two or more. Seat colours: `LobbyPlayer.tone` is the lowest colour nobody in the room is using, given at join and kept; the lobby and shared screen use it. Deferral: game boards still colour by seat position, which matches `tone` until someone leaves mid-evening.
3. **Start anyway (P2).** **Done:** guest Ready stays. When the only thing between the host and START is someone's Ready (seats, bots and connections all fine), a quiet outline "Start anyway" pill appears under the waiting line after 8s and goes again if they ready up. It sends `lobby:startAnyway` (host only), which runs the usual start checks minus readiness (`canStartGame(code, { waitForReady: false })`); someone away still blocks. Closes the LOBBY-PLAN open question on guest Ready.
4. **Legibility (P2).** **Done:** row descriptions 16px (were 13px) with 14px phone taglines and 13px meta chips; the wide-screen lid shows the code as mustard letter tiles (the phone lid keeps the compact pill); the QR sheet's tile grid fits the code's real length (it assumed six); the phone strip names a table of two to four by first name ("Margaret, Joe and Grandma"); the confirmed panel shows the tagline on phones, and its bare "?" is now a labelled "How to play" pill beside "Change game" on one row under the details (so they no longer wrap); rules text is 16px and run-on card/scoring paragraphs (Love Letter, Sushi Go, …) are one-per-line lists.
5. **Desktop and minor layout.** **Done:** on a wide screen tonight's game's rules sit inline under START in an outlined paper box while the table gets ready (the rules body is now `RulesContent.svelte`, shared with the sheet); "Find another game" counts the whole shelf so it doesn't change as people join; a reopened ballot whose target is the current game shows the hint and the panel's Keep, without a disabled PLAY beside it; room notices sit just under the lobby lid (`--room-toast-top`), not over Leave room; long player names wrap instead of truncating. Panel meta wrap was fixed in 4; the rules sheet is down to two buttons since 1 (the host's vote toggle went). Left as is: the sticky play bar overlapping rows while scrolling (it is sticky by design, and the last rows clear it at the end of the list), and the new host's "Choosing again" panel after a hand-off (it is accurate: they are now the one choosing).
6. **Game colours.** **Done:** each game keeps its one fixed colour (pieces, spine, row), but with five colours over 29 games a colour is a look, not a name. The table deal now keeps neighbouring rows in different colours whenever the dealt games allow (`spreadColours` in `table.ts`, which takes the colour with the most picks left so none is stranded), and the Collection Rule in DESIGN.md says so. Suggestions added after the deal can still sit beside a same-coloured row.
7. **Polish.** **Done:** three documented sizes became DESIGN.md tokens (`row-name` 21px Nunito 900, `code-input` 26px, `button-secondary` 15px DM Sans 700 for sheet and menu pills); the rest snapped to the ramp (strip and open-seat avatars 16px, the rules fit line 16px, the sheet title 24px, the wide panel name 30px, the narrow-phone wordmark 17px, voter coins 13px, rules notes 14px and dice/combo items 16px). The detector now reports only the documented vote-landing pop and the 5px row swatch. Also: the Find sheet tells the host to pick rather than suggest, and rules lists show their markers again (Tailwind's reset had removed them).

## Log

| Date | Phase | Change | Commit / PR |
|---|---|---|---|
| 2026-11-27 | — | Critique run (21/40); plan written | — |
| 2026-11-27 | 1 | Quick fixes: touch-safe pill states, shared game catalogue with fixed shelf colours, player-count copy, sentence-case labels, GamePicker removed, 44px header targets, 20-char name limit shared with the server | uncommitted |
| 2026-11-27 | 2 | Seats and the start hint: open-seat rows with per-seat Add bot, "N of M" count, "Room for N more", seat-first start hint and guest copy naming the host, Add bot while voting (server now allows it), Add bot limits with inline reasons, rewritten addBot errors, host no longer needs Ready | uncommitted |
| 2026-11-27 | 3 | Ballot redesign: every game ranked with its constraint, player strip (phone) / side column (desktop), shelf-spine vote rows with shared spine classes, crowded games folded away, voter avatars from a new `votes` map on the ballot snapshot (server + test), one host PLAY button on the leader plus "Play this" in the rules sheet, one-line explainer; e2e moved off per-row Confirm | uncommitted |
| 2026-11-27 | 4 | Changing games safely: "Change game" keeps the confirmed game as the reopened ballot's `currentGameId` (Current tag, leads by default, felt panel with Keep for the host, "choosing again" line for guests); new `lobby:keepGame` restores the room exactly; readiness kept on reopen, cleared (humans only) when a different game is chosen via `RoomManager.clearReadiness`; server + e2e tests | uncommitted |
| 2026-11-27 | 5 | Address-bar links: `lobby:roomExists` (yes/no, lookup rate budget, tests); a pasted `/lobby/CODE` for a live room redirects to `/?join=CODE` (name field focused, "Add your name to join room CODE."), not-found only when the room is gone, a separate "couldn't open" state when the check fails; `lobbyLink` e2e | uncommitted |
| 2026-11-27 | 6 | Rules sheet and sharing: pinned rules footer, fit line ("4 players · bots can fill seats"), vote toggle ("Your vote", `aria-pressed`) instead of a filled Clear vote, "Play Hearts", sentence-case rule headings, plain-language trick jargon in Hearts/Spades/Euchre/Oh Hell; lid "Share invite" (native share, copy fallback) and "Show QR code" sheet with a locally drawn QR (`qrcode-generator`); `inviteQr` e2e | uncommitted |
| 2026-11-27 | 7 | Re-critique: 28/40, up from 21/40; remaining issues listed under 7.1 | uncommitted |
| 2026-11-27 | 8 (8.1–8.5) | Seat-aware Keep (current game loses lead/tie-break when the room outgrows it, Keep replaced by the reason, server keep test), "?" rules on the confirmed panel with host "Change game" in the sheet, invite-first standing line for a lone host and suppressed identical fit notes, pinned leader strip + one-line descriptions on phones and vote counts in the standing line, "Everyone's ready" above START and Ready chips/strip checks on a reopened ballot; e2e for 8.1/8.2 | uncommitted |
| 2026-11-27 | 8 (8.6–8.7) | `lobby:transferHost` with a "Make host" button and confirmation on player rows; the host hand-off on disconnect now waits 10s (`hostGraceMs`), so a quick reload keeps the role; unit, real-socket and e2e tests | uncommitted |
| 2026-11-27 | — | Polish pass: phone player strip capped at five tokens ("+N"), ready checks moved to the visible side; third critique 29/40, Phase 9 planned | uncommitted |
| 2026-11-27 | 9 (page items) | Lone host's bar shares the invite (with QR) instead of PLAY/START; guest Ready is a pressed toggle with undo hint, rows say "Not ready yet"; voters on a paper chip with ink-ringed coins; "Everyone gets ready again for X." on a reopened ballot; phone taglines in the catalogue; 9.8 minor fixes (bot role, full-table Add bot, rules sheet without Change game, not-found retry field, Tap/Click, two-column confirmed desktop, leader-only live region, Deep Clay focus ring); e2e updated (roomVoting, lobbyLink, inviteQr, crazyEights, bot-room specs) | uncommitted |
| 2026-11-27 | 9 (9.3, 9.6) | Per-row player options with Make host, host-change toasts with a reason on `lobby:hostChanged`, Leave room confirmation; merged with the page items, e2e 27/27 | uncommitted |
| 2026-11-27 | — | Fourth critique 28/40 (trend 21 → 28 → 29 → 28); findings and the voting decision recorded as an unscheduled backlog; stopping here for now | — |
| 2026-11-29 | 5.1 | Fifth critique 27/40; host picks and guests suggest (PLAY follows the host's pick, tallies count suggestions only) | committed |
| 2026-11-29 | 5.2 | Server-dealt table held for the round; stable seat colours (`tone`) in the lobby and shared screen | committed |
| 2026-11-29 | 5.3 | "Start anyway" for the host after 8s when only a Ready is missing (`lobby:startAnyway`) | committed |
| 2026-11-29 | 5.4 | Legibility: 16px row text, lid code tiles on wide screens, names in the phone strip, tagline and labelled How to play on the panel, rules lists | committed |
| 2026-11-29 | 5.5 | Inline rules on wide confirmed lobby, stable Find count, single Keep, toast under the lid, wrapping names | committed |
| 2026-11-29 | 5.6 | Table deal keeps neighbouring rows in different colours; Collection Rule says colour is a look, not a name | committed |
| 2026-11-29 | 5.7 | Polish: type tokens for row names, code input and secondary pills; sizes snapped to the ramp; host-aware sheet copy; rules list markers | committed |

## Notes

- Detector advisories in `RulesModal.svelte` (`#B8372B`, `#2F5C8A`) may be deliberate suit or team colours. Check before "fixing" them, and if they stay, record them as tokens in DESIGN.md.
- Open question from the critique, decided 2026-11-29: guest Ready stays, and the host gets "Start anyway" after a short wait (fifth-critique item 3).
- Phase 1 deferrals: the standalone game apps' own `JoinForm.svelte` inputs still hard-code `maxlength="20"` (matches the server, but could import `PLAYER_NAME_MAX_LENGTH`). The "Voted ✓" label uses a Unicode glyph as an icon (craft floor); replace it during the Phase 3 ballot redesign. The trick-taking boards could set `--card-back` to their new shelf colour (design-full says a game's colour shows on its pieces); not done here. The design-full shelf spec says the solid shelf button reads "Start a room"; the UI says "Start game" — pick one. The `startHint` copy ("Need at least 2 players", "ready up") is left for Phase 2.
- Phase 2 deferrals: the voting-time Add bot line still sits under the whole ballot (Phase 3.2 moves the player list up). The plan's "reminder to share the code" on open seats was left to the hint ("Invite 1 more…"); a per-row Copy link could follow with 6.3's share work. Guests now see a "Not ready" chip on their row and a "Not ready" button below; the button could read "I'm not ready" or "Cancel ready" if that confuses anyone. While voting the client caps Add bot at 6 (largest game) but the server room cap is still 8. The bot-name pool and `MAX_BOTS` are both 4; a human named "Bot Alice" shrinks the pool and the handler's message still says 4. `joinRoom`'s "Room is full" / "Game already in progress" weren't rewritten. The open question above (does Ready exist at all for guests?) is still open; the host side is settled.
- Phase 3 deferrals: the rules sheet footer is still not pinned on a phone (6.1), and while the host's Vote there is an outline button beside the Deep Clay "Play this", a guest's Vote / Clear vote is still the filled button (6.1's "don't highlight Clear vote" is untouched). "Play this" doesn't name the game; with Close and Vote it fits one row at 390px. Descriptions are clamped to two lines in the ballot (the rules sheet has the rest). The strip's avatars wrap to a second line above about seven players at 390px. While voting on a wide screen, the side column still shows "Short on players? Bots can fill seats." when the room is at the six-seat voting cap (the disabled reason sits under it; Phase 2 copy). Voter avatars also pop on the ballot's first render (they're keyed per player, so not on later re-renders). The leading row has no marker of its own; the standing line and the Play button name it.
- Phase 4 deferrals: the host's bottom PLAY is disabled while the current game leads (Keep lives on the panel), so the "leading by default" game is played by Keep, not PLAY; if that reads oddly, the alternative is a PLAY bar that says KEEP HEARTS and no panel pill. If more people join during a reopened ballot than the current game seats, Keep fails with "Hearts seats 4. Remove a bot or play another game." (shown in the action-error line at the bottom, not next to Keep). Readiness chips are hidden while the ballot is open, so ready guests learn they're still ready only from the panel line. Clearing readiness on a different game also applies to a direct `lobby:selectGame('<id>')` (no UI path uses it today).
- Phase 5 deferrals: the redirect happens client-side after the socket connects, so for a moment a pasted link shows the lobby shell (lid, code tiles, "Loading game choices…") before landing on the join form. A pasted link to a room that is mid-game goes to the join form too, where Join answers "Game already in progress" and Watch works; the form could say so up front, but that would need the room status, which the check deliberately doesn't reveal. The home `?join=` card doesn't re-check the code itself.
- Phase 6 deferrals: the QR sheet and share use `window.location.origin`, so on a LAN dev address the QR points at that address (correct for local play, but a reverse proxy with a different public origin would need a configured base URL). `navigator.share` is only checked for existence, not `canShare({ url })`. The share label was checked with a stubbed `navigator.share` (headless Chromium has none); a real phone share sheet was not tried. The QR sheet's lone Close sits at the right on a phone (could go full width). The rules sheet still closes after a vote (the toggle state is seen on reopening and on the ballot row). The rules content for non-trick games is untouched apart from sentence-case headings (e.g. Quixx still says "Phase 1 — White sum" and uses colour dots `#B8372B` / `#2F5C8A`, see the first note). On the home page the sheet's "Play Quixx" opens Start a room, while the shelf pill says "Start game"; the Phase 1 naming question still stands.
- Phase 8 (8.1–8.5) deferrals: the server's `lobby:keepGame` refuses an over-seated room but not bots in a game without bot support (every catalogue game supports bots today, so it couldn't be tested; start is still blocked by `canStartGame`). The pinned leader strip shows only for a single leader; ties stay a plain line. The strip's ready checks overlap the next avatar slightly at the strip's -8px stacking. "No votes yet" is the standing line for a reopened ballot whose current game no longer fits. The lid share pills got no extra emphasis for a lone host (see 8.3). While the e2e suite ran, a stale `pnpm dev` from this checkout on port 3010 (started 12:20) was stopped.
- Phase 9 (page items) deferrals: 9.3 and 9.6 are being done separately. The lone-host invite bar was checked with a stubbed `navigator.share`, not a real phone share sheet. The QR pill in the bar reads "QR code" (accessible name "Show QR code") so it fits beside SHARE INVITE at 390px; COPY INVITE LINK on a narrow screen without a share sheet wraps the pill to its own row. The not-found retry depends on `lobby:roomExists` and its lookup budget, so many retries in a row read "Couldn't check that code." The confirmed two-column desktop leaves the left column short (panel + START) when the player list is long. `hearts.test.ts` now waits for the game URL before opening the rules (it raced the lobby panel's own "How to play Hearts"). One unrepeatable flake seen once in `crazyEights.test.ts` (spectator landed on `/?join=` after leaving); it passed on every other run.
