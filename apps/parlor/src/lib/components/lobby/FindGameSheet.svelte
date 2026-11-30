<script lang="ts" generics="G extends DiscoverableGame & { maxPlayers: number }">
  import type { Snippet } from 'svelte';
  import { GAME_KINDS, type GameKind } from '@parlor/game-types';
  import GameFilters from '$lib/components/discovery/GameFilters.svelte';
  import {
    emptyFilters,
    filterGames,
    fitsRoom,
    kindHeadings,
    type DiscoverableGame,
    type GameFilters as Filters,
    type RoomSeating,
  } from '$lib/games/discovery.js';

  interface Props {
    open: boolean;
    onclose: () => void;
    /** Every game this room could be offered (a shared-screen room's are already narrowed). */
    games: readonly G[];
    seatCount: number;
    /** One ballot row; `crowded` when the room is too big for the game. */
    row: Snippet<[G, boolean]>;
    /** The host picks from here; everyone else suggests. */
    picking?: boolean;
  }

  let { open, onclose, games, seatCount, row, picking = false }: Props = $props();

  /** Past this many results, group them under kind headings. */
  const GROUP_FROM = 15;

  // Private to this viewer, and fresh each time the sheet opens.
  let filters = $state<Filters>({ ...emptyFilters, kinds: [] });
  let seating = $state<RoomSeating>('orMore');
  let dialog = $state<HTMLDialogElement>();
  let searchInput = $state<HTMLInputElement>();

  let pool = $derived(games.filter((game) => fitsRoom(game, seatCount, seating)));
  let results = $derived(filterGames(pool, filters));
  /** Games the room is too big for, under the same answers, in a fold at the end. */
  let crowded = $derived(filterGames(games.filter((game) => seatCount > game.maxPlayers), filters));
  let groups = $derived.by(() => {
    if (results.length <= GROUP_FROM || filters.query.trim()) return [{ kind: null, games: results }];
    const byKind = GAME_KINDS
      .map((kind: GameKind) => ({ kind, games: results.filter((game) => game.kind === kind) }))
      .filter((group) => group.games.length);
    // One kind left (say, after choosing Cards): its heading would only repeat the answer.
    return byKind.length > 1 ? byKind : [{ kind: null, games: results }];
  });
  let whoFor = $derived(seating === 'exact'
    ? seatCount === 1 ? 'just you' : `just the ${seatCount} of you`
    : `${seatCount} or more`);
  let countLine = $derived(results.length
    ? `${results.length} ${results.length === 1 ? 'game' : 'games'} for ${whoFor}`
    : `No games for ${whoFor}`);

  $effect(() => {
    if (!dialog) return;
    if (open && !dialog.open) {
      filters = { ...emptyFilters, kinds: [] };
      seating = 'orMore';
      dialog.showModal();
      // Start at the top with the sheet itself focused: focusing the search
      // would throw a phone keyboard over the questions.
      dialog.focus();
      dialog.querySelector('.body')?.scrollTo(0, 0);
    }
    if (!open && dialog.open) dialog.close();
  });

  function handleClose() {
    if (open) onclose();
  }

  function handleClick(event: MouseEvent) {
    // A click on the dialog element itself landed on the backdrop.
    if (event.target === dialog) dialog?.close();
  }

  function startOver() {
    filters = { ...emptyFilters, kinds: [] };
    seating = 'orMore';
  }

  function clearSearch() {
    filters = { ...filters, query: '' };
    searchInput?.focus();
  }
</script>

