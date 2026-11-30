<script lang="ts">
  import type { Snippet } from 'svelte';
  import { Felt } from '@parlor/ui';

  let { title, detail, children, sidebar, finale, label = 'Public table' }: {
    title: string;
    detail?: string;
    children: Snippet;
    /** The scorer's rail beside the table. Leave it out and the table takes the full width. */
    sidebar?: Snippet;
    /** Shown under the table at full width: the final score pad, the winning sheet. */
    finale?: Snippet;
    /** The table's accessible name. */
    label?: string;
  } = $props();
</script>

<div class="board" class:solo={!sidebar}>
  <Felt {label}>
    <div class="stage">
      <div role="status">
        <h2>{title}</h2>
        {#if detail}<p>{detail}</p>{/if}
      </div>
      {@render children()}
    </div>
  </Felt>
  {#if sidebar}
    <aside aria-label="Scores and moves">
      {@render sidebar()}
    </aside>
  {/if}
  {#if finale}
    <div class="finale">{@render finale()}</div>
  {/if}
</div>

<style>
  .board { display: grid; grid-template-columns: minmax(0, 1.6fr) minmax(20rem, 1fr); align-items: start; gap: clamp(14px, 2vw, 32px); }
  .board.solo { grid-template-columns: minmax(0, 1fr); }
  .stage { display: grid; justify-items: center; align-content: center; gap: 24px; width: 100%; min-height: min(53vh, 540px); text-align: center; }
  .solo .stage { min-height: 0; }
  h2 { margin: 0; font: 900 clamp(2rem, 4vw, 4.5rem)/1.05 var(--font-heading); overflow-wrap: anywhere; text-wrap: balance; }
  p { margin: .5rem 0 0; font-size: clamp(1rem, 1.6vw, 1.45rem); }
  aside { display: grid; align-content: start; gap: clamp(18px, 2vw, 28px); min-width: 0; padding: clamp(14px, 1.6vw, 24px); border: 2.5px solid var(--color-espresso); border-radius: 18px; background: var(--color-linen); color: var(--color-espresso); }
  .finale { grid-column: 1 / -1; display: grid; gap: clamp(18px, 2vw, 28px); min-width: 0; }
  @media (max-width: 760px) { .board { grid-template-columns: minmax(0, 1fr); } .stage { min-height: 240px; } }
</style>
