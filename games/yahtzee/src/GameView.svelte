<script lang="ts">
  import { tick, untrack } from 'svelte';
  import type { GameSocket } from '@parlor/multiplayer/client';
  import { Button, CardBoard, DiceTray, Felt, GameOver, ScoreBoard, ScorePad, ScoreTable, SeatChip, SeatRow, TurnBanner, type ScoreBand, type ScoreRow } from '@parlor/ui';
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

  function row(category: Category): ScoreRow {
    const option = previews.get(category);
    return {
      id: category, name: LABELS[category], pays: PAYS[category], value: shown.card[category],
      option: option && { points: option.points, legal: option.legal },
      fresh: view.lastScore?.playerId === shown.id && view.lastScore.category === category,
    };
  }
  let bands = $derived<ScoreBand[]>([
    { label: 'Upper', rows: [...UPPER.map(row), {
      id: 'bonus', name: 'Bonus', computed: true, value: shown.upperBonus || null,
      pays: shown.upperBonus ? `${UPPER_TARGET} reached` : `${shown.upperNeeded} more for +${UPPER_BONUS}`,
      fresh: view.lastScore?.playerId === shown.id && view.lastScore.upperBonusEarned,
    }] },
    { label: 'Lower', rows: LOWER.map(row) },
  ]);
  let comparison = $derived([
    ...UPPER.map((category) => ({ label: LABELS[category], values: standings.map((player) => player.card[category] ?? '–') })),
    { label: 'Upper bonus', kind: 'band' as const, values: standings.map((player) => player.upperBonus || '–') },
    ...LOWER.map((category) => ({ label: LABELS[category], values: standings.map((player) => player.card[category] ?? '–') })),
    { label: 'Yahtzee bonus', kind: 'band' as const, values: standings.map((player) => player.yahtzeeBonuses * 100 || '–') },
    { label: 'Total', kind: 'total' as const, values: standings.map((player) => player.total) },
  ]);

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

  function pick(id: string) {
    const category = id as Category;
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
</script>

<CardBoard label="Yahtzee game" wide>
  {#if view.phase === 'game-over'}
    <GameOver headline={view.winnerIds.length > 1 ? `Tie: ${standings.filter(({ winner }) => winner).map(({ name }) => name).join(' and ')}`
      : standings[0].you ? 'You win!' : `${standings[0].name} wins!`}
      detail={story} {standings} onplayagain={isHost ? () => socket.emit('lobby:restartGame') : undefined}
      onlobby={isHost ? () => socket.emit('lobby:resetGame') : undefined} />
    {#if !isHost}<p class="after">Waiting for the host to pick what’s next.</p>{/if}
    <ScoreTable players={standings} rows={comparison} />
  {:else}
    <div class="play">
    <TurnBanner {mine} {title} {detail} spoken={mine && view.dice ? `You rolled ${view.dice.join(', ')}.` : undefined} />
    <SeatRow label="Players. Pick one to see their scorecard." active={view.players.findIndex(({ id }) => id === view.activePlayerId)}>
      {#each view.players as player, seat (player.id)}
        <li><SeatChip name={player.name} {seat} bot={player.bot} connected={player.connected}
          you={player.id === playerId} active={player.id === view.activePlayerId} stat={`${player.total} ${player.total === 1 ? 'pt' : 'pts'}`}
          viewable viewing={player.id === shown.id}
          onclick={() => (viewing = viewing === player.id || player.id === view.myId ? null : player.id)} /></li>
      {/each}
    </SeatRow>
    <ScoreBoard bind:bar {error} actions={mine ? actions : undefined}>
      {#snippet dice()}
        <Felt label="Dice table">
          <div class="dice" class:alike={fiveAlike}>
            {#if fiveAlike}<p class="shout" aria-hidden="true">Yahtzee!{#if bonus}<span>+{YAHTZEE_BONUS}</span>{/if}</p>{/if}
            <DiceTray dice={view.dice ?? []} count={DICE_COUNT} rollId={view.rollId} rolledAt={view.rolledAt}
              selected={holding ? held.flatMap((value, i) => value ? [i] : []) : []}
              dieLabel={(value, i) => `Die ${i + 1} showing ${value}${holding && held[i] ? ', held' : ''}`}
              onpick={mine && holding ? toggle : undefined} />
          </div>
        </Felt>
      {/snippet}
      {#snippet pad()}
        <ScorePad bind:element={sheet} title={ownCard ? 'Your scorecard' : `${shown.name}’s scorecard`} {bands} {selected} onpick={pick}>
          {#snippet aside()}
            {#if ownCard || !view.myId}
              <p>Round {view.round} of {view.totalRounds}</p>
            {:else}
              <button type="button" class="back" onclick={() => (viewing = null)}>Back to yours</button>
            {/if}
          {/snippet}
          {#snippet totals()}
            <span>Upper {shown.upper + shown.upperBonus} · Lower {shown.lower}{shown.yahtzeeBonuses ? ` · Yahtzee bonus ${shown.yahtzeeBonuses * YAHTZEE_BONUS}` : ''}</span>
            <strong>Total {shown.total}</strong>
          {/snippet}
        </ScorePad>
      {/snippet}
    </ScoreBoard>
    <p class="after">Pick a player to see their scorecard.</p>
    </div>
  {/if}
</CardBoard>

{#snippet actions()}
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
{/snippet}

<style>
  p { margin: 0; }

  .play { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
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

  .after { text-align: center; font-size: .9375rem; color: var(--color-ink-muted); }

  /* Phones on their side or with browser toolbars showing: close up everything above the boxes, never the boxes. */
  @media (max-width: 699px) and (max-height: 760px), (max-height: 500px) {
    .play { gap: 8px; }
    .play :global(.turn) { min-height: 0; padding-block: 5px; }
    .dice { gap: 6px; }
  }

  /* Dice beside the pad (ScoreBoard): five dice and their gaps across the narrower column. Not cqi: Safari then ignores the turn of the phone. */
  @media (min-width: 900px), (min-width: 700px) and (max-height: 500px) {
    .dice { --die-size: min(60px, ((100vw - 52px) / 2.2 - 61px) / 5); }
  }

  @media (min-width: 900px) {
    .play { gap: 20px; }
    .dice { gap: 14px; }
    .shout { font-size: 3rem; }
  }

  @media (prefers-reduced-motion: reduce) { .shout { animation: none; } }
</style>
