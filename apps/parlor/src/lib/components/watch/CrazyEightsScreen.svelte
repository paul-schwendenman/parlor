<script lang="ts">
  import type { GameView } from '@parlor/game-types';
  import { PlayingCard, SUIT_NAMES, SuitIcon, cardName } from '@parlor/ui';
  import SharedBoard from './SharedBoard.svelte';
  import ScorePad, { type PadColumn, type PadRow } from './ScorePad.svelte';
  import MoveLog, { type LogLine } from './MoveLog.svelte';

  type CrazyEights = GameView<'crazy-eights'>;
  type Player = CrazyEights['players'][number];

  let { view }: { view: CrazyEights } = $props();
  let active = $derived(view.players[view.activePlayerIndex]);
  let suit = $derived(view.declaredSuit ?? view.topDiscard?.suit);
  let fewest = $derived(Math.min(...view.players.map(({ cardCount }) => cardCount)));
  let title = $derived(view.gameOver ? view.winner ? `${view.winner.name} wins!` : 'Game over' : `${active?.name}’s turn`);
  let detail = $derived(view.gameOver
    ? view.players.some(({ cardCount }) => cardCount === 0) ? `${view.winner?.name} went out first` : 'Nobody could play, so the fewest cards wins'
    : view.phase === 'choosing-suit' ? 'Choosing a suit' : 'Match suit or rank, or play an eight');

  // What a table tallies in a single hand: cards played, eights, cards drawn; the total is cards still held.
  const columns: PadColumn[] = [
    { key: 'played', label: 'Played', title: 'Cards played' },
    { key: 'eights', label: '8s', title: 'Eights played' },
    { key: 'drawn', label: 'Drew', title: 'Cards drawn' },
  ];

  function count(value: number, noun: string) {
    return { value: String(value), tone: value ? undefined : 'faint' as const, label: `${value} ${noun}` };
  }

  function rowFor(player: Player, seat: number, finale = false): PadRow {
    return {
      id: player.id, name: player.name, seat,
      cells: [count(player.played, 'played'), count(player.eights, 'eights'), count(player.drawn, 'drawn')],
      total: player.cardCount,
      leader: finale ? player.id === view.winner?.id : player.cardCount === fewest,
      active: !finale && !view.gameOver && player.id === active?.id,
      away: !player.connected && !player.isBot,
    };
  }

  let rows = $derived(view.players.map((player, seat) => rowFor(player, seat)));
  let finalRows = $derived(view.players.map((player, seat) => ({ player, seat }))
    .sort((a, b) => a.player.cardCount - b.player.cardCount || b.player.played - a.player.played)
    .map(({ player, seat }) => rowFor(player, seat, true)));

  let lines = $derived<LogLine[]>([...view.log].reverse().map((event) => {
    const seat = view.players.findIndex((player) => player.id === event.playerId);
    const actor = { name: view.players[seat]?.name ?? 'Someone', seat: Math.max(seat, 0) };
    switch (event.kind) {
      case 'play': return { key: event.seq, actor,
        text: `played the ${cardName(event.card.rank, event.card.suit)}${event.called ? ` and called ${SUIT_NAMES[event.called].toLowerCase()}` : ''}` };
      case 'draw': return { key: event.seq, actor, text: event.passed ? 'drew a card and passed' : 'drew a card' };
      case 'away': return { key: event.seq, actor, text: 'is away, so their turn passed' };
    }
  }));
</script>

{#snippet rail()}
  <ScorePad title="Score pad" {columns} {rows} totalLabel="Cards" />
  <MoveLog {lines} />
{/snippet}

{#snippet finale()}
  <ScorePad title="Final hand" large {columns} rows={finalRows} totalLabel="Cards" />
{/snippet}

<SharedBoard {title} {detail} sidebar={view.gameOver ? undefined : rail} finale={view.gameOver ? finale : undefined}>
  {#if view.gameOver}
    {#if view.topDiscard}
      <div class="last" aria-label="Last card played">
        <PlayingCard rank={view.topDiscard.rank} suit={view.topDiscard.suit} />
      </div>
    {/if}
  {:else}
    <div class="piles" aria-label="Draw and discard piles">
      <div>{#if view.drawPileCount}<PlayingCard faceDown />{:else}<span class="empty"></span>{/if}<strong>{view.drawPileCount} in stock</strong></div>
      <div>{#if view.topDiscard}<PlayingCard rank={view.topDiscard.rank} suit={view.topDiscard.suit} />{:else}<span class="empty"></span>{/if}<strong>Discard</strong></div>
    </div>
    {#if suit && view.phase !== 'choosing-suit'}
      <div class="suit"><SuitIcon {suit} />{SUIT_NAMES[suit]} {view.declaredSuit ? 'called' : 'in play'}</div>
    {/if}
  {/if}
</SharedBoard>

<style>
  .piles { --card-w: clamp(55px, 11vw, 145px); display: flex; align-items: end; gap: clamp(18px, 7vw, 110px); }
  .piles div { display: grid; justify-items: center; gap: 10px; }
  .last { --card-w: clamp(55px, 8vw, 110px); }
  .empty { width: var(--card-w); aspect-ratio: 5 / 7; box-sizing: border-box; border: 2px dashed currentColor; border-radius: 8px; opacity: .45; }
  .suit { display: flex; align-items: center; gap: 8px; background: var(--color-linen); color: var(--color-espresso); border-radius: 999px; padding: 8px 14px; font-weight: 900; }
  .suit :global(svg) { width: 1.2rem; height: 1.2rem; }
</style>
