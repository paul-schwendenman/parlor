<script lang="ts" module>
  /** One printed line of a score pad. */
  export interface ScoreRow {
    id: string;
    name: string;
    /** What the box wants and what it pays, printed small under the name ("4 in a row · 30"). */
    pays?: string;
    /** The score written in the box, or null while it is open. */
    value: number | null;
    /** This roll's offer for an open box, shown on your own card during your turn. */
    option?: { points: number; legal?: boolean };
    /** Scored on the turn that just ended: printed on butter with fresh ink. */
    fresh?: boolean;
    /** A line the pad works out (a bonus), never a box anyone fills. */
    computed?: boolean;
  }

  export interface ScoreBand {
    label: string;
    rows: ScoreRow[];
  }
</script>

<script lang="ts">
  /**
   * A paper score pad: mustard header, ruled rows in labelled bands, the
   * score in a column on the right. During your turn each open box offers
   * this roll's points: boxes that would score wear the mustard ring, zeros
   * a quiet dashed outline, and a tap picks one (butter) for the game's
   * shouted button to confirm. Bands sit side by side until larger text
   * needs the full width.
   */
  import type { Snippet } from 'svelte';

  let {
    title, bands, selected = null, onpick, aside, totals, icon, element = $bindable(),
  }: {
    title: string;
    bands: ScoreBand[];
    selected?: string | null;
    onpick?: (id: string) => void;
    /** The header's right side: the round, or a way back to your own card. */
    aside?: Snippet;
    /** The footer under the bands. */
    totals?: Snippet;
    /** A small drawn mark printed before a row's name (an SVG sized 1em). */
    icon?: Snippet<[string]>;
    /** The pad itself, focusable, for handing keyboard focus back after a move. */
    element?: HTMLElement;
  } = $props();

  function describe(row: ScoreRow) {
    const option = row.option!;
    if (option.legal === false) return `${row.name}, not available for this roll`;
    return `${row.name}, ${option.points ? `${option.points} ${option.points === 1 ? 'point' : 'points'}` : 'scratch for 0'}`;
  }
</script>

