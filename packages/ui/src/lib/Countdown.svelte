<script lang="ts">
  import { onMount } from 'svelte';

  let { deadline }: { deadline: number } = $props();
  let now = $state<number>();
  let seconds = $derived(now === undefined ? '–' : Math.max(0, Math.ceil((deadline - now) / 1000)));
  // A timer region isn't live, so the number is read when someone reaches it; the last five
  // seconds are said once, politely, for players who can't watch the clock.
  let warn = $derived(typeof seconds === 'number' && seconds > 0 && seconds <= 5);

  onMount(() => {
    const tick = () => now = Date.now();
    tick();
    const timer = setInterval(tick, 200);
    return () => clearInterval(timer);
  });
</script>

<span class="time" role="timer" aria-label={typeof seconds === 'number' ? `${seconds} ${seconds === 1 ? 'second' : 'seconds'} left` : 'Starting'}>{seconds} s</span>
<span class="sr-only" aria-live="polite">{warn ? 'A few seconds left.' : ''}</span>

<style>
  /* The number and its unit never part across a line. */
  .time { white-space: nowrap; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
</style>
