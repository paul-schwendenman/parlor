<script lang="ts">
  import { resolve } from '$app/paths';
  import { replaceState } from '$app/navigation';
  import { onMount } from 'svelte';
  import { houseRuleChoice, type GameBallotSnapshot, type GameStateEnvelope, type HouseRules, type LobbyPlayer } from '@parlor/game-types';
  import { createGameClient } from '@parlor/multiplayer/client';
  import { Felt, initial, seatTone } from '@parlor/ui';
  import SharedGame from '$lib/components/watch/SharedGame.svelte';
  import { catalog, findGame, type CatalogGame } from '$lib/games/catalog.js';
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
  let ballot = $state<GameBallotSnapshot | null>(null);
  let rules = $state<{ gameId: string | null; values: HouseRules }>({ gameId: null, values: {} });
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
  let host = $derived(players.find((player) => player.id === hostId));
  let hostName = $derived(host?.name ?? 'the host');
  /** Once someone is here, the room's state leads and the code moves aside. */
  let roomView = $derived(joined && !closed && humans.length > 0);

  // The ballot as the room sees it: suggested games, most votes first, with
  // the room's current game kept on the list while the ballot is reopened.
  let ballotGames = $derived.by(() => {
    if (!ballot) return [];
    const totals = ballot.totals;
    return catalog
      .filter((entry) => (totals[entry.id] ?? 0) > 0 || entry.id === ballot?.currentGameId)
      .sort((a, b) => (totals[b.id] ?? 0) - (totals[a.id] ?? 0));
  });

  let chosenRules = $derived(game?.houseRules?.length && rules.gameId === game.id
    ? game.houseRules.map((rule) => ({ label: rule.label, choice: houseRuleChoice(rule, rules.values[rule.id]).label }))
    : []);
  let openSeats = $derived(game ? Math.max(0, game.minPlayers - players.length) : 0);
  let waitingOn = $derived(players.filter((player) => !player.isBot && !player.isReady && player.id !== hostId));

  let heading = $derived.by(() => {
    if (closed) return closed;
    if (!joined) return roomCode ? 'Connecting to the room…' : 'Opening a room…';
    if (game && !supported) return `${game.name} has no shared screen`;
    if (humans.length === 0) return 'Join on your phone';
    return game ? `Waiting for ${game.name}` : `Waiting for ${hostName} to choose a game`;
  });

  let nextStep = $derived.by(() => {
    if (humans.length === 0) return game ? `The first one in hosts ${game.name}.` : 'The first one in picks the game.';
    const who = capitalise(hostName);
    if (!game) return `Suggest a game on your phone. ${who} picks.`;
    if (openSeats > 0) return `${game.name} needs ${openSeats} more ${openSeats === 1 ? 'player' : 'players'}.`;
    if (waitingOn.length) return `Waiting for ${nameList(waitingOn)} to get ready.`;
    return `Everyone’s ready. ${who} can start.`;
  });

  function capitalise(text: string): string {
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  function nameList(list: LobbyPlayer[]): string {
    const names = list.map((player) => player.name);
    return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
  }

  function seatOf(player: LobbyPlayer): string {
    return player.isBot ? 'ink' : seatTone(player.tone ?? players.indexOf(player));
  }

  function votersFor(entry: CatalogGame): LobbyPlayer[] {
    return players.filter((player) => ballot?.votes[player.id] === entry.id);
  }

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
    socket.on('lobby:ballot', (_code, next) => { ballot = next; });
    socket.on('lobby:houseRules', (_code, id, values) => { rules = { gameId: id, values }; });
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

{#snippet qrCode()}
  {#if qr}
    <svg class="qr" role="img" aria-label={`Scan to join room ${roomCode}`} viewBox="0 0 {qr.size} {qr.size}" shape-rendering="crispEdges">
      <rect width={qr.size} height={qr.size} fill="white" />
      <path d={qr.path} fill="currentColor" />
    </svg>
  {/if}
{/snippet}

{#snippet avatar(player: LobbyPlayer)}
  <span class="avatar seat-{seatOf(player)}" aria-hidden="true">{initial(player.name)}</span>
{/snippet}

<div class="display">
  {#if reconnecting}<p class="connection" role="status">Reconnecting to the room…</p>{/if}
  {#if view && supported}
    {#key view.gameId}<SharedGame state={view} />{/key}
  {:else}
    <Felt label="Shared screen lobby">
      {#if roomView}
        <div class="room">
          <div class="room-main">
            {#if game}
              <!-- The game's own colour block carries the heading, so its name shows once. -->
              <section class="chosen spine-{game.shelf}" aria-label="Chosen game">
                <h2>{heading}</h2>
                <p class="chosen-tagline">{game.tagline}</p>
                {#if chosenRules.length}
                  <ul class="rules" aria-label="House rules">
                    {#each chosenRules as rule (rule.label)}
                      <li><span>{rule.label}:</span> {rule.choice}</li>
                    {/each}
                  </ul>
                {/if}
              </section>
              <p class="next" aria-live="polite">{nextStep}</p>
            {:else}
              <div class="status" aria-live="polite">
                <h2>{heading}</h2>
                <p class="next">{nextStep}</p>
              </div>
            {/if}

            {#if !game && ballot}
              <section class="ballot" aria-label="Suggested games">
                {#if ballotGames.length}
                  <ol>
                    {#each ballotGames as entry (entry.id)}
                      {@const voters = votersFor(entry)}
                      <li class="ballot-row spine-{entry.shelf}">
                        <span class="ballot-text">
                          <span class="ballot-name">{entry.name}</span>
                          {#if entry.id === ballot.currentGameId}<span class="tag">Current game</span>{/if}
                        </span>
                        <span class="voters" aria-label={voters.length ? `Suggested by ${nameList(voters)}` : 'No suggestions yet'}>
                          {#each voters as voter (voter.id)}{@render avatar(voter)}{/each}
                        </span>
                        <span class="vote-count">{voters.length} {voters.length === 1 ? 'suggestion' : 'suggestions'}</span>
                      </li>
                    {/each}
                  </ol>
                {:else}
                  <p class="ballot-empty">No suggestions yet.</p>
                {/if}
              </section>
            {/if}

            <section class="seats" aria-labelledby="seats-title">
              <h3 id="seats-title">Players <span class="count">{game && openSeats > 0 ? `${players.length} of ${game.minPlayers}` : players.length}</span></h3>
              <ul aria-label="Players">
                {#each players as player (player.id)}
                  {@const ready = !!game && (player.isReady || player.isBot) && player.id !== hostId}
                  <li class="seat" class:ready>
                    {@render avatar(player)}
                    <span class="seat-name">{player.name}</span>
                    {#if player.id === hostId}
                      <span class="seat-role">Host</span>
                    {:else if ready}
                      <span class="seat-role">
                        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.25" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>
                        Ready
                      </span>
                    {/if}
                  </li>
                {/each}
                {#each { length: openSeats }, _seat}
                  <li class="seat open"><span class="avatar seat-open" aria-hidden="true"></span><span class="seat-name">Open seat</span></li>
                {/each}
              </ul>
            </section>
          </div>

          <aside class="join-card" aria-label="How to join">
            {@render qrCode()}
            <p>Join at <strong class="site">{siteName}</strong></p>
            <p class="code-mid" aria-hidden="true">{roomCode}</p>
          </aside>
        </div>
      {:else}
        <div class="waiting">
          <h2>{heading}</h2>
          {#if closed}
            <a href={resolve('/')}>Back to Parlor</a>
          {:else if joined && qr}
            <div class="join">
              {@render qrCode()}
              <div class="join-steps">
                <p>Scan the code, or go to <strong class="site">{siteName}</strong> and enter</p>
                <p class="code-big" aria-hidden="true">{roomCode}</p>
                <p>{nextStep}</p>
              </div>
            </div>
          {/if}
        </div>
      {/if}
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
  .connection { margin: 0 0 12px; font-weight: 800; }
  p, h2, h3, ul, ol { margin: 0; }
  ul, ol { padding: 0; list-style: none; }

  /* Before anyone joins: the code is the whole screen. */
  .waiting { display: grid; justify-items: center; align-content: center; width: 100%; min-height: min(55vh, 510px); gap: clamp(16px, 2.5vw, 32px); text-align: center; }
  h2 { font: 900 clamp(2rem, 4vw, 4rem)/1.05 var(--font-heading); text-wrap: balance; }
  .waiting a { color: inherit; }
  .join { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: clamp(16px, 3vw, 48px); }
  .join-steps { display: grid; gap: 8px; max-width: 30rem; font-size: clamp(1rem, 1.5vw, 1.4rem); font-weight: 700; text-wrap: balance; }
  .site { font-weight: 900; overflow-wrap: anywhere; }
  .code-big { font: 900 clamp(3rem, 8vw, 7rem)/1 var(--font-heading); letter-spacing: 0.12em; margin-right: -0.12em; }
  .qr { display: block; width: clamp(140px, 19vw, 270px); color: var(--color-espresso); border-radius: 10px; border: 2px solid currentColor; }

  /* Once people are here: the room leads, the code waits in the corner. */
  .room { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: start; gap: clamp(16px, 3vw, 48px); width: 100%; }
  .room-main { display: grid; gap: clamp(16px, 2.2vw, 28px); min-width: 0; }
  .status { display: grid; gap: 8px; }
  .next { font-size: clamp(1.05rem, 1.6vw, 1.5rem); font-weight: 700; text-wrap: balance; }

  .chosen, .ballot-row { border: 2.5px solid var(--color-espresso); border-radius: 18px; background: var(--spine-bg); color: var(--spine-fg); }
  .chosen { display: grid; gap: 6px; padding: clamp(16px, 2vw, 26px); }
  .chosen-tagline { font-size: clamp(1rem, 1.4vw, 1.3rem); font-weight: 700; }
  .rules { display: flex; flex-wrap: wrap; gap: 6px 18px; margin-top: 6px; font-size: clamp(0.95rem, 1.3vw, 1.2rem); font-weight: 800; }
  .rules span { font-weight: 600; }

  .ballot ol { display: grid; gap: 10px; }
  .ballot-row { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: center; gap: 12px 18px; padding: 12px clamp(14px, 1.8vw, 22px); }
  .ballot-text { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; min-width: 0; }
  .ballot-name { font: 900 clamp(1.3rem, 2.2vw, 2rem)/1.1 var(--font-heading); }
  .tag { padding: 2px 10px; border: 2px solid currentColor; border-radius: 999px; font-size: 0.9rem; font-weight: 800; }
  /* A cream ring keeps a seat colour visible on a game row of the same colour. */
  .voters .avatar { box-shadow: 0 0 0 2px var(--color-cream); }
  .voters { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 4px; }
  .vote-count { font: 900 clamp(1rem, 1.5vw, 1.4rem) var(--font-heading); white-space: nowrap; }
  .ballot-empty { font-size: clamp(1rem, 1.5vw, 1.4rem); font-weight: 700; opacity: 0.85; }

  .seats { display: grid; gap: 10px; }
  h3 { display: flex; align-items: baseline; gap: 10px; font: 900 clamp(1.2rem, 1.8vw, 1.7rem) var(--font-heading); }
  .count { font-size: 0.8em; opacity: 0.85; font-variant-numeric: tabular-nums; }
  .seats ul { display: flex; flex-wrap: wrap; gap: 10px; }
  .seat { display: flex; align-items: center; gap: 10px; padding: 6px 16px 6px 6px; border: 2px solid var(--color-espresso); border-radius: 999px; background: var(--color-cream); color: var(--color-espresso); }
  .seat-name { font: 800 clamp(1rem, 1.4vw, 1.3rem) var(--font-heading); }
  .seat-role { display: inline-flex; align-items: center; gap: 4px; font-weight: 800; font-size: 0.95rem; color: var(--color-forest-deep); }
  .seat.open { background: transparent; border-style: dashed; border-color: var(--color-cream); color: var(--color-cream); }

  .avatar { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 38px; height: 38px; border: 2px solid var(--color-espresso); border-radius: 50%; color: var(--color-cream); font: 900 1.05rem var(--font-heading); }
  .seat-clay { background: var(--color-terracotta-deep); }
  .seat-felt { background: var(--color-forest-deep); }
  .seat-mustard { background: var(--color-mustard); color: var(--color-espresso); }
  .seat-ink { background: var(--color-espresso); }
  .seat-open { border: 2px dashed var(--color-cream); background: transparent; }

  .join-card { display: grid; justify-items: center; gap: 10px; padding: clamp(14px, 1.6vw, 22px); border: 2.5px solid var(--color-espresso); border-radius: 18px; background: var(--color-cream); color: var(--color-espresso); text-align: center; font-weight: 700; }
  .join-card .qr { width: clamp(120px, 13vw, 200px); }
  .code-mid { font: 900 clamp(2.2rem, 4vw, 3.6rem)/1 var(--font-heading); letter-spacing: 0.12em; margin-right: -0.12em; }

  @media (max-width: 719px) {
    .room { grid-template-columns: minmax(0, 1fr); }
    .join-card { order: -1; grid-template-columns: auto 1fr; justify-items: start; text-align: left; }
    .join-card .qr { grid-row: span 2; width: 96px; }
    .ballot-row { grid-template-columns: minmax(0, 1fr) auto; }
    .vote-count { grid-row: 1; grid-column: 2; }
    .voters { grid-row: 2; grid-column: 1 / -1; justify-content: flex-start; }
  }
</style>
