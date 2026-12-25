<script lang="ts">
  import type { GameSocket } from '@parlor/multiplayer/client';
  import { GameOver, CardBoard, TurnBanner } from '@parlor/ui';
  import type { MineView, MineAction } from './types.js';
  let {
    view,
    socket,
    playerId,
    isHost,
  }: { view: MineView; socket: GameSocket<'minefield'>; playerId: string; isHost: boolean } = $props();
  let mines = $state(8);
  let mode = $state<MineView['mode']>('team');
  let marking = $state(false);
  let pending = $state(false);
  let error = $state('');
  let mine = $derived(view.activePlayerId === playerId && !!playerId);
  let active = $derived(view.players.find((p) => p.id === view.activePlayerId));
  let solo = $derived(view.players.length === 1);
  let contest = $derived(view.mode === 'contest');
  let over = $derived(view.phase === 'game-over');
  let standings = $derived(
    view.players
      .map((p, seat) => {
        const place = 1 + view.players.filter((q) => q.score > p.score).length;
        return {
          ...p,
          seat,
          you: p.id === playerId,
          place,
          winner: contest ? place === 1 : view.remaining === 0,
          detail: contest ? p.score + ' pts' : view.remaining + ' safe tiles left',
        };
      })
      .sort((a, b) => a.place - b.place),
  );
  async function send(action: MineAction) {
    if (!mine || pending) return;
    pending = true;
    error = '';
    try {
      const reply = await socket.timeout(5000).emitWithAck('game:action', action);
      if (!reply.ok) error = reply.message;
      else marking = false;
    } catch {
      error = 'The table did not respond. Try again.';
    } finally {
      pending = false;
    }
  }
</script>

