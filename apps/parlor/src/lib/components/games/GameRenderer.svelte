<script lang="ts">
  import { lobbyState } from '$lib/stores/lobbyStore.svelte.js';
  import { loadGameView } from '$lib/games/views.js';
  import type { GameStateEnvelope } from '@parlor/game-types';
  import type { GameSocket } from '@parlor/multiplayer/client';

  interface Props {
    /** The latest `game:state` envelope. The component is chosen by the game that sent the view. */
    state: GameStateEnvelope;
    socket: GameSocket;
    playerId: string;
    onBackToLobby?: () => void;
  }

  let { state, socket, playerId, onBackToLobby }: Props = $props();

  // The same promise for every view of one game, so new state never remounts the board.
  let board = $derived(loadGameView(state.gameId));
  let isHost = $derived(!!playerId && lobbyState.hostId === playerId);
</script>

{#if board}
  {#await board}
    <p class="loading" role="status">Loading game…</p>
  {:then Board}
    <!-- `loadGameView` pairs the board with its own game's view, which the envelope's `gameId` picked. -->
    <Board view={state.view as never} socket={socket as never} {playerId} {isHost} />
  {:catch}
    <div class="unknown" role="alert">
      <p>The game didn’t load. Check your connection, then reload. Your seat is saved.</p>
      <button type="button" onclick={() => location.reload()}>Reload</button>
    </div>
  {/await}
{:else}
  <div class="unknown">
    <p>Unknown game type</p>
    {#if onBackToLobby}<button type="button" onclick={onBackToLobby}>Back to Lobby</button>{/if}
  </div>
{/if}

<style>
  .loading {
    margin: 0;
    padding: 32px 20px;
    text-align: center;
    color: var(--color-ink-muted);
  }

  .unknown {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    padding: 4rem 1rem;
    color: var(--color-ink-muted);
  }

  .unknown p {
    margin: 0;
  }

  .unknown button {
    height: 52px;
    padding: 0 28px;
    border: 0;
    border-radius: 999px;
    background: var(--color-terracotta-deep);
    color: var(--color-cream);
    font-family: var(--font-heading);
    font-weight: 900;
    font-size: 1.0625rem;
    cursor: pointer;
  }

  .unknown button:hover {
    background: var(--color-terracotta-press);
  }
</style>
