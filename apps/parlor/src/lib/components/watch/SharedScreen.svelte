<script lang="ts">
  import { resolve } from '$app/paths';
  import { replaceState } from '$app/navigation';
  import { onMount } from 'svelte';
  import type { GameStateEnvelope, LobbyPlayer } from '@parlor/game-types';
  import { createGameClient } from '@parlor/multiplayer/client';
  import { Felt } from '@parlor/ui';
  import SharedGame from '$lib/components/watch/SharedGame.svelte';
  import { findGame } from '$lib/games/catalog.js';
  import ParlorMark from '$lib/components/ui/ParlorMark.svelte';
  import { qrPath } from '$lib/qr.js';

  interface Props {
    /** Watch this room. Without it, the screen opens a new room of its own. */
    code?: string;
    /** The game a new room starts with; null lets the players choose. */
    gameId?: string | null;
  }

  let { code, gameId = null }: Props = $props();

  // The code is fixed once the screen has a room (a new one fills it in).
  // svelte-ignore state_referenced_locally
  let roomCode = $state(code?.toUpperCase() ?? '');
  let view = $state<GameStateEnvelope>();
  let selected = $state<string | null>(null);
  let players = $state<LobbyPlayer[]>([]);
  let hostId = $state('');
  let game = $derived(findGame(view?.gameId ?? selected));
  let supported = $derived(game?.displayModes.includes('jackbox') ?? false);
  let joined = $state(false);
  let reconnecting = $state(false);
  let closed = $state('');
  let fullscreenAvailable = $state(false);
  let fullscreen = $state(false);
  let origin = $state('');
  let joinUrl = $derived(origin && roomCode ? `${origin}${resolve('/')}?join=${encodeURIComponent(roomCode)}` : '');
  let showTable = $derived(!!view && supported);
  let qr = $derived(joined && !showTable && joinUrl ? qrPath(joinUrl) : null);
  /** Where to type the code, as it's read out: the address without https://. */
  let siteName = $derived(origin.replace(/^https?:\/\//, '') + resolve('/').replace(/\/$/, ''));
  let humans = $derived(players.filter((player) => !player.isBot));
  let hostName = $derived(players.find((player) => player.id === hostId)?.name);

  let heading = $derived.by(() => {
    if (closed) return closed;
    if (!joined) return roomCode ? 'Connecting to the room…' : 'Opening a room…';
    if (game && !supported) return `${game.name} has no shared screen`;
    if (humans.length === 0) return 'Join on your phone';
    return game ? `Waiting for ${game.name}` : `Waiting for ${hostName ?? 'the host'} to choose a game`;
  });

  let nextStep = $derived(humans.length === 0
    ? 'The first one in picks the game.'
    : game ? `${hostName ?? 'The host'} starts the game when everyone’s ready.` : 'Players suggest games on their phones.');

  onMount(() => {
    origin = window.location.origin;
    fullscreenAvailable = document.fullscreenEnabled;
    const socket = createGameClient();

    function settle(ok: boolean, message?: string) {
      closed = ok ? '' : message ?? 'Could not connect to this room.';
      joined = ok;
      view = undefined;
      reconnecting = false;
    }

    socket.on('connect', () => {
      if (roomCode) {
        socket.timeout(5000).emit('lobby:spectate', roomCode, (error, success, message) => {
          settle(!error && success, message);
        });
        return;
      }
      socket.timeout(5000).emit('lobby:createScreen', gameId, (error, newCode, message) => {
        if (error || !newCode) {
          settle(false, message ?? 'Could not open a room. Check your connection and try again.');
          return;
        }
        roomCode = newCode;
        // A reload (or a later reconnect) watches this room rather than opening another.
        replaceState(resolve('/watch/[roomCode]', { roomCode: newCode }), {});
        settle(true);
      });
    });
    socket.on('connect_error', () => { reconnecting = true; });
    socket.on('disconnect', () => { reconnecting = true; });
    socket.on('lobby:gameSelected', (id) => { selected = id; });
    socket.on('lobby:returned', (id) => { selected = id; view = undefined; });
    socket.on('lobby:state', (list) => { players = list; });
    socket.on('lobby:hostChanged', (id) => { hostId = id; });
    socket.on('game:state', (state) => { view = state; });
    socket.on('room:closed', () => settle(false, 'This room has closed.'));
    function syncFullscreen() { fullscreen = !!document.fullscreenElement; }
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreen);
      socket.removeAllListeners();
      socket.disconnect();
    };
  });

  async function toggleFullscreen() {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  }
