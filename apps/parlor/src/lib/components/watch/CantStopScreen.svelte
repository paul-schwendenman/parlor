<script lang="ts">
  import type { GameView } from '@parlor/game-types';
  import { COLUMNS, HEIGHT, tryPlace, type Column, type Move } from '@parlor/cant-stop/rules';
  import { DiceTray, Felt, PipDie, initial, seatTone } from '@parlor/ui';
  import { cubicOut } from 'svelte/easing';
  import { scale } from 'svelte/transition';
  import MoveLog, { type LogLine } from './MoveLog.svelte';
  import SeatDot from './SeatDot.svelte';

  type CantStop = GameView<'cant-stop'>;

  let { view }: { view: CantStop } = $props();
  let still = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let over = $derived(view.phase === 'game-over');
  let busted = $derived(view.phase === 'busted');
  let active = $derived(view.players.find(({ id }) => id === view.activePlayerId));
  let winner = $derived(view.players.find(({ id }) => id === view.winnerId));
  let lastEvent = $derived(view.log.at(-1));

  const spaces = (count: number) => `${count} ${count === 1 ? 'space' : 'spaces'}`;
  const list = (columns: readonly number[]) =>
    columns.length < 2 ? columns.join('') : `${columns.slice(0, -1).join(', ')} and ${columns.at(-1)}`;
  const say = (move: Move) => move.length === 2 && move[0] === move[1] ? `${move[0]} twice` : list(move);

  let title = $derived(
    over ? `${winner?.name} wins!`
      : busted ? `${active?.name} busts!`
      : `${active?.name}’s turn`,
  );
  let detail = $derived.by(() => {
    if (over) return `Claimed ${list(winner?.claimed ?? [])}`;
    if (busted) return lastEvent?.kind === 'bust' && lastEvent.lost ? `${spaces(lastEvent.lost)} lost` : 'Nothing to lose yet';
    if (view.phase === 'first-roll') return 'Ready to roll';
    if (view.phase === 'choosing') return 'Choosing a pair';
    return view.stopWins ? 'Stop now to win!' : 'Roll again or stop?';
  });

  // Every space the current roll could reach, so the room can point at it.
  let reachable = $derived.by(() => {
    if (view.phase !== 'choosing' || !active) return [];
    const board = { runners: view.runners, markers: active.markers, claimed: view.claimedBy };
    return (view.pairings ?? []).flatMap(({ moves }) => moves).flatMap((move) => {
      const next = tryPlace(move, board);
      return move.map((column) => `${column}:${next?.[column]}`);
    });
  });
  let live = $derived(new Set<number>(view.phase === 'choosing'
    ? view.pairings?.flatMap(({ moves }) => moves.flat()) : view.phase === 'deciding' ? view.lastMove ?? [] : []));

  /** Climbed this turn but not locked in: above the player's marker, up to the runner. */
  function atRisk(column: Column, space: number): boolean {
    const runner = view.runners[column];
    return !!active && runner !== undefined && space <= runner && space > (active.markers[column] ?? 0);
  }

  function columnLabel(column: Column): string {
    const owner = view.players.find(({ id }) => id === view.claimedBy[column]);
    if (owner) return `Column ${column}, claimed by ${owner.name}`;
    const pieces = view.players.filter(({ markers }) => markers[column]).map(({ name, markers }) => `${name} on ${markers[column]}`);
    if (view.runners[column]) pieces.unshift(`runner on ${view.runners[column]}`);
    return `Column ${column}, ${spaces(HEIGHT[column])}${pieces.length ? `: ${pieces.join(', ')}` : ''}`;
  }

  /** The claimer's colour runs up the column. */
  function raise(_node: Element) {
    return { duration: still ? 0 : 1000, easing: cubicOut, css: (t: number) => `clip-path: inset(calc(${(1 - t) * 100}% - 4px) -4px -4px -4px)` };
  }

  let lines = $derived<LogLine[]>([...view.log].reverse().map((event) => {
    const seat = view.players.findIndex(({ id }) => id === event.playerId);
    const actor = { name: view.players[seat]?.name ?? 'Someone', seat: Math.max(0, seat) };
    if (event.kind === 'bust') {
      return { key: event.seq, actor, text: event.lost ? `busted on roll ${event.rolls} and lost ${spaces(event.lost)}` : 'busted on the first roll' };
    }
    const others = event.moved.filter((column) => !event.claimed.includes(column));
    if (event.claimed.length) {
      return { key: event.seq, actor, text: `claimed ${list(event.claimed)}${others.length ? ` and moved up ${list(others)}` : ''}` };
    }
    return { key: event.seq, actor, text: `moved up ${list(event.moved)}` };
  }));
</script>

