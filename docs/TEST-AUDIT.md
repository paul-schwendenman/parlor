# Parlor test suite audit

## Baseline

Checkout `8171737`. The fresh app checkout needed `svelte-kit sync` to generate its local TypeScript configuration. The baseline then passed with local socket binding enabled and Turbo test caching bypassed.

| Vitest project | Files | Passed |
| --- | ---: | ---: |
| Multiplayer | 14 | 254 |
| Quixx | 7 | 92 |
| Booty Dice | 9 | 140 |
| Crazy Eights | 4 | 54 |
| Kings Corner | 4 | 63 |
| Liars Dice | 6 | 80 |
| Parlor app | 37 | 426 |
| Total | 81 | 1,109 |

## Mutation testing

The Quixx spike used Stryker 10.1.1, Vitest 4.0.18, Node 24.13.1, per-test coverage and disabled bail. It loaded all 92 baseline tests, ran for 10 seconds and returned the following result.

| Source | Killed | Survived | No coverage | Score |
| --- | ---: | ---: | ---: | ---: |
| Quixx `src/lib/server/game/dice.ts` | 21 | 12 | 0 | 63.64% |

Fourteen mutants had multiple attributed killers. The score applies to the single file in the spike. The app spike loaded all 426 tests with related-file filtering disabled. It took 2 minutes 9 seconds. The Hearts mutant inverting the heart-suit comparison was killed by dedicated Hearts tests and a public trick-history test. The cards alias was verified by mutants killed by both Gin Rummy unit tests and the seeded socket playthrough.

| App spike source | Killed | Timed out | Survived | No coverage | Score |
| --- | ---: | ---: | ---: | ---: | ---: |
| Hearts `rules.ts` | 69 | 0 | 2 | 0 | 97.18% |
| Cards `melds.ts` | 107 | 7 | 36 | 1 | 75.50% |

Stryker counts timeouts in its mutation score. The per-test kill counts use recorded failing tests. This matters in `melds.ts`, where some mutations can stall the search rather than fail an assertion.

The project runs use per-test coverage, disabled bail and disabled related-file pruning. The app resolves multiplayer and cards imports to their source, including package subpaths. The standalone runs mutate their own server TypeScript. The app batches mutate the 24 newer games and the shared app, multiplayer and cards sources. The five standalone engines also run in app integration tests, but their source scores use the dedicated project runs. The mutation scope excludes tests, fixtures under `__tests__`, generated output, Svelte components and their store modules, and the multiplayer testing helper.

The remaining app game batches use `ignoreStatic: true` at your direction. This omits mutations observed only at module initialization. Mutations with both import-time and per-test coverage run against the tests that cover them, avoiding a full 426-test rerun for each. The shared-source app batch and completed standalone runs retain their original settings. The report shows ignored mutations separately from survivors and uncovered mutations.

| App batch | Source directories under mutation |
| --- | --- |
| Shared source | App server and discovery helpers, multiplayer source, shared cards source |
| Games 1 | `boggle`, `cant-stop`, `cipher-post`, `council-ledger`, `coup`, `euchre` |
| Games 2 | `farkle`, `fault-line`, `gin-rummy`, `golf`, `harbor-dice`, `hearts` |
| Games 3 | `love-letter`, `night-market`, `oh-hell`, `president`, `ridge-run`, `signal-relay` |
| Games 4 | `skull`, `spades`, `sushi-go`, `the-mind`, `word-split`, `yahtzee` |

<!-- Full run results start -->
### Project results

| Scope | Killed | Timeout | Survived | No coverage | Ignored | Errors | Score | Reported test identities | Elapsed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| app-core | 1949 | 574 | 957 | 1105 | 0 | 3 | 55.03% | 426 | 1,522 minutes and 17 seconds |
| app-games-1 | 2061 | 371 | 943 | 434 | 0 | 0 | 63.85% | 426 | 1,017 minutes and 6 seconds |
| app-games-2 | 1853 | 28 | 898 | 224 | 0 | 0 | 62.64% | 426 | 9 minutes and 45 seconds |
| app-games-3 | 1722 | 9 | 1102 | 231 | 0 | 0 | 56.49% | 426 | 8 minutes and 19 seconds |
| app-games-4 | 2201 | 32 | 1481 | 393 | 0 | 0 | 54.37% | 426 | 22 minutes and 35 seconds |
| booty-dice | 795 | 9 | 433 | 33 | 0 | 0 | 63.31% | 140 | 1 minute and 52 seconds |
| crazy-eights | 351 | 13 | 150 | 47 | 0 | 0 | 64.88% | 54 | 45 seconds |
| kings-corner | 460 | 23 | 126 | 167 | 0 | 0 | 62.24% | 63 | 53 seconds |
| liars-dice | 438 | 10 | 332 | 146 | 0 | 0 | 48.38% | 80 | 53 seconds |
| multiplayer | 1903 | 63 | 613 | 519 | 0 | 0 | 63.46% | 253 | 6 minutes and 9 seconds |
| quixx | 495 | 6 | 277 | 87 | 0 | 0 | 57.92% | 92 | 1 minute and 52 seconds |
| Parlor app combined | 9786 | 1014 | 5381 | 2387 | 0 | 3 | 58.16% | 426 | See batch rows |

Across completed runs, 3 covering tests recorded zero kills and 406 nonempty kill sets were subsets of another test’s. 725 mutants were only killed by cases in the seeded playthrough file. 119 tests triggered the name mismatch heuristic. That heuristic only flags cases with a recognizable source identifier in the test name and most kills outside its lexical range. These counts refer to the suites and source files represented in the table.

<details>
<summary>Per-file mutation scores</summary>

