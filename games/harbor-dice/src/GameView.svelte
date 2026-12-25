<script lang="ts">
  import { tick, untrack } from 'svelte';
  import type { GameSocket } from '@parlor/multiplayer/client';
  import { Button, CardBoard, DiceTray, Felt, GameOver, ScoreBoard, ScorePad, ScoreTable, SeatChip, SeatRow, TurnBanner, type ScoreBand, type ScoreRow } from '@parlor/ui';
  import { categories, DICE_COUNT, type Category } from './rules.js';
  import type { HarborAction, HarborView } from './types.js';

  let { view, socket, playerId, isHost }: {
    view: HarborView; socket: GameSocket<'harbor-dice'>; playerId: string; isHost: boolean;
  } = $props();

  /** The harbour boxes print what they want and pay; the full wording is in How to play. */
  const PAYS: Partial<Record<Category, string>> = {
    'twin-docks': '2 pairs · 3× their sum', lighthouse: 'a 1 and a 6 · 14+',
    channel: 'run of 4 · 22, of 5 · 34', fleet: '4 alike · 30, 5 · 45',
  };
  const CARGO = categories.slice(0, 6).map(({ id }) => id);
  const HARBOUR = categories.slice(6).map(({ id }) => id);
  const label = (category: Category) => categories.find(({ id }) => id === category)!.label;

  let sheet = $state<HTMLElement>();
  let bar = $state<HTMLElement>();
  let refocus = false;
  let pending = $state(false);
  /** An action still unanswered after a moment, so its button can say so. */
  let slow = $state<HarborAction['type'] | null>(null);
  let pickedAt = 0;
  let error = $state('');
  let held = $state<number[]>([]);
  let selected = $state<Category | null>(null);
  let viewing = $state<string | null>(null);

  let me = $derived(view.players.find(({ id }) => id === playerId));
  let active = $derived(view.players.find(({ id }) => id === view.activePlayerId));
  let mine = $derived(view.activePlayerId === playerId && view.phase === 'rolling');
  let rolled = $derived(view.dice.length > 0);
  let canRoll = $derived(mine && view.rollsLeft > 0 && held.length < DICE_COUNT);
  // Holding only means something while there is a roll to come.
  let holding = $derived(mine && rolled && view.rollsLeft > 0);
  let shown = $derived(view.players.find(({ id }) => id === (viewing ?? me?.id ?? view.activePlayerId)) ?? view.players[0]);
  let ownCard = $derived(shown.id === playerId);
  let choice = $derived(selected !== null && view.preview[selected] !== undefined ? { category: selected, points: view.preview[selected]! } : null);
  /** Dice the roller held through their last roll, shown lifted to everyone watching. */
  let keptAt = $derived(rolled ? view.dice.flatMap((_, i) => view.rolledAt[i] < view.rollId ? [i] : []) : []);
  let kept = $derived(keptAt.map((i) => view.dice[i]));
  let rolls = $derived(`${view.rollsLeft || 'no'} ${view.rollsLeft === 1 ? 'roll' : 'rolls'} left`);
  let standings = $derived(view.players.map((player, seat) => ({
    ...player, seat, you: player.id === playerId, winner: view.winnerIds.includes(player.id),
    place: 1 + view.players.filter(({ total }) => total > player.total).length, detail: `${player.total} points`,
  })).sort((a, b) => a.place - b.place));

  // A primitive key, so a fresh view object alone does not clear a pick.
  let turnKey = $derived(`${view.rollId}|${view.phase}|${view.activePlayerId}`);
  $effect(() => {
    void turnKey;
    selected = null;
    error = '';
    // Your boxes are on your own log, so a turn (and each roll in it) opens there.
    if (untrack(() => mine)) viewing = null;
  });
  // Holds stay on their dice from roll to roll; a new turn starts with none.
  // A primitive key again: every view update is a fresh object.
  let seatKey = $derived(`${view.activePlayerId}|${view.phase}`);
  $effect(() => {
    void seatKey;
    held = [];
  });

  function row(category: Category): ScoreRow {
    const offer = mine && ownCard ? view.preview[category] : undefined;
    return {
      id: category, name: label(category), pays: PAYS[category], value: shown.scorecard[category] ?? null,
      option: offer === undefined ? undefined : { points: offer },
      fresh: view.phase === 'scored' && view.lastScore?.category === category && shown.id === view.activePlayerId,
    };
  }
  let cargo = $derived(CARGO.reduce((sum, id) => sum + (shown.scorecard[id] ?? 0), 0));
  let bands = $derived<ScoreBand[]>([
    { label: 'Cargo', rows: CARGO.map(row) },
    { label: 'Harbour', rows: HARBOUR.map(row) },
  ]);
  let comparison = $derived([
    ...categories.map(({ id, label: name }) => ({ label: name, values: standings.map((player) => player.scorecard[id] ?? '–') })),
    { label: 'Total', kind: 'total' as const, values: standings.map((player) => player.total) },
  ]);

  // One line about how it was won, for the table to talk over.
  let story = $derived.by(() => {
    const [first, second] = standings;
    if (!first) return undefined;
    if (view.winnerIds.length > 1) return `Level on ${first.total} points.`;
    const margin = first.total - (second?.total ?? 0);
    const best = HARBOUR.map((id) => ({ id, points: first.scorecard[id] ?? 0 })).sort((a, b) => b.points - a.points)[0];
    return `By ${margin} ${margin === 1 ? 'point' : 'points'}${best?.points ? `, with ${best.points} in ${label(best.id)}` : ''}.`;
  });

  let title = $derived.by(() => {
    const last = view.lastScore;
    const who = active?.id === playerId ? 'You' : active?.name;
    if (view.phase === 'scored' && last) return last.points ? `${who} scored ${last.points}` : `${who} scratched ${label(last.category)}`;
    if (!mine) return `${active?.name}’s turn`;
    return rolled ? `Your turn · ${rolls}` : 'Your turn';
  });
  let detail = $derived.by(() => {
    const last = view.lastScore;
    if (view.phase === 'scored' && last) return last.points ? `in ${label(last.category)}` : 'for 0 points';
    if (!mine) {
      if (active && !active.bot && !active.connected) return 'Away, so the table plays for them.';
      if (!rolled) return undefined;
      return `Rolled ${view.dice.join(', ')}${kept.length ? ` · kept ${kept.join(', ')}` : ''} · ${rolls}`;
    }
    if (!rolled) return 'Roll five dice.';
    if (choice) return choice.points ? `Score ${choice.points} in ${label(choice.category)}?` : `Scratch ${label(choice.category)} for 0?`;
    if (!view.rollsLeft) return 'Pick a box to score.';
    return held.length === DICE_COUNT ? 'All five held. Release one to roll, or pick a box.' : 'Tap dice to hold, or pick a box.';
  });

  async function send(action: HarborAction) {
    if (pending) return;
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
    if (pending) return;
    held = held.includes(index) ? held.filter((die) => die !== index) : [...held, index];
  }

  function pick(id: string) {
    if (pending) return;
    // The second half of a double tap must not undo the pick.
    const again = performance.now() - pickedAt < 400;
    pickedAt = performance.now();
    const category = id as Category;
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

{#snippet icon(id: string)}
  {#if HARBOUR.includes(id as Category)}
  <svg width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    {#if id === 'twin-docks'}
      <!-- Two mooring bollards on a quay -->
      <path d="M3 20h18M7 20v-8m-2 0h4M17 20v-8m-2 0h4M6 9a1 1 0 0 1 2 0M16 9a1 1 0 0 1 2 0" />
    {:else if id === 'lighthouse'}
      <path d="M9 21l1.5-12h3L15 21M8 21h8M10 9h4M12 3v3M10.5 6h3v3h-3zM4 6l3 1.5M20 6l-3 1.5" />
    {:else if id === 'channel'}
      <path d="M3 9c1.5-1.5 3-1.5 4.5 0s3 1.5 4.5 0 3-1.5 4.5 0 3 1.5 4.5 0M3 15c1.5-1.5 3-1.5 4.5 0s3 1.5 4.5 0 3-1.5 4.5 0 3 1.5 4.5 0" />
    {:else if id === 'fleet'}
      <path d="M12 3v12M12 4l6 9h-6M4 16h16l-2 4H6zM12 6L7 13h5" />
    {/if}
  </svg>
  {/if}
{/snippet}

<CardBoard label="Harbor Dice game" wide>
  {#if view.phase === 'game-over'}
    <GameOver headline={view.winnerIds.length > 1 ? `Tie: ${standings.filter(({ winner }) => winner).map(({ name }) => name).join(' and ')}`
      : standings[0].you ? 'You win!' : `${standings[0].name} wins!`}
      detail={story} {standings} onplayagain={isHost ? () => socket.emit('lobby:restartGame') : undefined}
      onlobby={isHost ? () => socket.emit('lobby:resetGame') : undefined} />
    {#if !isHost}<p class="after">Waiting for the host to pick what’s next.</p>{/if}
    <ScoreTable title="Harbour logs" players={standings} rows={comparison} />
  {:else}
    <div class="play">
      <TurnBanner {mine} {title} {detail} spoken={mine && rolled ? `You rolled ${view.dice.join(', ')}.` : undefined} />
      <SeatRow label="Players. Pick one to see their log." active={view.players.findIndex(({ id }) => id === view.activePlayerId)}>
        {#each view.players as player, seat (player.id)}
          <li><SeatChip name={player.name} {seat} bot={player.bot} connected={player.connected}
            you={player.id === playerId} active={player.id === view.activePlayerId} stat={`${player.total} ${player.total === 1 ? 'pt' : 'pts'}`}
            viewable viewing={player.id === shown.id}
            onclick={() => (viewing = viewing === player.id || player.id === me?.id ? null : player.id)} /></li>
        {/each}
      </SeatRow>
      <ScoreBoard bind:bar {error} actions={mine ? actions : undefined}>
        {#snippet dice()}
          <Felt label="Dice table">
            <div class="dice">
              <DiceTray dice={view.dice} count={DICE_COUNT} rollId={view.rollId} rolledAt={view.rolledAt}
                selected={holding ? held : mine ? [] : keptAt}
                dieLabel={(value, i) => `Die ${i + 1} showing ${value}${holding && held.includes(i) ? ', held' : !mine && keptAt.includes(i) ? ', kept' : ''}`}
                onpick={holding ? toggle : undefined} disabled={pending} />
            </div>
          </Felt>
        {/snippet}
        {#snippet pad()}
          <ScorePad bind:element={sheet} title={ownCard ? 'Your harbour log' : `${shown.name}’s log`} {bands} selected={choice?.category ?? null}
            onpick={pick} {icon}>
            {#snippet aside()}
              {#if ownCard || !me}
                <p>Round {view.round} of {categories.length}</p>
              {:else}
                <button type="button" class="back" onclick={() => (viewing = null)}>Back to yours</button>
              {/if}
            {/snippet}
            {#snippet totals()}
              <span>Cargo {cargo} · Harbour {shown.total - cargo}</span>
              <strong>Total {shown.total}</strong>
            {/snippet}
          </ScorePad>
        {/snippet}
      </ScoreBoard>
    </div>
  {/if}
</CardBoard>

{#snippet actions()}
  {#if choice}
    {#if canRoll}<Button variant="secondary" onclick={() => send({ type: 'roll', held: [...held] })}>{slow === 'roll' ? 'Rolling…' : 'Roll again'}</Button>{/if}
    <Button shout onclick={() => send({ type: 'score', category: choice.category })}>
      {slow === 'score' ? 'Scoring…' : choice.points ? `Score ${choice.points}` : 'Scratch for 0'}
    </Button>
  {:else}
    <Button shout disabled={!canRoll} onclick={() => send({ type: 'roll', held: [...held] })}>
      {slow === 'roll' ? 'Rolling…' : !rolled ? 'Roll' : view.rollsLeft ? 'Roll again' : 'Pick a box'}
    </Button>
  {/if}
{/snippet}

<style>
  p { margin: 0; }

  .play { display: flex; flex-direction: column; gap: 16px; min-width: 0; }

  /* Harbor Dice prints its dice in its own mustard; a held die lifts onto butter with a cream edge, so it never reads as just another face. */
  .dice { display: grid; width: 100%; justify-items: center; --die-size: clamp(44px, 12vw, 60px); --die-face: var(--color-mustard); }
  .dice :global(.die.picked) { outline: 2px solid var(--color-cream); outline-offset: 2px; }

  .after { text-align: center; font-size: .9375rem; color: var(--color-ink-muted); }

  /* Phones on their side or with browser toolbars showing: close up everything above the boxes, never the boxes. */
  @media (max-width: 699px) and (max-height: 760px), (max-height: 500px) {
    .play { gap: 8px; }
    .play :global(.turn) { min-height: 0; padding-block: 5px; }
  }

  /* Dice beside the pad (ScoreBoard): five dice and their gaps across the narrower column. */
  @media (min-width: 900px), (min-width: 700px) and (max-height: 500px) {
    .dice { --die-size: min(60px, ((100vw - 52px) / 2.2 - 61px) / 5); }
  }

  @media (min-width: 900px) {
    .play { gap: 20px; }
  }
</style>