</script>

<svelte:head><title>{game?.name ?? 'Room'} shared screen · Parlor</title></svelte:head>

<header class="lid">
  <div class="lid-inner">
    <span class="wordmark"><ParlorMark /> PARLOR</span>
    <h1>{game?.name ?? 'Shared screen'}</h1>
    <div class="display-actions">
      {#if roomCode}
        <span class="room-code-pill" aria-label={`Room code ${roomCode}`}>{roomCode}</span>
      {/if}
      {#if fullscreenAvailable}
        <button type="button" onclick={() => toggleFullscreen().catch(() => {})}>{fullscreen ? 'Exit full screen' : 'Full screen'}</button>
      {/if}
    </div>
  </div>
</header>

<div class="display">
  {#if reconnecting}<p class="connection" role="status">Reconnecting to the room…</p>{/if}
  {#if view && supported}
    {#key view.gameId}<SharedGame state={view} />{/key}
  {:else}
    <Felt label="Shared screen lobby">
      <div class="waiting">
        <h2>{heading}</h2>
        {#if closed}
          <a href={resolve('/')}>Back to Parlor</a>
        {:else if joined && qr}
          <div class="join">
            <svg class="qr" role="img" aria-label={`Scan to join room ${roomCode}`} viewBox="0 0 {qr.size} {qr.size}" shape-rendering="crispEdges">
              <rect width={qr.size} height={qr.size} fill="white" />
              <path d={qr.path} fill="currentColor" />
            </svg>
            <div class="join-steps">
              <p>Scan the code, or go to <strong class="site">{siteName}</strong> and enter</p>
              <p class="code-big" aria-hidden="true">{roomCode}</p>
              <p>{nextStep}</p>
            </div>
          </div>
          {#if players.length}
            <ul class="players" aria-label="Players">
              {#each players as player (player.id)}
                <li>{player.name}{#if player.id === hostId}<span class="role">&nbsp;· Host</span>{/if}</li>
              {/each}
            </ul>
          {/if}
        {/if}
      </div>
    </Felt>
  {/if}
</div>

<style>
  .lid { background: var(--color-terracotta); border-bottom: 3px solid var(--color-espresso); }
  .lid-inner, .display { box-sizing: border-box; width: min(100%, 1640px); margin-inline: auto; padding: clamp(12px, 2vw, 30px); }
  .lid-inner, .display-actions, .wordmark { display: flex; align-items: center; flex-wrap: wrap; gap: 10px 16px; }
  .wordmark, h1 { color: var(--color-cream); font: 900 clamp(1.5rem, 2.6vw, 2.8rem)/1 var(--font-heading); }
  h1 { margin: 0; }
  .display-actions { margin-left: auto; }
  button { padding: .4rem .75rem; border: 2px solid var(--color-espresso); font: 900 1rem var(--font-heading); }
  button { border-radius: 999px; background: var(--color-cream); color: var(--color-espresso); cursor: pointer; min-height: 44px; }
  .waiting { display: grid; justify-items: center; align-content: center; width: 100%; min-height: min(55vh, 510px); gap: clamp(16px, 2.5vw, 32px); text-align: center; }
  .waiting h2 { font: 900 clamp(2rem, 4vw, 4rem)/1 var(--font-heading); text-wrap: balance; }
  .waiting h2, .waiting p { margin: 0; }
  .waiting a { color: inherit; }
  .join { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: clamp(16px, 3vw, 48px); }
  .join-steps { display: grid; gap: 8px; max-width: 30rem; font-size: clamp(1rem, 1.5vw, 1.4rem); font-weight: 700; text-wrap: balance; }
  .site { font-weight: 900; overflow-wrap: anywhere; }
  .code-big { font: 900 clamp(3rem, 8vw, 7rem)/1 var(--font-heading); letter-spacing: 0.12em; margin-right: -0.12em; }
  .qr { display: block; width: clamp(140px, 19vw, 270px); color: var(--color-espresso); border-radius: 10px; border: 2px solid currentColor; }
  .players { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px 10px; margin: 0; padding: 0; list-style: none; }
  .players li { padding: 6px 14px; border: 2px solid var(--color-espresso); border-radius: 999px; background: var(--color-cream); color: var(--color-espresso); font: 800 clamp(1rem, 1.4vw, 1.3rem) var(--font-heading); }
  .role { font-weight: 700; }
  .connection { margin: 0 0 12px; font-weight: 800; }
</style>
