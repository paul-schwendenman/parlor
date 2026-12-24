<script lang="ts">
  import { initial, seatTone } from '@parlor/ui';
  import { cubicOut } from 'svelte/easing';
  import { scale } from 'svelte/transition';
  import { COLUMNS, HEIGHT, spaces, tryPlace, type Column, type ColumnMap } from './rules.js';
  import type { CantStopView } from './types.js';

  /**
   * The eleven columns, drawn the same on a phone and on the shared screen. Set
   * --row (the height of one space) on an ancestor; the width fills its parent.
   */
  let { view, preview = null }: {
    view: CantStopView;
    /** Where the runners would stand after the move being considered. */
    preview?: ColumnMap<number> | null;
  } = $props();
  let still = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let over = $derived(view.phase === 'game-over');
  let busted = $derived(view.phase === 'busted');
  let active = $derived(view.players.find(({ id }) => id === view.activePlayerId));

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

  let previewed = $derived(COLUMNS.filter((column) => preview && preview[column] !== view.runners[column]));

  function columnLabel(column: Column): string {
    const owner = view.players.find(({ id }) => id === view.claimedBy[column]);
    if (owner) return `Column ${column}, claimed by ${owner.name}`;
    const pieces = view.players.filter(({ markers }) => markers[column]).map(({ name, markers }) => `${name} on ${markers[column]}`);
    if (preview && previewed.includes(column)) pieces.unshift(`your move reaches ${preview[column]}`);
    if (view.runners[column]) pieces.unshift(`runner on ${view.runners[column]}`);
    return `Column ${column}, ${spaces(HEIGHT[column])}${pieces.length ? `: ${pieces.join(', ')}` : ''}`;
  }

  /** The claimer's colour runs up the column. */
  function raise(_node: Element) {
    return { duration: still ? 0 : 1000, easing: cubicOut, css: (t: number) => `clip-path: inset(calc(${(1 - t) * 100}% - 4px) -4px -4px -4px)` };
  }
</script>

