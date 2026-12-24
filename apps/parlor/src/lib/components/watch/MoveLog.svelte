<script lang="ts" module>
  export interface LogLine {
    key: string | number;
    /** Who did it; the line opens with their seat colour and name. */
    actor?: { name: string; seat: number };
    text: string;
  }
</script>

<script lang="ts">
  import { flip } from 'svelte/animate';
  import { fly } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import SeatDot from './SeatDot.svelte';

  /** Newest first. */
  let { lines, title = 'Latest moves', limit = 6 }: { lines: LogLine[]; title?: string; limit?: number } = $props();
  let shown = $derived(lines.slice(0, limit));
  let still = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
</script>

<section class="log" aria-label={title}>
  <h3>{title}</h3>
  {#if shown.length}
    <ol aria-live="polite">
      {#each shown as line, index (line.key)}
        <li class:latest={index === 0}
          in:fly={{ y: -14, duration: still ? 0 : 420, easing: cubicOut }}
          animate:flip={{ duration: still ? 0 : 320, easing: cubicOut }}>
          {#if line.actor}<SeatDot name={line.actor.name} seat={line.actor.seat} />{/if}
          <p>{#if line.actor}<strong>{line.actor.name}</strong>{' '}{/if}{line.text}</p>
        </li>
      {/each}
    </ol>
  {:else}
    <p class="empty">Moves show up here as people play.</p>
  {/if}
</section>

<style>
  .log { display: grid; gap: 10px; min-width: 0; }
  h3 { margin: 0; font: 900 clamp(1.3rem, 1.8vw, 2rem)/1.1 var(--font-heading); }
  ol { display: grid; gap: 2px; margin: 0; padding: 0; list-style: none; }
  li { display: flex; align-items: center; gap: 0.6em; padding: 0.45em 0.6em; border: 2px solid transparent; border-radius: 12px; font-size: clamp(0.95rem, 1.25vw, 1.35rem); line-height: 1.25; }
  li:not(.latest) { color: var(--color-ink-muted); }
  /* The move that just happened sits on paper, outlined, at full ink. */
  li.latest { border-color: var(--color-espresso); background: var(--color-paper); font-weight: 600; }
  p { margin: 0; min-width: 0; overflow-wrap: anywhere; }
  strong { font-weight: 900; font-family: var(--font-heading); }
  li:not(.latest) strong { color: var(--color-espresso); }
  .empty { margin: 0; color: var(--color-ink-muted); font-size: clamp(0.95rem, 1.25vw, 1.25rem); }
</style>
