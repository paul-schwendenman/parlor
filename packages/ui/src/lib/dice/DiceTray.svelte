<script lang="ts">
  import PipDie from './PipDie.svelte';

  let {
    dice, count = 0, rollId, rolledAt, selected = [], eligible, onpick, disabled = false, dieLabel,
  }: {
    dice: readonly number[];
    count?: number;
    rollId?: number;
    /** The roll each die last landed on. Only dice from the newest roll tumble; kept dice stay put. */
    rolledAt?: readonly number[];
    selected?: readonly number[];
    eligible?: ReadonlySet<number>;
    onpick?: (index: number) => void;
    disabled?: boolean;
    /** Accessible name for one die, when its place in the tray matters. */
    dieLabel?: (value: number, index: number) => string;
  } = $props();
</script>

{#key rolledAt ? null : rollId}
  <div class="tray" role="group" aria-label={dice.length ? 'Rolled dice' : `${count} dice ready to roll`}>
    {#each dice as die, index (index)}
      {@const unavailable = eligible !== undefined && !eligible.has(index)}
      {#key rolledAt?.[index]}
        <PipDie value={die} label={dieLabel?.(die, index)} picked={selected.includes(index)} dimmed={unavailable}
          rolling={rollId !== undefined} tumble={rolledAt ? index : undefined}
          disabled={disabled || unavailable} onclick={onpick && (() => onpick(index))} />
      {/key}
    {:else}
      {#each Array.from({ length: count }) as _, index (index)}
        <span class="slot" aria-hidden="true"></span>
      {/each}
    {/each}
  </div>
{/key}

<style>
  .tray { display: flex; justify-content: center; flex-wrap: wrap; gap: var(--dice-gap, 6px); }
  .slot { box-sizing: border-box; width: var(--die-size, 44px); aspect-ratio: 1; border: 2px dashed currentColor; border-radius: 24%; opacity: .4; }
</style>