| Scope | Killed | Timeout | Survived | No coverage | Ignored | Errors | Score |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `apps/parlor/src/lib/games/catalog.ts` | 29 | 6 | 53 | 26 | 0 | 0 | 30.70% |
| `apps/parlor/src/lib/games/discovery.ts` | 322 | 7 | 75 | 37 | 0 | 0 | 74.60% |
| `apps/parlor/src/lib/games/shelf.ts` | 23 | 0 | 5 | 0 | 0 | 2 | 82.14% |
| `apps/parlor/src/lib/games/table.ts` | 120 | 4 | 14 | 0 | 0 | 0 | 89.86% |
| `apps/parlor/src/lib/hostNotice.ts` | 56 | 0 | 3 | 0 | 0 | 0 | 94.92% |
| `apps/parlor/src/lib/server/gameRegistry.ts` | 3 | 0 | 0 | 4 | 0 | 0 | 42.86% |
| `apps/parlor/src/lib/server/games/index.ts` | 29 | 0 | 1 | 0 | 0 | 0 | 96.67% |
| `apps/parlor/src/lib/server/socketServer.ts` | 284 | 16 | 112 | 35 | 0 | 0 | 67.11% |
| `games/boggle/src/definition.ts` | 28 | 12 | 23 | 23 | 0 | 0 | 46.51% |
| `games/boggle/src/engine.ts` | 165 | 0 | 69 | 12 | 0 | 0 | 67.07% |
| `games/boggle/src/lexicon.ts` | 36 | 15 | 14 | 0 | 0 | 0 | 78.46% |
| `games/boggle/src/meta.ts` | 0 | 14 | 0 | 0 | 0 | 0 | 100.00% |
| `games/boggle/src/rules.ts` | 88 | 2 | 7 | 6 | 0 | 0 | 87.38% |
| `games/booty-dice/src/lib/server/ai/AIPlayer.ts` | 50 | 1 | 15 | 0 | 0 | 0 | 77.27% |
| `games/booty-dice/src/lib/server/ai/AIStrategy.ts` | 98 | 0 | 68 | 5 | 0 | 0 | 57.31% |
| `games/booty-dice/src/lib/server/definition.ts` | 113 | 4 | 72 | 11 | 0 | 0 | 58.50% |
| `games/booty-dice/src/lib/server/game/ActionResolver.ts` | 125 | 0 | 19 | 0 | 0 | 0 | 86.81% |
| `games/booty-dice/src/lib/server/game/comboDetector.ts` | 27 | 0 | 0 | 0 | 0 | 0 | 100.00% |
| `games/booty-dice/src/lib/server/game/DiceRoller.ts` | 44 | 0 | 2 | 0 | 0 | 0 | 95.65% |
| `games/booty-dice/src/lib/server/game/GameEngine.ts` | 285 | 4 | 245 | 9 | 0 | 0 | 53.22% |
| `games/booty-dice/src/lib/server/socket/socketServer.ts` | 0 | 0 | 0 | 8 | 0 | 0 | 0.00% |
| `games/booty-dice/src/lib/server/validateAction.ts` | 53 | 0 | 12 | 0 | 0 | 0 | 81.54% |
| `games/cant-stop/src/bot.ts` | 35 | 5 | 76 | 0 | 0 | 0 | 34.48% |
| `games/cant-stop/src/definition.ts` | 34 | 12 | 20 | 10 | 0 | 0 | 60.53% |
| `games/cant-stop/src/engine.ts` | 189 | 0 | 58 | 6 | 0 | 0 | 74.70% |
| `games/cant-stop/src/meta.ts` | 0 | 14 | 0 | 0 | 0 | 0 | 100.00% |
| `games/cant-stop/src/rules.ts` | 49 | 25 | 17 | 1 | 0 | 0 | 80.43% |
| `games/cipher-post/src/definition.ts` | 15 | 12 | 5 | 32 | 0 | 0 | 42.19% |
| `games/cipher-post/src/engine.ts` | 191 | 0 | 55 | 10 | 0 | 0 | 74.61% |
| `games/cipher-post/src/meta.ts` | 0 | 13 | 0 | 0 | 0 | 0 | 100.00% |
| `games/cipher-post/src/rules.ts` | 7 | 0 | 1 | 0 | 0 | 0 | 87.50% |
| `games/council-ledger/src/definition.ts` | 31 | 13 | 13 | 17 | 0 | 0 | 59.46% |
| `games/council-ledger/src/engine.ts` | 178 | 48 | 72 | 10 | 0 | 0 | 73.38% |
| `games/council-ledger/src/meta.ts` | 0 | 14 | 0 | 0 | 0 | 0 | 100.00% |
| `games/coup/src/definition.ts` | 23 | 13 | 15 | 93 | 0 | 0 | 25.00% |
| `games/coup/src/engine.ts` | 655 | 38 | 413 | 51 | 0 | 0 | 59.90% |
| `games/coup/src/meta.ts` | 0 | 14 | 0 | 0 | 0 | 0 | 100.00% |
| `games/coup/src/rules.ts` | 3 | 57 | 0 | 0 | 0 | 0 | 100.00% |
| `games/crazy-eights/src/lib/server/definition.ts` | 35 | 4 | 14 | 4 | 0 | 0 | 68.42% |
| `games/crazy-eights/src/lib/server/game/CrazyEightsEngine.ts` | 271 | 6 | 107 | 39 | 0 | 0 | 65.48% |
| `games/crazy-eights/src/lib/server/game/takeBotStep.ts` | 12 | 3 | 22 | 4 | 0 | 0 | 36.59% |
| `games/crazy-eights/src/lib/server/socket/socketServer.ts` | 7 | 0 | 1 | 0 | 0 | 0 | 87.50% |
| `games/crazy-eights/src/lib/server/validateAction.ts` | 26 | 0 | 6 | 0 | 0 | 0 | 81.25% |
| `games/euchre/src/definition.ts` | 20 | 13 | 17 | 67 | 0 | 0 | 28.21% |
| `games/euchre/src/engine.ts` | 262 | 13 | 61 | 96 | 0 | 0 | 63.66% |
| `games/euchre/src/meta.ts` | 0 | 18 | 0 | 0 | 0 | 0 | 100.00% |
| `games/euchre/src/rules.ts` | 52 | 6 | 7 | 0 | 0 | 0 | 89.23% |
| `games/farkle/src/definition.ts` | 36 | 0 | 31 | 13 | 0 | 0 | 45.00% |
| `games/farkle/src/engine.ts` | 271 | 0 | 68 | 22 | 0 | 0 | 75.07% |
| `games/farkle/src/meta.ts` | 0 | 0 | 15 | 0 | 0 | 0 | 0.00% |
| `games/farkle/src/rules.ts` | 128 | 3 | 31 | 2 | 0 | 0 | 79.88% |
| `games/fault-line/src/definition.ts` | 36 | 0 | 26 | 8 | 0 | 0 | 51.43% |
| `games/fault-line/src/engine.ts` | 192 | 0 | 62 | 7 | 0 | 0 | 73.56% |
| `games/fault-line/src/meta.ts` | 0 | 0 | 14 | 0 | 0 | 0 | 0.00% |
| `games/fault-line/src/rules.ts` | 14 | 0 | 4 | 0 | 0 | 0 | 77.78% |
| `games/gin-rummy/src/definition.ts` | 20 | 0 | 12 | 8 | 0 | 0 | 50.00% |
| `games/gin-rummy/src/engine.ts` | 227 | 7 | 124 | 42 | 0 | 0 | 58.50% |
| `games/gin-rummy/src/meta.ts` | 0 | 0 | 14 | 0 | 0 | 0 | 0.00% |
| `games/gin-rummy/src/rules.ts` | 34 | 0 | 15 | 1 | 0 | 0 | 68.00% |
| `games/golf/src/definition.ts` | 20 | 0 | 25 | 17 | 0 | 0 | 32.26% |
| `games/golf/src/engine.ts` | 271 | 10 | 158 | 29 | 0 | 0 | 60.04% |
| `games/golf/src/meta.ts` | 0 | 0 | 14 | 0 | 0 | 0 | 0.00% |
| `games/golf/src/rules.ts` | 38 | 1 | 12 | 0 | 0 | 0 | 76.47% |
| `games/harbor-dice/src/definition.ts` | 34 | 0 | 36 | 8 | 0 | 0 | 43.59% |
| `games/harbor-dice/src/engine.ts` | 133 | 0 | 60 | 33 | 0 | 0 | 58.85% |
| `games/harbor-dice/src/meta.ts` | 0 | 0 | 14 | 0 | 0 | 0 | 0.00% |
| `games/harbor-dice/src/rules.ts` | 50 | 0 | 1 | 0 | 0 | 0 | 98.04% |
| `games/hearts/src/definition.ts` | 47 | 0 | 42 | 9 | 0 | 0 | 47.96% |
| `games/hearts/src/engine.ts` | 237 | 7 | 98 | 25 | 0 | 0 | 66.49% |
| `games/hearts/src/meta.ts` | 0 | 0 | 16 | 0 | 0 | 0 | 0.00% |
| `games/hearts/src/rules.ts` | 65 | 0 | 6 | 0 | 0 | 0 | 91.55% |
| `games/kings-corner/src/lib/server/ai/AIPlayer.ts` | 0 | 0 | 0 | 64 | 0 | 0 | 0.00% |
| `games/kings-corner/src/lib/server/ai/AIStrategy.ts` | 0 | 0 | 0 | 62 | 0 | 0 | 0.00% |
| `games/kings-corner/src/lib/server/definition.ts` | 62 | 4 | 17 | 10 | 0 | 0 | 70.97% |
| `games/kings-corner/src/lib/server/game/KingsCornerEngine.ts` | 364 | 19 | 103 | 23 | 0 | 0 | 75.25% |
| `games/kings-corner/src/lib/server/socket/socketServer.ts` | 0 | 0 | 0 | 8 | 0 | 0 | 0.00% |
| `games/kings-corner/src/lib/server/validateAction.ts` | 34 | 0 | 6 | 0 | 0 | 0 | 85.00% |
| `games/liars-dice/src/lib/server/ai/AIPlayer.ts` | 0 | 0 | 0 | 17 | 0 | 0 | 0.00% |
| `games/liars-dice/src/lib/server/ai/AIStrategy.ts` | 41 | 3 | 79 | 34 | 0 | 0 | 28.03% |
| `games/liars-dice/src/lib/server/definition.ts` | 80 | 4 | 54 | 26 | 0 | 0 | 51.22% |
| `games/liars-dice/src/lib/server/game/LiarsDiceEngine.ts` | 296 | 3 | 196 | 61 | 0 | 0 | 53.78% |
| `games/liars-dice/src/lib/server/socket/socketServer.ts` | 0 | 0 | 0 | 8 | 0 | 0 | 0.00% |
| `games/liars-dice/src/lib/server/validateAction.ts` | 21 | 0 | 3 | 0 | 0 | 0 | 87.50% |
| `games/love-letter/src/definition.ts` | 24 | 0 | 30 | 48 | 0 | 0 | 23.53% |
| `games/love-letter/src/engine.ts` | 521 | 0 | 310 | 25 | 0 | 0 | 60.86% |
| `games/love-letter/src/meta.ts` | 0 | 0 | 14 | 0 | 0 | 0 | 0.00% |
| `games/love-letter/src/rules.ts` | 22 | 0 | 50 | 0 | 0 | 0 | 30.56% |
| `games/night-market/src/definition.ts` | 23 | 0 | 21 | 7 | 0 | 0 | 45.10% |
| `games/night-market/src/engine.ts` | 166 | 0 | 62 | 7 | 0 | 0 | 70.64% |
| `games/night-market/src/meta.ts` | 0 | 0 | 14 | 0 | 0 | 0 | 0.00% |
| `games/night-market/src/rules.ts` | 19 | 0 | 2 | 0 | 0 | 0 | 90.48% |
| `games/oh-hell/src/definition.ts` | 1 | 0 | 29 | 55 | 0 | 0 | 1.18% |
| `games/oh-hell/src/engine.ts` | 236 | 0 | 102 | 10 | 0 | 0 | 67.82% |
| `games/oh-hell/src/meta.ts` | 0 | 0 | 17 | 0 | 0 | 0 | 0.00% |
| `games/president/src/definition.ts` | 35 | 0 | 35 | 14 | 0 | 0 | 41.67% |
| `games/president/src/engine.ts` | 293 | 8 | 140 | 11 | 0 | 0 | 66.59% |
| `games/president/src/meta.ts` | 0 | 0 | 14 | 0 | 0 | 0 | 0.00% |
| `games/president/src/rules.ts` | 44 | 0 | 38 | 0 | 0 | 0 | 53.66% |
| `games/quixx/src/lib/server/definition.ts` | 130 | 2 | 50 | 34 | 0 | 0 | 61.11% |
| `games/quixx/src/lib/server/game/botController.ts` | 50 | 0 | 33 | 12 | 0 | 0 | 52.63% |
| `games/quixx/src/lib/server/game/botStrategy.ts` | 13 | 0 | 22 | 0 | 0 | 0 | 37.14% |
| `games/quixx/src/lib/server/game/dice.ts` | 21 | 0 | 12 | 0 | 0 | 0 | 63.64% |
| `games/quixx/src/lib/server/game/QuixxEngine.ts` | 257 | 4 | 157 | 33 | 0 | 0 | 57.87% |
| `games/quixx/src/lib/server/socket/socketServer.ts` | 0 | 0 | 0 | 8 | 0 | 0 | 0.00% |
| `games/quixx/src/lib/server/validateAction.ts` | 24 | 0 | 3 | 0 | 0 | 0 | 88.89% |
| `games/ridge-run/src/definition.ts` | 27 | 0 | 15 | 9 | 0 | 0 | 52.94% |
| `games/ridge-run/src/engine.ts` | 116 | 1 | 56 | 17 | 0 | 0 | 61.58% |
| `games/ridge-run/src/meta.ts` | 0 | 0 | 13 | 0 | 0 | 0 | 0.00% |
| `games/ridge-run/src/rules.ts` | 40 | 0 | 1 | 0 | 0 | 0 | 97.56% |
| `games/signal-relay/src/definition.ts` | 20 | 0 | 30 | 9 | 0 | 0 | 33.90% |
| `games/signal-relay/src/engine.ts` | 124 | 0 | 90 | 19 | 0 | 0 | 53.22% |
| `games/signal-relay/src/meta.ts` | 0 | 0 | 13 | 0 | 0 | 0 | 0.00% |
| `games/signal-relay/src/rules.ts` | 11 | 0 | 6 | 0 | 0 | 0 | 64.71% |
| `games/skull/src/definition.ts` | 46 | 0 | 49 | 51 | 0 | 0 | 31.51% |
| `games/skull/src/engine.ts` | 459 | 0 | 186 | 37 | 0 | 0 | 67.30% |
| `games/skull/src/meta.ts` | 0 | 0 | 14 | 0 | 0 | 0 | 0.00% |
| `games/skull/src/rules.ts` | 18 | 0 | 17 | 0 | 0 | 0 | 51.43% |
| `games/spades/src/definition.ts` | 12 | 0 | 12 | 58 | 0 | 0 | 14.63% |
| `games/spades/src/engine.ts` | 203 | 7 | 117 | 64 | 0 | 0 | 53.71% |
| `games/spades/src/meta.ts` | 0 | 0 | 17 | 0 | 0 | 0 | 0.00% |
| `games/spades/src/rules.ts` | 60 | 0 | 7 | 0 | 0 | 0 | 89.55% |
| `games/sushi-go/src/bot.ts` | 15 | 0 | 145 | 0 | 0 | 0 | 9.38% |
| `games/sushi-go/src/definition.ts` | 20 | 0 | 30 | 14 | 0 | 0 | 31.25% |
| `games/sushi-go/src/engine.ts` | 220 | 1 | 110 | 9 | 0 | 0 | 65.00% |
| `games/sushi-go/src/meta.ts` | 0 | 0 | 14 | 0 | 0 | 0 | 0.00% |
| `games/sushi-go/src/rules.ts` | 127 | 1 | 39 | 37 | 0 | 0 | 62.75% |
| `games/the-mind/src/definition.ts` | 21 | 3 | 21 | 34 | 0 | 0 | 30.38% |
| `games/the-mind/src/engine.ts` | 369 | 16 | 231 | 58 | 0 | 0 | 57.12% |
| `games/the-mind/src/meta.ts` | 0 | 0 | 13 | 0 | 0 | 0 | 0.00% |
| `games/the-mind/src/rules.ts` | 11 | 1 | 21 | 0 | 0 | 0 | 36.36% |
| `games/word-split/src/definition.ts` | 32 | 0 | 40 | 8 | 0 | 0 | 40.00% |
| `games/word-split/src/engine.ts` | 173 | 0 | 46 | 4 | 0 | 0 | 77.58% |
| `games/word-split/src/lexicon.ts` | 1 | 0 | 79 | 0 | 0 | 0 | 1.25% |
| `games/word-split/src/meta.ts` | 0 | 0 | 16 | 0 | 0 | 0 | 0.00% |
| `games/yahtzee/src/bot.ts` | 52 | 3 | 86 | 0 | 0 | 0 | 39.01% |
| `games/yahtzee/src/definition.ts` | 33 | 0 | 24 | 9 | 0 | 0 | 50.00% |
| `games/yahtzee/src/engine.ts` | 191 | 0 | 76 | 4 | 0 | 0 | 70.48% |
| `games/yahtzee/src/meta.ts` | 0 | 0 | 14 | 0 | 0 | 0 | 0.00% |
| `games/yahtzee/src/rules.ts` | 138 | 0 | 57 | 6 | 0 | 0 | 68.66% |
| `packages/cards/src/index.ts` | 62 | 0 | 11 | 0 | 0 | 0 | 84.93% |
| `packages/cards/src/melds.ts` | 107 | 7 | 36 | 1 | 0 | 0 | 75.50% |
| `packages/multiplayer/src/absentTurns.ts` | 20 | 1 | 7 | 0 | 0 | 0 | 75.00% |
| `packages/multiplayer/src/ack.ts` | 1 | 4 | 0 | 0 | 0 | 0 | 100.00% |
| `packages/multiplayer/src/actionBoundary.ts` | 220 | 1 | 34 | 2 | 0 | 0 | 85.99% |
| `packages/multiplayer/src/actionValidation.ts` | 60 | 0 | 5 | 0 | 0 | 0 | 92.31% |
| `packages/multiplayer/src/client.ts` | 16 | 0 | 11 | 16 | 0 | 0 | 37.21% |
| `packages/multiplayer/src/clientRuntime.ts` | 165 | 11 | 70 | 17 | 0 | 0 | 66.92% |
| `packages/multiplayer/src/defineGame.ts` | 103 | 17 | 14 | 7 | 0 | 0 | 85.11% |
| `packages/multiplayer/src/errors.ts` | 27 | 1 | 1 | 0 | 0 | 0 | 96.55% |
| `packages/multiplayer/src/gameDeadline.ts` | 0 | 13 | 0 | 2 | 0 | 0 | 86.67% |
| `packages/multiplayer/src/gameInstance.ts` | 25 | 37 | 1 | 3 | 0 | 0 | 93.94% |
| `packages/multiplayer/src/gameLog.ts` | 0 | 7 | 3 | 0 | 0 | 0 | 70.00% |
| `packages/multiplayer/src/gameTimeout.ts` | 2 | 17 | 12 | 31 | 0 | 0 | 30.65% |
| `packages/multiplayer/src/lobbyHandlers.ts` | 473 | 112 | 117 | 147 | 0 | 0 | 68.90% |
| `packages/multiplayer/src/observability.ts` | 12 | 0 | 7 | 2 | 0 | 0 | 57.14% |
| `packages/multiplayer/src/playerNames.ts` | 61 | 0 | 36 | 0 | 0 | 0 | 62.89% |
| `packages/multiplayer/src/processSafety.ts` | 0 | 0 | 0 | 18 | 0 | 0 | 0.00% |
| `packages/multiplayer/src/random.ts` | 10 | 1 | 0 | 0 | 0 | 0 | 100.00% |
| `packages/multiplayer/src/rateLimit.ts` | 27 | 0 | 2 | 0 | 0 | 0 | 93.10% |
| `packages/multiplayer/src/RoomManager.ts` | 673 | 18 | 153 | 56 | 0 | 0 | 76.78% |
| `packages/multiplayer/src/server.ts` | 85 | 21 | 19 | 36 | 0 | 0 | 65.84% |
| `packages/multiplayer/src/turnDriver.ts` | 12 | 0 | 6 | 1 | 0 | 0 | 63.16% |
| `packages/multiplayer/src/utils.ts` | 8 | 1 | 0 | 0 | 0 | 0 | 100.00% |

