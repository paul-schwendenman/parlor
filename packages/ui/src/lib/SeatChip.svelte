<script lang="ts">
  /**
   * A player at the table, as a pill: seat-coloured avatar, name, and the
   * game's stat for them ("7 cards"), or several stats drawn by the game
   * (`children`). The seat whose turn it is turns felt.
   *
   * With `onclick` the seat is a button: when `targetable` it wears the
   * mustard "act here" ring, as when picking who a cutlass hits; when
   * `viewable` a tap shows that player's things (their scorecard) instead.
   */
  import type { Snippet } from 'svelte';
  import { seatTone, initial } from './seat.js';

  interface Props {
    name: string;
    /** Position at the table; picks the avatar colour (same as the lobby). */
    seat: number;
    /** Shown when there are no `children`; always read aloud. */
    stat?: string;
    active?: boolean;
    connected?: boolean;
    you?: boolean;
    bot?: boolean;
    /** Knocked out of the game: printed faded, with "out". */
    out?: boolean;
    /** Fill the row, stats pushed right (for lists of seats). */
    wide?: boolean;
    targetable?: boolean;
    /** The seat opens what this player has on the table. */
    viewable?: boolean;
    /** With `viewable`: theirs is the one showing now. */
    viewing?: boolean;
    onclick?: () => void;
    children?: Snippet;
  }

  let {
    name,
    seat,
    stat,
    active = false,
    connected = true,
    you = false,
    bot = false,
    out = false,
    wide = false,
    targetable = false,
    viewable = false,
    viewing = false,
    onclick,
    children,
  }: Props = $props();

  // The robot avatar already says "bot" on screen; the label says it aloud.
  let roles = $derived([you && 'you', out && 'out', !connected && 'away'].filter(Boolean).join(' · '));
  let label = $derived(
    [name, you && 'you', bot && 'bot', out && 'out', !connected && 'away', stat, active && 'playing now']
      .filter(Boolean)
      .join(', '),
  );
</script>

