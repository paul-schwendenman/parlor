<script lang="ts">
  import ParlorMark from '$lib/components/ui/ParlorMark.svelte';
  import { onMount } from 'svelte';
  import { browser } from '$app/environment';
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { page } from '$app/stores';
  import { gameState } from '$lib/stores/gameStore.svelte.js';
  import { playerState } from '$lib/stores/playerStore.svelte.js';
  import { lobbyState } from '$lib/stores/lobbyStore.svelte.js';
  import { connectionState } from '$lib/stores/connectionStore.svelte.js';
  import { getSocket, roomExistsAction } from '$lib/stores/socketClient.js';
  import LeaveRoomButton from '$lib/components/LeaveRoomButton.svelte';
  import GameRenderer from '$lib/components/games/GameRenderer.svelte';
  import RulesModal from '$lib/components/lobby/RulesModal.svelte';

  import { stickTheDealerRule } from '@parlor/euchre/meta';
  import { ohHellScoringRule } from '@parlor/oh-hell/meta';
  import type { HouseRules } from '@parlor/game-types';
  import { findGame } from '$lib/games/catalog.js';

  let roomCode = $derived(($page.params.roomCode ?? '').toUpperCase());
  let inRoom = $derived(playerState.roomCode === roomCode);
  let roomMissing = $state<'gone' | 'unchecked' | null>(null);
  let lookupAttempt = $state(0);

  onMount(() => {
    if (browser) getSocket();
  });

  $effect(() => {
    roomMissing = null;
    if (inRoom || connectionState.status !== 'connected' || connectionState.reconnectPending) return;
    const code = roomCode;
    const attempt = lookupAttempt;
    let cancelled = false;
    void roomExistsAction(code).then((exists) => {
      if (cancelled || playerState.roomCode === code || lookupAttempt !== attempt) return;
      if (exists) {
        // eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve('/') plus a query string
        goto(`${resolve('/')}?join=${encodeURIComponent(code)}`, { replaceState: true }).catch(console.error);
      } else {
        roomMissing = exists === false ? 'gone' : 'unchecked';
      }
    });
    return () => {
      cancelled = true;
    };
  });

  let view = $derived(inRoom ? gameState.state : null);
  let houseRules = $derived.by((): HouseRules | undefined => {
    if (view?.gameId === 'euchre') return { [stickTheDealerRule.id]: view.view.stickTheDealer ? 'on' : 'off' };
    if (view?.gameId === 'oh-hell') return { [ohHellScoringRule.id]: view.view.scoring };
  });
  let game = $derived(findGame(view?.gameId));
  let gameName = $derived(game?.name ?? '');
  let rulesOpen = $state(false);
  let hadView = false;

  $effect(() => {
    if (view) {
      hadView = true;
    } else if (hadView && playerState.roomCode === roomCode) {
      goto(resolve('/lobby/[roomCode]', { roomCode })).catch(console.error);
    }
  });

  function handleBackToLobby() {
    getSocket().emit('lobby:resetGame');
    gameState.reset();
    lobbyState.gameStarting = false;
    goto(resolve('/lobby/[roomCode]', { roomCode })).catch(console.error);
  }
</script>

<svelte:head><title>Playing - Parlor</title></svelte:head>

