<script lang="ts">
  import type { GameSocket } from '@parlor/multiplayer/client';
  import { CardBoard, ShipHull, GameOver, TurnBanner } from '@parlor/ui';
  import type { RoyaleView, RoyaleAction, Ability } from './types.js';
  import { grid as ocean, inside, lengths, label, area, line } from './rules.js';
  let {
    view,
    socket,
    playerId,
    isHost,
  }: { view: RoyaleView; socket: GameSocket<'fleet-royale'>; playerId: string; isHost: boolean } = $props();
  let grid = $derived(ocean.filter((c) => inside(c, view.size)));
  let draft = $state<number[][]>([]);
  let vertical = $state(false);
  let mode = $state<Ability | 'fire'>('fire');
  let target = $state<number>();
  let moving = $state(0);
  let pending = $state(false);
  let error = $state('');
  const modes = ['fire', 'sonar', 'barrage', 'relocate'] as const;
  const names = { fire: 'Fire', sonar: 'Sonar', barrage: 'Barrage', relocate: 'Relocate' };
  let me = $derived(view.players.find((p) => p.id === playerId));
  let placing = $derived(!!me && !me.ready);
  let mine = $derived(!!me && view.activePlayerId === me.id);
  let active = $derived(view.players.find((p) => p.id === view.activePlayerId));
  let ships = $derived(view.phase === 'deploy' && me ? draft : view.ships);
  let collisions = $derived(view.shots.filter((s) => s.collision));
  let shots = $derived(new Map(view.shots.map((s) => [s.cell, s])));
  let intact = $derived(
    view.ships.map((s, i) => (s.some((c) => shots.has(c)) ? -1 : i)).filter((i) => i >= 0),
  );
  let standings = $derived(
    view.players
      .map((p, seat) => ({
        ...p,
        seat,
        you: p === me,
        winner: p.id === view.winner,
        place: p.place ?? 1,
        detail: p.remaining + ' afloat',
      }))
      .sort((a, b) => a.place - b.place),
  );
  function preview(c: number) {
    if (placing) {
      if (draft.length === 3) return [];
      const cells = line(c, vertical, lengths[draft.length], view.size);
      return cells.some((v) => draft.flat().includes(v)) ? [] : cells;
    }
    if (!mine) return [];
    if (mode === 'sonar') return area(c, view.size);
    const cells =
      mode === 'fire' ? [c] : line(c, vertical, mode === 'barrage' ? 3 : lengths[moving], view.size);
    if (mode === 'relocate' && cells.every((v, i) => v === ships[moving]?.[i])) return [];
    return cells.some(
      (v) => shots.has(v) || ships.some((s, i) => s.includes(v) && (mode !== 'relocate' || i !== moving)),
    )
      ? []
      : cells;
  }
  let selected = $derived(target === undefined ? [] : preview(target));
  function shuffle() {
    const result: number[][] = [];
    for (const n of lengths) {
      const options = grid
        .flatMap((i) => [line(i, false, n, view.size), line(i, true, n, view.size)])
        .filter((s) => s.length && !s.some((v) => result.flat().includes(v)));
      result.push(options[Math.floor(Math.random() * options.length)]);
    }
    draft = result;
  }
  async function send(action: RoyaleAction) {
    if (pending) return;
    pending = true;
    error = '';
    try {
      const reply = await socket.timeout(5000).emitWithAck('game:action', action);
      if (!reply.ok) error = reply.message;
      else {
        target = undefined;
        mode = 'fire';
        vertical = false;
      }
    } catch {
      error = 'The table did not respond. Try again.';
    } finally {
      pending = false;
    }
  }
  function confirmMove() {
    if (target === undefined || !selected.length) return;
    if (mode === 'relocate') void send({ type: mode, ship: moving, cells: selected });
    else if (mode === 'barrage') void send({ type: mode, cells: selected });
    else void send({ type: mode, cell: target });
  }
</script>