<div class="layout">
  <Felt label="Can't Stop board">
    <div class="scene" class:busted class:over>
      <div class="call" role="status">
        <h2>{title}</h2>
        <p>{detail}</p>
      </div>

      {#if !over}
        <div class="roll">
          <DiceTray dice={view.dice ?? []} count={4} rollId={view.rollId} />
          {#if view.pairings && view.dice}
            <ul class="pairings" aria-label="Pairings">
              {#each view.pairings as option, index (index)}
                <li class:unusable={!option.moves.length}>
                  <span class="pairs">
                    {#each option.pairs as pair, p (p)}
                      <span class="pair">{#each pair as die (die)}<PipDie value={view.dice[die]} />{/each}</span>
                    {/each}
                  </span>
                  <strong>{option.moves.length ? option.moves.map(say).join(' or ') : option.reason}</strong>
                </li>
              {/each}
            </ul>
          {:else if view.phase === 'deciding' && view.lastMove}
            <p class="after">Moved {say(view.lastMove)}<br />{view.turnRolls} {view.turnRolls === 1 ? 'roll' : 'rolls'} this turn</p>
          {/if}
        </div>
      {/if}

      <ol class="mountain" aria-label="Board">
        {#each COLUMNS as column (column)}
          {@const owner = view.players.find(({ id }) => id === view.claimedBy[column])}
          {@const runner = view.runners[column]}
          <li style:--height={HEIGHT[column]} aria-label={columnLabel(column)}
            class:open={over && !owner} class:won={over && owner?.id === view.winnerId}>
            <div class="track">
              {#each Array.from({ length: HEIGHT[column] }, (_, i) => HEIGHT[column] - i) as space (space)}
                {@const here = view.players.filter(({ markers }) => markers[column] === space)}
                <div class="cell {active ? seatTone(active.seat) : ''}" class:risk={atRisk(column, space)}
                  class:reach={reachable.includes(`${column}:${space}`)}>
                  {#if space === HEIGHT[column]}
                    <svg class="flag" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 21V4M7 4h11l-3 4 3 4H7" /></svg>
                  {/if}
                  {#if here.length}
                    <span class="markers" class:beside={runner === space} style:--count={here.length}>
                      {#each here as player (player.id)}
                        <span class="marker corner-{player.seat} {seatTone(player.seat)}"
                          in:scale={{ start: 1.6, duration: still ? 0 : 420, easing: cubicOut }}>{initial(player.name)}</span>
                      {/each}
                    </span>
                  {/if}
                </div>
              {/each}
              {#if runner && !owner}
                <span class="runner" class:summit={runner === HEIGHT[column]} style:--at={busted ? 1 : runner}></span>
              {/if}
              {#if owner}
                <div class="banner {seatTone(owner.seat)}" style:--chars={Math.max(3, owner.name.length)} in:raise>
                  <span>{owner.name}</span>
                </div>
              {/if}
            </div>
            <strong class="number" class:live={live.has(column) || (over && owner?.id === view.winnerId)}>{column}</strong>
          </li>
        {/each}
      </ol>
    </div>
  </Felt>

  <aside aria-label="Scores and moves">
    <section class="goal" aria-labelledby="goal-title">
      <h3 id="goal-title">First to {view.goal} columns</h3>
      <ul>
        {#each view.players as player (player.id)}
          <li class:active={!over && player.id === view.activePlayerId} class:winner={player.id === view.winnerId}>
            <SeatDot name={player.name} seat={player.seat} />
            <span class="who">
              <span class="name">{player.name}</span>
              {#if over}
                <span class="note">{player.busts} {player.busts === 1 ? 'bust' : 'busts'}</span>
              {:else if !player.connected && !player.bot}
                <span class="note">Away</span>
              {/if}
            </span>
            <span class="slots" role="img"
              aria-label={player.claimed.length ? `Claimed ${list(player.claimed)}` : 'No columns yet'}>
              {#each { length: Math.max(view.goal, player.claimed.length) }, slot}
                <span class="slot {player.claimed[slot] ? seatTone(player.seat) : ''}">{player.claimed[slot] ?? ''}</span>
              {/each}
            </span>
          </li>
        {/each}
      </ul>
    </section>
    <MoveLog {lines} limit={5} />
  </aside>
</div>

<style>
  .layout {
    /* Thirteen rows, the numbers and the frame fit under the lid without scrolling. */
    --row: clamp(24px, calc((100dvh - 236px) / 14), 68px);
    display: grid; grid-template-columns: minmax(0, 1fr) clamp(17rem, 22vw, 23rem); align-items: stretch; gap: clamp(14px, 1.5vw, 28px);
  }
  p, h2, h3, ul, ol { margin: 0; }
  ul, ol { padding: 0; list-style: none; }

  .clay { --tone: var(--color-terracotta-deep); --tone-ink: var(--color-cream); }
  .felt { --tone: var(--color-forest-deep); --tone-ink: var(--color-cream); }
  .mustard { --tone: var(--color-mustard); --tone-ink: var(--color-espresso); }
  .ink { --tone: var(--color-espresso); --tone-ink: var(--color-cream); }

  /* The short outer columns leave two corners of sky: the call on the left, the dice on the right. */
  .scene { position: relative; width: 100%; container-type: inline-size; }
  .call { position: absolute; top: 0; left: 0; width: 35cqi; }
  h2 { font: 900 clamp(1.8rem, min(4.4cqi, 6.4dvh), 4rem)/1 var(--font-heading); letter-spacing: -0.02em; overflow-wrap: anywhere;
    display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; padding-bottom: .08em; }
  .call p { width: 26cqi; margin-top: .4em; font-size: clamp(1.05rem, 2cqi, 1.7rem); font-weight: 700; line-height: 1.2; }

  .roll { position: absolute; top: 0; right: 0; width: 26.5cqi; display: grid; justify-items: stretch; gap: calc(var(--row) * .28);
    --die-size: min(5.9cqi, calc(var(--row) * 1.4)); --dice-gap: .8cqi; }
  .pairings { display: grid; gap: calc(var(--row) * .14); }
  .pairings li { display: flex; align-items: center; justify-content: space-between; gap: .6cqi; box-sizing: border-box; min-height: calc(var(--row) * 1.02);
    padding: 2px .9cqi; border: 2px solid var(--color-espresso); border-radius: 12px; background: var(--color-cream); color: var(--color-espresso);
    --die-size: min(2.3cqi, calc(var(--row) * .6)); }
  .pairs { display: flex; flex: none; gap: .7cqi; }
  .pair { display: flex; gap: 2px; }
  .pairings strong { font: 900 clamp(.95rem, 1.9cqi, 1.6rem)/1 var(--font-heading); text-align: right; font-variant-numeric: tabular-nums; }
  .pairings .unusable { background: transparent; border-color: var(--surface-muted); color: var(--color-cream); }
  .unusable strong { font-size: clamp(.85rem, 1.35cqi, 1.15rem); font-weight: 800; }
  .unusable .pairs { opacity: .6; }
  .after { text-align: center; font-size: clamp(1.05rem, 1.8cqi, 1.5rem); font-weight: 700; line-height: 1.35; }

  .mountain { display: grid; grid-template-columns: repeat(11, minmax(0, 1fr)); align-items: end; gap: clamp(3px, .55cqi, 8px); }
  .mountain li { display: grid; gap: calc(var(--row) * .14); transition: opacity .5s ease; }
  /* The final board: the winner's three columns are ringed, the unclaimed ones step back. */
  .open { opacity: .5; }
  .won .track { outline: 4px solid var(--color-mustard); }
  .track { position: relative; height: calc(var(--row) * var(--height)); box-sizing: border-box; display: grid; grid-auto-rows: minmax(0, 1fr);
    border: 2.5px solid var(--color-espresso); border-radius: 12px; background: var(--color-linen); overflow: hidden; }
  .cell { position: relative; display: grid; place-items: center; background: var(--color-paper); transition: background .3s ease; }
  .cell + .cell { border-top: 1.5px solid color-mix(in srgb, var(--color-espresso) 45%, transparent); }
  .cell.risk { background: color-mix(in srgb, var(--tone) 42%, var(--color-paper)); }
  .cell.reach { background: var(--color-mustard-tint); box-shadow: inset 0 0 0 3px var(--color-mustard); }
  .flag { grid-area: 1 / 1; width: calc(var(--row) * .62); fill: none; stroke: var(--color-ink-muted); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }

  .markers { grid-area: 1 / 1; display: flex; justify-content: center; gap: 2px; width: 100%;
    --piece: min(calc(var(--row) * .76), calc(7.1cqi / var(--count))); }
  .marker { display: grid; place-items: center; flex: none; box-sizing: border-box; width: var(--piece); height: var(--piece);
    border: 2px solid var(--color-espresso); border-radius: 50%; background: var(--tone); color: var(--tone-ink);
    font: 900 calc(var(--piece) * .54)/1 var(--font-heading); }
  /* Sharing a space with a runner: each seat steps aside to its own corner. */
  .markers.beside { position: absolute; inset: 0; --piece: min(calc(var(--row) * .44), 2.3cqi); }
  .beside .marker { position: absolute; }
  .corner-0 { top: 2px; left: 2px; } .corner-1 { top: 2px; right: 2px; }
  .corner-2 { bottom: 2px; left: 2px; } .corner-3 { bottom: 2px; right: 2px; }

  .runner { position: absolute; left: 50%; bottom: 0; box-sizing: border-box; width: calc(var(--row) * .8); height: calc(var(--row) * .8);
    margin-left: calc(var(--row) * -.4); margin-bottom: calc(var(--row) * .08);
    border: 3px solid var(--color-espresso); border-radius: 50%; background: var(--color-cream);
    box-shadow: inset 0 0 0 calc(var(--row) * .11) var(--color-cream), inset 0 0 0 calc(var(--row) * .11 + 2px) var(--color-espresso);
    /* The frame eats a little of each row. */
    transform: translateY(calc((var(--at) - 1) * (var(--row) - 5px / var(--height)) * -1));
    transition: transform .45s cubic-bezier(.22, 1, .36, 1), opacity .3s ease; }
  .runner.summit { background: var(--color-mustard); box-shadow: none; }
  /* A bust: a beat to read the dice, then everything climbed this turn comes down. */
  .busted .runner { opacity: 0; transition: transform .8s cubic-bezier(.55, 0, .85, .35) .6s, opacity .2s linear 1.35s; }
  .busted .cell.risk { background: var(--color-paper); transition: background .5s ease .9s; }

  /* A linen edge keeps every seat colour, green included, clear of the felt. */
  .banner { position: absolute; inset: 4px; border-radius: 5px; box-shadow: 0 0 0 4px var(--color-linen); display: grid; place-items: center; overflow: hidden; background: var(--tone); color: var(--tone-ink); }
  .banner span { writing-mode: vertical-rl; rotate: 180deg; max-height: 92%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; line-height: 1.2;
    font-family: var(--font-heading); font-weight: 900;
    font-size: clamp(.8rem, min(4.4cqw, calc(var(--row) * var(--height) / var(--chars) * 1.2)), 4rem); }

  .number { display: grid; place-items: center; height: calc(var(--row) * .78); border: 2px solid transparent; border-radius: 999px;
    font: 900 clamp(1.2rem, calc(var(--row) * .62), 2.4rem)/1 var(--font-heading); font-variant-numeric: tabular-nums; }
  .number.live { border-color: var(--color-espresso); background: var(--color-mustard); color: var(--color-espresso); }

  /* The board sets the height; the rail fits beside it. */
  aside { height: 0; min-height: 100%; overflow: hidden; display: grid; grid-template-rows: auto minmax(0, 1fr); gap: clamp(18px, 2vw, 28px); min-width: 0; box-sizing: border-box; padding: clamp(14px, 1.3vw, 22px);
    border: 2.5px solid var(--color-espresso); border-radius: 18px; background: var(--color-linen); color: var(--color-espresso); }
  /* Moves that don't fit whole wrap into a second column, out of sight, rather than being cut in half. */
  aside > :global(.log) { grid-template-rows: auto minmax(0, 1fr); }
  aside > :global(.log ol) { display: flex; flex-flow: column wrap; align-content: flex-start; overflow: hidden; }
  aside > :global(.log li) { box-sizing: border-box; width: 100%; }
  .goal { display: grid; gap: 10px; }
  h3 { font: 900 clamp(1.3rem, 1.8vw, 2rem)/1.1 var(--font-heading); }
  .goal ul { display: grid; gap: 6px; }
  .goal li { display: flex; align-items: center; gap: 8px; padding: 7px 8px; border: 2px solid transparent; border-radius: 14px; font-size: clamp(1rem, 1.25vw, 1.4rem); }
  .goal li:is(.active, .winner) { border-color: var(--color-espresso); background: var(--color-mustard-tint); }
  .who { display: grid; flex: 1; min-width: 0; }
  .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--font-heading); font-weight: 900; }
  .note { font-size: .78em; font-weight: 600; color: var(--color-ink-muted); }
  .active .note, .winner .note { color: var(--color-espresso); }
  .slots { display: flex; flex: none; gap: 4px; }
  .slot { display: grid; place-items: center; box-sizing: border-box; width: 1.75em; height: 1.95em; border: 2px dashed var(--color-ink-muted); border-radius: 5px;
    font: 900 .95em/1 var(--font-heading); font-variant-numeric: tabular-nums; }
  .slot:not(:empty) { border: 2px solid var(--color-espresso); background: var(--tone); color: var(--tone-ink); }

  @media (max-width: 900px) {
    .layout { grid-template-columns: minmax(0, 1fr); --row: clamp(22px, 4.4vw, 38px); }
    .scene { display: grid; gap: 16px; }
    aside { height: auto; min-height: 0; }
    .call, .roll { position: static; width: auto; text-align: center; }
    .call p { width: auto; }
    .roll { --die-size: 46px; --dice-gap: 8px; }
    .pairings { width: min(100%, 380px); justify-self: center; }
    .pairings li { --die-size: 22px; padding-inline: 10px; gap: 10px; }
    .pairs { gap: 8px; }
  }
  @media (prefers-reduced-motion: reduce) {
    .runner, .cell, .mountain li, .busted .runner, .busted .cell.risk { transition: none; }
  }
</style>