</details>

All seven Vitest projects completed their mutation passes.

<!-- Full run results end -->

### Attribution limits found during the full runs

- Multiplayer completed 3,098 mutants in 6 minutes 9 seconds. Its dry run executed 254 tests, but the JSON has 253 identities. The `safeAck` test supplies `undefined` twice and both rows produce the same title. They share one report identity.
- Stryker recorded all 18 `processSafety.ts` mutations as `NoCoverage`. The two corresponding tests launch a separate Node process outside the Vitest coverage collector. Both passed on pristine source and both failed after removing `process.exit(1)` in scratch. Treat this result as an instrumentation gap.

### Highest-priority survivors from the spikes

1. Quixx combo arithmetic at `games/quixx/src/lib/server/game/dice.ts:52`. Changing addition to subtraction survives because the dedicated combo tests inspect only array length.
2. Cards set enumeration at `packages/cards/src/melds.ts:27–28`. Dropping exact triples or dropping the three-card subsets of a four-of-a-kind survives. Test both, including a hand where choosing a particular subset leaves a card available for a run.
3. Cards hand-size guard at `packages/cards/src/melds.ts:13`. Both eliminating the guard and moving the limit down to 14 survive. Cover the 15/16 boundary in a direct cards suite.
4. Hearts trick ranking at `games/hearts/src/rules.ts:38`. Replacing the winner predicate with unconditional success survives. Include a trick ending with a lower-ranked card in the led suit and a separate trick ending with a higher-ranked off-suit card.

