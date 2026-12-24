# Game Discovery Plan

Started: 2026-11-27. Why: the shelf is about to grow well past today's nine games, and a single fixed-order grid (home) and list (lobby) stop working somewhere around a dozen.

Scope agreed with the user: **chips + search inline on both the home shelf and the lobby ballot, plus a full browse page.** Filters: player count, length, type, difficulty, teams.

## Decisions

- **Structured metadata, not tags.** `GameMeta` carries `kind` (one of `GAME_KINDS`), `weight` (light / medium / heavy), `format` (individual / teams / coop) and `minutes: { min, max }`. `tags` are only search keywords (mechanisms, themes) and must not repeat the structured fields; `discovery.test.ts` enforces it. Labels live in `apps/parlor/src/lib/games/discovery.ts`, not the game packages.
- **One discovery module.** Filtering, search ranking, facet counts, sort and URL state are pure functions in `discovery.ts`, shared by every surface, so "a quick card game for 5" means the same thing everywhere.
- **Length buckets use the middle of the range**: quick < 20 min, medium 20–30, long > 30. A "15–30" game is medium, not both quick and long.
- **Type chips are OR, every other facet is AND.** "Cards or dice, for 4, easy to learn."
- **Facet counts ignore the facet's own selection**, so choosing "Cards" doesn't make "Dice" read 0. Options that would empty the list are dimmed, not hidden, so chips never move under a finger.
- **Search** is prefix-per-word, every word must match, case/accent/apostrophe-insensitive ("liars" finds Liar's Dice, "card" finds every card game). Name hits outrank tags/kind, which outrank description.
- **URL is the state on home and browse** (`?q=&players=&type=&length=&level=&play=&sort=`), so filters survive back/forward and can be shared ("here's what we could play"). Junk params are dropped, never thrown.
- **The lobby's filters are per-viewer and never shared.** Voting is a suggestion and the host's pick is final; one guest narrowing their own list mustn't change anyone else's view.
- **The lobby ballot is a short shared table, not the catalogue** (revised 2026-11-28, see Phase 5): the current game, suggestions and this room's history are always on it, capped around 8; the full shelf lives in a private "Find another game" sheet. Rows keep a stable order (LOBBY-PLAN 3.x: no reordering under a finger).
- **Player count in the lobby is pre-answered, never a hidden filter** (revised 2026-11-28). The sheet's "How many of you?" defaults to "N or more" so games bots can fill stay visible; "Just the N of us" narrows to games that seat the room as it is. The "too few seats" fold stays for games the room is too big for.

## Workflow

Same as LOBBY-PLAN: one PR-sized phase at a time, agents never commit, UI phases run `/impeccable` against the target and follow DESIGN.md (One Lid, Deep Clay, Shout Once, No-Eyebrow, Ink Outline, sentence case). Verify with `pnpm check`, `pnpm lint`, `pnpm test`, and Playwright screenshots at 390×844 and 1440×900 on a fresh `pnpm dev --port 3020`. Tick boxes and add a log row after each phase.

---

## Phase 1: Metadata and discovery module ✅

- [x] `GAME_KINDS`, `GAME_WEIGHTS`, `GAME_FORMATS` and the new `GameMeta` fields in `@parlor/game-types`; `estimatedMinutes` string replaced by `minutes: { min, max }`.
- [x] All nine games migrated. Tags cleaned to keywords (e.g. Spades: trick-taking, bidding, partners, classic).
- [x] `apps/parlor/src/lib/games/discovery.ts`: `filterGames`, `searchScore`, `facetCounts`, `lengthOf`, `playerOptions` / `kindsInUse` / …, `filtersFromParams` / `filtersToParams`, labels.
- [x] `discovery.test.ts`: real catalogue + a synthetic 40-game shelf (facet counts must agree with filtering for every option).
- [x] Home card's tag line now reads from the structured fields ("Cards · Some strategy · Teams").
- [x] `docs/ADDING_GAMES.md` meta section updated.

## Phases 2 + 3: "Ask the table" filters and the browse page (`/games`) ✅

Direction chosen 2026-11-28 from an impeccable decision round (three layouts sketched, desktop and phone): **Ask the table**. The filters are the host's questions, not a facet sidebar. Contract: `apps/parlor/.impeccable/surfaces/src-routes-games-page-svelte.md`. User picks: labelled rows on phones (every option visible), no counts on chips (empty options dimmed instead).

- [x] `lib/components/discovery/GameFilters.svelte`: the question sheet. "How many of you?" as mustard room-code tiles + Any; "How long have you got?"; "Cards or dice?" (becomes "What kind of game?" once there are 3+ kinds); "More: strategy, teams" disclosure for "How much to learn?" and "Teams or free-for-all?". Questions and options only appear when some game uses them. Toggle buttons with `aria-pressed`; tapping the current answer clears it; options that would empty the list get a dashed Faded Ink outline and text ("(none fit)" for screen readers) but still tappable. "Start over" when anything is set. Controlled: `filters` + `onchange`.
- [x] Search lives in the page's lid, not the component (the lobby will want its own placement).
- [x] `/games`: lid (wordmark → home, "Find a game", search), the sheet overlapping the lid, "N games fit" (polite live region) + sort select, home shelf blocks two-up (one on phones). URL is the state via `replaceState` (no history entry per tap; a deliberate change from the original pushState idea). Phone and desktop: once the sheet scrolls away a sticky bar shows "5 games fit · 4 players · 20–30 min" with Change (scrolls back, focuses the sheet).
- [x] Empty state: dashed linen box, "Try loosening one answer" with one pill per answer that would bring games back, and their count ("Any number of players · 2 games"), then Start over.
- [x] Extracted `GameCard.svelte` and `CreateRoomDialog.svelte` from the home page (home now uses both; behaviour unchanged, smoke e2e passes). Home shelf links to `/games` ("Browse all 9 games").
- [x] `filterSummary()` in `discovery.ts` (+ test). E2E `e2e/browseGames.test.ts`: link from home, answers narrow + URL, tap-to-clear, search, Start over, deep link + empty state, Start game → dialog.
- Open from the finish review (not material): no motion when answers narrow the results (e.g. `animate:flip`), and the count isn't staged against the tiles.
- Not done from the old phase 3 list: grouping results under kind headings (the shelf order already clusters them and the sketch didn't group; revisit past ~15 games).

## Phase 4: Home shelf

- [ ] Compact `GameFilters` above the grid: search + players + length + type chips.
- [ ] Up to 12 games, show them all. Past 12, show the first 8 (shelf order, or "New" first once Phase 6 lands) and a "Browse all N games" link to `/games` carrying the current filters. Any active filter or query shows the full filtered result instead of the 8.
- [ ] Keep the join sheet first and unchanged; filters must not push the shelf heading below the fold on a phone any more than today.

## Phase 5: Lobby ballot — a short list on the table, the whole shelf in a sheet ✅

Revised 2026-11-28. The original plan (filters above the full list) doesn't hold: the seat filter barely narrows the list (at 4 players 28 of 29 games fit, at 6 about 16), so filters over a 28-row list still mean everyone scrolls, and every guest sees a different subset of the shared vote. At 50 games it is ~45 rows. Instead the ballot splits in two:

**The table** (shared, everyone sees the same rows, capped at ~8 whatever the catalogue size). Rows, in this order, de-duplicated:
- The game just played isn't a row: it's the existing current-game panel above the ballot ("Just played", Keep Hearts), so playing it again stays one tap.
1. Every game someone has suggested, with voter dots as today. Suggestions never fall off while they have a vote.
2. Games played earlier in this room ("Played 2×"), most recent first.
3. Fill picks ("Or try one of these") that seat the room as it is (no surprise "needs a bot" rows on the shared list; those are a tap away in the sheet), varied across kinds, stable for the round (seeded by `roundId`) so rows never shuffle under a finger.

**Find another game** (per-viewer, private): a button under the table opens the browse sheet, the `GameFilters` "Ask the table" questions plus search. "How many of you?" moves under More questions and is answered from the room, as a two-way choice rather than a hidden prefilter (example: a room of 3):
  - **"3 or more"** (default): every game the room could play, including ones that need more seats than there are people, because bots (or a friend still joining) can fill them. Every game with a higher minimum supports bots today. Those rows say what they need: "Needs 1 more · bots can fill".
  - **"Just the 3 of us"**: only games that seat the room exactly as it is, no bots, no waiting.
  - Games the room is too big for stay in the "too few seats" fold either way (bots can't fix that). Phone: full-height sheet. Desktop: a dialog with the questions in a left column and results two-up on the right.
- Rows in the sheet work like ballot rows: tapping one suggests it (a vote), so it joins everyone's table, and the sheet closes on the table with that row marked. Games already on the table say "On the table".
- The host plays any game straight from its "?" rules sheet ("Play this"), as the ballot already allows; no extra button per row.
- Games with too few seats live at the foot of the sheet's results in the existing fold, not on the table.
- Past ~15 results, group under kind headings.

Built 2026-11-28. Differences from the sketch, all to keep rows still under a finger (LOBBY-PLAN 3.x): the table is one list, not "suggested / played / Or try one of these" sections. Its base rows (played here, then picks) depend only on the round and the room, so voting for a row never moves it; a game suggested from the sheet is added at the end, and leaves again if its last vote is taken back. Each row says why it's there ("Played here 2×", voter dots); in the sheet, "On the table" and "Needs 1 more player · bots can fill".

Tasks:
- [x] Server: per-room play history (`gameId`, count, last played), survives `resetGame()`, sent with the ballot. Dropped with the room.
- [x] `pickTableGames(catalog, { seatCount, lastPlayed, suggested, history, roundId })` in `src/lib/games/` (pure, tested): order and cap as above; suggestions are never dropped, even past the cap; the current game is excluded (it has its own panel).
- [x] `discovery.ts`: a players mode for the lobby, `exact` (`seats`) vs `orMore` (`maxPlayers >= n`), plus a `seatsNeeded(game, n)` helper for the "Needs 1 more · bots can fill" note; tests at 3 players (Hearts in `orMore`, out of `exact`).
- [x] Ballot list renders the table only; summary, own-vote line and PLAY bar unchanged.
- [x] Browse sheet component wrapping `GameFilters` + search + results as ballot rows (tap to suggest, "?" for rules and the host's Play this). Filters are local `$state`, reset when the sheet closes or a game is chosen; nothing but the vote goes to the server.
- [x] Shared screen (`/watch`) shows the table, never the sheet. (Already true: it lists suggested games only; no change.)
- [x] E2E: guest suggests from the sheet → appears on the other player's table; host plays a game from the sheet via its rules sheet; one player's filters don't change another's view; back after a game shows the just-played panel with Keep, and its row isn't repeated on the table.

## Phase 6: Discovery extras (later, pick as needed)

- [ ] **New on the shelf**: `addedOn` date in the catalogue entry; "New" badge for ~30 days and a "New" chip.
- [ ] **Played in this room** extras: "Something new" filter in the sheet (unplayed only). The history itself moved into Phase 5.
- [ ] **With bots**: a players toggle that also counts games the group can fill with bots (`supportsBots`, room for `MAX_BOTS`).
- [ ] **Surprise me**: pick a random game from the current filtered result.
- [ ] **Favourites** per device (localStorage, try/catch), shown as a chip.

---

## Log

| Date | Phase | Summary | Commit |
|------|-------|---------|--------|
| 2026-11-27 | 1 | Structured meta (`kind`, `weight`, `format`, `minutes`), nine games migrated, `discovery.ts` + 23 tests, home tag line, ADDING_GAMES | b8915ec |
| 2026-11-28 | 2+3 | Ask the table: GameFilters sheet, `/games` with URL state, sticky answers bar, empty state; GameCard + CreateRoomDialog extracted; e2e | bc02de4 |
| 2026-11-28 | merge | Merged main (Farkle, Word Split, shared TV screens). Kept structured meta + main's `['peer', 'jackbox']`; ported Farkle (dice) and Word Split (word, 2–8 players); new-game briefs in `docs/games/` now specify the new fields | b67e7ad |
| 2026-11-28 | 2+3 review | Impeccable finish review: dimmed options now dashed Faded Ink (opacity failed contrast), lid baseline, "More questions", Start over closes the sheet, no sort on an empty result; 2–8 player tiles fit (980px page, even phone grid). Verdict: ship | review commit |
| 2026-11-28 | 5 | Lobby table + "Find another game" sheet: `RoomManager.playHistory` → `GameBallotSnapshot.played`; `pickTableGames` (`table.ts`, 11 tests); `fitsRoom`/`seatsNeeded`; `GameFilters` `room` + `panel` variant; `FindGameSheet.svelte` (phone sheet, desktop two-column dialog, kind headings past 15); lobby e2e moved to the sheet via `e2e/lobbyHelpers.ts`; new `e2e/lobbyTable.test.ts` | uncommitted |
| 2026-11-28 | 4 (cap only) | Home shelf cap: `pickShelfGames` in `src/lib/games/shelf.ts` (all games up to 12, else 8 via a swappable strategy, shelf order for now); browse link only when games are hidden; shelf hint names the two ways to start. Filter chips still to do | home-shelf-cap |

## Notes

- Category judgement calls (review): weights — Quixx, Crazy Eights, Kings Corner, Liar's Dice, Booty Dice light; Hearts, Spades, Euchre, Oh Hell medium. Nothing is heavy yet, so `weightsInUse` hides that chip until a game uses it (the same goes for unused kinds and the Co-op format).
- Word Split made the shelf three kinds, so the third question reads "What kind of game?" (Cards / Dice / Word / Any), and seats 2–8, so the tiles run to 8.
- `PRODUCT.md` rules out *public room* discovery; this plan is about finding games, not strangers' rooms, so it's compatible.
