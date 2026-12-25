<script lang="ts">
  import type { GameSocket } from '@parlor/multiplayer/client';
  import { CardBoard, GameOver, ShipHull, TurnBanner } from '@parlor/ui';
  import { coord, FLEET, FLEET_CELLS, grid, line, randomFleet, rows, SIZE } from './rules.js';
  import type { BattleshipAction, BattleshipView } from './types.js';

  let {
    view,
    socket,
    playerId,
    isHost,
  }: {
    view: BattleshipView;
    socket: GameSocket<'battleship'>;
    playerId: string;
    isHost: boolean;
  } = $props();

  type Board = BattleshipView['players'][number];

  let draft = $state<number[][]>([]);
  let vertical = $state(false);
  let hover = $state<number | null>(null);
  let pending = $state(false);
  let error = $state('');

  let me = $derived(view.players.find((p) => p.id === playerId));
  let rival = $derived(view.players.find((p) => p.id !== playerId));
  let placing = $derived(!!me && !me.ready && view.phase === 'deploy');
  let firing = $derived(!!me && view.activePlayerId === playerId);
  let active = $derived(view.players.find((p) => p.id === view.activePlayerId));
  let nextShip = $derived(FLEET[draft.length]);
  let previewCells = $derived(hover === null ? [] : preview(hover));

  /** Target waters first, your own fleet second. Spectators see both in seat order. */
  let boards = $derived(placing && me ? [me] : me && rival ? [rival, me] : view.players);

  let standings = $derived(
    view.players
      .map((p, seat) => ({
        ...p,
        seat,
        you: p === me,
        winner: p.id === view.winner,
        detail: `${FLEET.length - p.sunk.length} of ${FLEET.length} ships afloat`,
        place: p.id === view.winner ? 1 : 2,
      }))
      .sort((a, b) => a.place - b.place),
  );

  let report = $derived.by(() => {
    const shot = view.lastShot;
    if (!shot) return '';
    const who = shot.by === playerId ? 'You' : (view.players.find((p) => p.id === shot.by)?.name ?? 'Someone');
    const at = coord(shot.cell);
    if (shot.sank !== undefined) {
      const whose = shot.by === playerId ? 'their' : me ? 'your' : 'the';
      return `${who} sank ${whose} ${FLEET[shot.sank].name} at ${at}!`;
    }
    return `${who} fired at ${at}: ${shot.hit ? 'hit' : 'miss'}.`;
  });

  function preview(cell: number) {
    if (!nextShip) return [];
    const cells = line(cell, vertical ? SIZE : 1, nextShip.length);
    return cells.some((c) => draft.flat().includes(c)) ? [] : cells;
  }

  function shipAt(board: Board, cell: number) {
    const ships = placing ? draft : board.fleet;
    return ships.findIndex((s) => s.includes(cell));
  }

  async function send(action: BattleshipAction) {
    if (pending) return;
    pending = true;
    error = '';
    try {
      const reply = await socket.timeout(5000).emitWithAck('game:action', action);
      if (!reply.ok) error = reply.message;
      else draft = [];
    } catch {
      error = 'The table did not respond. Try again.';
    } finally {
      pending = false;
    }
  }

  function afloat(board: Board) {
    return FLEET_CELLS - board.shots.filter((s) => s.hit).length;
  }
</script>

<svelte:window onkeydown={(e) => placing && e.key.toLowerCase() === 'r' && (vertical = !vertical)} />