<CardBoard label="Minefield">
  {#if over}
    <GameOver
      headline={contest
        ? standings[1]?.winner
          ? 'Shared win!'
          : standings[0].name + ' wins!'
        : view.remaining
          ? 'Out of lives'
          : 'Field cleared!'}
      {standings}
      onplayagain={isHost ? () => socket.emit('lobby:restartGame') : undefined}
      onlobby={isHost ? () => socket.emit('lobby:resetGame') : undefined}
    />
  {:else}
    <TurnBanner
      {mine}
      title={mine
        ? view.phase === 'setup'
          ? 'Choose your field'
          : marking
            ? 'Mark a suspected mine'
            : 'Dig a safe tile'
        : active?.name + (view.phase === 'setup' ? ' is choosing the field' : ' is digging')}
      detail={view.phase === 'setup' || view.last === undefined
        ? 'Your first dig is safe.'
        : contest
          ? 'Safe dig +1 · Mine −2'
          : 'Clear every safe tile.'}
    />
  {/if}
  <div class="panel">
    {#if view.phase === 'setup'}
      <div class="setup">
        <h2>Minefield</h2>
        {#if !solo}
          <div class="row">
            {#each ['team', 'contest'] as option (option)}
              <button
                disabled={!mine}
                aria-pressed={mode === option}
                onclick={() => (mode = option === 'team' ? 'team' : 'contest')}
                >{option === 'team' ? 'Cooperative' : 'Competitive'}</button
              >
            {/each}
          </div>
        {/if}
        <p>
          {solo
            ? 'One life. Clear every safe tile.'
            : mode === 'team'
              ? 'Share three lives and take turns digging.'
              : 'Score one per safe dig. Lose two per mine.'}
        </p>
        <div class="row">
          {#each [8, 12, 16] as count, i (count)}
            <button disabled={!mine} aria-pressed={mines === count} onclick={() => (mines = count)}
              >{['Easy', 'Medium', 'Hard'][i]}<br />{count} mines</button
            >
          {/each}
        </div>
        {#if mine}<button
            class="start"
            disabled={pending}
            onclick={() => send({ type: 'start', mode: solo ? 'team' : mode, mines })}>Start digging</button
          >{/if}
      </div>
    {:else}
      <div class="stats">
        <span>{view.mines} mines</span><span>{view.remaining} safe left</span><span
          >{contest ? 'Contest' : '♥ ' + view.lives}</span
        >
      </div>
      <div class="grid">
        {#each view.tiles as tile, i (i)}
          {@const label = 'ABCDEFGH'[Math.floor(i / 8)] + ((i % 8) + 1)}
          {@const covered = tile === 'hidden' || tile === 'flag'}
          <button
            class:covered
            class:bomb={tile === 'mine'}
            class:last={view.last === i}
            class:flag={tile === 'flag'}
            data-clue={tile}
            aria-label={label + ' ' + tile}
            disabled={!mine || pending || !covered}
            onclick={() => send({ type: marking || tile === 'flag' ? 'flag' : 'dig', cell: i })}
          >
            {tile === 'mine' ? '✹' : tile === 'flag' ? '⚑' : tile === 'hidden' || tile === 0 ? '' : tile}
          </button>
        {/each}
      </div>
      {#if !over}
        <div class="row">
          <button aria-pressed={!marking} disabled={!mine} onclick={() => (marking = false)}>Dig</button>
          <button
            aria-pressed={marking}
            disabled={!mine || view.last === undefined}
            onclick={() => (marking = true)}>⚑ Flag</button
          >
        </div>
        <p>Numbers count nearby mines, including diagonals. Tap a flag to remove it.</p>
      {/if}
    {/if}
    {#if error}<p role="alert">{error}</p>{/if}
  </div>
  {#if !solo && !over}
    <div class="players">
      {#each view.players as p (p.id)}
        <span class:active={active === p}
          >{p.name}{p.bot ? ' · Bot' : !p.connected ? ' · Away' : ''}{contest
            ? ' · ' + p.score + ' pts'
            : ''}</span
        >
      {/each}
    </div>
  {/if}
</CardBoard>

<style>
  .panel {
    background: #173e36;
    color: #fff7da;
    padding: clamp(10px, 3vw, 20px);
    border-radius: 18px;
    text-align: center;
    box-shadow: 0 4px #0d2822;
  }
  .setup {
    padding: 12px 0;
  }
  h2 {
    font:
      bold 2.2rem Georgia,
      serif;
    margin: 0 0 24px;
  }
  .stats,
  .row,
  .players {
    display: flex;
    gap: 6px;
    justify-content: center;
  }
  .stats {
    justify-content: space-between;
    font-weight: 700;
    margin-bottom: 12px;
    font-variant-numeric: tabular-nums;
  }
  button {
    border: 1px solid #8cb6a3;
    background: #215249;
    color: inherit;
    border-radius: 8px;
    min-height: 42px;
    cursor: pointer;
    font: inherit;
    font-weight: bold;
  }
  button:disabled {
    cursor: default;
  }
  .row button {
    flex: 1;
    padding: 8px 2px;
  }
  button[aria-pressed='true'],
  .start {
    background: #ffcf68;
    color: #342b14;
    border-color: #ffdf9b;
  }
  .start {
    width: 100%;
    margin-top: 20px;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(8, 1fr);
    gap: 3px;
    margin-bottom: 14px;
  }
  .grid button {
    min-width: 0;
    min-height: 0;
    padding: 0;
    aspect-ratio: 1;
    border-radius: 5px;
    border: 0;
    color: #654579;
    background: #efe6ca;
    font-size: clamp(1rem, 4vw, 1.5rem);
    font-weight: 900;
  }
  .grid .covered {
    background: #6cab8d;
    box-shadow:
      inset 0 -4px #438169,
      inset 0 2px #9cccb2;
  }
  .grid .flag {
    color: #172c29;
    background: #ffd478;
  }
  .grid .bomb {
    color: white;
    background: #b4342c;
  }
  .grid [data-clue='1'] {
    color: #2157a2;
  }
  .grid [data-clue='2'] {
    color: #146341;
  }
  .grid [data-clue='3'] {
    color: #a5301e;
  }
  .grid .last {
    outline: 3px solid #ed932e;
    outline-offset: -3px;
  }
  button:enabled:hover {
    filter: brightness(1.15);
  }
  button:focus-visible {
    outline: 3px solid white;
  }
  p {
    font-size: 0.92rem;
    line-height: 1.4;
  }
  .players {
    flex-wrap: wrap;
  }
  .players span {
    padding: 5px 9px;
    border-radius: 8px;
    overflow-wrap: anywhere;
  }
  .active {
    background: #ffcf68;
    color: #342b14;
  }
</style>
