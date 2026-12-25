<script lang="ts">
  /**
   * The table for a fill-the-pad dice game: the dice (on the game's Felt),
   * its ScorePad, and the action bar. On a phone they stack and the bar
   * rides the bottom of the screen in thumb reach; on a desktop, or a phone
   * on its side, the dice and the bar sit beside the pad. Use inside
   * `CardBoard wide`.
   */
  import type { Snippet } from 'svelte';

  let { dice, pad, actions, error = '', bar = $bindable() }: {
    dice: Snippet;
    pad: Snippet;
    /** The bar's buttons, shown while it's your move. */
    actions?: Snippet;
    /** Shown above the buttons, where the player is already looking. */
    error?: string;
    /** The bar itself, for handing keyboard focus to its shouted button. */
    bar?: HTMLElement;
  } = $props();

  let diceHeight = $state(0);

  /** On a phone held sideways the error can land just past the bottom edge. */
  function reveal(node: HTMLElement) {
    node.scrollIntoView({ block: 'nearest' });
  }
</script>

<div class="board" style:--dice-h={`${diceHeight}px`}>
  <div class="dice" bind:offsetHeight={diceHeight}>{@render dice()}</div>
  <div class="pad">{@render pad()}</div>
  {#if actions}
    <div class="bar" bind:this={bar}>
      {#if error}<p role="alert" use:reveal>{error}</p>{/if}
      {@render actions()}
    </div>
  {:else if error}
    <p role="alert" use:reveal>{error}</p>
  {/if}
</div>

<style>
  .board { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
  .dice, .pad { display: grid; min-width: 0; }
  [role='alert'] { margin: 0; text-align: center; font-weight: 700; color: var(--color-danger); }

  .bar { position: sticky; bottom: 0; z-index: 1; display: flex; flex-wrap: wrap; gap: 8px; padding: 10px 0 max(10px, env(safe-area-inset-bottom)); background: var(--color-cream); }
  .bar [role='alert'] { flex: 0 0 100%; scroll-margin: 8px; }
  .bar :global(.btn) { white-space: nowrap; }
  .bar :global(.btn.shout) { flex: 1; }
  @media (max-width: 379px) {
    .bar :global(.btn) { padding: 0 14px; font-size: 1rem; }
  }

  /* Phones on their side or with browser toolbars showing: close up everything above the boxes, never the boxes. */
  @media (max-width: 699px) and (max-height: 760px), (max-height: 500px) {
    .board { gap: 8px; }
    .board :global(.felt) { padding-block: 9px; }
    .bar { padding-block: 6px max(6px, env(safe-area-inset-bottom)); }
    .bar :global(.btn.shout) { min-height: 48px; }
  }

  /* Dice and action beside the pad: desktops, and phones on their side. */
  @media (min-width: 900px), (min-width: 700px) and (max-height: 500px) {
    .board { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr); grid-template-rows: auto 1fr; gap: 12px 20px; align-items: start; }
    .pad { grid-area: 1 / 2 / span 2; }
    .bar { top: 8px; bottom: auto; grid-area: 2 / 1; padding: 0; }
    .bar [role='alert'] { order: 1; }
  }

  /* A phone on its side shows only a few rows at a time: the dice and the bar stay put while the pad scrolls past them. */
  @media (min-width: 700px) and (max-height: 500px) {
    .dice { position: sticky; top: 8px; z-index: 1; }
    .bar { top: calc(8px + var(--dice-h) + 12px); }
  }
</style>
