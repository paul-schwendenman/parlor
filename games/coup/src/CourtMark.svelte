<script lang="ts">
  /**
   * Each court character's printed mark, so no two share a corner the way
   * initials do (C is Captain or Contessa, A Assassin or Ambassador).
   * Drawn in one 2px round stroke on a 24 grid, in the card's ink.
   */
  import type { Character } from './rules.js';

  let { character }: { character: Character } = $props();
</script>

<svg class="mark" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
  {#if character === 'duke'}
    <!-- Crown -->
    <path d="M4 17 2.5 6.5l5.5 4 4-6.5 4 6.5 5.5-4L20 17z" />
    <path d="M4.5 21h15" />
  {:else if character === 'assassin'}
    <!-- Dagger, point up -->
    <path d="M12 2.5 14.5 6v8h-5V6z" />
    <path d="M7 14h10" />
    <path d="M12 14v5" />
    <circle cx="12" cy="20.5" r="1.5" />
  {:else if character === 'captain'}
    <!-- Anchor -->
    <circle cx="12" cy="5" r="2.5" />
    <path d="M12 7.5V21" />
    <path d="M8 11h8" />
    <path d="M4 14a8 8 0 0 0 16 0" />
    <path d="M2.5 15.5 4 14l1.5 1.5M18.5 15.5 20 14l1.5 1.5" />
  {:else if character === 'ambassador'}
    <!-- Scroll -->
    <path d="M18 16V5a2 2 0 0 0-2-2H5" />
    <path d="M9 21h10a2 2 0 0 0 2-2v-1h-9v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2h4" />
    <path d="M11 8h4M11 12h4" />
  {:else}
    <!-- Folding fan -->
    <path d="M12 20 4 9a11 11 0 0 1 16 0z" />
    <path d="M12 20 9 6M12 20V5.5M12 20l3-14" />
  {/if}
</svg>

<style>
  .mark { display: block; width: 1em; height: 1em; overflow: visible; }
</style>