Across both spikes, 33 covering tests recorded no kills and 40 tests had nonempty kill sets contained in another test’s. These counts apply to the three spike files.

The Hearts tie-comparison survivor appears equivalent for valid tricks from a single deck, where rank and suit cannot both tie. The two app spike files had zero mutants killed exclusively by seeded playthrough cases. The full-suite count is separate.

### Standalone survivors worth direct tests

1. Liar’s Dice challenge resolution at `games/liars-dice/src/lib/server/game/LiarsDiceEngine.ts:257`. Changing `>=` to `>` survives in its own suite. With a bid equal to the exact matching count, assert that the challenger loses a die and the bidder keeps theirs.
2. Booty Dice victory threshold at `games/booty-dice/src/lib/server/game/GameEngine.ts:345`. Changing `>= 25` to `> 25` survives in its own suite. The existing fixture reaches 35.
3. Multiplayer room capacity at `packages/multiplayer/src/RoomManager.ts:413–414`. The strict-less-than variant of either maximum check survives in its own suite. Start or restart at the exact capacity, covering both limits.
4. Liar’s Dice Spot On at `games/liars-dice/src/lib/server/game/LiarsDiceEngine.ts:307`. Reversing the exact-match outcome survives in its own suite. Assert which players actually lose dice for a matching and a nonmatching call.

