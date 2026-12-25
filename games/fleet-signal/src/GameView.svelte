<script lang="ts">
  import type { GameSocket } from '@parlor/multiplayer/client';
  import { CardBoard, ShipHull, GameOver, TurnBanner } from '@parlor/ui';
  import { grid, line } from './rules.js';
  import type { FleetAction, FleetView } from './types.js';

  let {
    view,
    socket,
    playerId,
    isHost,
  }: {
    view: FleetView;
    socket: GameSocket<'fleet-signal'>;
    playerId: string;
    isHost: boolean;
  } = $props();

  let draft = $state<number[]>([]);
  let vertical = $state(false);
  let pending = $state(false);
  let error = $state('');
  let me = $derived(view.players.find((p) => p.id === playerId));
  let placing = $derived(!!me && !me.ready);
  let firing = $derived(!!me && view.activePlayerId === playerId);
  let active = $derived(view.players.find((p) => p.id === view.activePlayerId));
  let selected = $state<string>();
  let rivals = $derived(view.players.filter((p) => p !== me && !p.place));
  let target = $derived(rivals.find((p) => p.id === selected) ?? rivals[0]);
  let charts = $derived(
    placing && me
      ? [me]
      : view.winner || view.players.length === 2
        ? [...view.players].sort((a, b) => Number(a === me) - Number(b === me))
        : me
          ? [target, me]
          : [target],
  );
  let standings = $derived(
    view.players
      .map((p, seat) => ({
        ...p,
        seat,
        you: p === me,
        winner: p.id === view.winner,
        detail: 5 - p.shots.filter((s) => s.result < 0).length + ' sections afloat',
        place: p.place ?? 1,
      }))
      .sort((a, b) => a.place - b.place),
  );

  function preview(cell: number) {
    if (draft.length === 5) return [];
    const cells = line(cell, vertical ? 6 : 1, draft.length ? 2 : 3);
    return cells.some((c) => draft.includes(c)) ? [] : cells;
  }
  async function send(action: FleetAction) {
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
</script>

<CardBoard wide label="Fleet Signal">
  {#if view.winner}
    <GameOver
      headline={standings[0].you ? 'You win!' : standings[0].name + ' wins!'}
      {standings}
      onplayagain={isHost ? () => socket.emit('lobby:restartGame') : undefined}
      onlobby={isHost ? () => socket.emit('lobby:resetGame') : undefined}
    />
  {:else}
    <TurnBanner
      mine={placing || firing}
      title={placing
        ? draft.length === 5
          ? 'Fleet ready'
          : 'Place your ' + (draft.length ? 2 : 3) + '-cell ship'
        : firing
          ? 'Choose a target'
          : active
            ? active.name + ' is aiming'
            : 'Waiting for deployment'}
      detail={placing
        ? 'Choose the first square. Ships extend ' + (vertical ? 'down' : 'right') + '.'
        : me?.place
          ? 'Your fleet sank. Watch the remaining captains.'
          : 'Last fleet afloat wins.'}
    />
  {/if}
  <div class="sea">
    {#if placing}
      <div class="controls">
        <button disabled={pending || draft.length === 5} onclick={() => (vertical = !vertical)}
          >Rotate {vertical ? '↓' : '→'}</button
        >
        <button
          disabled={pending || !draft.length}
          onclick={() => (draft = draft.slice(0, draft.length === 5 ? 3 : 0))}>Undo</button
        >
        <button
          disabled={pending || draft.length !== 5}
          onclick={() => send({ type: 'deploy', cells: draft })}>Lock in</button
        >
      </div>
    {/if}
    {#if error}<p role="alert">{error}</p>{/if}
    {#if !placing && !view.winner && view.players.length > 2}
      <div class="controls" role="group" aria-label="Rival fleets">
        {#each view.players.filter((p) => p !== me) as rival (rival.id)}
          <button
            disabled={!!rival.place}
            aria-pressed={target === rival}
            onclick={() => (selected = rival.id)}
          >
            {rival.name} · {rival.place
              ? 'Sunk'
              : 5 - rival.shots.filter((s) => s.result < 0).length + ' left'}
          </button>
        {/each}
      </div>
    {/if}
    <div class="charts">
      {#each charts as p (p.id)}
        {@const fleet = placing ? draft : p.fleet}
        {@const shapes = fleet.length
          ? [fleet.slice(0, 3), fleet.slice(3)].filter((ship) => ship.length)
          : p.sunk}
        <section>
          <h3>
            {p === me ? 'Your fleet' : p.name}{p.bot ? ' · Bot' : !p.connected ? ' · Away' : ''}
            <small
              >{view.phase === 'deploy'
                ? p.ready
                  ? 'Ready'
                  : 'Deploying'
                : p.shots.filter((s) => s.result < 0).length + ' / 5 hit'}</small
            >
          </h3>
          <div class="grid">
            {#each shapes as cells (cells[0])}
              <ShipHull {cells} stride={6} sunk={p.sunk.some((s) => s[0] === cells[0])} />
            {/each}
            {#each grid as cell (cell)}
              {@const shot = p.shots.find((s) => s.cell === cell)}
              {@const ship = (placing ? draft : p.fleet).includes(cell)}
              {@const label = 'ABCDEF'[Math.floor(cell / 6)] + ((cell % 6) + 1)}
              <button
                class:ship
                class:hit={shot?.result === -1}
                class:last={!!shot && shot === p.shots.at(-1)}
                aria-label={label +
                  ' ' +
                  (shot ? (shot.result < 0 ? 'hit' : 'echo ' + shot.result) : ship ? 'ship' : 'unknown')}
                disabled={pending || (placing ? !preview(cell).length : !firing || p === me || !!shot)}
                onclick={() => {
                  if (placing) draft = [...draft, ...preview(cell)];
                  else void send({ type: 'fire', target: p.id, cell });
                }}
              >
                {#if shot}<span>{shot.result < 0 ? '×' : shot.result}</span>{/if}
              </button>
            {/each}
          </div>
        </section>
      {/each}
    </div>
    {#if !placing}<p>
        × Hit · Rust ships are sunk. Numbers count adjacent ship cells ↑ ↓ ← → including hits.
      </p>{/if}
  </div>
</CardBoard>

<style>
  .sea {
    width: 100%;
    overflow: auto;
    background: radial-gradient(ellipse at top, #165664, #092638);
    color: #e1faf5;
    border-radius: 16px;
    padding: 12px;
    box-sizing: border-box;
  }
  .charts,
  .controls {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 12px;
  }
  section {
    width: min(100%, 340px);
  }
  h3 {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin: 8px 0;
    font-size: 1rem;
  }
  small {
    color: #a4dfdd;
  }
  .grid {
    position: relative;
    isolation: isolate;
    display: grid;
    grid-template-columns: repeat(6, 1fr);
    gap: 3px;
  }
  button {
    font: inherit;
    font-weight: bold;
    border: 1px solid #72c2c9;
    border-radius: 6px;
    background: #155369;
    color: white;
    cursor: pointer;
  }
  .grid button {
    aspect-ratio: 1;
    padding: 0;
    font-size: 1.25rem;
  }
  button:disabled {
    cursor: default;
    background: #0b3447;
    border-color: #29586b;
    color: #9aced8;
  }
  button.ship {
    background: #164856;
    color: #165161;
  }
  button.hit {
    background: #622e2c;
    color: white;
  }
  .grid span {
    position: relative;
    z-index: 2;
  }
  button.hit span {
    display: inline-grid;
    place-items: center;
    width: 1.14em;
    height: 1.14em;
    border-radius: 50%;
    background: #a52c23;
    box-shadow: 0 0 0 1px #ffe1b1;
  }
  button.last {
    outline: 2px solid #ffd078;
    outline-offset: -3px;
  }
  button:enabled:hover,
  button:focus-visible,
  .controls button:enabled {
    background: #ffcd73;
    color: #142b3e;
  }
  .controls button[aria-pressed='false']:enabled {
    background: #155369;
    color: white;
  }
  .controls button {
    padding: 8px 12px;
  }
  p {
    text-align: center;
    font-size: 0.9rem;
  }
</style>
