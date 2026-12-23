<script lang="ts">
  import { tick, untrack } from 'svelte';
  import type { GameSocket } from '@parlor/multiplayer/client';
  import { Button, CardBoard, DiceTray, Felt, GameOver, SeatChip, TurnBanner } from '@parlor/ui';
  import { DICE_COUNT, LABELS, LOWER, UPPER, UPPER_BONUS, UPPER_TARGET, YAHTZEE_BONUS, type Category } from './rules.js';
  import type { YahtzeeAction, YahtzeeView } from './types.js';

  let { view, socket, playerId, isHost }: {
    view: YahtzeeView; socket: GameSocket<'yahtzee'>; playerId: string; isHost: boolean;
  } = $props();

  /** Printed under the name on the sheet: what the box wants, and what it pays when that's fixed. */
  const PAYS: Partial<Record<Category, string>> = {
    threeKind: 'adds all dice', fourKind: 'adds all dice', fullHouse: '3 + 2 alike · 25', smallStraight: '4 in a row · 30',
    largeStraight: '5 in a row · 40', yahtzee: '5 alike · 50', chance: 'adds all dice',
  };

  let sheet = $state<HTMLElement>();
  let bar = $state<HTMLElement>();
  let seats = $state<HTMLElement>();
  let refocus = false;
  let pending = $state(false);
  let error = $state('');
  let selected = $state<Category | null>(null);
  let localHeld = $state<boolean[] | null>(null);
  let viewing = $state<string | null>(null);
  let active = $derived(view.players.find(({ id }) => id === view.activePlayerId));
  let mine = $derived(view.canRoll || view.canScore);
  let held = $derived(localHeld ?? view.held);
  let shown = $derived(view.players.find(({ id }) => id === (viewing ?? view.myId ?? view.activePlayerId)) ?? view.players[0]);
  let shownMine = $derived(view.players.find(({ id }) => id === view.myId));
  let ownCard = $derived(shown.id === view.myId);
  let previews = $derived(mine && ownCard ? new Map(view.scoreOptions.map((option) => [option.category, option])) : new Map());
  // Holding only means something while there is a roll to come.
  let holding = $derived(view.phase === 'turn' && !!view.dice && view.rollsLeft > 0);
  let choice = $derived(selected ? view.scoreOptions.find(({ category }) => category === selected) : undefined);
  let standings = $derived(view.players.map((player, seat) => ({
    ...player, seat, you: player.id === playerId, winner: view.winnerIds.includes(player.id),
    place: 1 + view.players.filter(({ total }) => total > player.total).length, detail: `${player.total} points`,
  })).sort((a, b) => a.place - b.place));

  // A primitive key, so a fresh view object alone does not clear a selection.
  let turnKey = $derived(`${view.rollId}|${view.phase}|${view.activePlayerId}`);
  $effect(() => {
    void turnKey;
    selected = null;
    localHeld = null;
    // Your boxes are on your own card, so a turn (and each roll in it) opens there.
    if (untrack(() => mine)) viewing = null;
  });

  let fiveAlike = $derived(!!view.dice?.every((die) => die === view.dice![0]));
  let rolls = $derived(`${view.rollsLeft || 'no'} ${view.rollsLeft === 1 ? 'roll' : 'rolls'} left`);
  let title = $derived.by(() => {
    const last = view.lastScore;
    const who = mine || last?.playerId === playerId ? 'You' : active?.name;
    if (last?.bonus) return `${who} earned a Yahtzee bonus!`;
    if (last?.category === 'yahtzee' && last.points) return `${who} scored a Yahtzee!`;
    if (last) return last.points ? `${who} scored ${last.points}` : `${who} scratched ${LABELS[last.category]}`;
    if (fiveAlike) return `${who} rolled a Yahtzee!`;
    if (!mine) return `${active?.name}’s turn`;
    return view.dice ? `Your turn · ${rolls}` : 'Your turn';
  });
  let detail = $derived.by(() => {
    const last = view.lastScore;
    if (last) {
      const scored = last.bonus ? `+${YAHTZEE_BONUS}, and ${last.points} in ${LABELS[last.category]}`
        : last.points && last.category !== 'yahtzee' ? LABELS[last.category] : `${last.points} points`;
      return `${scored}${last.upperBonusEarned ? ` · upper bonus +${UPPER_BONUS}` : ''}`;
    }
    if (!mine) {
      if (active && !active.bot && !active.connected) return 'Away, so the table plays for them.';
      return view.dice ? `Rolled ${view.dice.join('-')} · ${rolls}` : undefined;
    }
    if (!view.dice) return 'Roll five dice.';
    if (choice) return choice.points ? `Score ${choice.points} in ${LABELS[choice.category]}?` : `Scratch ${LABELS[choice.category]} for 0?`;
    if (view.yahtzeeRoll?.forced) return `${LABELS[view.yahtzeeRoll.forced]} is open, so this has to go there.`;
    if (view.yahtzeeRoll?.joker && view.options.joker === 'forced') {
      return LOWER.some((category) => shownMine?.card[category] === null)
        ? 'It fits any open lower box.' : 'Only upper boxes are left. Scratch one.';
    }
    if (fiveAlike && shownMine?.card.yahtzee === null) return 'It’s worth 50 in the Yahtzee box.';
    if (!view.rollsLeft) return 'Pick a box to score.';
    return held.every(Boolean) ? 'All five held. Release one to roll, or pick a box.' : 'Tap dice to hold, or pick a box.';
  });

  async function send(action: YahtzeeAction) {
    if (pending) return;
    pending = true;
    error = '';
    refocus = !!document.activeElement?.matches(':focus-visible');
    try {
      const reply = await socket.timeout(5000).emitWithAck('game:action', action);
      if (!reply.ok) error = reply.message;
    } catch {
      error = 'The table did not respond. Try again.';
    } finally {
      pending = false;
    }
  }

  function toggle(index: number) {
    // A hold sent behind a roll would land on the new dice.
    if (pending) return;
    const next = held.map((value, i) => i === index ? !value : value);
    localHeld = next;
    // Each hold sends the whole array, so the last one wins.
    socket.timeout(5000).emitWithAck('game:action', { type: 'hold', held: next }).then((reply) => {
      if (!reply.ok) { error = reply.message; localHeld = null; }
    }, () => { error = 'The table did not respond. Try again.'; localHeld = null; });
  }

  function pick(category: Category) {
    if (!pending) selected = selected === category ? null : category;
  }

  // Rolling and scoring retire the button that was pressed. Keyboard players
  // are handed the next thing to press instead of the top of the page.
  $effect(() => {
    void turnKey;
    if (!refocus) return;
    void tick().then(() => {
      const at = document.activeElement;
      if (at && at !== document.body && at !== sheet && !at.matches(':disabled')) return;
      const next = mine && (bar?.querySelector<HTMLElement>('button:not(:disabled)')
        ?? sheet?.querySelector<HTMLElement>('button.box:not(:disabled)'));
      (next || sheet)?.focus();
    });
  });

  // Phones keep the seats on one scrolling row; follow the turn along it.
  $effect(() => {
    const seat = seats?.children[view.players.findIndex(({ id }) => id === view.activePlayerId)];
    if (seats && seat instanceof HTMLElement) seats.scrollTo({ left: seat.offsetLeft - (seats.clientWidth - seat.offsetWidth) / 2 });
  });