### App scoring survivors confirmed by replay

| Rule | Surviving change | Regression case |
| --- | --- | --- |
| Spades contract scoring, `games/spades/src/rules.ts:43` | Award contract points only when tricks exceed the bid. | Make the contract exactly and assert positive bid points and zero bags. |
| Yahtzee upper bonus, `games/yahtzee/src/rules.ts:96` | Award the upper bonus only above the target. | Check a real scorecard with an upper subtotal of exactly 63 and one just below it. |
| Sushi Go maki icons, `games/sushi-go/src/rules.ts:93` | Subtract each maki roll’s icons from the total. | Give plates known one-, two- and three-icon rolls. Assert the icon totals and the points awarded using them. |

All six dedicated game tests still passed after each of these three changes was applied separately in scratch.

Two additional direct-rule candidates emerged from the next app batch. In President, allowing equal ranks to beat the standing set survives in both rank directions (`games/president/src/rules.ts:24`). In Signal Relay, changing the cross-channel exactly-one-strength rule to its inverse survives (`games/signal-relay/src/rules.ts:11`). Pin tied ranks and cross-channel strengths at equal, one apart and two apart.

### Attribution cross-checks

The isolated replay used the original Vitest config. Replayed three Quixx kills and three survivors against pristine copies of the tests in scratch, including five covering tests with no observed kills. All 21 expected test outcomes matched. The replay confirmed both reported killers of the red-die removal mutation and showed that both combo-count tests pass when combo arithmetic is changed from addition to subtraction.

