# Test Suite Audit: mutation testing + per-test value report

## Context
Parlor has ~15.6k lines of Vitest unit tests across 7 projects, plus 37 Playwright E2E specs, written over many phases. We want to know whether each test actually tests what it says and earns its keep. Deliverable for this round: **a report only**, no test changes. Fix batches and permanent tooling get decided afterwards, sized to what the findings show.

Approach: run Stryker mutation testing on every Vitest project with bail disabled, so every killing test is recorded. Use the per-test kill data as *review signals*. Then read every test, comparing its title to its assertions. E2E gets a light manual review.

Work happens in the `worktree-test-audit` worktree (based on `origin/main` @ `8171737`). It's disposable, so in-place mutation can't damage the main checkout.

## Test inventory (what gets audited)
Step 0 generates the authoritative list (`find … -name '*.test.ts'` in this worktree). The survey that produced this table ran on an older `main`, and later files such as `apps/parlor/src/lib/hostNotice.test.ts` and `src/lib/games/table.test.ts` are already known to be missing from it.

| Project | Tests | Source under mutation |
|---|---|---|
| `packages/multiplayer` | own 14 files | `packages/multiplayer/src/**/*.ts` (minus tests, `testing.ts`, type-only re-exports) |
| `apps/parlor` | `src/lib/server/*`, `src/lib/games/*`, `src/lib/*.test.ts` | every app-side file those tests import (`socketServer`, `gameRegistry`, `discovery`, `shelf`, `table`, `hostNotice`, …); the 24 newer games' `games/*/src/**/*.ts` (reached via relative `../../../../../games/<g>/src/...` imports); **plus** `packages/multiplayer/src` and `packages/cards/src` via src aliases (see step 2) |
| `games/quixx`, `booty-dice`, `crazy-eights`, `kings-corner`, `liars-dice` | own `src/lib/server/**` | own `src/lib/server/**/*.ts` |
| `packages/cards` | **no dedicated suite**; exercised downstream (Gin Rummy uses `@parlor/cards/melds`; card games use `createDeck` etc.) | scored through the app run's alias |

Anything left out is listed explicitly in the report as an exclusion. Exclude `.claude/worktrees/*` other than this one.

## Steps

### 0. Baseline
- `pnpm install`, `pnpm turbo build --filter='./packages/*'`, `pnpm test`. Record any failing tests; they're excluded from kill counts.
- Record `git status --porcelain` (expect only `?? PLAN.md`) as the clean-state baseline. Compare against it after every run, rather than assuming the tree is clean.
- Generate the test inventory: every test file and every `it`/`test` title, using Vitest's `--reporter=json` list.

### 1. Two-part spike (must pass before full runs)
Install `@stryker-mutator/core` + `@stryker-mutator/vitest-runner` as temporary devDependencies, reverted after the audit. Confirm runner support for **Vitest 4**. If per-test attribution can't be made to work, stop and report; the command-runner fallback only gives file-level results and can't support per-test verdicts.

Config for all runs: `testRunner: "vitest"`, `coverageAnalysis: "perTest"`, **`disableBail: true`**, `reporters: ["json","html","clear-text"]`.

**1a — `games/quixx`:** a simple single-project case.
**1b — `apps/parlor` + one relative-import game file** (e.g. `games/hearts/src/rules.ts`), run from the workspace root with `inPlace: true`. Must prove:
- **Bail is off:** pick a mutant that two tests should both catch (e.g. a `legalCards` follow-suit mutation hit by both the rules test and an engine/playthrough test). Confirm both tests appear in its `killedBy`.
- **Right file loaded:** the mutated physical file is the one Vitest executes (a mutant known to break a test is reported Killed, not Survived).
- **Test selection is complete:** the tests Stryker ran per mutant match the step-0 inventory for that file. Check that related-file filtering didn't drop suites.
- **Alias works:** a mutant in `packages/cards/src/melds.ts` is seen by the Gin Rummy tests (see step 2).
- Record runtime with bail disabled to estimate the full run.

