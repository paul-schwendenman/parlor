<script lang="ts">
  import type { Snippet } from 'svelte';

  let { label, wide = false, seats, children }: {
    label: string;
    /** Room for two columns on a desktop (dice beside a scorecard). */
    wide?: boolean;
    /**
     * The table's seat list (a list of SeatChips). On a phone it sits under the
     * turn banner; from 900px it moves to a side column, as the lobby's player
     * list does. Leave it out at game over, so the result gets the full width.
     */
    seats?: Snippet;
    children: Snippet;
  } = $props();
</script>

<section class="board" class:wide class:railed={!!seats} aria-label={label}>
  <div class="main">
    {@render children()}
  </div>
  {#if seats}
    <div class="rail">
      {@render seats()}
    </div>
  {/if}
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

  /* On a phone the board is one column: the game's own pieces, with the seat
     list lifted to sit directly under the turn banner. The seats come last in
     the page order so a screen reader still hears the banner first. */
  .main {
    display: contents;
  }

  .main > :global(.turn) {
    order: -2;
  }

  .rail {
    order: -1;
  }

  /* Three or more seats on a phone share a two-column grid instead of one
     pill per row, so the board stays near the top. Each cell is a container,
     so a SeatChip that gets narrow there prints on two lines (SeatChip). The
     column minimum is in rem: with large text there is room for only one
     column, and the chips go back to one line each. */
  @media (max-width: 899px) {
    .rail > :global(ul:has(> li:nth-child(3))) {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 9.5rem), 1fr));
      gap: 6px;
    }

    .rail > :global(ul:has(> li:nth-child(3)) > li) {
      container-type: inline-size;
      min-width: 0;
    }

    .rail > :global(ul:has(> li:nth-child(3)) .seat) {
      width: 100%;
    }
  }

  /* A game that can use more room sets --board-max. */
  .board.wide { max-width: var(--board-max, 880px); }

  @media (min-width: 600px) {
    .board { --card-w: 80px; gap: 20px; }
  }

  /* Desktop: the board on the left and the seats in a side column, the same
     920px split as the lobby, so the page doesn't change shape when the game
     starts. The seats become full-width rows, like the lobby's player list. */
  @media (min-width: 900px) {
    .board.railed {
      --card-w: 88px;
      max-width: 920px;
      display: grid;
      grid-template-columns: minmax(0, 1fr) 280px;
      align-items: start;
      column-gap: 32px;
    }

    .board.railed .main {
      grid-column: 1;
      grid-row: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 20px;
    }

    .board.railed .rail {
      grid-column: 2;
      grid-row: 1;
      position: sticky;
      top: 16px;
    }

    .board.railed .rail > :global(*) {
      display: flex;
      flex-direction: column;
      align-items: stretch;
      flex-wrap: nowrap;
      gap: 8px;
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .rail :global(.seat) {
      display: flex;
      width: 100%;
    }

    .rail :global(.seat .stat),
    .rail :global(.seat .stats) {
      margin-left: auto;
    }
  }
</style>