### Unit test verdicts

The title-and-assertion review examined literal cases and shared bodies for parameterized cases. The table records actionable exceptions. A kill-set overlap alone does not establish that a test is redundant, and setup code can account for many kills in integration tests.

| Test | Verdict | Evidence |
| --- | --- | --- |
| Quixx engine, “rejects phase2 from non-active player” | Delete placeholder | The body passes an empty callback to `not.toThrow()` and makes no engine or socket call. Both “rejects phase2 action from non-active player” in the engine suite and “a non-active phase2-pass is rejected and does not cancel the turn timer” in the definition suite already check rejection. |
| Quixx engine, “accepts phase1 mark from a player” | Strengthen | When no move is available the case submits a pass, and neither branch checks the result. Use deterministic dice, submit a mark, and assert the marked cell after resolution. |
| Quixx dice, “returns all possible combos with available colored dice” | Strengthen | Asserts length only. The mutation that subtracts the colored die from the white die survives. Assert representative tuples including both die identifiers, values, and the sum. |
| Quixx dice, “excludes removed dice” | Strengthen | Asserts length only. Assert the retained color set and the absence of every removed color. |
| Quixx dice, “sets removed dice to 0” | Strengthen | Exercises red and blue removal. Yellow and green removal checks survive when their color literals are replaced. Parameterize the case for every color. |
| Quixx engine, “hides other players phase1 choices” | Strengthen | The assertion checks only the public submitted flag. Check that the other player's action and submitted cell are absent before resolution. |
| Booty Dice roller, “should roll unlocked dice to valid faces” | Strengthen | Every initial die already has a valid face. Inject predictable random values and assert the exact changes to unlocked dice. |
| Booty Dice roller, “should prioritize blackbeards_curse over other combos” | Merge | The case covers the all-distinct combo, which cannot coincide with either repeated-face combo. The same roller suite already asserts the all-distinct case. |
| Booty Dice combo detector, “should prioritize blackbeards_curse over mutiny and shipwreck” | Merge | Six distinct faces cannot include the three repeated faces required by either other combo. The fixture duplicates the dedicated all-distinct case. Keep the mutiny-versus-shipwreck test, which supplies three of each. |
| Booty Dice engine, “should detect win by reaching 25 doubloons” | Strengthen | The fixture reaches 35 and asserts only that someone wins. Start close enough to check 24 stays live and 25 declares the intended winner. |
| Booty Dice engine, “should log negative coin summary when losing more than gaining” | Strengthen | Checks only that a summary exists. Assert the signed change in the rendered summary and the player balance. |
| Crazy Eights engine, “drawing adds a card to hand” | Strengthen | The lower bound is the starting hand size, so drawing nothing satisfies it. Check the exact new hand size and contents with a controlled top card. |
| Crazy Eights engine, “cannot draw twice in same turn” | Strengthen | The second draw is skipped if the random first draw ends the turn. Supply a playable draw and assert the seat remains active before attempting the second draw. |
| Crazy Eights engine, “playing a valid card removes it from hand” | Strengthen | The whole assertion is conditional on a random legal card. Deal a specific legal card and assert its removal and appearance on the discard pile. |
| Crazy Eights engine, “playing an 8 transitions to choosing-suit phase” | Strengthen | Either absence of an eight or a premature game-over skips the assertion. Supply an eight and a second card, then assert suit selection. |
| Kings Corner engine, “should allow playing a valid card on a pile” | Strengthen | An empty list of playable cards skips all assertions. Set a specific descending, alternating-color play and verify the destination and new hand. |
| Kings Corner engine, “should only allow kings in empty corner positions” | Strengthen | An absent king or an empty target array passes. Set a king in hand and populate one corner, then assert the exact empty-corner targets. |
| Kings Corner engine, mandatory king status and end-turn rejection | Strengthen | One case conditionally asserts after a random draw and another silently stops after 100 deals. Use a fixed king and empty corner to check the flag, disabled turn-end state and rejection. |
| Liar’s Dice AI, “should raise bid when current bid is reasonable” | Strengthen | Only the bid branch asserts anything. Choose deterministic input that requires a raise and assert both the decision and its legality. |
| Liar’s Dice AI, “should make reasonable decisions with low dice count” | Replace | The allowed list contains every decision kind. Specify a legal or strategic requirement for the low-count fixture, including quantity and face when it bids. |
| Liar’s Dice engine, “should resolve spot on correctly” | Strengthen | Reveal and non-null result checks establish that the phase opened. Use fixed dice to assert the success flag and exact change to the caller’s dice count. |
| Multiplayer safeAck, duplicate “returns a callable no-op for undefined” rows | Merge | `BAD_ACKS` already contains `undefined`. Remove the extra input so both fixture behavior and Stryker identities are unique. |
| Multiplayer action validation, “typeOnly builds a fresh object” | Strengthen | The comparison passes if validation returns `ok: false`. Assert success and the exact returned action, then verify it is a new reference. |
| Multiplayer client, “joinRoomAction normalizes the room code and stores session on success” | Strengthen | The ack already returns an uppercase code, and the test only inspects player state. Omit the server code in a separate case to exercise the fallback and assert persisted session data. |
| Multiplayer client, “sendAction treats a malformed ack as an internal failure” | Strengthen | The fixture sends only `true`. Also pass null and an object with an invalid `ok` field and assert the normalized error. |
| Multiplayer lobby, “does not throw when join is missing arguments” | Strengthen | The request surviving is useful. Also assert that it leaves room membership unchanged and that the same socket can make a valid join afterward. |
| Multiplayer shuffle, “should return the correct length” | Merge | The same-elements assertion already establishes length for a multi-element input. Keep the empty, singleton and deterministic bound checks. |
| App discovery, “ranks name matches above description matches” | Strengthen | Quixx matches the query through both its description and kind. Add a description-only fixture to isolate the ranking rule from kind and other metadata. |
| App discovery, “shortest and longest use typical time, ties in shelf order” | Strengthen | Checking one first result for each direction never compares two tied games. Add tied entries in known shelf order and check the resulting order. |
| Skull, “ends the game for the last player standing and at two points” | Split | Each simulation accepts either reason. Keep the bot-game invariant and add fixed cases for both terminal paths. |
| App room voting, “reopens the ballot with the current game kept, and Keep restores the room exactly” | Split | The case checks rejection before reopening, host-only keep with a matching round, exact restoration, and readiness after switching. Split those contracts while retaining the full restoration assertion. |
| Hearts rules, “follows suit, applies first-trick and unbroken-hearts restrictions, and ranks ace high” | Split | The cases cover several independent rules and two functions. Give follow-suit, first-trick restrictions, unbroken-hearts lead restrictions and winner ranking their own cases. |