<CardBoard wide label="Battleship">
  {#if view.winner}
    <GameOver
      headline={standings[0].you ? 'You win!' : standings[0].name + ' wins!'}
      detail={report}
      {standings}
      onplayagain={isHost ? () => socket.emit('lobby:restartGame') : undefined}
      onlobby={isHost ? () => socket.emit('lobby:resetGame') : undefined}
    />
  {:else}
    <TurnBanner
      mine={placing || firing}
      title={placing
        ? nextShip
          ? `Place your ${nextShip.name} (${nextShip.length})`
          : 'Fleet ready'
        : firing
          ? 'Your shot. Pick a square.'
          : active
            ? active.name + ' is aiming'
            : 'Waiting for the other fleet'}
      detail={placing
        ? nextShip
          ? `Tap where it starts. It runs ${vertical ? 'down' : 'right'}. Press R or Rotate to turn it.`
          : 'Lock in to put to sea.'
        : report || 'Sink all five enemy ships to win.'}
    />
  {/if}

  <div class="sea">
    {#if placing}
      <div class="controls">
        <button disabled={pending || !nextShip} onclick={() => (vertical = !vertical)}>
          Rotate {vertical ? '↓' : '→'}
        </button>
        <button disabled={pending || !draft.length} onclick={() => (draft = draft.slice(0, -1))}>Undo</button>
        <button disabled={pending} onclick={() => (draft = randomFleet((n) => Math.floor(Math.random() * n)))}>
          Shuffle
        </button>
        <button
          class="primary"
          disabled={pending || draft.length !== FLEET.length}
          onclick={() => send({ type: 'deploy', ships: draft })}>Lock in</button
        >
      </div>
    {/if}
    {#if error}<p class="error" role="alert">{error}</p>{/if}

    <div class="boards">
      {#each boards as board (board.id)}
        {@const own = board === me}
        {@const fleet = placing ? draft : board.fleet}
        {@const hulls = fleet.length ? fleet : board.sunk.map((s) => s.cells)}
        {@const target = firing && !own}
        <section class:own={own && !placing}>
          <h3>
            <span
              >{own ? 'Your fleet' : me ? board.name + "'s waters" : board.name}{!board.bot &&
              !board.connected
                ? ' · Away'
                : ''}</span
            >
            <small
              >{view.phase === 'deploy'
                ? board.ready
                  ? 'Ready'
                  : 'Deploying'
                : `${afloat(board)} of ${FLEET_CELLS} afloat`}</small
            >
          </h3>
          <div class="chart" role="group" aria-label={own ? 'Your fleet' : board.name + "'s waters"}>
            <span class="corner" aria-hidden="true"></span>
            {#each Array.from({ length: SIZE }, (_, i) => i + 1) as n (n)}
              <span class="axis" aria-hidden="true">{n}</span>
            {/each}
            {#each hulls as cells (cells[0])}
              {@const first = Math.min(...cells)}
              {@const across = cells.includes(first + 1)}
              <span
                class="ship-outline"
                style:grid-row={Math.floor(first / SIZE) + 2 + ' / span ' + (across ? 1 : cells.length)}
                style:grid-column={(first % SIZE) + 2 + ' / span ' + (across ? cells.length : 1)}
              >
                <ShipHull {cells} sunk={board.sunk.some((s) => s.cells.includes(first))} />
              </span>
            {/each}
            {#each grid as cell (cell)}
              {@const shot = board.shots.find((s) => s.cell === cell)}
              {@const ship = shipAt(board, cell)}
              {@const sunk = board.sunk.some((s) => s.cells.includes(cell))}
              {#if cell % SIZE === 0}
                <span class="axis" aria-hidden="true">{rows[cell / SIZE]}</span>
              {/if}
              <button
                class:ship={ship >= 0}
                class:sunk
                class:hit={shot?.hit}
                class:miss={shot && !shot.hit}
                class:last={!!shot && shot === board.shots.at(-1)}
                class:preview={placing && previewCells.includes(cell)}
                aria-label={coord(cell) +
                  ' ' +
                  (sunk ? 'sunk' : shot ? (shot.hit ? 'hit' : 'miss') : ship >= 0 ? FLEET[ship].name : 'open water')}
                disabled={pending || (placing ? !preview(cell).length : !target || !!shot)}
                onpointerenter={() => (hover = cell)}
                onpointerleave={() => hover === cell && (hover = null)}
                onfocus={() => (hover = cell)}
                onclick={() => {
                  if (placing) draft = [...draft, preview(cell)];
                  else void send({ type: 'fire', cell });
                }}
              >
                {#if shot?.hit}<span class="peg" aria-hidden="true">×</span>{:else if shot}<span
                    class="dot"
                    aria-hidden="true"
                  ></span>{/if}
              </button>
            {/each}
          </div>
          <ul class="roster" aria-label={own ? 'Your ships' : board.name + "'s ships"}>
            {#each FLEET as s, i (i)}
              {@const down = board.sunk.some((x) => x.ship === i)}
              {@const set = placing && i < draft.length}
              <li class:down class:set class:next={placing && i === draft.length}>
                <span class="hull" style:--len={s.length} aria-hidden="true"></span>
                {s.name}{down ? ' · sunk' : ''}
              </li>
            {/each}
          </ul>
        </section>
      {/each}
    </div>
  </div>
</CardBoard>

<style>
  .sea {
    --water: #2f5f7a;
    --water-deep: #1f4256;
    --line: #6f9db3;
    width: 100%;
    box-sizing: border-box;
    padding: 12px;
    border: 2.5px solid var(--color-espresso, #3b2f2f);
    border-radius: 18px;
    background: var(--water-deep);
    color: var(--color-cream, #fdf6ec);
    font-family: var(--font-body);
  }
  .controls,
  .boards {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 12px 20px;
  }
  .controls {
    margin-bottom: 12px;
    gap: 8px;
  }
  .controls button {
    min-height: 44px;
    padding: 8px 16px;
    border: 2.5px solid var(--color-espresso, #3b2f2f);
    border-radius: 12px;
    background: var(--color-paper, #fff);
    color: var(--color-espresso, #3b2f2f);
    font: 700 0.95rem var(--font-heading);
    cursor: pointer;
  }
  .controls button.primary:enabled {
    background: var(--color-mustard, #d4a843);
  }
  .controls button:disabled {
    opacity: 0.5;
    cursor: default;
  }
  section {
    width: min(100%, 440px);
  }
  section.own {
    width: min(100%, 320px);
  }
  h3 {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 8px;
    margin: 4px 0 8px;
    font: 800 1rem var(--font-heading);
  }
  small {
    font: 500 0.85rem var(--font-body);
    color: #c9dde6;
  }
  .ship-outline {
    position: absolute;
    inset: 0;
    pointer-events: none;
    --ship-color: #f5ede0;
  }
  .chart {
    position: relative;
    isolation: isolate;
    display: grid;
    grid-template-rows: auto repeat(10, auto);
    grid-template-columns: 1.1em repeat(10, 1fr);
    gap: 2px;
    align-items: center;
  }
  .axis {
    text-align: center;
    font: 700 0.7rem var(--font-heading);
    color: #a9c6d4;
  }
  .chart button {
    position: relative;
    aspect-ratio: 1;
    min-width: 0;
    padding: 0;
    border: 1px solid var(--line);
    border-radius: 4px;
    background: var(--water);
    color: inherit;
    cursor: pointer;
    display: grid;
    place-items: center;
  }
  .chart button:disabled {
    cursor: default;
  }
  .chart button:enabled:hover,
  .chart button:focus-visible {
    background: var(--color-mustard-tint, #f3e2b6);
    outline: none;
  }
  .chart button.preview {
    background: var(--color-mustard, #d4a843);
  }
  .chart button.ship {
    background: var(--water);
    border-color: var(--color-espresso, #3b2f2f);
  }
  .chart button.hit {
    background: var(--color-terracotta, #c4663a);
    border-color: var(--color-espresso, #3b2f2f);
  }
  .chart button.sunk {
    background: var(--color-espresso, #3b2f2f);
    border-color: var(--color-terracotta, #c4663a);
  }
  .chart button.last {
    outline: 2.5px solid var(--color-mustard, #d4a843);
    outline-offset: -2px;
  }
  .peg {
    position: relative;
    z-index: 2;
    text-shadow: 0 1px 3px #09283a;
    font: 900 clamp(0.8rem, 3.5vw, 1.2rem) / 1 var(--font-heading);
    color: var(--color-cream, #fdf6ec);
  }
  .dot {
    width: 32%;
    aspect-ratio: 1;
    border-radius: 50%;
    background: var(--color-cream, #fdf6ec);
    opacity: 0.85;
  }
  .roster {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 12px;
    margin: 8px 0 0;
    padding: 0;
    list-style: none;
    font-size: 0.8rem;
    color: #d6e4ea;
  }
  .roster li {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .hull {
    width: calc(var(--len) * 7px);
    height: 7px;
    border-radius: 4px;
    background: var(--water);
  }
  .roster li.down {
    text-decoration: line-through;
    opacity: 0.6;
  }
  .roster li.down .hull {
    background: var(--color-terracotta, #c4663a);
  }
  .roster li.next {
    color: var(--color-mustard, #d4a843);
    font-weight: 700;
  }
  .roster li.next .hull {
    background: var(--color-mustard, #d4a843);
  }
  .roster li.set {
    opacity: 0.7;
  }
  .error {
    margin: 0 0 8px;
    text-align: center;
    color: #ffd8c8;
  }
  @media (prefers-reduced-motion: no-preference) {
    .chart button {
      transition: background-color 120ms ease;
    }
  }
</style>
