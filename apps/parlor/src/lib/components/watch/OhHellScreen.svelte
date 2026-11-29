<script lang="ts">
  import type { GameView } from '@parlor/game-types';
  import { cardName, SUIT_NAMES } from '@parlor/ui';
  import SharedTrickScreen from './SharedTrickScreen.svelte';
  import ScorePad, { type PadColumn, type PadRow } from './ScorePad.svelte';
  import MoveLog, { type LogLine } from './MoveLog.svelte';
  import SeatDot from './SeatDot.svelte';
  import { OH_HELL_HAND_SIZES as HAND_SIZES } from '@parlor/oh-hell/meta';

  type OhHell = GameView<'oh-hell'>;
  type Hand = OhHell['hands'][number];

  let { view }: { view: OhHell } = $props();


  let names = $derived(new Map(view.players.map(({ id, name }) => [id, name])));
  let seats = $derived(new Map(view.players.map(({ id }, seat) => [id, seat])));
  let playing = $derived(view.phase === 'playing' || view.phase === 'trick-won');
  let over = $derived(view.phase === 'game-over');
  let scoring = $derived(view.phase === 'round-scoring');
  let lastHand = $derived(view.hands.at(-1));
  let best = $derived(Math.max(...view.players.map(({ score }) => score)));
  let anyScored = $derived(view.hands.length > 0);

  let title = $derived(over
    ? view.winnerIds.length === 1 ? `${names.get(view.winnerIds[0])} wins!` : 'Shared win!'
    : scoring ? `Hand ${view.round} scores`
    : view.trickWinnerId ? `${names.get(view.trickWinnerId)} takes the trick`
    : `${names.get(view.activePlayerId ?? '')} to ${view.phase === 'bidding' ? 'bid' : 'play'}`);

  let detail = $derived(over ? `Final scores after ${view.rounds} hands`
    : view.phase === 'bidding' ? `Hand ${view.round} of ${view.rounds} · ${view.handSize} ${view.handSize === 1 ? 'card' : 'cards'} each · ${bidSummary()}`
    : scoring ? madeSummary(lastHand)
    : undefined);

  function bidSummary(): string {
    const total = view.players.reduce((sum, player) => sum + (player.bid ?? 0), 0);
    return `${total} of ${view.handSize} bid so far`;
  }

  function madeSummary(hand: Hand | undefined): string {
    const made = hand?.results.filter((result) => result.bid === result.tricks) ?? [];
    if (!made.length) return 'Nobody made their bid';
    if (made.length === hand?.results.length) return 'Everyone made their bid';
    return `${list(made.map((result) => names.get(result.playerId) ?? ''))} made ${made.length === 1 ? 'their bid' : 'their bids'}`;
  }

  function list(items: string[]): string {
    return items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
  }

  function signed(points: number): string {
    return points < 0 ? `−${Math.abs(points)}` : String(points);
  }

  // One column per hand, headed by its card count, as the deal is called out.
  let columns = $derived<PadColumn[]>(HAND_SIZES.map((size, index) => ({
    key: `hand-${index + 1}`,
    label: String(size),
    title: `Hand ${index + 1}, ${size} ${size === 1 ? 'card' : 'cards'}`,
    current: !over && index + 1 === view.round,
  })));

  function rowFor(player: OhHell['players'][number], seat: number, finale = false): PadRow {
    const cells = HAND_SIZES.map((_size, index) => {
      const result = view.hands[index]?.results.find((entry) => entry.playerId === player.id);
      if (result) {
        const made = result.bid === result.tricks;
        return { value: signed(result.points), tone: made ? 'made' as const : 'faint' as const,
          label: `Bid ${result.bid}, took ${result.tricks}, ${signed(result.points)} points` };
      }
      if (index + 1 === view.round && !finale) {
        // The hand in play: tricks taken so far over the bid.
        return player.bid === null
          ? { value: '–', tone: 'faint' as const, label: 'Not bid yet' }
          : { value: `${player.tricks}/${player.bid}`, label: `${player.tricks} of ${player.bid} tricks` };
      }
      return { value: '', label: 'Not played yet' };
    });
    return {
      id: player.id, name: player.name, seat, cells,
      total: signed(player.score),
      leader: anyScored && player.score === best,
      active: !finale && player.id === view.activePlayerId,
      away: !player.connected && !player.bot,
    };
  }

  let rows = $derived(view.players.map((player, seat) => rowFor(player, seat)));
  let finalRows = $derived(view.players.map((player, seat) => ({ player, seat }))
    .sort((a, b) => b.player.score - a.player.score)
    .map(({ player, seat }) => rowFor(player, seat, true)));

  // Hands made, the stat everyone argues about after.
  let madeCounts = $derived(new Map(view.players.map(({ id }) => [id,
    view.hands.filter((hand) => hand.results.some((result) => result.playerId === id && result.bid === result.tricks)).length])));

  function actor(id: string) {
    return { name: names.get(id) ?? 'Someone', seat: seats.get(id) ?? 0 };
  }

  let lines = $derived<LogLine[]>([...view.log].reverse().map((event) => {
    switch (event.kind) {
      case 'deal':
        return { key: event.seq, actor: actor(event.dealerId), text: `dealt hand ${event.round}: ${event.handSize} ${event.handSize === 1 ? 'card' : 'cards'}, ${SUIT_NAMES[event.trump.suit].toLowerCase()} are trump` };
      case 'bid':
        return { key: event.seq, actor: actor(event.playerId), text: `bid ${event.tricks}` };
      case 'trick':
        return { key: event.seq, actor: actor(event.playerId), text: `took the trick with the ${cardName(event.card.rank, event.card.suit)}` };
      case 'hand': {
        const hand = view.hands.find((entry) => entry.round === event.round);
        return { key: event.seq, text: `Hand ${event.round} scored. ${madeSummary(hand)}.` };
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
        {@const result = lastHand.results.find((entry) => entry.playerId === player.id)}
        {#if result}
          {@const made = result.bid === result.tricks}
          <li class:made>
            <span class="who"><SeatDot name={player.name} {seat} /> {player.name}</span>
            <span class="tally">Bid {result.bid} · took {result.tricks}</span>
            <strong>{signed(result.points)}</strong>
          </li>
        {/if}
      {/each}
    </ul>
  {/if}
{/snippet}

{#snippet finale()}
  <ScorePad title="Final score pad" large
    columns={[...columns, { key: 'made', label: 'Made', title: 'Bids made' }]}
    rows={finalRows.map((row) => ({ ...row, leader: view.winnerIds.includes(row.id),
      cells: [...row.cells, { value: `${madeCounts.get(row.id) ?? 0}/${view.rounds}`, label: `Made ${madeCounts.get(row.id) ?? 0} of ${view.rounds} bids` }] }))} />
{/snippet}

<SharedTrickScreen {title} {detail}
  round={view.round} trickNumber={playing ? view.players.reduce((sum, player) => sum + player.tricks, 0) + (view.phase === 'trick-won' ? 0 : 1) : undefined}
  trump={view.trumpCard.suit} exposedCard={view.phase === 'bidding' ? view.trumpCard : undefined}
  players={view.players} plays={view.trick} winnerId={view.trickWinnerId} rows={[]}
  {rail} finale={over ? finale : undefined} scene={scoring ? handResults : undefined} />

<style>
  .results { display: grid; gap: 10px; width: min(100%, 46rem); margin: 0; padding: 0; list-style: none; }
  .results li { display: grid; grid-template-columns: minmax(0, 1fr) auto 4.5ch; align-items: center; gap: 16px; padding: 10px 18px 10px 10px; border: 2.5px solid var(--color-espresso); border-radius: 999px; background: var(--color-linen); color: var(--color-espresso); font-size: clamp(1.05rem, 1.8vw, 1.7rem); }
  .results li.made { background: var(--color-paper); }
  .who { display: flex; align-items: center; gap: 10px; min-width: 0; font: 900 1em var(--font-heading); overflow-wrap: anywhere; }
  .tally { font-weight: 700; color: var(--color-ink-muted); }
  .made .tally { color: var(--color-espresso); }
  strong { justify-self: end; font: 900 1.25em/1 var(--font-heading); font-variant-numeric: tabular-nums; }
  .made strong { display: inline-flex; align-items: center; justify-content: center; min-width: 2em; height: 1.6em; padding-inline: .2em; box-sizing: border-box; border: 2.5px solid currentColor; border-radius: 999px; }
</style>