{#snippet body()}
  <span class="avatar tone-{bot ? 'ink' : seatTone(seat)}" aria-hidden="true">
    {#if bot}
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 4v4M9 13h.01M15 13h.01"/></svg>
    {:else}
      {initial(name)}
    {/if}
  </span>
  <span class="name" aria-hidden="true">{name}</span>
  {#if roles}<span class="meta" aria-hidden="true">{roles}</span>{/if}
  {#if children}
    <span class="stats" aria-hidden="true">{@render children()}</span>
  {:else if stat}
    <span class="stat" aria-hidden="true">{stat}</span>
  {/if}
{/snippet}

{#if onclick}
  <button
    type="button"
    class="seat"
    class:active
    class:away={!connected}
    class:out
    class:wide
    class:targetable
    class:viewable
    class:viewing={viewable && viewing}
    disabled={!targetable && !viewable}
    aria-pressed={viewable ? viewing : undefined}
    aria-label={targetable ? `Target ${label}` : viewable ? `Show ${label}` : label}
    {onclick}
  >
    {@render body()}
  </button>
{:else}
  <div class="seat" class:active class:away={!connected} class:out class:wide aria-label={label} role="group">
    {@render body()}
  </div>
{/if}

<style>
  .seat {
    box-sizing: border-box;
    min-height: 44px;
    max-width: 100%;
    padding: 4px 14px 4px 4px;
    border: 2px solid var(--color-espresso, #3B2F2F);
    border-radius: 999px;
    background: var(--color-paper, #FFFFFF);
    color: var(--color-espresso, #3B2F2F);
    display: inline-flex;
    align-items: center;
    gap: 8px;
    transition: background 0.25s ease, color 0.25s ease;
  }

  .seat.active {
    background: var(--color-forest-deep, #2F5A3E);
    color: var(--color-cream, #FDF6EC);
  }

  .seat.wide {
    display: flex;
    width: 100%;
  }

  .wide .stats,
  .wide .stat {
    margin-left: auto;
  }

  button.seat {
    font: inherit;
    text-align: left;
    cursor: default;
  }

  /* A seat you tap keeps the full 44px target, even where phones slim the rest to 40px. */
  button.seat.targetable {
    min-height: 44px;
    cursor: pointer;
    outline: 3px solid var(--color-mustard, #D4A843);
    outline-offset: 3px;
    transition: transform 0.18s cubic-bezier(0.22, 1, 0.36, 1);
  }

  @media (hover: hover) {
    button.seat.targetable:hover {
      transform: translateY(-2px);
    }
  }

  button.seat.targetable:active {
    transform: scale(0.98);
  }

  button.seat.viewable {
    min-height: 44px;
    cursor: pointer;
  }

  button.seat.viewing:not(.active) {
    background: var(--color-mustard-tint, #F3E2B6);
  }

  button.seat.viewing .name {
    text-decoration: underline;
    text-decoration-thickness: 2px;
    text-underline-offset: 3px;
  }

  @media (hover: hover) {
    button.seat.viewable:not(.active, .viewing):hover {
      background: var(--color-linen, #F5EDE0);
    }
  }

  button.seat:focus-visible {
    outline: 3px solid var(--color-espresso, #3B2F2F);
    outline-offset: 3px;
  }

  .seat.out {
    background: var(--color-linen, #F5EDE0);
  }

  .seat.out .name {
    text-decoration: line-through;
    text-decoration-thickness: 2px;
  }

  /* Out seats fade their avatar; the coin count stays readable muted ink (it is still information). */
  .seat.out .avatar {
    opacity: 0.5;
  }

  .seat.out .stats {
    color: var(--color-ink-muted, #71625A);
  }

  .stats {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    gap: 10px;
    font-family: var(--font-body, 'DM Sans', system-ui, sans-serif);
    font-size: 0.875rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .seat.away {
    border-style: dashed;
  }

  /* An away player's turn stays felt: its cream text would vanish on linen. */
  .seat.away:not(.active) {
    background: var(--color-linen, #F5EDE0);
  }

  .avatar {
    flex-shrink: 0;
    width: 32px;
    height: 32px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    font-family: var(--font-heading, 'Nunito', system-ui, sans-serif);
    font-weight: 900;
    font-size: 0.9375rem;
    color: var(--color-cream, #FDF6EC);
  }

  /* On felt, a felt avatar needs an edge to stay visible. */
  .active .avatar {
    box-shadow: 0 0 0 2px var(--color-cream, #FDF6EC);
  }

  .tone-clay { background: var(--color-terracotta-deep, #A9532D); }
  .tone-felt { background: var(--color-forest-deep, #2F5A3E); }
  .tone-mustard { background: var(--color-mustard, #D4A843); color: var(--color-espresso, #3B2F2F); }
  .tone-ink { background: var(--color-espresso, #3B2F2F); }

  .name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-heading, 'Nunito', system-ui, sans-serif);
    font-weight: 800;
    font-size: 1rem;
  }

  .meta,
  .stat {
    flex-shrink: 0;
    font-family: var(--font-body, 'DM Sans', system-ui, sans-serif);
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--color-ink-muted, #71625A);
    font-variant-numeric: tabular-nums;
  }

  .stat {
    font-weight: 700;
  }

  /* A long stat ("Team 1 · Dealer · Waiting to bid") wraps inside the pill
     rather than squeezing the name away: the name keeps at least a few letters. */
  .name {
    flex-shrink: 0;
    max-width: 60%;
  }

  .stat {
    flex-shrink: 1;
    min-width: 0;
    line-height: 1.2;
  }

  .active .meta,
  .active .stat {
    color: var(--color-cream, #FDF6EC);
  }

  /* Phones: two or three seats share one row. */
  @media (max-width: 480px) {
    .seat {
      min-height: 40px;
      padding-right: 12px;
      gap: 6px;
    }

    .avatar {
      width: 28px;
      height: 28px;
      font-size: 0.875rem;
    }

    .name {
      font-size: 0.9375rem;
    }

    .meta,
    .stat {
      font-size: 0.75rem;
    }

    .stats {
      gap: 8px;
      font-size: 0.8125rem;
    }
  }

  /* In a narrow cell (CardBoard's two-column seat grid on a phone): the name
     and "you" on top, the stat on a second line, the avatar beside both. The
     pill grows a line taller rather than truncating what the stat says. */
  @container (max-width: 240px) {
    .seat,
    .seat.wide {
      display: grid;
      grid-template-columns: auto auto minmax(0, 1fr);
      grid-template-rows: auto auto;
      align-items: center;
      column-gap: 6px;
      row-gap: 0;
      padding-block: 4px;
      border-radius: 22px;
    }

    .avatar { grid-row: 1 / 3; }

    .name { grid-column: 2; grid-row: 1; max-width: none; }

    .meta { grid-column: 3; grid-row: 1; }

    .stat,
    .stats,
    .wide .stat,
    .wide .stats {
      grid-column: 2 / 4;
      grid-row: 2;
      margin-left: 0;
      min-width: 0;
      line-height: 1.25;
    }

    /* Without a "you" line the name takes the whole top row. */
    .name:not(:has(+ .meta)) { grid-column: 2 / 4; }
  }
</style>