<dialog bind:this={dialog} class="find" tabindex="-1" aria-labelledby="find-title" onclose={handleClose} onclick={handleClick}>
  {#if open}
    <header class="top">
      <h2 id="find-title" class="title">Find a game</h2>
      <label class="search">
        <span class="sr-only">Search games</span>
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
        <input
          bind:this={searchInput}
          type="search"
          value={filters.query}
          oninput={(event) => (filters = { ...filters, query: event.currentTarget.value })}
          placeholder="Search, like “pirates” or “trick-taking”"
          autocomplete="off"
          spellcheck="false"
          maxlength="80"
        />
        {#if filters.query}
          <button type="button" class="search-clear" aria-label="Clear the search" onclick={clearSearch}>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        {/if}
      </label>
      <button type="button" class="close" aria-label="Close" onclick={() => dialog?.close()}>
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
      </button>
    </header>

    <div class="body">
      <div class="questions">
        <GameFilters
          id="lobby-questions"
          variant="panel"
          {filters}
          games={pool}
          onchange={(next) => (filters = next)}
          room={{ seatCount, seating, onseating: (next) => (seating = next) }}
        />
      </div>

      <section class="results" aria-labelledby="find-count">
        <h3 id="find-count" class="count" aria-live="polite" aria-atomic="true">{countLine}</h3>
        {#if results.length}
          <p class="how">{picking
            ? 'Choose a game to pick it. It goes on everyone’s list. Use ? for the rules.'
            : 'Choose a game to suggest it. It goes on everyone’s list. Use ? for the rules.'}</p>
          {#each groups as group (group.kind ?? 'all')}
            {#if group.kind}<h4 class="kind">{kindHeadings[group.kind]}</h4>{/if}
            <ul class="list">
              {#each group.games as game (game.id)}
                {@render row(game, false)}
              {/each}
            </ul>
          {/each}
        {:else}
          <div class="empty">
            <p>Nothing fits all of those answers.</p>
            <button type="button" class="pill" onclick={startOver}>Start over</button>
          </div>
        {/if}
        {#if crowded.length}
          <details class="crowded">
            <summary>
              <svg class="chevron" aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6" /></svg>
              Games with too few seats ({crowded.length})
            </summary>
            <ul class="list">
              {#each crowded as game (game.id)}
                {@render row(game, true)}
              {/each}
            </ul>
          </details>
        {/if}
      </section>
    </div>
  {/if}
</dialog>

<style>
  /* Phone: a sheet over the lobby, leaving a strip of the room in view. */
  .find {
    position: fixed;
    inset: 24px 0 0;
    width: 100%;
    max-width: 100%;
    height: auto;
    max-height: none;
    margin: 0;
    padding: 0;
    box-sizing: border-box;
    border: 2.5px solid var(--color-espresso);
    border-bottom: 0;
    border-radius: 20px 20px 0 0;
    background: var(--color-cream);
    color: var(--color-espresso);
    box-shadow: 0 8px 32px rgba(59, 47, 47, 0.15);
    overflow: hidden;
  }

  .find[open] {
    display: flex;
    flex-direction: column;
    animation: sheet-in 0.28s cubic-bezier(0.22, 1, 0.36, 1);
  }

  .find:focus-visible {
    outline: none;
  }

  .find::backdrop {
    background: rgba(59, 47, 47, 0.5);
  }

  @keyframes sheet-in {
    from { transform: translateY(24px); opacity: 0.6; }
  }

  .top {
    flex-shrink: 0;
    display: grid;
    grid-template-columns: 1fr auto;
    grid-template-areas: 'title close' 'search search';
    align-items: center;
    gap: 12px;
    padding: 14px 16px 14px;
    background: var(--color-terracotta);
    border-bottom: 2.5px solid var(--color-espresso);
  }

  .title {
    grid-area: title;
    margin: 0;
    font-family: var(--font-heading);
    font-weight: 900;
    font-size: 1.5rem;
    line-height: 1.1;
    letter-spacing: -0.01em;
    color: var(--color-cream);
  }

  .close {
    grid-area: close;
    width: 44px;
    height: 44px;
    display: grid;
    place-items: center;
    border: 2px solid var(--color-espresso);
    border-radius: 999px;
    background: var(--color-cream);
    color: var(--color-espresso);
    cursor: pointer;
  }

  .search {
    grid-area: search;
    height: 50px;
    box-sizing: border-box;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0 14px;
    border: 2px solid var(--color-espresso);
    border-radius: 12px;
    background: var(--color-paper);
    color: var(--color-ink-muted);
  }

  .search:focus-within,
  .close:focus-visible {
    outline: 3px solid var(--color-espresso);
    outline-offset: 2px;
  }

  .search input {
    flex: 1;
    min-width: 0;
    height: 100%;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--color-espresso);
    font-family: var(--font-body);
    font-size: 1rem;
  }

  .search input::placeholder {
    color: var(--color-ink-muted);
  }

  .search input::-webkit-search-cancel-button {
    appearance: none;
  }

  .search-clear {
    flex-shrink: 0;
    width: 44px;
    height: 44px;
    margin-right: -11px;
    display: grid;
    place-items: center;
    border: 0;
    border-radius: 999px;
    background: none;
    color: var(--color-espresso);
    cursor: pointer;
  }

  .body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 16px 16px 32px;
  }

  .results {
    margin-top: 18px;
    padding-top: 16px;
    border-top: 2px solid rgba(59, 47, 47, 0.12);
  }

  .count {
    margin: 0;
    font-family: var(--font-heading);
    font-weight: 900;
    font-size: 1.3125rem;
    line-height: 1.2;
  }

  .how {
    margin: 4px 0 12px;
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--color-ink-muted);
    text-wrap: pretty;
  }

  .kind {
    margin: 18px 0 8px;
    font-family: var(--font-heading);
    font-weight: 800;
    font-size: 1.0625rem;
  }

  .list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 8px;
  }

  /* Rows in a two-up grid share their line's height. */
  .list > :global(.spine-row) {
    display: grid;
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

  .empty {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
    margin-top: 10px;
    padding: 16px;
    border: 2px dashed var(--color-ink-muted);
    border-radius: 14px;
    background: var(--color-linen);
  }

  .empty p {
    margin: 0;
    font-weight: 600;
  }

  .pill {
    height: 44px;
    padding: 0 18px;
    border-radius: 999px;
    border: 2px solid var(--color-espresso);
    background: transparent;
    color: var(--color-espresso);
    font-family: var(--font-body);
    font-weight: 700;
    font-size: 1rem;
    cursor: pointer;
  }

  .crowded {
    margin-top: 16px;
  }

  .crowded summary {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 44px;
    font-weight: 700;
    cursor: pointer;
    list-style: none;
  }

  .crowded summary::-webkit-details-marker {
    display: none;
  }

  .chevron {
    transition: transform 0.2s ease;
  }

  .crowded[open] .chevron {
    transform: rotate(90deg);
  }

  @media (hover: hover) {
    .close:hover {
      background: var(--color-linen);
    }

    .search-clear:hover {
      background: rgba(59, 47, 47, 0.06);
    }
  }

  /* Desktop: a dialog with the questions in their own column. */
  @media (min-width: 900px) {
    .find {
      inset: 0;
      width: min(1000px, calc(100vw - 64px));
      height: min(820px, calc(100vh - 80px));
      margin: auto;
      border-bottom: 2.5px solid var(--color-espresso);
      border-radius: 20px;
    }

    .top {
      grid-template-columns: auto 1fr auto;
      grid-template-areas: 'title search close';
      gap: 20px;
      padding: 14px 20px;
    }

    .search {
      max-width: 520px;
    }

    .body {
      display: grid;
      grid-template-columns: 300px 1fr;
      padding: 0;
      overflow: hidden;
    }

    .questions {
      overflow-y: auto;
      padding: 20px 22px 28px;
      border-right: 2px solid rgba(59, 47, 47, 0.12);
    }

    .results {
      overflow-y: auto;
      margin: 0;
      padding: 20px 22px 28px;
      border: 0;
    }

    .list {
      grid-template-columns: 1fr 1fr;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .find[open] {
      animation: none;
    }

    .chevron {
      transition: none;
    }
  }
</style>
