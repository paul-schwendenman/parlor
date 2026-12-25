<script lang="ts">
  import type { GameSocket } from '@parlor/multiplayer/client';
  import { Button, CardBoard, ShipHull, Felt, GameOver, TurnBanner } from '@parlor/ui';
  import { coord, FLEET, grid, line, randomFleet, rows, SIZE } from './rules.js';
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
  type Draft = (number[] | null)[];

  const axis = Array.from({ length: SIZE }, (_, i) => i);

  // Placement: ships in FLEET order; null is a ship still to place. Every change
  // pushes the old draft so Undo can step back, Shuffle included.
  let draft = $state<Draft>(FLEET.map(() => null));
  let history = $state<Draft[]>([]);
  let vertical = $state(false);
  let hint = $state('');

  // Where the pointer or keyboard is. On touch, `armed` holds the square a
  // first tap picked; a second tap on it places or fires.
  let hover = $state<number | null>(null);
  let armed = $state<number | null>(null);
  let pointer = $state('mouse');
  let cursor = $state<Record<string, number>>({});
  let canHover = $state(true);

  let pending = $state(false);
  let error = $state('');

  $effect(() => {
    const query = matchMedia('(hover: hover)');
    const update = () => (canHover = query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  });

  let me = $derived(view.players.find((p) => p.id === playerId));
  let rival = $derived(view.players.find((p) => p.id !== playerId));
  let placing = $derived(!!me && !me.ready && view.phase === 'deploy');
  let firing = $derived(!!me && view.activePlayerId === playerId);
  let active = $derived(view.players.find((p) => p.id === view.activePlayerId));
  let over = $derived(view.phase === 'game-over');
  let next = $derived(draft.findIndex((s) => !s));
  let left = $derived(draft.filter((s) => !s).length);
  let taken = $derived(new Set(draft.flatMap((s) => s ?? [])));
  let touch = $derived(pointer === 'touch' || (!canHover && pointer !== 'keyboard'));
  let aim = $derived(armed ?? (touch ? null : hover));
  let ghost = $derived(placing && next >= 0 && aim !== null && !taken.has(aim) ? reach(aim) : null);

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

  function nameOf(id: string) {
    return view.players.find((p) => p.id === id)?.name ?? 'Someone';
  }

  /** The headline when the last shot sank a ship. */
  let sinkLine = $derived.by(() => {
    const shot = view.lastShot;
    if (shot?.sank === undefined) return '';
    const ship = FLEET[shot.sank].name;
    if (shot.by === playerId) return `You sank their ${ship}!`;
    if (me) return `${nameOf(shot.by)} sank your ${ship}!`;
    const target = view.players.find((p) => p.id !== shot.by);
    return `${nameOf(shot.by)} sank ${target?.name ?? 'their'}'s ${ship}!`;
  });

  /** One plain sentence about the last shot. */
  let shotLine = $derived.by(() => {
    const shot = view.lastShot;
    if (!shot) return '';
    const at = coord(shot.cell);
    if (shot.by === playerId) return `Your shot at ${at}: ${shot.hit ? 'hit' : 'miss'}.`;
    const who = nameOf(shot.by);
    if (!me) return `${who} fired at ${at}: ${shot.hit ? 'hit' : 'miss'}.`;
    if (!shot.hit) return `${who} missed at ${at}.`;
    const ship = me.fleet.findIndex((s) => s.includes(shot.cell));
    return `${who} hit your ${ship >= 0 ? FLEET[ship].name : 'fleet'} at ${at}.`;
  });

  let banner = $derived.by(() => {
    if (placing) {
      const ship = FLEET[next];
      if (!ship)
        return { title: 'Fleet ready', detail: hint || 'Lock in your fleet to start, or tap a ship to move it.' };
      const runs = `It runs ${vertical ? 'down' : 'across'}.`;
      const bad = ghost && !ghost.fits ? `Your ${ship.name} doesn't fit there. Pick another square or Rotate.` : '';
      const how = !touch
        ? `Click a square to place it. ${runs} Press R to turn it.`
        : `Tap a square to see it, then tap again to place it. ${runs}`;
      return { title: `Place your ${ship.name} (${ship.length})`, detail: bad || hint || how };
    }
    if (view.phase === 'deploy')
      return {
        title: `Waiting for ${rival?.name ?? 'the other player'} to place ships`,
        detail: me ? 'Your fleet is locked in.' : '',
      };
    const turn = firing ? 'Your shot' : active ? `${active.name} is aiming` : '';
    const aimed = firing && armed !== null ? `Tap ${coord(armed)} again to fire.` : '';
    if (sinkLine) return { title: sinkLine, detail: aimed || (firing ? 'Your shot. Pick a square.' : turn ? turn + '.' : '') };
    return {
      title: firing ? 'Your shot. Pick a square.' : turn,
      detail: aimed || shotLine || 'Sink all five enemy ships to win.',
    };
  });

  /** The squares the next ship would cover from `cell`, clipped at the edge, and whether it fits. */
  function reach(cell: number) {
    const ship = FLEET[next];
    const cells: number[] = [];
    for (let i = 0; i < ship.length; i++) {
      const c = cell + i * (vertical ? SIZE : 1);
      if (c >= SIZE * SIZE || (!vertical && Math.floor(c / SIZE) !== Math.floor(cell / SIZE))) break;
      cells.push(c);
    }
    return { cells, fits: cells.length === ship.length && cells.every((c) => !taken.has(c)) };
  }

  function edit(change: Draft) {
    history = [...history, draft];
    draft = change;
    hint = '';
    armed = null;
  }

  function place(cell: number) {
    const placed = draft.findIndex((s) => s?.includes(cell));
    if (placed >= 0) {
      edit(draft.map((s, i) => (i === placed ? null : s)));
      return;
    }
    const ship = FLEET[next];
    const run = line(cell, vertical ? SIZE : 1, ship.length);
    if (run.length && run.every((c) => !taken.has(c))) edit(draft.map((s, i) => (i === next ? run : s)));
    else hint = `Your ${ship.name} doesn't fit there. Pick another square or Rotate.`;
  }

  function rotate() {
    vertical = !vertical;
    hint = '';
  }

  function undo() {
    draft = history.at(-1) ?? draft;
    history = history.slice(0, -1);
    hint = '';
    armed = null;
  }

  function shuffle() {
    edit(randomFleet((n) => Math.floor(Math.random() * n)));
  }

  async function send(action: BattleshipAction) {
    if (pending) return;
    pending = true;
    error = '';
    try {
      const reply = await socket.timeout(5000).emitWithAck('game:action', action);
      if (!reply.ok) error = reply.message;
      else if (action.type === 'deploy') history = [];
    } catch {
      error = 'The table did not respond. Try again.';
    } finally {
      pending = false;
      armed = null;
    }
  }

  function canFire(board: Board, cell: number) {
    return firing && board !== me && !board.shots.some((s) => s.cell === cell);
  }

  function activate(board: Board, cell: number) {
    if (pending) return;
    if (placing && board === me) {
      // On touch an empty square previews first; a placed ship is picked up at once.
      if (pointer === 'touch' && armed !== cell && !taken.has(cell)) {
        armed = cell;
        hint = '';
        return;
      }
      place(cell);
      return;
    }
    if (!canFire(board, cell)) return;
    if (pointer === 'touch' && armed !== cell) {
      armed = cell;
      return;
    }
    void send({ type: 'fire', cell });
  }

  function move(event: KeyboardEvent, board: Board) {
    pointer = 'keyboard';
    const step = ({ ArrowUp: -SIZE, ArrowDown: SIZE, ArrowLeft: -1, ArrowRight: 1 } as Record<string, number>)[
      event.key
    ];
    if (step === undefined) return;
    event.preventDefault();
    const from = cursor[board.id] ?? 0;
    const to = from + step;
    if (to < 0 || to >= SIZE * SIZE) return;
    if (Math.abs(step) === 1 && Math.floor(to / SIZE) !== Math.floor(from / SIZE)) return;
    (event.currentTarget as HTMLElement).querySelector<HTMLElement>(`[data-cell="${to}"]`)?.focus();
  }

  function shipsOf(board: Board) {
    if (placing && board === me) return draft.flatMap((cells, i) => (cells ? [{ i, cells, state: 'afloat' }] : []));
    const sunk = new Set(board.sunk.map((s) => s.ship));
    const list = board.fleet.length
      ? board.fleet.map((cells, i) => ({ i, cells }))
      : board.sunk.map((s) => ({ i: s.ship, cells: s.cells }));
    return list.map(({ i, cells }) => ({
      i,
      cells,
      state: sunk.has(i) ? 'sunk' : board !== me && over ? 'revealed' : 'afloat',
    }));
  }

  /** Grid placement for a run of cells; the axis takes the first row and column. */
  function span(cells: number[]) {
    const first = Math.min(...cells);
    const across = cells.length === 1 || cells.includes(first + 1);
    const row = Math.floor(first / SIZE) + 2;
    const col = (first % SIZE) + 2;
    return across
      ? `grid-row: ${row}; grid-column: ${col} / span ${cells.length}`
      : `grid-row: ${row} / span ${cells.length}; grid-column: ${col}`;
  }

  function at(cell: number) {
    return `grid-row: ${Math.floor(cell / SIZE) + 2}; grid-column: ${(cell % SIZE) + 2}`;
  }

  function label(board: Board, cell: number) {
    const shot = board.shots.find((s) => s.cell === cell);
    const ships = placing && board === me ? draft : board.fleet;
    const ship = ships.findIndex((s) => s?.includes(cell));
    const sunk = board.sunk.find((s) => s.cells.includes(cell));
    const name = ship >= 0 ? FLEET[ship].name : sunk ? FLEET[sunk.ship].name : '';
    if (sunk) return `${coord(cell)} sunk, ${name}`;
    if (shot) return `${coord(cell)} ${shot.hit ? 'hit' : 'miss'}${name ? ', ' + name : ''}`;
    if (name) return `${coord(cell)} ${name}`;
    return `${coord(cell)} ${board === me ? 'open water' : 'unknown'}`;
  }
</script>

<svelte:window
  onkeydown={(e) => {
    if (!placing || e.key.toLowerCase() !== 'r' || e.metaKey || e.ctrlKey || e.altKey) return;
    if ((e.target as HTMLElement).closest('input, textarea, [contenteditable]')) return;
    rotate();
  }}
/>

{#snippet cross(size: number)}
  <svg width={size} height={size} viewBox="0 0 12 12" aria-hidden="true">
    <path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" />
  </svg>
{/snippet}

<CardBoard wide label="Battleship">
  {#if view.winner}
    <GameOver
      headline={standings[0].you ? 'You win!' : standings[0].name + ' wins!'}
      detail={sinkLine || shotLine}
      {standings}
      onplayagain={isHost ? () => socket.emit('lobby:restartGame') : undefined}
      onlobby={isHost ? () => socket.emit('lobby:resetGame') : undefined}
    />
  {:else}
    <TurnBanner mine={placing || firing} title={banner.title} detail={banner.detail || undefined} />
  {/if}

  <Felt tone="sea" label={placing ? 'Your fleet' : 'Battle waters'}>
    <div class="sea">
      {#if placing}
        <div class="controls">
          <Button variant="secondary" disabled={pending || next < 0} onclick={rotate}>
            <span class="with-icon">
              <svg
                class:down={vertical}
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2.25"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"><path d="M4 12h15M14 7l5 5-5 5" /></svg
              >
              Rotate<span class="sr-only">, ships run {vertical ? 'down' : 'across'}</span>
            </span>
          </Button>
          <Button variant="secondary" disabled={pending || !history.length} onclick={undo}>Undo</Button>
          <Button variant="secondary" disabled={pending} onclick={shuffle}>Shuffle</Button>
        </div>
      {/if}

      <div class="boards">
        {#each boards as board (board.id)}
          {@const own = board === me}
          {@const ships = shipsOf(board)}
          {@const last = board.shots.at(-1)}
          {@const struck = view.lastShot && view.lastShot.by !== board.id ? view.lastShot : undefined}
          {@const title = own ? 'Your fleet' : me ? board.name + "'s waters" : board.name}
          <section class="board" class:own={own && !placing}>
            <h2>
              <span>{title}{!board.bot && !board.connected ? ' · away' : ''}</span>
              <small>
                {#if view.phase === 'deploy'}
                  {own && placing ? (left ? `${left} to place` : 'All placed') : board.ready ? 'Ready' : 'Placing ships'}
                {:else}
                  {FLEET.length - board.sunk.length} of {FLEET.length} ships left
                {/if}
              </small>
            </h2>

            <!-- Arrow keys move focus between the grid's buttons: one tab stop per board. -->
            <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
            <div
              class="chart"
              class:targeting={firing && !own}
              role="group"
              aria-label={title}
              onkeydown={(e) => move(e, board)}
              onpointerleave={() => (hover = null)}
            >
              <span class="water" aria-hidden="true"></span>
              {#each axis as n (n)}
                <span class="axis" style="grid-row: 1; grid-column: {n + 2}" aria-hidden="true">{n + 1}</span>
                <span class="axis" style="grid-row: {n + 2}; grid-column: 1" aria-hidden="true">{rows[n]}</span>
              {/each}

              {#each ships as ship (ship.i + ':' + ship.state)}
                <span
                  class="hull {ship.state}"
                  class:fresh={ship.state === 'sunk' && struck?.sank === ship.i}
                  style={span(ship.cells)}
                  aria-hidden="true"
                ><ShipHull cells={ship.cells} sunk={ship.state === 'sunk'} /></span>
              {/each}

              {#if own && ghost}
                <span class="ghost" class:bad={!ghost.fits} style={span(ghost.cells)} aria-hidden="true"></span>
              {/if}

              {#each grid as cell (cell)}
                {@const shot = board.shots.find((s) => s.cell === cell)}
                {@const onSunk = board.sunk.some((s) => s.cells.includes(cell))}
                {@const live = placing ? own : canFire(board, cell)}
                <button
                  type="button"
                  class="cell"
                  class:live
                  class:aimed={!placing && !own && armed === cell}
                  class:last={!!shot && shot === last}
                  style={at(cell)}
                  data-cell={cell}
                  tabindex={(cursor[board.id] ?? 0) === cell ? 0 : -1}
                  aria-label={label(board, cell)}
                  aria-disabled={!live || pending}
                  onpointerdown={(e) => (pointer = e.pointerType)}
                  onpointerenter={(e) => e.pointerType === 'mouse' && (hover = cell)}
                  onfocus={() => {
                    cursor[board.id] = cell;
                    if (pointer === 'keyboard') hover = cell;
                  }}
                  onclick={() => activate(board, cell)}
                >
                  {#if shot?.hit}
                    <span class="peg hit" class:on-sunk={onSunk} class:fresh={shot === last && struck?.cell === cell}>
                      {@render cross(onSunk ? 14 : 12)}
                    </span>
                  {:else if shot}
                    <span class="peg miss" class:fresh={shot === last && struck?.cell === cell}></span>
                  {/if}
                </button>
              {/each}
            </div>

            <ul class="roster" aria-label={own ? 'Your ships' : board.name + "'s ships"}>
              {#each FLEET as s, i (i)}
                {@const down = board.sunk.some((x) => x.ship === i)}
                {@const set = placing && own && !!draft[i]}
                <li class:down class:next={placing && own && i === next}>
                  <span class="mini" style:--len={s.length} aria-hidden="true"></span>
                  <span>{s.name}{down ? ', sunk' : ''}</span>
                  {#if set}
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="3"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      role="img"
                      aria-label="placed"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg
                    >
                  {/if}
                </li>
              {/each}
            </ul>
            {#if view.phase !== 'deploy' && board === boards[0]}
              <ul class="legend" aria-label="Key">
                <li><span class="peg hit">{@render cross(10)}</span>Hit</li>
                <li><span class="peg miss"></span>Miss</li>
                <li><span class="mini sunk" style:--len={2}></span>Sunk</li>
                <li><span class="ring"></span>Last shot</li>
              </ul>
            {/if}
          </section>
        {/each}
      </div>

    </div>
  </Felt>

  {#if error}<p class="error" role="alert">{error}</p>{/if}

  {#if placing}
    <div class="action">
      {#if left}<p class="why">Place {left} more {left === 1 ? 'ship' : 'ships'} to lock in.</p>{/if}
      <Button shout disabled={pending || left > 0} onclick={() => send({ type: 'deploy', ships: draft as number[][] })}>
        Lock in fleet
      </Button>
    </div>
  {/if}
</CardBoard>

<style>
  .sea {
    --water: #2b5a74;
    --grid-line: rgba(253, 246, 236, 0.16);
    --hull: var(--color-linen, #f5ede0);
    --ink: var(--color-espresso, #3b2f2f);
    --clay: var(--color-terracotta-deep, #a9532d);
    --ease-out: cubic-bezier(0.16, 1, 0.3, 1);
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .controls {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 8px;
  }
  .with-icon {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .with-icon svg {
    transition: transform 200ms var(--ease-out);
  }
  .with-icon svg.down {
    transform: rotate(90deg);
  }

  .boards {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: flex-start;
    gap: 20px 28px;
  }
  .board {
    width: min(100%, 440px);
  }
  .board.own {
    width: min(100%, 320px);
  }
  h2 {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 8px;
    margin: 0 0 8px;
    font: 800 1.0625rem / 1.2 var(--font-heading);
  }
  small {
    font: 600 0.8125rem var(--font-body);
    color: var(--surface-muted);
    white-space: nowrap;
  }

  /* The chart: an axis row and column, then ten by ten. Hulls sit in the same
     grid under the cells, so a ship is one printed piece rather than squares. */
  .chart {
    display: grid;
    grid-template-columns: 1.25em repeat(10, 1fr);
    grid-template-rows: auto repeat(10, auto);
  }
  .water {
    grid-row: 2 / span 10;
    grid-column: 2 / span 10;
    background: var(--water);
    border: 2px solid var(--ink);
    border-radius: 8px;
  }
  .axis {
    display: grid;
    place-items: center;
    padding-bottom: 3px;
    font: 800 0.8125rem var(--font-heading);
    color: var(--surface-muted);
  }
  .cell {
    position: relative;
    z-index: 2;
    aspect-ratio: 1;
    min-width: 0;
    padding: 0;
    border: 0;
    box-shadow: inset -1px -1px 0 0 var(--grid-line);
    background: transparent;
    color: var(--color-cream, #fdf6ec);
    cursor: default;
    display: grid;
    place-items: center;
    -webkit-tap-highlight-color: transparent;
  }
  .cell.live {
    cursor: pointer;
  }
  .cell:focus-visible {
    z-index: 3;
    outline: 3px solid var(--color-cream, #fdf6ec);
    outline-offset: -3px;
    border-radius: 4px;
  }
  .cell.last,
  .targeting .cell.aimed {
    border-radius: 4px;
    box-shadow: inset 0 0 0 3px var(--color-mustard, #d4a843);
  }
  /* Aimed on touch: picked, waiting for the second tap. Butter means picked up. */
  .targeting .cell.aimed {
    background: var(--color-mustard-tint, #f3e2b6);
    box-shadow: inset 0 0 0 3px var(--color-mustard, #d4a843), inset 0 0 0 4px var(--ink);
  }
  @media (hover: hover) {
    .targeting .cell.live:hover {
      border-radius: 4px;
      background: color-mix(in srgb, var(--color-mustard-tint, #f3e2b6) 45%, transparent);
      box-shadow: inset 0 0 0 2px var(--color-mustard-tint, #f3e2b6);
    }
  }

  .hull {
    position: relative;
    z-index: 1;
    pointer-events: none;
    --ship-color: var(--hull);
    --wreck-color: var(--clay);
  }
  .hull.revealed {
    --ship-color: color-mix(in srgb, var(--hull) 70%, var(--water));
  }
  .ghost {
    position: relative;
    z-index: 1;
    margin: 3px;
    border: 2px solid var(--ink);
    border-radius: 999px;
    pointer-events: none;
    border-style: dashed;
    background: var(--color-mustard, #d4a843);
  }
  .ghost.bad {
    border-color: var(--color-cream, #fdf6ec);
    background: color-mix(in srgb, var(--clay) 60%, transparent);
  }

  .peg {
    position: relative;
    display: grid;
    place-items: center;
    border-radius: 50%;
  }
  .peg.hit {
    box-sizing: border-box;
    width: 62%;
    aspect-ratio: 1;
    border: 2px solid var(--ink);
    background: var(--color-terracotta, #c4663a);
    color: var(--color-cream, #fdf6ec);
  }
  /* On a sunk hull the clay already says it; the peg is just its cross. */
  .peg.hit.on-sunk {
    border: 0;
    background: none;
  }
  .peg.miss {
    width: 30%;
    aspect-ratio: 1;
    background: var(--color-cream, #fdf6ec);
  }

  .roster,
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 14px;
    margin: 10px 0 0;
    padding: 0;
    list-style: none;
    font: 600 0.8125rem var(--font-body);
  }
  .roster li,
  .legend li {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .mini {
    width: calc(var(--len) * 8px);
    height: 9px;
    border: 1.5px solid var(--ink);
    border-radius: 999px;
    background: var(--hull);
  }
  .roster li.next {
    color: var(--color-mustard, #d4a843);
    font-weight: 800;
  }
  .roster li.next .mini {
    background: var(--color-mustard, #d4a843);
  }
  .roster li.down .mini,
  .mini.sunk {
    background: var(--clay);
  }
  .roster li.down {
    color: var(--surface-muted);
  }

  .legend {
    margin-top: 6px;
    color: var(--surface-muted);
  }
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
  .legend .peg.hit {
    width: 18px;
    border-width: 1.5px;
  }
  .legend .peg.miss {
    width: 7px;
  }
  .legend .ring {
    width: 16px;
    height: 16px;
    border-radius: 4px;
    background: var(--water);
    box-shadow: inset 0 0 0 3px var(--color-mustard, #d4a843);
  }

  .action {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .action :global(.btn) {
    width: 100%;
  }
  .why {
    margin: 0;
    text-align: center;
    font: 500 0.875rem var(--font-body);
    color: var(--color-ink-muted, #71625a);
  }
  .error {
    margin: 0;
    text-align: center;
    font: 600 0.9375rem var(--font-body);
    color: var(--color-danger, #991b1b);
  }

  /* Motion. A peg drops into its hole; a miss splashes; a sinking ship turns
     clay and a mustard wake rings out from it. Only the newest shot animates. */
  @media (prefers-reduced-motion: no-preference) {
    .peg.fresh {
      animation: drop 260ms var(--ease-out) both;
    }
    .peg.miss.fresh::after {
      content: '';
      position: absolute;
      inset: -40%;
      border: 2px solid var(--color-cream, #fdf6ec);
      border-radius: 50%;
      animation: splash 600ms var(--ease-out) 80ms both;
      pointer-events: none;
    }
    .hull.fresh {
      animation: founder 520ms var(--ease-out) both;
    }
    .hull.fresh::after {
      content: '';
      position: absolute;
      inset: -2px;
      border-radius: 999px;
      outline: 3px solid var(--color-mustard, #d4a843);
      animation: wake 800ms var(--ease-out) 120ms both;
      pointer-events: none;
    }
    .ghost {
      transition: background-color 120ms ease;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .peg.fresh,
    .hull.fresh {
      animation: fade 200ms ease-out both;
    }
  }

  @keyframes drop {
    from {
      transform: scale(1.7);
      opacity: 0;
    }
    to {
      transform: scale(1);
      opacity: 1;
    }
  }
  @keyframes splash {
    from {
      transform: scale(0.5);
      opacity: 0.9;
    }
    to {
      transform: scale(1.6);
      opacity: 0;
    }
  }
  @keyframes founder {
    0% {
      background: var(--hull);
      transform: scale(1);
    }
    35% {
      transform: scale(1.06);
    }
    100% {
      background: var(--clay);
      transform: scale(1);
    }
  }
  @keyframes wake {
    from {
      outline-offset: 0;
      opacity: 1;
    }
    to {
      outline-offset: 12px;
      opacity: 0;
    }
  }
  @keyframes fade {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }
</style>
