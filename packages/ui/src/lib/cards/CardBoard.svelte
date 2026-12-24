<script lang="ts">
  import type { Snippet } from 'svelte';

  let { label, wide = false, children }: {
    label: string;
    /** Room for two columns on a desktop (dice beside a scorecard). */
    wide?: boolean;
    children: Snippet;
  } = $props();
</script>

<section class="board" class:wide aria-label={label}>
  {@render children()}
</section>

<style>
  .board {
    --card-w: 64px;
    box-sizing: border-box;
    max-width: 560px;
    margin: 0 auto;
    padding: 4px 16px 32px;
    display: flex;
    flex-direction: column;
    gap: 16px;
    color: var(--color-espresso);
    font-family: var(--font-body);
  }

  /* A game that can use more room sets --board-max. */
  .board.wide { max-width: var(--board-max, 880px); }

  @media (min-width: 600px) {
    .board { --card-w: 80px; gap: 20px; }
  }
</style>