<header class="lid">
  <div class="lid-inner">
    <span class="wordmark"><ParlorMark />PARLOR</span>
    {#if inRoom}
      <span class="code">
        <span class="sr-only">Room code {roomCode}</span>
        {#each roomCode.split('') as char, i (i)}
          <span class="code-tile" aria-hidden="true">{char}</span>
        {/each}
      </span>
      {#if !playerState.id}<span class="spectating">Watching as spectator</span>{/if}
      <div class="lid-actions">
        {#if view && gameName}
          <button type="button" class="rules-btn" onclick={() => (rulesOpen = true)} aria-label="How to play {gameName}" title="How to play">
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3"/><path d="M12 17h.01"/></svg>
          </button>
        {/if}
        {#if game?.displayModes.includes('jackbox') && playerState.id}
          <a class="shared-screen" href={resolve('/watch/[roomCode]', { roomCode })} target="_blank" rel="noopener" aria-label="Open shared screen" title="Shared screen">
            <span class="face">
              <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8"/><path d="M12 17v4"/></svg>
              <span class="label">Shared screen</span>
            </span>
          </a>
        {/if}
        <LeaveRoomButton />
      </div>
    {/if}
  </div>
</header>

{#if !view}
  <div class="loading">
    {#if roomMissing === 'gone'}
      <h1 class="state-title">This game doesn't exist or has ended.</h1>
      <p class="state-body">Check the code with whoever invited you, or start a new room.</p>
      <a href={resolve('/')} class="back-link">Back to home</a>
    {:else if roomMissing === 'unchecked'}
      <h1 class="state-title">Couldn’t check this room.</h1>
      <button type="button" onclick={() => lookupAttempt++}>Try again</button>
    {:else}
      <p class="state-body" role="status">Loading game…</p>
    {/if}
  </div>
{:else}
  <h1 class="sr-only">{gameName}</h1>
  <GameRenderer
    state={view}
    socket={getSocket()}
    playerId={playerState.id}
    onBackToLobby={playerState.id ? handleBackToLobby : undefined}
  />
{/if}

<RulesModal open={rulesOpen} gameId={view?.gameId ?? null} {gameName} {houseRules} onclose={() => (rulesOpen = false)} />

<style>
  /* A slim lid: identity and the room code without taking the board's space. */
  .lid {
    background: var(--color-terracotta);
    border-bottom: 3px solid var(--color-espresso);
    margin-bottom: 12px;
  }

  .lid-inner {
    max-width: 800px;
    margin: 0 auto;
    /* 8px, not 10px: Leave room's hit area is 44px but its pill is 40px, so the
       visible lid stays the height it was. */
    padding: 8px 16px;
    box-sizing: border-box;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 10px;
  }

  /* Matches the board's desktop split (CardBoard) and the lobby's wide page. */
  @media (min-width: 900px) {
    .lid-inner { max-width: 920px; }
  }

  .wordmark {
    font-family: var(--font-heading);
    font-weight: 900;
    font-size: 1.5rem;
    line-height: 1;
    letter-spacing: -0.02em;
    color: var(--color-cream);
    display: inline-flex;
    align-items: center;
    gap: 0.3em;
  }

  /* The room code as letter tiles, scaled down for the slim lid. */
  .code {
    display: inline-flex;
    gap: 3px;
  }

  .code-tile {
    width: 26px;
    height: 32px;
    box-sizing: border-box;
    border: 2px solid var(--color-espresso);
    border-radius: 7px;
    background: var(--color-mustard);
    color: var(--color-espresso);
    display: flex;
    align-items: center;
    justify-content: center;
    font-family: var(--font-heading);
    font-weight: 900;
    font-size: 1.0625rem;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }

  /* Phones: one row for code, rules and Leave. Mid-game the room code is the
     identity that matters, so the wordmark steps aside. */
  @media (max-width: 420px) {
    .wordmark {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0, 0, 0, 0);
      white-space: nowrap;
    }

    .code {
      gap: 2px;
    }

    .code-tile {
      width: 21px;
      height: 28px;
      border-radius: 6px;
      font-size: 0.9375rem;
    }
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }

  /* Same build as Leave room: 44px hit area, 40px cream pill. On phones it
     folds to an icon circle matching the rules button so the lid stays one row. */
  .shared-screen {
    flex-shrink: 0;
    min-height: 44px;
    display: inline-flex;
    align-items: center;
    color: var(--color-espresso);
    font-size: 0.875rem;
    font-weight: 700;
    text-decoration: none;
  }

  .shared-screen .face {
    height: 40px;
    box-sizing: border-box;
    padding: 0 14px 0 10px;
    border: 2px solid var(--color-espresso);
    border-radius: 999px;
    background: var(--color-cream);
    display: inline-flex;
    align-items: center;
    gap: 6px;
    white-space: nowrap;
    transition: background 0.2s ease, transform 0.1s ease;
  }

  @media (hover: hover) {
    .shared-screen:hover .face {
      background: var(--color-paper);
    }
  }

  .shared-screen:active .face {
    transform: scale(0.98);
  }

  @media (max-width: 680px) {
    .shared-screen .face {
      width: 40px;
      padding: 0;
      justify-content: center;
    }

    .shared-screen .label {
      display: none;
    }
  }

  .spectating {
    padding: 4px 10px;
    border-radius: 999px;
    background: var(--color-cream);
    color: var(--color-espresso);
    font-size: 0.8125rem;
    font-weight: 700;
  }

  .lid-actions {
    margin-left: auto;
    display: flex;
    align-items: flex-start;
    gap: 8px;
  }

  /* Rules live in the same place in every game. Cream fill on the lid
     (DESIGN.md: pills on the lid are always cream-filled). */
  .rules-btn {
    position: relative;
    flex-shrink: 0;
    width: 40px;
    height: 40px;
    padding: 0;
    border: 2px solid var(--color-espresso);
    border-radius: 50%;
    background: var(--color-cream);
    color: var(--color-espresso);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: background 0.2s ease, transform 0.1s ease;
  }

  /* A 44px hit area around the 40px circle, like its neighbours. */
  .rules-btn::after {
    content: '';
    position: absolute;
    inset: -4px;
  }

  .rules-btn:hover {
    background: var(--color-paper);
  }

  .rules-btn:active {
    transform: scale(0.96);
  }

  .lid :global(:focus-visible) {
    outline-color: var(--color-cream);
  }

  .loading {
    max-width: 480px;
    margin: 0 auto;
    padding: 32px 20px;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 12px;
  }

  .state-title {
    margin: 0;
    font-family: var(--font-heading);
    font-weight: 900;
    font-size: 1.5rem;
    line-height: 1.15;
    color: var(--color-espresso);
  }

  .state-body {
    margin: 0 0 8px;
    font-size: 1rem;
    line-height: 1.45;
    color: var(--color-ink-muted);
  }

  .back-link {
    display: inline-flex;
    align-items: center;
    height: 52px;
    padding: 0 28px;
    border-radius: 999px;
    background: var(--color-terracotta-deep);
    color: var(--color-cream);
    font-family: var(--font-heading);
    font-weight: 900;
    font-size: 1.0625rem;
    text-decoration: none;
    transition: background 0.2s ease;
  }

  .back-link:hover {
    background: var(--color-terracotta-press);
  }
</style>