{#snippet what(row: ScoreRow)}
  <span class="what">
    <span class="name">{#if icon && !row.computed}<span class="icon" aria-hidden="true">{@render icon(row.id)}</span>{/if}{row.name}</span>
    {#if row.pays}<small>{row.pays}</small>{/if}
  </span>
{/snippet}

<section class="sheet" bind:this={element} tabindex="-1" aria-label={title}>
  <header>
    <h2>{title}</h2>
    {@render aside?.()}
  </header>
  <div class="columns">
    {#each bands as band (band.label)}
      <div>
        <p class="band">{band.label}</p>
        <ul>
          {#each band.rows as row (row.id)}
            <li>
              {#if row.option && !row.computed}
                {@const legal = row.option.legal !== false}
                <button type="button" class="box" class:pays={row.option.points > 0} class:picked={selected === row.id} disabled={!legal}
                  aria-label={describe(row)} aria-pressed={selected === row.id} onclick={() => onpick?.(row.id)}>
                  {@render what(row)}
                  <em class="mark">{legal ? row.option.points : ''}</em>
                </button>
              {:else}
                <div class="box" class:filled={row.value !== null} class:fresh={row.fresh}>
                  {@render what(row)}
                  <strong class="mark">{#if row.value !== null}{row.value}{:else if !row.computed}<span class="sr-only">empty</span>{/if}</strong>
                </div>
              {/if}
            </li>
          {/each}
        </ul>
      </div>
    {/each}
  </div>
  {#if totals}<p class="totals">{@render totals()}</p>{/if}
</section>

<style>
  .sr-only { position: absolute; width: 1px; height: 1px; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  p { margin: 0; }
  ul { list-style: none; margin: 0; padding: 0; }

  .sheet { --rule: color-mix(in srgb, var(--color-espresso) 26%, transparent); box-sizing: border-box; min-width: 0; overflow: hidden;
    background: var(--color-paper); color: var(--color-espresso); border: 2.5px solid var(--color-espresso); border-radius: 18px; }
  .sheet:focus-visible { outline: 3px solid var(--color-espresso); outline-offset: 3px; }
  header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0 12px; min-height: 44px; padding: 0 14px;
    background: var(--score-head, var(--color-mustard)); border-bottom: 2.5px solid var(--color-espresso); }
  h2 { min-width: 0; margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 900 1.125rem var(--font-heading); }
  header :global(p) { flex: none; margin: 0; font-size: .9375rem; font-weight: 700; font-variant-numeric: tabular-nums; }
  header :global(.back) { flex: none; min-height: 44px; margin-right: -14px; padding: 0 14px; border: 0; background: none; color: inherit; cursor: pointer;
    font: 700 .9375rem var(--font-body); text-decoration: underline; text-underline-offset: 3px; }
  header :global(.back:focus-visible) { outline: 3px solid var(--color-espresso); outline-offset: -3px; }
  /* Side by side until larger text needs the full width; the gap prints the rule between them either way. */
  .columns { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 8.5rem), 1fr)); gap: 2px; background: var(--color-espresso); }
  .columns > div { min-width: 0; background: var(--color-paper); }
  .band { padding: 3px 10px; background: var(--color-linen); border-bottom: 1px solid var(--rule); font-weight: 800; font-size: .875rem; }
  li + li { border-top: 1px solid var(--rule); }

  /* Tabbing to a box scrolls it clear of the action bar. */
  .box { scroll-margin-block: 12px 96px; box-sizing: border-box; width: 100%; min-height: 44px; display: flex; align-items: center; padding: 0 0 0 10px; border: 0;
    border-radius: 0; background: none; color: var(--color-espresso); font: 600 .9375rem/1.15 var(--font-body); text-align: left; }
  .what { flex: 1; min-width: 0; padding-block: 3px; overflow-wrap: anywhere; }
  .name { display: flex; align-items: center; gap: 6px; }
  .icon { flex: none; display: inline-flex; font-size: 1.125em; line-height: 0; }
  /* Rows the game draws no mark for line up with the rest. */
  .icon:empty { display: none; }
  small { display: block; font-size: .75rem; font-weight: 500; color: var(--color-ink-muted); }
  .mark { flex: none; box-sizing: border-box; width: 2.2em; align-self: stretch; display: grid; place-items: center; border-left: 1px solid var(--rule);
    font: 900 1.1875rem/1 var(--font-heading); font-variant-numeric: tabular-nums; }
  .filled { background: var(--color-linen); }

  button.box { cursor: pointer; outline: 1.5px dashed color-mix(in srgb, var(--color-espresso) 60%, transparent); outline-offset: -4px; border-radius: 9px; }
  button.box .mark { border-left-color: transparent; color: var(--color-ink-muted); font-weight: 700; }
  /* Mustard alone is faint on paper, so an ink hairline edges the ring. */
  button.pays { outline: 3px solid var(--color-mustard); outline-offset: -4px; box-shadow: inset 0 0 0 1px var(--color-espresso); }
  button.pays .mark, button.picked .mark { color: var(--color-espresso); font-weight: 900; }
  button.picked { background: var(--color-mustard-tint); box-shadow: none; outline: 2.5px solid var(--color-espresso); outline-offset: -3.5px; }
  button.box:disabled { cursor: default; outline: none; box-shadow: none; color: var(--color-ink-muted); }
  button.box:focus-visible { outline: 3px solid var(--color-espresso); outline-offset: -3px; }
  @media (hover: hover) { button.box:not(:disabled, .picked):hover { background: var(--color-linen); } }

  /* High-contrast modes drop the butter fill, so the pick takes the system's own selection colours. */
  @media (forced-colors: active) {
    button.picked { forced-color-adjust: none; background: Highlight; }
    button.picked, button.picked :is(small, .mark) { color: HighlightText; }
    .columns > div + div { border-left: 2px solid; }
  }

  .fresh { background: var(--color-mustard-tint); }
  .fresh .mark { animation: ink .4s cubic-bezier(0.16, 1, 0.3, 1); }
  @keyframes ink { from { scale: 1.8; opacity: .3; } }

  .totals { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 0 12px; padding: 8px 14px;
    border-top: 2px solid var(--color-espresso); font-size: .9375rem; font-variant-numeric: tabular-nums; }
  .totals :global(strong) { margin-left: auto; font: 900 1.1875rem var(--font-heading); }

  @media (max-width: 379px) {
    .box { padding-left: 7px; font-size: .875rem; }
    .mark { width: 1.8em; }
  }

  /* Phones on their side or with browser toolbars showing: the band names go (still read aloud), never the boxes. */
  @media (max-width: 699px) and (max-height: 760px), (max-height: 500px) {
    .columns .band { position: absolute; width: 1px; height: 1px; padding: 0; overflow: hidden; clip-path: inset(50%); }
    header { min-height: 36px; }
  }

  /* Beside the dice (ScoreBoard) the action bar no longer covers the bottom of the pad. */
  @media (min-width: 900px), (min-width: 700px) and (max-height: 500px) {
    .box { scroll-margin-bottom: 12px; }
  }

  @media (prefers-reduced-motion: reduce) { .fresh .mark { animation: none; } }
</style>
