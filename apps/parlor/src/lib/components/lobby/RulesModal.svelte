<script lang="ts">
  import type { HouseRules } from '@parlor/game-types';
  import { Modal } from '@parlor/ui';
  import { findGame, playerCount } from '$lib/games/catalog.js';
  import RulesContent from './RulesContent.svelte';

  interface Props {
    open: boolean;
    gameId: string | null;
    gameName: string;
    onclose: () => void;
    /** Omitted mid-game, where there is nothing to start. Labelled "Play <game>". */
    onplay?: () => void;
    /** The lobby ballot: a guest's toggle that reads "Suggest", or "You suggested" when pressed. */
    onvote?: () => void;
    voted?: boolean;
    houseRules?: HouseRules;
  }

  let { open, gameId, gameName, onclose, onplay, onvote, voted = false, houseRules }: Props = $props();

  let game = $derived(findGame(gameId));
  /** "4 players · bots can fill seats", "2–5 players · no bots". */
  let fitLine = $derived(game ? `${playerCount(game)} · ${game.supportsBots ? 'bots can fill seats' : 'no bots'}` : '');
</script>

{#if open}
<Modal open={true} {onclose} title="How to play {gameName}">
  {#if fitLine}<p class="fit">{fitLine}</p>{/if}
  <RulesContent {gameId} {houseRules} />

  <div class="modal-footer">
    <button type="button" class="btn-close" onclick={onclose}>Close</button>
    {#if onvote}
      <button type="button" class="btn-close btn-vote" aria-pressed={voted} onclick={onvote}>
        {#if voted}
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>
          You suggested
        {:else}
          Suggest
        {/if}
      </button>
    {/if}
    {#if onplay}<button type="button" class="btn-play" onclick={onplay}>Play {gameName}</button>{/if}
  </div>
</Modal>
{/if}

<style>
  .fit {
    margin: -6px 0 16px;
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--color-ink-muted);
  }

  .modal-footer {
    position: sticky;
    bottom: 0;
    z-index: 1;
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 8px;
    margin: 20px -24px -24px;
    padding: 12px 24px 16px;
    background: var(--color-paper);
    border-top: 2px solid var(--color-linen);
  }

  .btn-close, .btn-play {
    min-height: 44px;
    padding: 0 18px;
    border-radius: 999px;
    font-size: 0.9375rem;
    font-weight: 700;
    font-family: var(--font-body);
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    transition: background 0.2s ease;
  }

  .btn-close {
    background: transparent;
    border: 2px solid var(--color-espresso);
    color: var(--color-espresso);
  }

  /* Pressed reads as a marked ballot, not as a call to action. */
  .btn-vote[aria-pressed='true'] {
    background: var(--color-mustard-tint);
  }

  .btn-play {
    background: var(--color-terracotta-deep);
    border: 2px solid var(--color-terracotta-deep);
    color: var(--color-cream);
  }

  @media (hover: hover) {
    .btn-close:hover {
      background: rgba(59, 47, 47, 0.06);
    }

    .btn-vote[aria-pressed='true']:hover {
      background: var(--color-mustard-tint);
    }

    .btn-play:hover {
      background: var(--color-terracotta-press);
      border-color: var(--color-terracotta-press);
    }
  }

  .btn-close:active, .btn-play:active {
    transform: scale(0.98);
  }

  /* On a phone the buttons share the row; a third wraps to a full-width row. */
  @media (max-width: 519px) {
    .btn-close, .btn-play {
      flex: 1 1 auto;
    }
  }
</style>
