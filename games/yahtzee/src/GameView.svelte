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
  /** An action still unanswered after a moment, so its button can say so. */
  let slow = $state<YahtzeeAction['type'] | null>(null);
  let landedAt = 0;
  let pickedAt = 0;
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
    localHeld = null;
    error = '';
    landedAt = performance.now();
    // Five alike with one obvious home is picked already, so the big button
    // scores it. Rolling it away has to be meant.
    selected = untrack(() => {
      if (!mine || !fiveAlike) return null;
      const home = view.yahtzeeRoll?.forced ?? 'yahtzee';
      return view.scoreOptions.some(({ category, legal, points }) => category === home && legal && points) ? home : null;
    });
    // Your boxes are on your own card, so a turn (and each roll in it) opens there.
    if (untrack(() => mine)) viewing = null;
  });

  let fiveAlike = $derived(!!view.dice?.every((die) => die === view.dice![0]));
  // Once the Yahtzee box is scored the server reports the *next* bonus, so a finished turn reads its own.
  let bonus = $derived(view.lastScore ? view.lastScore.bonus : !!view.yahtzeeRoll?.bonus);
  let rolls = $derived(`${view.rollsLeft || 'no'} ${view.rollsLeft === 1 ? 'roll' : 'rolls'} left`);
  // One line about how it was won, for the table to talk over.
  let story = $derived.by(() => {
    const [first, second] = standings;
    if (view.winnerIds.length > 1) return `Level on ${first.total} points.`;
    const margin = first.total - (second?.total ?? 0);
    const yahtzees = (first.card.yahtzee ? 1 : 0) + first.yahtzeeBonuses;
    const how = yahtzees ? `, with ${yahtzees === 1 ? 'a Yahtzee' : `${yahtzees} Yahtzees`}`
      : first.upperBonus > margin ? ', thanks to the upper bonus' : '';
    return `By ${margin} ${margin === 1 ? 'point' : 'points'}${how}.`;
  });

  let title = $derived.by(() => {
    const last = view.lastScore;
    const who = mine || last?.playerId === playerId ? 'You' : active?.name;
    if (last?.bonus) return `${who} earned a Yahtzee bonus!`;
    if (last?.category === 'yahtzee' && last.points) return `${who} scored a Yahtzee!`;
    if (last) return last.points ? `${who} scored ${last.points}` : `${who} scratched ${LABELS[last.category]}`;
    if (fiveAlike && bonus) return mine ? `Another Yahtzee! Worth +${YAHTZEE_BONUS}` : `${who} rolled another Yahtzee!`;
    if (fiveAlike) return `${who} rolled a Yahtzee!`;
    if (!mine) return `${active?.name}’s turn`;
    return view.dice ? `Your turn · ${rolls}` : 'Your turn';
  });
  let detail = $derived.by(() => {
    const last = view.lastScore;
    if (last) {
      const scored = last.bonus ? `+${YAHTZEE_BONUS}, and ${last.points} in ${LABELS[last.category]}`
        : last.points && last.category !== 'yahtzee' ? `in ${LABELS[last.category]}` : `${last.points} points`;
      return `${scored}${last.upperBonusEarned ? ` · upper bonus +${UPPER_BONUS}` : ''}`;
    }
    if (!mine) {
      if (active && !active.bot && !active.connected) return 'Away, so the table plays for them.';
      return view.dice ? `Rolled ${view.dice.join('-')} · ${rolls}` : undefined;
    }
    if (!view.dice) return 'Roll five dice.';
    if (view.yahtzeeRoll?.forced) return `${LABELS[view.yahtzeeRoll.forced]} is open, so it has to go there.`;
    if (choice) return choice.points ? `Score ${choice.points} in ${LABELS[choice.category]}?` : `Scratch ${LABELS[choice.category]} for 0?`;
    if (view.yahtzeeRoll?.joker && view.options.joker === 'forced') {
      return LOWER.some((category) => shownMine?.card[category] === null)
        ? 'Now fill any open lower box.' : 'Only upper boxes are left. Scratch one.';
    }
    if (fiveAlike && shownMine?.card.yahtzee === null) return 'It’s worth 50 in the Yahtzee box.';
    if (!view.rollsLeft) return 'Pick a box to score.';
    return held.every(Boolean) ? 'All five held. Release one to roll, or pick a box.' : 'Tap dice to hold, or pick a box.';
  });

  async function send(action: YahtzeeAction) {
    if (pending) return;
    // A double tap on Roll must not carry through and roll five alike away, or score it unseen.
    if (fiveAlike && performance.now() - landedAt < 900) return;
    pending = true;
    error = '';
    const late = setTimeout(() => (slow = action.type), 300);
    refocus = !!document.activeElement?.matches(':focus-visible');
    try {
      const reply = await socket.timeout(5000).emitWithAck('game:action', action);
      if (!reply.ok) error = reply.message;
    } catch {
      error = 'No answer from the table. Check your connection and try again.';
    } finally {
      clearTimeout(late);
      slow = null;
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
    }, () => { error = 'No answer from the table. Check your connection and try again.'; localHeld = null; });
  }

  /** On a phone held sideways the error can land just past the bottom edge. */
  function reveal(node: HTMLElement) {
    node.scrollIntoView({ block: 'nearest' });
  }

  function pick(category: Category) {
    if (pending) return;
    // The second half of a double tap must not undo the pick.
    const again = performance.now() - pickedAt < 400;
    pickedAt = performance.now();
    if (selected !== category) selected = category;
    else if (!again) selected = null;
  }

  // Rolling and scoring retire the button that was pressed. Keyboard players
  // are handed the next thing to press instead of the top of the page.
  $effect(() => {
    void turnKey;
    if (!refocus) return;
    void tick().then(() => {
      const at = document.activeElement;
      if (at && at !== document.body && at !== sheet && !at.matches(':disabled')) return;
      const next = mine && (bar?.querySelector<HTMLElement>('.shout:not(:disabled)')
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
        aria-label={`${LABELS[category]}, ${!option.legal ? 'not available for this roll' : option.points ? `${option.points} ${option.points === 1 ? 'point' : 'points'}` : 'scratch for 0'}`}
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
  <section class="sheet results" aria-labelledby="scorecards">
    <header><h3 id="scorecards">Scorecards</h3></header>
    <!-- Focusable so the arrow keys can scroll a wide table. -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div class="compare" role="region" aria-label="Box by box comparison" tabindex="0">
    <table>
      <thead><tr><th scope="col" class="corner">Box</th>{#each standings as player (player.id)}<th scope="col">{player.name}</th>{/each}</tr></thead>
      <tbody>
        {#each [...UPPER, ...LOWER] as category (category)}
          <tr><th scope="row">{LABELS[category]}</th>{#each standings as player (player.id)}<td>{player.card[category] ?? '–'}</td>{/each}</tr>
          {#if category === 'sixes'}
            <tr class="band"><th scope="row">Upper bonus</th>{#each standings as player (player.id)}<td>{player.upperBonus || '–'}</td>{/each}</tr>
          {/if}
        {/each}
        <tr class="band"><th scope="row">Yahtzee bonus</th>{#each standings as player (player.id)}<td>{player.yahtzeeBonuses * 100 || '–'}</td>{/each}</tr>
        <tr class="total"><th scope="row">Total</th>{#each standings as player (player.id)}<td>{player.total}</td>{/each}</tr>
      </tbody>
    </table>
    </div>
  </section>
{/snippet}

<CardBoard label="Yahtzee game" wide>
  {#if view.phase === 'game-over'}
    <GameOver headline={view.winnerIds.length > 1 ? `Tie: ${standings.filter(({ winner }) => winner).map(({ name }) => name).join(' and ')}`
      : standings[0].you ? 'You win!' : `${standings[0].name} wins!`}
      detail={story} {standings} onplayagain={isHost ? () => socket.emit('lobby:restartGame') : undefined}
      onlobby={isHost ? () => socket.emit('lobby:resetGame') : undefined} />
    {#if !isHost}<p class="after">Waiting for the host to pick what’s next.</p>{/if}
    {@render table()}
  {:else}
    <div class="play">
    <TurnBanner {mine} {title} {detail} spoken={mine && view.dice ? `You rolled ${view.dice.join(', ')}.` : undefined} />
    <ul class="seats" bind:this={seats} aria-label="Players. Pick one to see their scorecard.">
      {#each view.players as player, seat (player.id)}
        <li><SeatChip name={player.name} {seat} bot={player.bot} connected={player.connected}
          you={player.id === playerId} active={player.id === view.activePlayerId} stat={`${player.total} ${player.total === 1 ? 'pt' : 'pts'}`}
          viewable viewing={player.id === shown.id}
          onclick={() => (viewing = viewing === player.id || player.id === view.myId ? null : player.id)} /></li>
      {/each}
    </ul>
    <div class="board">
      <Felt label="Dice table">
        <div class="dice" class:alike={fiveAlike}>
          {#if fiveAlike}<p class="shout" aria-hidden="true">Yahtzee!{#if bonus}<span>+{YAHTZEE_BONUS}</span>{/if}</p>{/if}
          <DiceTray dice={view.dice ?? []} count={DICE_COUNT} rollId={view.rollId} rolledAt={view.rolledAt}
            selected={holding ? held.flatMap((value, i) => value ? [i] : []) : []}
            dieLabel={(value, i) => `Die ${i + 1} showing ${value}${holding && held[i] ? ', held' : ''}`}
            onpick={mine && holding ? toggle : undefined} />
        </div>
      </Felt>
      <section class="sheet" bind:this={sheet} tabindex="-1" aria-label={ownCard ? 'Your scorecard' : `${shown.name}’s scorecard`}>
        <header>
          <h2>{ownCard ? 'Your scorecard' : `${shown.name}’s scorecard`}</h2>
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
          {#if error}<p role="alert" use:reveal>{error}</p>{/if}
          {#if choice}
            {#if view.canRoll}<Button variant="secondary" onclick={() => send({ type: 'roll' })}>{slow === 'roll' ? 'Rolling…' : 'Roll again'}</Button>{/if}
            <Button shout onclick={() => send({ type: 'score', category: choice.category })}>
              {slow === 'score' ? 'Scoring…' : bonus ? `Score ${choice.points} + ${YAHTZEE_BONUS}` : choice.points ? `Score ${choice.points}` : 'Scratch for 0'}
            </Button>
          {:else if fiveAlike && view.canRoll}
            <Button variant="secondary" onclick={() => send({ type: 'roll' })}>{slow === 'roll' ? 'Rolling…' : 'Roll again'}</Button>
            <Button shout disabled>Pick a box</Button>
          {:else}
            <Button shout disabled={!view.canRoll} onclick={() => send({ type: 'roll' })}>
              {slow === 'roll' ? 'Rolling…' : !view.dice ? 'Roll' : view.rollsLeft ? 'Roll again' : 'Pick a box'}
            </Button>
          {/if}
        </div>
      {/if}
    </div>
    <p class="after">Pick a player to see their scorecard.</p>
    </div>
  {/if}
</CardBoard>

<style>
  .sr-only { position: absolute; width: 1px; height: 1px; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  p { margin: 0; }
  ul { list-style: none; margin: 0; padding: 0; }

  /* One scrolling row on phones, so the sheet stays near the top. The padding leaves room for focus rings. */
  .seats { position: relative; display: flex; gap: 6px; margin: -7px -16px; padding: 7px 16px; overflow-x: auto; scrollbar-width: none; }
  .seats li { flex: none; max-width: 15rem; }
  .seats li:first-child { margin-left: auto; }
  .seats li:last-child { margin-right: auto; }

  .play { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
  .board { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
  .dice { display: grid; width: 100%; justify-items: center; gap: 10px; --die-size: clamp(44px, 12vw, 60px); }

  /* Five alike: the dice turn the game's mustard, held ones included. */
  .alike { --die-face: var(--color-mustard); --color-mustard-tint: var(--color-mustard); }
  /* Held dice still need telling apart when every face matches. */
  .alike :global(.die.picked) { outline: 2px solid var(--color-cream); outline-offset: 2px; }
  .shout { display: flex; align-items: center; gap: 10px; font: 900 clamp(1.875rem, 9.4vw, 2.25rem)/1 var(--font-heading); letter-spacing: -.02em; text-transform: uppercase; color: var(--color-mustard);
    animation: stamp .45s .4s cubic-bezier(0.16, 1, 0.3, 1) backwards; }
  .shout span { padding: 2px 10px 3px; border: 2.5px solid var(--color-espresso); border-radius: 10px; background: var(--color-cream);
    color: var(--color-espresso); font-size: .7em; letter-spacing: 0; rotate: 4deg; }
  @keyframes stamp { from { opacity: 0; scale: 1.7; rotate: -5deg; } }

  /* The score sheet: a mustard-headed pad with ruled rows. */
  .sheet { --rule: color-mix(in srgb, var(--color-espresso) 26%, transparent); box-sizing: border-box; min-width: 0; overflow: hidden;
    background: var(--color-paper); border: 2.5px solid var(--color-espresso); border-radius: 18px; }
  .sheet:focus-visible { outline: 3px solid var(--color-espresso); outline-offset: 3px; }
  header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0 12px; min-height: 44px; padding: 0 14px;
    background: var(--color-mustard); border-bottom: 2.5px solid var(--color-espresso); }
  h2, h3 { min-width: 0; margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 900 1.125rem var(--font-heading); }
  header p { flex: none; font-size: .9375rem; font-weight: 700; font-variant-numeric: tabular-nums; }
  .back { flex: none; min-height: 44px; margin-right: -14px; padding: 0 14px; border: 0; background: none; color: inherit; cursor: pointer;
    font: 700 .9375rem var(--font-body); text-decoration: underline; text-underline-offset: 3px; }
  /* Side by side until larger text needs the full width; the gap prints the rule between them either way. */
  .columns { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 8.5rem), 1fr)); gap: 2px; background: var(--color-espresso); }
  .columns > div { min-width: 0; background: var(--color-paper); }
  .band { padding: 3px 10px; background: var(--color-linen); border-bottom: 1px solid var(--rule); font-weight: 800; font-size: .875rem; }
  .columns li + li { border-top: 1px solid var(--rule); }

  /* Tabbing to a box scrolls it clear of the action bar. */
  .box { scroll-margin-block: 12px 96px; box-sizing: border-box; width: 100%; min-height: 44px; display: flex; align-items: center; padding: 0 0 0 10px; border: 0;
    border-radius: 0; background: none; color: var(--color-espresso); font: 600 .9375rem/1.15 var(--font-body); text-align: left; }
  .what { flex: 1; min-width: 0; padding-block: 3px; overflow-wrap: anywhere; }
  small { display: block; font-size: .75rem; font-weight: 500; color: var(--color-ink-muted); }
  .mark { flex: none; box-sizing: border-box; width: 2.2em; align-self: stretch; display: grid; place-items: center; border-left: 1px solid var(--rule);
    font: 900 1.1875rem/1 var(--font-heading); font-variant-numeric: tabular-nums; }
  .filled { background: var(--color-linen); }

  button.box { cursor: pointer; outline: 1.5px dashed color-mix(in srgb, var(--color-espresso) 60%, transparent); outline-offset: -4px; border-radius: 9px; }
  button.box .mark { border-left-color: transparent; color: var(--color-ink-muted); font-weight: 700; }
  /* Mustard alone is faint on paper, so an ink hairline edges the ring. */
  button.pays { outline: 3px solid var(--color-mustard); outline-offset: -4px; box-shadow: inset 0 0 0 1px var(--color-espresso); }
  button.pays .mark, button.picked .mark { color: var(--color-espresso); font-weight: 900; }
  button.picked { background: var(--color-mustard-tint); box-shadow: none; outline: 2.5px solid var(--color-espresso); outline-offset: -3.5px; }
  button.box:disabled { cursor: default; outline: none; box-shadow: none; color: var(--color-ink-muted); }
  button.box:focus-visible { outline: 3px solid var(--color-espresso); outline-offset: -3px; }
  @media (hover: hover) { button.box:not(:disabled, .picked):hover { background: var(--color-linen); } }

  /* High-contrast modes drop the butter fill, so the pick takes the system's own selection colours. */
  @media (forced-colors: active) {
    button.picked { forced-color-adjust: none; background: Highlight; }
    button.picked, button.picked :is(small, .mark) { color: HighlightText; }
    .columns > div + div { border-left: 2px solid; }
  }

  .fresh { background: var(--color-mustard-tint); }
  .fresh .mark { animation: ink .4s cubic-bezier(0.16, 1, 0.3, 1); }
  @keyframes ink { from { scale: 1.8; opacity: .3; } }

  .totals { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 0 12px; padding: 8px 14px;
    border-top: 2px solid var(--color-espresso); font-size: .9375rem; font-variant-numeric: tabular-nums; }
  .totals strong { margin-left: auto; font: 900 1.1875rem var(--font-heading); }
  .after { text-align: center; font-size: .9375rem; color: var(--color-ink-muted); }
  [role='alert'] { text-align: center; font-weight: 700; color: var(--color-danger); }

  .bar { position: sticky; bottom: 0; z-index: 1; display: flex; flex-wrap: wrap; gap: 8px; padding: 10px 0 max(10px, env(safe-area-inset-bottom)); background: var(--color-cream); }
  .bar [role='alert'] { flex: 0 0 100%; scroll-margin: 8px; }
  .bar :global(.btn) { white-space: nowrap; }
  .bar :global(.btn.shout) { flex: 1; }
  @media (max-width: 379px) {
    .box { padding-left: 7px; font-size: .875rem; }
    .mark { width: 1.8em; }
    .bar :global(.btn) { padding: 0 14px; font-size: 1rem; }
  }

  .results { width: 100%; max-width: 640px; margin: 0 auto; }
  .compare { overflow-x: auto; }
  .compare:focus-visible { outline: 3px solid var(--color-espresso); outline-offset: -3px; }
  .compare table { width: 100%; border-collapse: collapse; font-size: .875rem; font-variant-numeric: tabular-nums; }
  .compare th, .compare td { padding: 4px; text-align: center; border-bottom: 1px solid var(--rule); }
  .compare th[scope='row'], .compare .corner { position: sticky; left: 0; padding-left: 12px; background: var(--color-paper); text-align: left; }
  /* Labels hold one line until larger text would crowd out the scores. */
  .compare th[scope='row'] { min-width: min(8.4em, 37vw); line-height: 1.15; }
  .compare thead th { max-width: 8em; vertical-align: bottom; line-height: 1.15; overflow-wrap: break-word; hyphens: auto; }
  .compare .band th, .compare .band td { background: var(--color-linen); }
  .compare .total { font-weight: 900; }

  @media (min-width: 600px) and (min-height: 501px) {
    .seats { flex-wrap: wrap; justify-content: center; overflow: visible; }
    .seats li:first-child { margin-left: 0; }
    .seats li:last-child { margin-right: 0; }
  }

  /* Phones on their side or with browser toolbars showing: close up everything above the boxes, never the boxes. */
  @media (max-width: 699px) and (max-height: 760px), (max-height: 500px) {
    .play { gap: 8px; }
    .play :global(.turn) { min-height: 0; padding-block: 5px; }
    .board { gap: 8px; }
    .board :global(.felt) { padding-block: 9px; }
    .dice { gap: 6px; }
    .columns .band { position: absolute; width: 1px; height: 1px; padding: 0; overflow: hidden; clip-path: inset(50%); }
    header { min-height: 36px; }
    .bar { padding-block: 6px max(6px, env(safe-area-inset-bottom)); }
    .bar :global(.btn.shout) { min-height: 48px; }
  }

  /* Dice and action beside the sheet: desktops, and phones on their side. */
  @media (min-width: 900px), (min-width: 700px) and (max-height: 500px) {
    .board { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr); grid-template-rows: auto 1fr; gap: 12px 20px; align-items: start; }
    .sheet:not(.results) { grid-area: 1 / 2 / span 2; }
    /* Five dice and their gaps across the narrower column. Not cqi: Safari then ignores the turn of the phone. */
    .dice { --die-size: min(60px, ((100vw - 52px) / 2.2 - 61px) / 5); }
    .bar { top: 8px; bottom: auto; grid-area: 2 / 1; padding: 0; }
    .bar [role='alert'] { order: 1; }
    .box { scroll-margin-bottom: 12px; }
  }

  @media (min-width: 900px) {
    .play { gap: 20px; }
    .dice { gap: 14px; }
    .shout { font-size: 3rem; }
  }

  @media (prefers-reduced-motion: no-preference) { .seats { scroll-behavior: smooth; } }
  @media (prefers-reduced-motion: reduce) { .shout, .fresh .mark { animation: none; } }
</style>