<CardBoard wide label="Fleet Royale">
  {#if view.phase === 'game-over'}
    <GameOver
      headline={!view.winner
        ? 'Draw — all fleets sunk'
        : standings[0].you
          ? 'You win!'
          : standings[0].name + ' wins!'}
      {standings}
      onplayagain={isHost ? () => socket.emit('lobby:restartGame') : undefined}
      onlobby={isHost ? () => socket.emit('lobby:resetGame') : undefined}
    />
  {:else}
    <TurnBanner
      mine={mine || placing}
      title={placing
        ? draft.length === 3
          ? 'Fleet ready'
          : 'Place your ' + lengths[draft.length] + '-cell ship'
        : mine
          ? 'Choose your move'
          : active
            ? active.name + ' is aiming'
            : 'Waiting for deployments'}
      detail={view.phase === 'deploy'
        ? view.collisionsEnabled
          ? 'Overlaps hit both ships. A ship shifts only to prevent a sinking at launch.'
          : 'Overlapping ships shift to nearby water at launch.'
        : me?.place
          ? 'Fleet sunk. You can watch the battle.'
          : 'Last fleet afloat wins.'}
    />
  {/if}
  <div class="chart">
    <div class="crew">
      {#each view.players as p, i (p.id)}
        <span class:active={p === active}
          ><b>{i + 1}</b>
          {p === me ? 'You' : p.name}{p.bot ? ' · Bot' : !p.connected ? ' · Away' : ''} · {view.phase ===
          'deploy'
            ? p.ready
              ? 'Ready'
              : 'Placing'
            : p.remaining || 'Sunk'}</span
        >
      {/each}
    </div>
    {#if placing}
      <div class="tools">
        <button disabled={pending} onclick={shuffle}>Shuffle</button>
        <button disabled={pending || !draft.length} onclick={() => (draft = draft.slice(0, -1))}>Undo</button>
        <button disabled={pending} onclick={() => (vertical = !vertical)}
          >Rotate {vertical ? '↓' : '→'}</button
        >
        <button
          class="go"
          disabled={pending || draft.length !== 3}
          onclick={() => send({ type: 'deploy', ships: draft })}>Lock in</button
        >
      </div>
    {:else if mine}
      <div class="tools">
        {#each modes as m (m)}
          <button
            aria-pressed={mode === m}
            disabled={pending ||
              (m !== 'fire' && view.used.includes(m)) ||
              (m === 'relocate' && !intact.length)}
            onclick={() => {
              mode = m;
              target = undefined;
              moving = intact[0] ?? 0;
            }}>{names[m]}</button
          >
        {/each}
      </div>
      <p>
        {mode === 'sonar'
          ? 'Pick the center of a private 3×3 scan.'
          : mode === 'relocate'
            ? view.collisionsEnabled
              ? 'Move an intact ship. A collision can sink either ship or both.'
              : 'Choose an intact ship and its new starting square.'
            : mode === 'barrage'
              ? 'Choose the first of three shots.'
              : 'Select a square, then confirm. Each special move costs a turn and can be used once.'}
      </p>
      <div class="tools">
        {#if mode === 'relocate'}
          {#each intact as i (i)}
            <button
              aria-pressed={moving === i}
              onclick={() => {
                moving = i;
                target = undefined;
              }}>{label(ships[i][0])}</button
            >
          {/each}
        {/if}
        {#if mode === 'barrage' || mode === 'relocate'}
          <button onclick={() => (vertical = !vertical)}>Rotate {vertical ? '↓' : '→'}</button>
        {/if}
        <button class="go" disabled={pending || !selected.length} onclick={confirmMove}
          >{names[mode]} {target !== undefined && selected.length ? label(target) : '…'}</button
        >
      </div>
    {/if}
    {#if error}<p role="alert">{error}</p>{/if}
    {#if view.log.length}
      <details class="battle-log">
        <summary>Battle log · <span aria-live="polite">{view.log[0]}</span></summary>
        <ol aria-label="Recent turns, newest first">
          {#each view.log as event, i (i)}
            <li>{event}</li>
          {/each}
        </ol>
      </details>
    {/if}
    {#if collisions.length}
      <p class="collisions">✦ Collisions {collisions.map((s) => label(s.cell)).join(' · ')}</p>
    {/if}
    {#if view.search.cells.length}
      <p class="sweep" role="status">
        <strong>Sudden death</strong> · Gold sectors contain unhit ship sections, including yours. A hit clears
        the hints.
      </p>
    {:else if view.search.turns >= 8}
      <p class="sweep">
        Sudden death in {12 - view.search.turns} more {view.search.turns === 11 ? 'turn' : 'turns'} without a hit.
      </p>
    {/if}
    <div
      class="ocean"
      style:--side={view.size}
      role="group"
      aria-label={view.size + ' by ' + view.size + ' ocean'}
    >
      {#each grid as c (c)}
        {@const shot = shots.get(c)}
        {@const hot = !shot && view.search.cells.includes(c)}
        {@const ship = ships.findIndex((s) => s.includes(c))}
        {@const owner = view.players.findIndex((p) => p.id === shot?.wrecks[0])}
        {@const contact = view.scan?.contacts.includes(c)}
        {@const state = shot?.collision
          ? (ship >= 0 ? 'your ship hit in collision' : 'collision') +
            (shot.wrecks.length
              ? ' · wrecks ' +
                view.players
                  .filter((p) => shot.wrecks.includes(p.id))
                  .map((p) => p.name)
                  .join(', ')
              : '')
          : owner >= 0
            ? 'wreck ' + view.players[owner].name
            : shot
              ? shot.hit
                ? ship >= 0
                  ? 'your ship hit'
                  : 'hit'
                : 'miss'
              : ship >= 0
                ? 'your ship'
                : contact
                  ? 'sonar contact'
                  : 'water'}
        <button
          class:hot
          class:divider={c % 4 === 3}
          class:own={ship >= 0}
          class:hit={shot?.hit}
          class:wreck={owner >= 0}
          class:collision={shot?.collision}
          class:recent={view.last?.cells.includes(c)}
          class:echo={view.scan?.area.includes(c) && !shot}
          class:chosen={selected.includes(c)}
          aria-label={label(c) + ' ' + state + (hot ? ' in search sector' : '')}
          title={label(c) + ' · ' + state}
          disabled={pending || !preview(c).length}
          onclick={() => {
            if (placing) draft = [...draft, preview(c)];
            else target = c;
          }}
        >
          {#if shot || (contact && ship < 0)}
            <span>{shot?.collision ? '✦' : owner >= 0 ? owner + 1 : shot ? (shot.hit ? '×' : '·') : '◉'}</span
            >
          {/if}
        </button>
      {/each}
      {#each view.sunkShips.filter((s) => s.owner !== playerId) as wreck (wreck.owner + ':' + wreck.cells[0])}
        <ShipHull cells={wreck.cells} stride={16} sunk />
      {/each}
      {#each ships as cells, i (i)}
        <ShipHull {cells} stride={16} sunk={cells.every((c) => shots.has(c))} />
      {/each}
    </div>
    {#each collisions.filter((s) => s.wrecks.length) as collision (collision.cell)}
      <p>
        {label(collision.cell)} · Wrecks · {view.players
          .filter((p) => collision.wrecks.includes(p.id))
          .map((p) => p.name)
          .join(', ')}
      </p>
    {/each}
    <p>
      {view.size}×{view.size} · Teal ships are yours · × Hit · Dot = miss · Rust wrecks show captain numbers
    </p>
    {#if view.scan}<p>
        ◉ Enemy contacts at scan time · {view.scan.contacts.length} detected. Ships may have moved.
      </p>{/if}
  </div>
</CardBoard>

<style>
  .chart {
    width: 100%;
    max-width: 660px;
    margin: auto;
    box-sizing: border-box;
    padding: clamp(6px, 2vw, 16px);
    background: linear-gradient(150deg, #123954, #071e32);
    border-radius: 16px;
    color: #e1f5f6;
    text-align: center;
  }
  .tools,
  .crew {
    display: flex;
    justify-content: center;
    gap: 6px;
    flex-wrap: wrap;
    margin-bottom: 8px;
  }
  .crew span {
    font-size: 0.86rem;
    padding: 5px 8px;
    background: #254962;
    border-radius: 7px;
    overflow-wrap: anywhere;
  }
  .crew b {
    color: #ffc968;
  }
  .crew .active {
    outline: 2px solid #5ce0cf;
  }
  button {
    font: inherit;
    color: inherit;
    background: #1b516a;
    border: 1px solid #5390a1;
    border-radius: 6px;
    font-weight: bold;
    cursor: pointer;
  }
  button:disabled {
    cursor: default;
  }
  .tools button {
    min-height: 40px;
    padding: 5px 10px;
  }
  .tools button:disabled {
    opacity: 0.45;
  }
  .tools [aria-pressed='true'],
  .go {
    background: #ffcc71;
    color: #162c39;
  }
  .battle-log {
    margin: 8px 0;
    background: #0a263b;
    border-radius: 8px;
    text-align: left;
    font-size: 0.9rem;
    overflow-wrap: anywhere;
  }
  summary {
    padding: 10px;
    cursor: pointer;
    color: #ffcf79;
  }
  summary span {
    color: #e1f5f6;
  }
  .battle-log ol {
    max-height: 10rem;
    overflow: auto;
    margin: 0;
    padding: 0 12px 8px;
    list-style: none;
  }
  .battle-log li {
    border-top: 1px solid #345266;
    padding: 6px 0;
  }
  .ocean {
    display: grid;
    position: relative;
    isolation: isolate;
    grid-template-columns: repeat(var(--side), minmax(0, 1fr));
    gap: 1px;
    background: #143750;
  }
  .ocean button {
    aspect-ratio: 1;
    padding: 0;
    min-width: 0;
    border: 0;
    border-radius: 2px;
    font-size: clamp(0.78rem, 2.7vw, 1.4rem);
    line-height: 1;
    background: #225872;
  }
  .ocean button.divider {
    border-right: 1px solid #6693a8;
  }
  .ocean .own {
    background: #17485a;
    color: #0a4449;
  }
  .sweep {
    color: #ffda86;
  }
  .ocean button.hot {
    background: #946316;
    box-shadow: inset 0 0 0 1px #ffd676;
  }
  .ocean .hit {
    background: #cc4933;
    color: white;
  }
  .ocean button span {
    position: relative;
    z-index: 2;
  }
  .ocean .hit span {
    display: inline-grid;
    place-items: center;
    min-width: 1em;
    line-height: 1;
    border-radius: 50%;
    background: #a43125;
    color: white;
    font-size: 0.88em;
  }
  .ocean .wreck span {
    background: #51282a;
    color: #fff0d4;
    font-size: 0.75em;
  }
  .ocean .collision span {
    background: #ffb850;
    color: #452519;
  }
  .ocean .own.hit {
    box-shadow: inset 0 0 0 3px #6ddaca;
  }
  .ocean .wreck {
    background: #532c38;
    color: #ffd8be;
  }
  .collisions {
    color: #ffcd75;
  }
  .ocean .collision {
    background: #ffb850;
    color: #452519;
  }
  .ocean .echo {
    box-shadow: inset 0 0 0 1px #c5ec77;
    color: #e6fb81;
  }
  .ocean .recent {
    outline: 2px solid white;
    outline-offset: -2px;
  }
  .ocean button.chosen,
  button:enabled:hover {
    background: #ffce73;
    color: #173048;
  }
  button:focus-visible {
    outline: 2px solid white;
    z-index: 1;
  }
  p {
    font-size: 0.88rem;
    line-height: 1.35;
    margin: 8px auto;
  }
  @media (max-width: 480px) {
    .tools button {
      font-size: 0.82rem;
      padding: 4px 7px;
    }
  }
</style>