<div class="frame" class:busted>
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
              class:reach={preview ? previewed.includes(column) && preview[column] === space : reachable.includes(`${column}:${space}`)}>
              {#if space === HEIGHT[column]}
                <svg class="flag" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 21V4M7 4h11l-3 4 3 4H7" /></svg>
              {/if}
              {#if here.length}
                <span class="markers" class:shared={runner === space || here.length > 1} class:under={runner === space} style:--count={here.length} data-count={here.length}>
                  {#each here as player (player.id)}
                    <span class="marker {seatTone(player.seat)}"
                      in:scale={{ start: 1.6, duration: still ? 0 : 420, easing: cubicOut }}><b>{initial(player.name)}</b></span>
                  {/each}
                </span>
              {/if}
            </div>
          {/each}
          {#if runner && !owner}
            <span class="runner" class:crowded={view.players.some(({ markers }) => markers[column] === runner)} class:summit={runner === HEIGHT[column]} style:--at={busted ? 1 : runner}></span>
          {/if}
          {#if preview && previewed.includes(column)}
            <span class="runner ghost" style:--at={preview[column]}></span>
          {/if}
          {#if owner}
            <div class="banner {seatTone(owner.seat)}" style:--chars={Math.max(3, owner.name.length)} in:raise>
              <span>{owner.name}</span>
            </div>
          {/if}
        </div>
        <strong class="number" class:live={(preview ? previewed.includes(column) : live.has(column)) || (over && owner?.id === view.winnerId)}>{column}</strong>
      </li>
    {/each}
  </ol>
</div>

<style>
  .frame { container-type: inline-size; width: 100%; }
  .clay { --tone: var(--color-terracotta-deep); --tone-ink: var(--color-cream); }
  .felt { --tone: var(--color-forest-deep); --tone-ink: var(--color-cream); }
  .mustard { --tone: var(--color-mustard); --tone-ink: var(--color-espresso); }
  .ink { --tone: var(--color-espresso); --tone-ink: var(--color-cream); }

  /* Pieces fit whichever is tighter, the row or the column (whose frame takes 5px). */
  .mountain { --fit: calc(8.5cqi - 7px); margin: 0; padding: 0; list-style: none; display: grid; grid-template-columns: repeat(11, minmax(0, 1fr)); align-items: end; gap: clamp(2px, .55cqi, 8px); }
  .mountain li { display: grid; gap: calc(var(--row) * .14); transition: opacity .5s ease; }
  /* The final board: the winner's three columns are ringed, the unclaimed ones step back. */
  .open { opacity: .5; }
  .won .track { outline: 4px solid var(--color-mustard); }
  .track { position: relative; height: calc(var(--row) * var(--height)); box-sizing: border-box; display: grid; grid-auto-rows: minmax(0, 1fr);
    border: 2.5px solid var(--color-espresso); border-radius: clamp(7px, 1cqi, 12px); background: var(--color-linen); overflow: hidden; }
  .cell { position: relative; display: grid; place-items: center; background: var(--color-paper); transition: background .3s ease; }
  .cell + .cell { border-top: 1.5px solid color-mix(in srgb, var(--color-espresso) 45%, transparent); }
  .cell.risk { background: color-mix(in srgb, var(--tone) 42%, var(--color-paper)); }
  .cell.reach { background: var(--color-mustard-tint); box-shadow: inset 0 0 0 3px var(--color-mustard); }
  .flag { grid-area: 1 / 1; width: min(calc(var(--row) * .66), var(--fit)); fill: none; stroke: var(--color-ink-muted); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }

  .markers { grid-area: 1 / 1; display: grid; place-items: center; --piece: min(calc(var(--row) * .84), var(--fit)); }
  .marker { display: grid; place-items: center; flex: none; box-sizing: border-box; width: var(--piece); height: var(--piece);
    border: 2px solid var(--color-espresso); border-radius: 50%; background: var(--tone); color: var(--tone-ink);
    font: 900 calc(var(--piece) * .54)/1 var(--font-heading); }
  /* A shared space is split between its players, edge to edge, always in seat order. */
  .markers.shared { position: absolute; inset: 0; display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 2px; place-items: stretch; }
  .shared .marker { width: auto; height: auto; border: 0; border-radius: 0; font-size: min(calc(var(--row) * .6), calc(8.4cqi / var(--count) * .8)); }

  .runner { position: absolute; left: 50%; bottom: 0; box-sizing: border-box; --disc: min(calc(var(--row) * .8), var(--fit)); width: var(--disc); height: var(--disc);
    margin-left: calc(var(--disc) / -2); margin-bottom: calc((var(--row) * .96 - var(--disc)) / 2);
    border: 3px solid var(--color-espresso); border-radius: 50%; background: var(--color-cream);
    box-shadow: inset 0 0 0 calc(var(--disc) * .14) var(--color-cream), inset 0 0 0 calc(var(--disc) * .14 + 2px) var(--color-espresso);
    /* The frame eats a little of each row. */
    transform: translateY(calc((var(--at) - 1) * (var(--row) - 5px / var(--height)) * -1));
    transition: transform .45s cubic-bezier(.22, 1, .36, 1), opacity .3s ease; }
  /* Smaller, so the colours it shares the space with show either side. */
  .runner.crowded { --disc: min(calc(var(--row) * .62), calc(var(--fit) * .72)); box-shadow: 0 0 0 2px var(--color-paper); }
  .runner.ghost { opacity: .6; border-style: dashed; box-shadow: none; }
  .runner.summit { background: var(--color-mustard); box-shadow: none; }
  /* A bust: a beat to read the dice, then everything climbed this turn comes down. */
  .busted .runner { opacity: 0; transition: transform .8s cubic-bezier(.55, 0, .85, .35) .6s, opacity .2s linear 1.35s; }
  .busted .cell.risk { background: var(--color-paper); transition: background .5s ease .9s; }

  /* A linen edge keeps every seat colour, green included, clear of the felt. */
  .banner { position: absolute; inset: 4px; border-radius: 5px; box-shadow: 0 0 0 4px var(--color-linen); display: grid; place-items: center; overflow: hidden; background: var(--tone); color: var(--tone-ink); }
  .banner span { writing-mode: vertical-rl; rotate: 180deg; max-height: 92%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; line-height: 1.2;
    font-family: var(--font-heading); font-weight: 900;
    font-size: clamp(.62rem, min(4.4cqw, calc(var(--row) * var(--height) / var(--chars) * 1.08)), 4rem); }

  /* Under about 9px a letter is a smudge: colour and order carry it. */
  .under b { display: none; }
  @container (max-width: 520px) { .shared[data-count='3'] b, .shared[data-count='4'] b { display: none; } }

  .number { display: grid; place-items: center; height: max(calc(var(--row) * .78), 1.15rem); border: 2px solid transparent; border-radius: 999px;
    font: 900 clamp(.95rem, min(calc(var(--row) * .62), 5.4cqi), 2.4rem)/1 var(--font-heading); font-variant-numeric: tabular-nums; }
  .number.live { border-color: var(--color-espresso); background: var(--color-mustard); color: var(--color-espresso); }
  @media (prefers-reduced-motion: reduce) {
    .runner, .cell, .mountain li, .busted .runner, .busted .cell.risk { transition: none; }
  }
</style>