</script>

{#snippet box(category: Category)}
  {@const value = shown.card[category]}
  {@const option = previews.get(category)}
  {@const fresh = view.lastScore?.playerId === shown.id && view.lastScore.category === category}
  <li>
    {#if option}
      <button type="button" class="box" class:pays={option.points > 0} class:picked={selected === category} disabled={!option.legal}
        aria-label={`${LABELS[category]}, ${option.points ? `${option.points} points` : 'scratch for 0'}`}
        aria-pressed={selected === category} onclick={() => pick(category)}>
        <span class="what">{LABELS[category]}{#if PAYS[category]}<small>{PAYS[category]}</small>{/if}</span>
        <em class="mark">{option.legal ? option.points : ''}</em>
      </button>
    {:else}
      <div class="box" class:filled={value !== null} class:fresh>
        <span class="what">{LABELS[category]}{#if PAYS[category]}<small>{PAYS[category]}</small>{/if}</span>
        <strong class="mark">{#if value === null}<span class="sr-only">empty</span>{:else}{value}{/if}</strong>
      </div>
    {/if}
  </li>
{/snippet}

{#snippet table()}
  <div class="compare">
    <table>
      <thead><tr><th scope="col" class="corner">Box</th>{#each view.players as player (player.id)}<th scope="col">{player.name}</th>{/each}</tr></thead>
      <tbody>
        {#each [...UPPER, ...LOWER] as category (category)}
          <tr><th scope="row">{LABELS[category]}</th>{#each view.players as player (player.id)}<td>{player.card[category] ?? '–'}</td>{/each}</tr>
          {#if category === 'sixes'}
            <tr class="band"><th scope="row">Upper bonus</th>{#each view.players as player (player.id)}<td>{player.upperBonus || '–'}</td>{/each}</tr>
          {/if}
        {/each}
        <tr class="band"><th scope="row">Yahtzee bonus</th>{#each view.players as player (player.id)}<td>{player.yahtzeeBonuses * 100 || '–'}</td>{/each}</tr>
        <tr class="total"><th scope="row">Total</th>{#each view.players as player (player.id)}<td>{player.total}</td>{/each}</tr>
      </tbody>
    </table>
  </div>
{/snippet}

<CardBoard label="Yahtzee game" wide>
  {#if view.phase === 'game-over'}
    <GameOver headline={view.winnerIds.length > 1 ? `Tie: ${standings.filter(({ winner }) => winner).map(({ name }) => name).join(' and ')}`
      : standings[0].you ? 'You win!' : `${standings[0].name} wins!`}
      {standings} more={table} onplayagain={isHost ? () => socket.emit('lobby:restartGame') : undefined}
      onlobby={isHost ? () => socket.emit('lobby:resetGame') : undefined} />
    {#if !isHost}<p class="after">Waiting for the host to pick what’s next.</p>{/if}
  {:else}
    <TurnBanner {mine} {title} {detail} />
    <p class="sr-only" role="status">{mine && view.dice ? `You rolled ${view.dice.join(', ')}.` : ''}</p>
    <ul class="seats" bind:this={seats} aria-label="Players. Pick one to see their scorecard.">
      {#each view.players as player, seat (player.id)}
        <li><SeatChip name={player.name} {seat} bot={player.bot} connected={player.connected}
          you={player.id === playerId} active={player.id === view.activePlayerId} stat={`${player.total} pts`}
          viewable viewing={player.id === shown.id}
          onclick={() => (viewing = viewing === player.id || player.id === view.myId ? null : player.id)} /></li>
      {/each}
    </ul>
    <div class="board">
      <Felt label="Dice table">
        <div class="dice" class:alike={fiveAlike}>
          {#if fiveAlike}<p class="shout" aria-hidden="true">Yahtzee!</p>{/if}
          <DiceTray dice={view.dice ?? []} count={DICE_COUNT} rollId={view.rollId} rolledAt={view.rolledAt}
            selected={holding ? held.flatMap((value, i) => value ? [i] : []) : []}
            dieLabel={(value, i) => `Die ${i + 1} showing ${value}${holding && held[i] ? ', held' : ''}`}
            onpick={mine && holding ? toggle : undefined} />
        </div>
      </Felt>
      <section class="sheet" bind:this={sheet} tabindex="-1" aria-label={ownCard ? 'Your scorecard' : `${shown.name}’s scorecard`}>
        <header>
          <h3>{ownCard ? 'Your scorecard' : `${shown.name}’s scorecard`}</h3>
          {#if ownCard || !view.myId}
            <p>Round {view.round} of {view.totalRounds}</p>
          {:else}
            <button type="button" class="back" onclick={() => (viewing = null)}>Back to yours</button>
          {/if}
        </header>
        <div class="columns">
          <div>
            <p class="band">Upper</p>
            <ul>
              {#each UPPER as category (category)}{@render box(category)}{/each}
              <li><div class="box" class:filled={shown.upperBonus > 0} class:fresh={view.lastScore?.playerId === shown.id && view.lastScore.upperBonusEarned}>
                <span class="what">Bonus<small>{shown.upperBonus ? `${UPPER_TARGET} reached` : `${shown.upperNeeded} more for +${UPPER_BONUS}`}</small></span>
                <strong class="mark">{shown.upperBonus || ''}</strong>
              </div></li>
            </ul>
          </div>
          <div>
            <p class="band">Lower</p>
            <ul>{#each LOWER as category (category)}{@render box(category)}{/each}</ul>
          </div>
        </div>
        <p class="totals">
          <span>Upper {shown.upper + shown.upperBonus} · Lower {shown.lower}{shown.yahtzeeBonuses ? ` · Yahtzee bonus ${shown.yahtzeeBonuses * YAHTZEE_BONUS}` : ''}</span>
          <strong>Total {shown.total}</strong>
        </p>
      </section>
      {#if mine}
        <div class="bar" bind:this={bar}>
          {#if choice}
            {#if view.canRoll}<Button variant="secondary" onclick={() => send({ type: 'roll' })}>Roll again</Button>{/if}
            <Button shout onclick={() => send({ type: 'score', category: choice.category })}>
              {choice.points ? `Score ${choice.points}` : 'Scratch for 0'}
            </Button>
          {:else}
            <Button shout disabled={!view.canRoll} onclick={() => send({ type: 'roll' })}>
              {!view.dice ? 'Roll' : view.rollsLeft ? 'Roll again' : 'Pick a box'}
            </Button>
          {/if}
        </div>
      {/if}
    </div>
    <p class="after">Tap a player to see their scorecard.</p>
    {#if error}<p role="alert">{error}</p>{/if}
  {/if}
</CardBoard>

<style>
  .sr-only { position: absolute; width: 1px; height: 1px; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  p { margin: 0; }
  ul { list-style: none; margin: 0; padding: 0; }

  /* One scrolling row on phones, so the sheet stays near the top. The padding leaves room for focus rings. */
  .seats { position: relative; display: flex; gap: 6px; margin: -7px -16px; padding: 7px 16px; overflow-x: auto; scrollbar-width: none; }
  .seats li { flex: none; max-width: 240px; }
  .seats li:first-child { margin-left: auto; }
  .seats li:last-child { margin-right: auto; }

  .board { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
  .dice { display: grid; width: 100%; justify-items: center; gap: 10px; --die-size: clamp(40px, 12vw, 60px); }

  /* Five alike: the dice turn the game's mustard, held ones included. */
  .alike { --die-face: var(--color-mustard); --color-mustard-tint: var(--color-mustard); }
  .shout { font: 900 2.25rem/1 var(--font-heading); letter-spacing: -.02em; text-transform: uppercase; color: var(--color-mustard);
    animation: stamp .45s .4s cubic-bezier(0.16, 1, 0.3, 1) backwards; }
  @keyframes stamp { from { opacity: 0; scale: 1.7; rotate: -5deg; } }

  /* The score sheet: a mustard-headed pad with ruled rows. */
  .sheet { --rule: color-mix(in srgb, var(--color-espresso) 26%, transparent); box-sizing: border-box; min-width: 0; overflow: hidden;
    background: var(--color-paper); border: 2.5px solid var(--color-espresso); border-radius: 18px; }
  .sheet:focus-visible { outline: 3px solid var(--color-espresso); outline-offset: 3px; }
  header { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 44px; padding: 0 14px;
    background: var(--color-mustard); border-bottom: 2.5px solid var(--color-espresso); }
  h3 { min-width: 0; margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 900 1.125rem var(--font-heading); }
  header p { flex: none; font-size: .9375rem; font-weight: 700; font-variant-numeric: tabular-nums; }
  .back { flex: none; min-height: 44px; margin-right: -14px; padding: 0 14px; border: 0; background: none; color: inherit; cursor: pointer;
    font: 700 .9375rem var(--font-body); text-decoration: underline; text-underline-offset: 3px; }
  .columns { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
  .columns > div + div { border-left: 2px solid var(--color-espresso); }
  .band { padding: 3px 10px; background: var(--color-linen); border-bottom: 1px solid var(--rule); font-weight: 800; font-size: .875rem; }
  .columns li + li { border-top: 1px solid var(--rule); }

  .box { box-sizing: border-box; width: 100%; height: 44px; display: flex; align-items: center; padding: 0 0 0 10px; border: 0;
    border-radius: 0; background: none; color: var(--color-espresso); font: 600 .9375rem/1.15 var(--font-body); text-align: left; }
  .what { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  small { display: block; font-size: .75rem; font-weight: 500; color: var(--color-ink-muted); }
  .mark { flex: none; box-sizing: border-box; width: 42px; align-self: stretch; display: grid; place-items: center; border-left: 1px solid var(--rule);
    font: 900 1.1875rem/1 var(--font-heading); font-variant-numeric: tabular-nums; }
  .filled { background: var(--color-linen); }

  button.box { cursor: pointer; outline: 1.5px dashed var(--rule); outline-offset: -4px; border-radius: 9px; }
  button.box .mark { border-left-color: transparent; color: var(--color-ink-muted); font-weight: 700; }
  button.pays { outline: 2.5px solid var(--color-mustard); outline-offset: -3.5px; }
  button.pays .mark, button.picked .mark { color: var(--color-espresso); font-weight: 900; }
  button.picked { background: var(--color-mustard-tint); outline: 2.5px solid var(--color-espresso); outline-offset: -3.5px; }
  button.box:disabled { cursor: default; outline: none; color: var(--color-ink-muted); }
  button.box:focus-visible { outline: 3px solid var(--color-espresso); outline-offset: -3px; }
  @media (hover: hover) { button.box:not(:disabled, .picked):hover { background: var(--color-linen); } }

  .fresh { background: var(--color-mustard-tint); }
  .fresh .mark { animation: ink .4s cubic-bezier(0.16, 1, 0.3, 1); }
  @keyframes ink { from { scale: 1.8; opacity: .3; } }

  .totals { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 0 12px; padding: 8px 14px;
    border-top: 2px solid var(--color-espresso); font-size: .9375rem; font-variant-numeric: tabular-nums; }
  .totals strong { margin-left: auto; font: 900 1.1875rem var(--font-heading); }
  .after { text-align: center; font-size: .9375rem; color: var(--color-ink-muted); }
  [role='alert'] { text-align: center; font-weight: 700; color: var(--color-danger); }

  .bar { position: sticky; bottom: 0; z-index: 1; display: flex; gap: 8px; padding: 10px 0 max(10px, env(safe-area-inset-bottom)); background: var(--color-cream); }
  .bar :global(.btn) { white-space: nowrap; }
  .bar :global(.btn.shout) { flex: 1; }
  @media (max-width: 379px) {
    .box { padding-left: 7px; font-size: .875rem; }
    small { font-size: .6875rem; }
    .mark { width: 34px; }
    .bar :global(.btn) { padding: 0 14px; font-size: 1rem; }
  }

  /* Scrolls inside the results instead of stretching them. */
  .compare { width: 0; min-width: 100%; overflow-x: auto; }
  .compare table { width: 100%; border-collapse: collapse; font-size: .875rem; font-variant-numeric: tabular-nums; }
  .compare th, .compare td { padding: 4px; text-align: center; border-bottom: 1px solid var(--color-linen); }
  .compare th[scope='row'], .compare .corner { position: sticky; left: 0; background: var(--color-cream); text-align: left; white-space: nowrap; }
  .compare thead th { max-width: 5.5em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .compare .band th, .compare .band td { background: var(--color-linen); }
  .compare .total { font-weight: 900; }

  @media (min-width: 600px) {
    .seats { flex-wrap: wrap; justify-content: center; overflow: visible; }
    .seats li:first-child { margin-left: 0; }
    .seats li:last-child { margin-right: 0; }
  }

  @media (min-width: 900px) {
    .board { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr); grid-template-rows: auto 1fr; gap: 12px 20px; align-items: start; }
    .sheet { grid-area: 1 / 2 / span 2; }
    .bar { position: static; grid-area: 2 / 1; padding: 0; }
    .dice { gap: 14px; }
    .shout { font-size: 3rem; }
  }

  @media (prefers-reduced-motion: no-preference) { .seats { scroll-behavior: smooth; } }
  @media (prefers-reduced-motion: reduce) { .shout, .fresh .mark { animation: none; } }
</style>
