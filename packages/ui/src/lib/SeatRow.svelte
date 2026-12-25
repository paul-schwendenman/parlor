<script lang="ts">
  /**
   * The seats as one row under the turn banner, for boards that use the full
   * width (`CardBoard wide`). On a phone the row scrolls sideways and follows
   * the turn, so the board stays near the top; with room it wraps, centred.
   * Children are the `<li>` items, each holding a SeatChip.
   */
  import type { Snippet } from 'svelte';

  let { label, active = -1, children }: {
    label: string;
    /** Index of the seat whose turn it is, kept in view on a phone. */
    active?: number;
    children: Snippet;
  } = $props();

  let row = $state<HTMLElement>();

  $effect(() => {
    const seat = row?.children[active];
    if (row && seat instanceof HTMLElement) row.scrollTo({ left: seat.offsetLeft - (row.clientWidth - seat.offsetWidth) / 2 });
  });
</script>

<ul class="seats" bind:this={row} aria-label={label}>
  {@render children()}
</ul>

<style>
  /* The padding leaves room for focus rings. */
  .seats { position: relative; display: flex; gap: 6px; margin: -7px -16px; padding: 7px 16px; overflow-x: auto; scrollbar-width: none; list-style: none; }
  .seats > :global(li) { flex: none; max-width: 15rem; }
  .seats > :global(li:first-child) { margin-left: auto; }
  .seats > :global(li:last-child) { margin-right: auto; }

  @media (min-width: 600px) and (min-height: 501px) {
    .seats { flex-wrap: wrap; justify-content: center; overflow: visible; }
    .seats > :global(li:first-child) { margin-left: 0; }
    .seats > :global(li:last-child) { margin-right: 0; }
  }

  @media (prefers-reduced-motion: no-preference) { .seats { scroll-behavior: smooth; } }
</style>
