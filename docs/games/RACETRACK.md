# Racetrack: implementation brief

Status: brief, not built (2026-12-24). Package `@parlor/racetrack`, id `racetrack`. Order and shared work: [PAPER-GAMES-PLAN.md](../PAPER-GAMES-PLAN.md).

## Overview

Drive a car around a track on graph paper. Each move repeats your last one, changed by at most one square in each direction, so speed builds slowly and takes just as long to lose. First over the finish line wins. **2–6 players**, about 10–15 minutes, bots supported. Peer mode and shared screen.

Traditional game with no known owner. Draw our own tracks.

## Rules

1. Cars start on separate points just past the finish line, at speed zero. Grid places are dealt at random.
2. A car has a velocity `(vx, vy)`. Each round every driver secretly picks a change of −1, 0 or +1 for each axis, giving nine choices. The car then travels in a straight line by its new velocity.
3. Choices are revealed together when everyone has locked in. Until then a driver can change theirs.
4. **Crash:** if the line touches the edge of the track, the car goes back to the point it left, its velocity becomes zero, and it sits out the next round.
5. **Bump:** if two or more cars finish a move on the same point, they all stay there and their velocities become zero. Paths may cross freely. A car that crashed or is sitting out can't bump or be bumped.
6. **Finish:** crossing the finish line forwards completes the lap. Crossing it backwards is a crash. A car that crosses the line and then leaves the track in the same move has finished.
7. The race ends after the first round in which anyone finishes. If several cars finish in that round, the one that crossed earliest along its move wins. An exact tie is a shared win.
8. Everyone else is ranked by distance left to the finish.

### Choices made for Parlor

- **Moves are simultaneous.** The usual version takes turns, and with a rule against landing on another car it favours whoever moves first. Moving together removes that and the waiting.
- **Crashing costs time, not the race.** Nobody sits out for good.
- **One lap only.** Longer races use longer tracks, so there is no lap counter.

## House rules

| id | Choices (first is default) |
|---|---|
| `track` | `loop` (gentle first track), `hairpin` (tight corners), `long` (longer straights) |
| `bumping` | `on`, `off` (cars can share a point) |

## Track geometry

A track is data in `rules.ts`:

```ts
interface Track {
  id: string;
  width: number; height: number;       // grid points; aim for at most 24 × 28
  outer: Point[]; inner: Point[];      // closed polygons
  finish: [Point, Point];              // spans the track from edge to edge
  forward: Point;                      // direction of legal crossing
  starts: Point[];                     // six, as level as the track allows
}
```

- Store edge and finish coordinates **doubled, as odd integers**, so they fall between grid points. No car can then stop exactly on an edge or the finish line, and every intersection test is integer maths with no rounding.
- A move is legal when its segment touches neither polygon. Touching a corner counts as a crash.
- Compare finish times as fractions by cross-multiplying, not by dividing.
- With backward crossings blocked, the ring behaves like a strip. A breadth-first search outwards from the finish therefore gives each point one distance to go, using single-square steps that obey the edges. Use it for ranking.

A track test must prove that there are six distinct starts, that every reachable point has a route to the finish, and that no start can cross the line backwards to win.

## State and actions

```ts
type RacetrackPhase = 'planning' | 'moving' | 'game-over';
type RacetrackAction =
  | { type: 'steer'; round: number; dx: -1 | 0 | 1; dy: -1 | 0 | 1 }
  | { type: 'unlock'; round: number };
```

- Seat: `position`, `velocity`, `sittingOut`, `trail` (points visited, with crash and bump marks), `choice`, `finishedAt`.
- `steer` locks in the choice. `round` rejects a late tap that belongs to the previous round.
- A driver who is sitting out counts as ready.
- `moving` is a timed reveal of about 1200 ms before the next round.
- **Hidden:** other drivers' choices. The view shows only who is ready. Positions, velocities and trails are public.
- The view includes the viewer's nine options with their landing point and whether each one crashes, so the client doesn't repeat the rules.

Use `createPersistentTurnDriver`, with Sushi Go as the model for simultaneous choices. An absent driver's stand-in chooses only after every present driver has.

## Board

- `TurnBanner`, then the track as SVG on graph paper in the Dots and Boxes style, then the steering pad.
- **Steer with a 3×3 pad of 48 px buttons below the track.** On a 358 px wide board the grid points are about 15 px apart, too small to tap. The centre button keeps the current velocity.
- First tap pencils the resulting line on the track. Tapping the same button again locks it in. Crash options are marked with a cross as well as a colour, and remain selectable.
- Trails use the seat pens. Give each car its number or initial so colour is never the only cue.
- Label pad buttons for screen readers: "Up and right, speed 3 across, 2 up. Crashes."
- Desktop: track on the left, pad and seats on the right. Arrow keys move around the pad.
- Shared screen: track, trails, standings and who is ready. Never show a locked choice.
- Animate cars along their lines together. With reduced motion, jump to the result.

## Bots

Search over `(x, y, vx, vy)` from the finish to get the fewest rounds left from any state. Compute it once per track and cache it. Playing the best move every time would be unbeatable for most families, so choose at random among moves within one round of the best, favouring better ones. Never choose a crash when a safe move exists. Bots ignore bumping.

Measure the search on the largest track before settling the cache: it runs on the game server.

## Tests

- Velocity carries over, and each axis changes by at most one.
- Crashes: crossing an edge, touching a corner, and jumping a narrow wall between two valid points.
- A crashed car returns, stops, misses exactly one round and can always move again.
- Bumps with two and three cars; crossing paths; a landing on a car that is sitting out.
- Finish: earliest crossing wins, exact tie shared, finish then edge counts, backwards crossing crashes.
- Hidden choices never appear in another player's view, the spectator view or the shared screen.
- Stale `round`, out-of-range steering and action while sitting out are rejected with state unchanged.
- Seeded bot games end on every track with 2 and 6 cars.
- Snapshot and restore in `planning` with some choices locked, and in `moving`.

## Open questions

- Does bumping feel fun or spiteful? Playtest with it on and off before fixing the default.
- Is one missed round the right crash penalty once players know the tracks?

## Source

- [Racetrack, Wikipedia](https://en.wikipedia.org/wiki/Racetrack_(game)): movement, crash variants, collision rule and first-mover advantage.
