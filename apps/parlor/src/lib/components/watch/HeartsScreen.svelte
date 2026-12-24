<script lang="ts">
  import type { GameView } from '@parlor/game-types';
  import SharedTrickScreen from './SharedTrickScreen.svelte';
  import ScorePad, { type PadColumn, type PadRow } from './ScorePad.svelte';
  import MoveLog, { type LogLine } from './MoveLog.svelte';
  import SeatDot from './SeatDot.svelte';

  type Hearts = GameView<'hearts'>;
  type Hand = Hearts['hands'][number];

  let { view }: { view: Hearts } = $props();
  let name = $derived(new Map(view.players.map(({ id, name }) => [id, name])));
  let seats = $derived(new Map(view.players.map(({ id }, seat) => [id, seat])));
  let playing = $derived(view.phase === 'playing' || view.phase === 'trick-won');
  let over = $derived(view.phase === 'game-over');
  let scoring = $derived(view.phase === 'round-scoring');
  let lastHand = $derived(view.hands.at(-1));
  // Low score leads in Hearts.
  let best = $derived(Math.min(...view.players.map(({ totalScore }) => totalScore)));

  let title = $derived(over
    ? view.winnerIds.length === 1 ? `${name.get(view.winnerIds[0])} wins!` : 'Shared win!'
    : view.phase === 'passing' ? 'Passing cards'
    : scoring ? `Hand ${view.round} scores`
    : view.trickWinnerId ? `${name.get(view.trickWinnerId)} takes the trick`
    : `${name.get(view.activePlayerId ?? '')} to play`);
  let detail = $derived(over ? `Final scores after ${view.hands.length} hands · first to ${view.goal} loses`
    : view.phase === 'passing' ? `Pass three cards ${view.passDirection} · ${passWaiting()}`
    : scoring ? lastHand?.moonShooterId ? `${name.get(lastHand.moonShooterId)} shot the moon` : cleanSummary(lastHand)
    : playing ? view.heartsBroken ? 'Hearts are broken' : 'Hearts are still unbroken' : undefined);

  function passWaiting(): string {
    const waiting = view.players.filter((player) => !player.passed).map((player) => player.name);
    return waiting.length ? `waiting on ${list(waiting)}` : 'everyone has passed';
  }

  function cleanSummary(hand: Hand | undefined): string {
    const clean = hand?.results.filter((result) => result.points === 0) ?? [];
    if (!clean.length) return 'Everyone took points';
    return `${list(clean.map((result) => name.get(result.playerId) ?? ''))} took no points`;
  }

  function list(items: string[]): string {
    return items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
  }

  function directionText(direction: Hearts['passDirection']): string {
    return direction === 'hold' ? 'no pass' : `pass ${direction}`;
  }

  // One column per hand dealt so far; the game runs until someone reaches the goal.
  let columns = $derived<PadColumn[]>(Array.from({ length: over ? view.hands.length : view.round }, (_, index) => {
    const direction = view.hands[index]?.passDirection ?? view.passDirection;
    return {
      key: `hand-${index + 1}`,
      label: String(index + 1),
      title: `Hand ${index + 1}, ${directionText(direction)}`,
      current: !over && index + 1 === view.round,
    };
  }));

  function rowFor(player: Hearts['players'][number], seat: number, finale = false): PadRow {
    const cells = columns.map((_column, index) => {
      const hand = view.hands[index];
      const result = hand?.results.find((entry) => entry.playerId === player.id);
      if (result) {
        const moon = hand.moonShooterId === player.id;
        return {
          value: String(result.points),
          tone: result.points === 0 ? 'made' as const : undefined,
          label: moon ? 'Shot the moon' : result.points === 0 ? 'Took no points' : `${result.points} points`,
        };
      }
      if (view.phase === 'passing') {
        // Who is still choosing reads from the table's own heading.
        return { value: '', label: player.passed ? 'Passed' : 'Choosing cards to pass' };
      }
      return { value: String(player.roundScore), tone: player.roundScore ? undefined : 'faint' as const, label: `${player.roundScore} points so far this hand` };
    });
    return {
      id: player.id, name: player.name, seat, cells,
      total: player.totalScore,
      leader: (finale || view.hands.length > 0) && player.totalScore === best,
      active: !finale && player.id === view.activePlayerId,
      away: !player.connected && !player.bot,
    };
  }

  let rows = $derived(view.players.map((player, seat) => rowFor(player, seat)));
  let cleanCounts = $derived(new Map(view.players.map(({ id }) => [id,
    view.hands.filter((hand) => hand.results.some((result) => result.playerId === id && result.points === 0)).length])));
  let finalRows = $derived(view.players.map((player, seat) => ({ player, seat }))
    .sort((a, b) => a.player.totalScore - b.player.totalScore)
    .map(({ player, seat }) => {
      const row = rowFor(player, seat, true);
      const clean = cleanCounts.get(player.id) ?? 0;
      return { ...row, leader: view.winnerIds.includes(player.id),
        cells: [...row.cells, { value: String(clean), label: `${clean} hands with no points` }] };
    }));

  function actor(id: string) {
    return { name: name.get(id) ?? 'Someone', seat: seats.get(id) ?? 0 };
  }

  function took(hearts: number, queen: boolean): string {
    const parts = [queen ? 'the Queen of Spades' : '', hearts ? `${hearts} ${hearts === 1 ? 'heart' : 'hearts'}` : ''].filter(Boolean);
    return `took ${parts.join(' and ')}`;
  }

  let lines = $derived<LogLine[]>([...view.log].reverse().map((event) => {
    switch (event.kind) {
      case 'passed': return { key: event.seq, text: `Everyone passed three cards ${event.direction}.` };
      case 'hold': return { key: event.seq, text: `Hand ${event.round} is a hold hand: no passing.` };
      case 'broken': return { key: event.seq, actor: actor(event.playerId), text: 'broke hearts' };
      case 'points': return { key: event.seq, actor: actor(event.playerId), text: took(event.hearts, event.queen) };
      case 'moon': return { key: event.seq, actor: actor(event.playerId), text: 'shot the moon: everyone else takes 26' };
      case 'hand': {
        const hand = view.hands.find((entry) => entry.round === event.round);
        return { key: event.seq, text: `Hand ${event.round} scored. ${cleanSummary(hand)}.` };
      }
    }
  }));