### Seeded playthrough review

The 61 seeded cases check end-to-end contracts that direct engine tests usually cannot see. In the five standalone games, the eight-seed matrix compares per-recipient and spectator frames, verifies private data stays private and checks that each accepted move leads to a valid terminal room state. The later game scenarios cover specific socket transitions such as stock-draw redaction, simultaneous-pick visibility and deadline handling. Keep these integration checks when adding focused rule tests. Exact card, dice and scoring outcomes are easier to diagnose in smaller deterministic cases. Examples of useful focused coverage include Skull’s accepted disc names, Word Split’s round-number validation and the view total built from Yahtzee bonus counts. Their seeded socket cases catch changes in those paths.

## Coverage gaps to check across suites

The cards package has downstream coverage and no dedicated Vitest suite. The meld spike shows that the downstream paths leave the API's size guard and some set enumeration untested.

Kings Corner's standalone suite records all 126 mutants in its two AI modules as `NoCoverage`. The definition tests exercise timing and orchestration with substituted work. Add one direct, fixed game state to pin the actual AI move and one scenario for applying it.

The standalone multiplayer score shows no attributed coverage in `turnDriver.ts` and `gameDeadline.ts`. Several newer game definitions import these functions, so the app run is required to establish the downstream result. Keep this distinct from the verified subprocess coverage blind spot.

## Playwright source review

Playwright discovery listed 66 tests in 40 spec files. These verdicts are based on source inspection. Visibility checks on state-specific messages can establish a transition, such as a trick counter advancing. The gaps below concern checks that can pass without the action producing its intended state.

