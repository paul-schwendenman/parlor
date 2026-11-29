<script lang="ts">
  import { initial, seatTone } from '@parlor/ui';

  /** A player's seat-coloured initial, the same colour they wear on every phone. */
  let { name, seat }: { name: string; seat: number } = $props();
</script>

<span class="dot seat-{seatTone(seat)}" aria-hidden="true">{initial(name)}</span>

<style>
  .dot {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    width: 1.75em;
    height: 1.75em;
    box-sizing: border-box;
    border: 2px solid var(--color-espresso);
    border-radius: 50%;
    color: var(--color-cream);
    font: 900 0.85em/1 var(--font-heading);
  }
  .seat-clay { background: var(--color-terracotta-deep); }
  .seat-felt { background: var(--color-forest-deep); }
  .seat-mustard { background: var(--color-mustard); color: var(--color-espresso); }
  .seat-ink { background: var(--color-espresso); }
</style>