### 2. Cross-package resolution
- `@parlor/multiplayer` and `@parlor/cards` export from `dist/`, so app and game tests run against compiled output, and mutating `src/` wouldn't reach them. For the audit runs, use a scratch Vitest config that extends the project config and adds `resolve.alias` entries pointing those packages (and subpaths like `/melds`, `/random`, `/testing`) at their `src/`. Doing this in a scratch config keeps the repo config untouched.
- If aliasing breaks a suite, such as a `vi.mock('@parlor/multiplayer/random')` that no longer matches, fix the alias rather than drop the suite. If that's not possible, label multiplayer/cards as scored only by their own suites.
- `inPlace: true` mutates the worktree while it runs. After each run, diff `git status` against the step-0 baseline; if it differs, `git checkout -- <file>` the specific files and note it.

### 3. Full runs
Run in the background, one at a time (they share the tree). Order: multiplayer → the 5 standalone games → apps/parlor, batched by game via `mutate` globs if a single run is too long. Keep every `mutation.json` and HTML report in the scratchpad. For each run, record which suites and source files it included; unique-kill and NoCoverage figures only hold within that scope.

### 4. Analyse the per-test data (script in the scratchpad)
Merge all `mutation.json` files. Wherever the same source file was mutated in more than one run, unify kill sets per mutant so uniqueness is computed across all suites that can see it. Compute per test:
- **kills** and **unique kills** (mutants no other included test kills).
- Signals (prompts for review, not verdicts):
  - **No observed kills:** covers code but killed none of the generated mutants.
  - **Subset kills:** kill set is a subset of another test's.
  - **Off-target:** most kills land outside the file or function its title names.

Per source file: mutation score; a survivor list grouped by mutator, flagging meaningful ones (boundaries, removed conditionals, scoring arithmetic, turn order) and separating noise (log/error strings, likely-equivalent mutants); NoCoverage regions.

### 5. Full name-vs-behaviour review (read every test)
Read every test's title and assertions, roughly 85 files, one package at a time. Use the step-4 signals to focus attention, but give every test a verdict: **keep / strengthen (name the missing assertion) / rename / split / merge / delete**. A subset-kill or off-target test that documents a distinct rule or asserts a downstream effect can still be a keep. Also flag:
- giant multi-`expect` `it` blocks (e.g. the first case in `hearts.test.ts`);
- "doesn't throw"-only tests;
- tests asserting on mocks rather than behaviour.

For `seededPlaythroughs.test.ts`, report how many mutants it is the *only* killer of. Those rules deserve focused tests.

### 6. Light E2E review (no mutation)
Read all specs in `apps/parlor/e2e/`. Flag:
- specs that duplicate unit-level rules;
- weak assertions (visible-but-no-state checks);
- `waitForTimeout` sleeps and other flaky waits;
- `textContent()` on optional elements (known 30s-wait trap).

One line per spec: keep / trim / fix.

### 7. Write the report
`docs/TEST-AUDIT.md`, the only repo write. Sections:
1. **Method and scope:** runs, included suites and sources per run, explicit exclusions, Stryker settings (bail off, perTest), and what "no observed kills" does and doesn't mean.
2. **Summary:** mutation score per project and file; run times; signal counts.
3. **Surviving mutants that matter**, ranked.
4. **Per-test verdicts:** only non-keep verdicts listed, with a statement that all other tests were reviewed and kept.
5. **Coverage gaps:** `packages/cards` dedicated-suite gap, NoCoverage regions, rules killed only by seeded playthroughs.
6. **E2E findings.**
7. **Recommended fix batches** (per package) with effort, and a tooling recommendation (`pnpm test:mutation`, not in CI) sized to the findings.

Then save a memory pointer (`test-audit.md`) and an index line in `MEMORY.md`.

## Verification
- Step 1 spike checks all pass before the full runs.
- After every run, `git status` matches the step-0 baseline.
- **Attribution spot-checks:**
  - Replay 2–3 reported **kills**: hand-apply the mutant and confirm every test in `killedBy` fails and a listed non-killer passes.
  - Replay 3–5 **no-observed-kill** tests and 2–3 meaningful **survivors**: hand-apply and confirm the tests still pass.
- Revert temporary devDependencies; the final diff is `docs/TEST-AUDIT.md` (+ `PLAN.md`).