</script>

{#snippet rail()}
  <ScorePad title="Score pad" {columns} {rows} />
  <MoveLog {lines} />
{/snippet}

{#snippet handResults()}
  {#if lastHand}
    <ul class="results" aria-label="Hand results">
      {#each view.players as player, seat (player.id)}
        {@const points = lastHand.results.find((entry) => entry.playerId === player.id)?.points ?? 0}
        <li class:clean={points === 0}>
          <span class="who"><SeatDot name={player.name} {seat} /> {player.name}</span>
          <span class="tally">{lastHand.moonShooterId === player.id ? 'Shot the moon' : `${player.totalScore} in all`}</span>
          <strong>{points}</strong>
        </li>
      {/each}
    </ul>
  {/if}
{/snippet}

{#snippet finale()}
  <ScorePad title="Final score pad" large
    columns={[...columns, { key: 'clean', label: 'Clean', title: 'Hands with no points' }]}
    rows={finalRows} />
{/snippet}

<SharedTrickScreen {title} {detail} round={view.round} trickNumber={playing ? view.trickNumber : undefined}
  players={view.players} plays={view.trick} winnerId={view.trickWinnerId}
  {rail} finale={over ? finale : undefined} scene={scoring ? handResults : undefined} />

<style>
  .results { display: grid; gap: 10px; width: min(100%, 46rem); margin: 0; padding: 0; list-style: none; }
  .results li { display: grid; grid-template-columns: minmax(0, 1fr) auto 4.5ch; align-items: center; gap: 16px; padding: 10px 18px 10px 10px; border: 2.5px solid var(--color-espresso); border-radius: 999px; background: var(--color-linen); color: var(--color-espresso); font-size: clamp(1.05rem, 1.8vw, 1.7rem); }
  .results li.clean { background: var(--color-paper); }
  .who { display: flex; align-items: center; gap: 10px; min-width: 0; font: 900 1em var(--font-heading); overflow-wrap: anywhere; }
  .tally { font-weight: 700; color: var(--color-ink-muted); }
  strong { justify-self: end; font: 900 1.25em/1 var(--font-heading); font-variant-numeric: tabular-nums; }
  .clean strong { display: inline-flex; align-items: center; justify-content: center; min-width: 2em; height: 1.6em; padding-inline: .2em; box-sizing: border-box; border: 2.5px solid currentColor; border-radius: 999px; }
</style>