| Spec | Verdict | Finding |
| --- | --- | --- |
| boggle | Fix | The alert-or-word check accepts rejection. Submit a deterministic valid word and assert it appears in the player's list. |
| browseGames | Keep | Checks result changes and URL round-tripping. The single text read targets the expected results summary. |
| cant-stop | Fix | A bust returns before the move and stop assertions. Use a deterministic roll for the banking path. |
| cipher-post | Fix | The reveal heading establishes phase change. Assert the selected clue and locked guess appear in the reveal. |
| council-ledger | Keep | Checks the specific claim and a resolved outcome in the browser. |
| coup | Fix | Replace 500 ms polling sleeps with waits for explicit response controls or the action phase. Preserve the income log assertion. |
| crazyEights | Keep | Covers seat-specific rendering, spectator rejoin and host migration through the browser. |
| euchre | Keep | Exercises the pickup-to-play transition and checks the next trick and hand state across the sitting-out branch. |
| farkle | Trim | The repeated Score pad visibility check adds little. Keep the public dice and absence of player controls. |
| fault-line | Keep | Checks the public reveal and an opened-cache result after the player acts. |
| gameOverSocket | Fix | Observe socket creation across a defined navigation and lobby acknowledgement instead of relying on a 1.5 s sleep. Preserve the live socket count and seat ownership checks. |
| gin-rummy | Keep | Verifies draw and discard through the visible hand-size transition. |
| golf | Keep | Verifies the phone selection and resulting grid state. |
| harbor-dice | Keep | Checks that the selected die retains its face through a reroll and that a score is recorded. |
| hearts | Trim | Check the rules dialog once in this flow unless both entry points need explicit coverage. Keep the pass, trick and hand assertions. |
| hostNotice | Keep | Checks role-specific messages, focus and permission changes across clients. |
| hostTransfer | Trim | Manual transfer and changed row permissions overlap with `hostNotice`. Consolidate those checks while preserving transfer confirmation coverage. |
| inviteQr | Fix | The title promises the invite link. Decode the QR and assert its destination and room code. |
| joinBeforeLoad | Keep | Gates script delivery and verifies the early input reaches the lobby. |
| leaveConfirm | Keep | Covers role-dependent confirmation, dismissal and spectator leave. |
| lobbyLink | Keep | Exercises live-room preview, joining and missing-room recovery. |
| lobbyTable | Fix | The host result is polled, then the friend's table is read once. Poll the friend's result independently. |
| love-letter | Fix | A visible numbered icon can predate the action. Assert the chosen card appears in the play history or the hand changes. |
| night-market | Keep | Checks that a reveal reduces the hand and advances the pick number. |
| oh-hell | Keep | Covers house-rule selection and progression through hand scoring. |
| president | Keep | Checks that committing a play reduces the rendered hand. |
| reconnect | Fix | URL, title and absent error can pass while game state stays stale. After each reconnect, assert a game-specific rendered state or perform an action. |
| ridge-run | Keep | Distinguishes tentative steps from banked steps in rendered state. |
| roomVoting | Keep | Covers suggestions, confirmation, readiness and behavior when the room outgrows a game. |
| sharedScreenRoom | Keep | Verifies separate display and phone roles plus joining an existing room as a display. |
| sharedScreens | Fix | Assert that a move made on the phone updates each public table. The existing checks establish initial rendering and read-only controls. |
| signal-relay | Keep | Checks private hand consumption and the removal of an unavailable action. |
| skull | Fix | After revealing, verify a disc result or updated round state. A visible reveal control establishes only that the phase was reached. |
| smoke | Trim | Keep a small home-to-play smoke path. Detailed lobby creation and joining assertions recur in dedicated flows. |
| spades | Keep | Checks bid-to-play transition, confirmed selection, trick progression and hand depletion. |
| startAnyway | Keep | Checks the delayed override and its reset as guest readiness changes. |
| sushi-go | Keep | Verifies that a pick moves from hand to plate. |
| the-mind | Fix | A visible pile can reflect a bot's earlier move. Assert a consequence attributable to the player's selected card. |
| word-split | Keep | Exercises private submissions and public reveal across phones and the shared screen. |
| yahtzee | Keep | Checks the held-die state and that a score box changes after scoring. |


## Proposed fix batches

Effort covers focused tests and verification based on the findings so far.

| Area | First changes | Effort |
| --- | --- | --- |
| Multiplayer | Cover exact room capacity, timer lifecycle and malformed acknowledgement outcomes. Deduplicate the repeated fixture and preserve subprocess fault tests. | 1–2 days |
| Cards | Add a dedicated meld suite for hand bounds, competing triples and runs, and layoffs. | ½–1 day |
| Quixx | Delete the empty rejection case. Make phase-one marking and per-color dice removal deterministic, and check actual combo values. | ½ day |
| Booty Dice | Cover the exact victory threshold and negative summary. Consolidate the duplicate combo case. | ½ day |
| Crazy Eights | Replace conditional setup with fixed deals for the draw and wild-card paths. | ½ day |
| Kings Corner | Use fixed mandatory-king and pile fixtures. Add a direct case for the real AI path. | ½–1 day |
| Liar’s Dice | Assert exact challenge and Spot On outcomes, and replace broadly permissive AI assertions. | ½–1 day |
| App and new games | Split the multi-contract room voting and Hearts cases. Pin Spades contracts, the Yahtzee upper bonus boundary, and Sushi Go maki scoring with deterministic fixtures. | 1–2 days |
| Playwright | Fix pass-through branches and weak assertions first. Replace fixed waits and consolidate repeated lobby and rules-dialog checks. | 1–2 days |

## Tooling recommendation

Keep mutation testing opt-in after the first fix batches. A future `pnpm test:mutation` should accept project and source filters, default to related test coverage only when the selection has been verified, and retain JSON for attribution. Use a compatible pinned Stryker, Vitest and Node combination. Run the broad matrix when reviewing coverage across releases or investigating a risky shared change. The observed runtime favors targeted developer runs over a CI gate.
