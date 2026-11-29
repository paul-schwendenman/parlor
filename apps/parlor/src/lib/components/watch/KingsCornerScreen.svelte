<script lang="ts">
  import type { GameView } from '@parlor/game-types';
  import { PlayingCard, cardName } from '@parlor/ui';
  import SharedBoard from './SharedBoard.svelte';
  import ScorePad, { type PadColumn, type PadRow } from './ScorePad.svelte';
  import MoveLog, { type LogLine } from './MoveLog.svelte';

  type KingsCorner = GameView<'kings-corner'>;
  type Player = KingsCorner['players'][number];

  let { view }: { view: KingsCorner } = $props();
  const positions = ['northwest', 'north', 'northeast', 'west', 'stock', 'east', 'southwest', 'south', 'southeast'] as const;
  const corners = new Set(['northeast', 'southeast', 'southwest', 'northwest']);
  let active = $derived(view.players[view.activePlayerIndex]);
  let fewest = $derived(Math.min(...view.players.map(({ cardCount }) => cardCount)));
  let impasse = $derived(!!view.penalties);
  let title = $derived(view.gameOver ? view.winner ? `${view.winner.name} wins!` : 'Shared win!' : `${active?.name}’s turn`);
  let detail = $derived(view.gameOver
    ? impasse ? 'The stock ran out and nobody could play. Lowest penalty wins: kings count 10, other cards 1.' : `${view.winner?.name} played their last card`
    : view.phase === 'drawing' ? 'Draw a card' : 'Build down in alternating colours');

  function pileName(position: string): string {
    return position.replace(/(north|south)(east|west)/, '$1-$2');
  }

  // A single hand: what each seat laid down, kings opened, piles moved; the total is cards still held.
  const columns: PadColumn[] = [
    { key: 'played', label: 'Laid', title: 'Cards laid on the table' },
    { key: 'kings', label: 'Kings', title: 'Kings opened in a corner' },
    { key: 'moves', label: 'Moves', title: 'Piles moved' },
  ];

  function count(value: number, noun: string) {
    return { value: String(value), tone: value ? undefined : 'faint' as const, label: `${value} ${noun}` };
  }

  function score(player: Player): number {
    return view.penalties?.[player.id] ?? player.cardCount;
  }

  function rowFor(player: Player, seat: number, finale = false): PadRow {
    return {
      id: player.id, name: player.name, seat,
      cells: [count(player.played, 'laid'), count(player.kings, 'kings'), count(player.moves, 'piles moved')],
      total: score(player),
      leader: finale
        ? view.winner ? player.id === view.winner.id : score(player) === Math.min(...view.players.map(score))
        : player.cardCount === fewest,
      active: !finale && !view.gameOver && player.id === active?.id,
      away: !player.connected && !player.isBot,
    };
  }

  let rows = $derived(view.players.map((player, seat) => rowFor(player, seat)));
  let finalRows = $derived(view.players.map((player, seat) => ({ player, seat }))
    .sort((a, b) => score(a.player) - score(b.player) || b.player.played - a.player.played)
    .map(({ player, seat }) => rowFor(player, seat, true)));

  let lines = $derived<LogLine[]>([...view.log].reverse().map((event) => {
    const seat = view.players.findIndex((player) => player.id === event.playerId);
    const actor = { name: view.players[seat]?.name ?? 'Someone', seat: Math.max(seat, 0) };
    switch (event.kind) {
      case 'draw': return { key: event.seq, actor, text: 'drew a card' };
      case 'play': return { key: event.seq, actor, text: event.card.rank === 'K' && corners.has(event.target)
        ? `opened the ${pileName(event.target)} corner with the ${cardName(event.card.rank, event.card.suit)}`
        : `played the ${cardName(event.card.rank, event.card.suit)} on ${pileName(event.target)}` };
      case 'move': return { key: event.seq, actor, text: `moved the ${cardName(event.card.rank, event.card.suit)} pile from ${pileName(event.from)} to ${pileName(event.to)}` };
      case 'pass': return { key: event.seq, actor, text: 'couldn’t play and passed' };
    }
  }));
</script>

{#snippet rail()}
  <ScorePad title="Score pad" {columns} {rows} totalLabel="Cards" />
  <MoveLog {lines} />
{/snippet}

{#snippet finale()}
  <ScorePad title="Final hand" large {columns} rows={finalRows} totalLabel={impasse ? 'Score' : 'Cards'} />
{/snippet}

<SharedBoard {title} {detail} sidebar={view.gameOver ? undefined : rail} finale={view.gameOver ? finale : undefined}>
  <!-- The finished layout stays on the table at the end: it's the record of the hand. -->
  <ul class="piles" class:done={view.gameOver} aria-label="Public card piles">
    {#each positions as position (position)}
      {@const cards = view.piles.find((pile) => pile.position === position)?.cards ?? []}
      <li>
        {#if position === 'stock'}
          {#if view.drawPileCount}<PlayingCard faceDown />{:else}<span class="empty"></span>{/if}
          <span>Stock · {view.drawPileCount}</span>
        {:else}
          {@const top = cards.at(-1)}
          {#if top}<PlayingCard rank={top.rank} suit={top.suit} />{:else}<span class="empty"></span>{/if}
          <span>{pileName(position)} · {cards.length}</span>
        {/if}
      </li>
    {/each}
  </ul>
</SharedBoard>

<style>
  .piles { --card-w: clamp(38px, 6vw, 76px); display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); width: min(100%, 36rem); gap: 10px; padding: 0; margin: 0; list-style: none; }
  .piles.done { --card-w: clamp(34px, 4.5vw, 64px); width: min(100%, 30rem); }
  li { display: grid; justify-items: center; gap: 4px; min-width: 0; text-transform: capitalize; font-size: clamp(.73rem, 1.25vw, 1.05rem); }
  .empty { width: var(--card-w); aspect-ratio: 5 / 7; box-sizing: border-box; border: 2px dashed currentColor; border-radius: 8px; opacity: .45; }
</style>
