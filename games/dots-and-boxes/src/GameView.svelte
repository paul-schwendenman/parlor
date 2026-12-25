<script lang="ts">
  import type { GameSocket } from '@parlor/multiplayer/client';
  import { CardBoard, GameOver, SeatChip, TurnBanner, seatTone } from '@parlor/ui';
  import PaperGrid from './PaperGrid.svelte';
  import { boxesClosedBy, countBoxes, lineLabel, playerMarks } from './rules.js';
  import type { DotsAndBoxesEvent, DotsAndBoxesView } from './types.js';

  let { view, socket, playerId, isHost }: {
    view: DotsAndBoxesView; socket: GameSocket<'dots-and-boxes'>; playerId: string; isHost: boolean;
  } = $props();

  let pending = $state(false);
  let error = $state('');
  let pencil = $state<number | null>(null);

  let active = $derived(view.players.find(({ id }) => id === view.activePlayerId));
  let marks = $derived(playerMarks(view.players.map(({ name }) => name)));
  let left = $derived(view.owners.filter((owner) => owner === null).length);
  let pencilled = $derived(view.canAct && pencil !== null && view.lines[pencil] === null ? pencil : null);

  // A new line on the page or a new turn clears whatever was pencilled in.
  let turnKey = $derived(`${view.lastLine}|${view.activePlayerId}`);
  $effect(() => {
    void turnKey;
    pencil = null;
    error = '';
  });

  let title = $derived.by(() => {
    if (!view.canAct) return `${active?.name}’s turn`;
    return view.turnBoxes ? 'Go again!' : 'Your turn';
  });
  let detail = $derived.by(() => {
    if (!view.canAct) return view.turnBoxes ? `${countBoxes(view.turnBoxes)} so far this turn` : 'Choosing a line';
    if (pencilled === null) return view.turnBoxes ? `${countBoxes(view.turnBoxes)} this turn. Draw another line.` : 'Tap a gap between two dots.';
    const closes = boxesClosedBy(pencilled, view.lines, view.size).length;
    return closes ? `Tap it again to close ${countBoxes(closes)}.` : 'Tap it again to ink it.';
  });
  let spoken = $derived.by(() => {
    if (view.lastLine === null) return undefined;
    const seat = view.lines[view.lastLine];
    const who = view.players.find((player) => player.seat === seat);
    return `${who?.id === playerId ? 'You' : who?.name} drew ${lineLabel(view.lastLine, view.size)}.`;
  });

  let standings = $derived(view.players.map((player) => ({
    ...player,
    you: player.id === playerId,
    winner: view.winnerIds.includes(player.id),
    place: 1 + view.players.filter((other) => other.boxes > player.boxes).length,
    detail: countBoxes(player.boxes),
  })).sort((a, b) => a.place - b.place));

  let headline = $derived.by(() => {
    const winners = standings.filter(({ winner }) => winner);
    if (winners.length > 1) return winners.some(({ you }) => you) ? 'You share the win!' : 'It’s a tie!';
    return winners[0]?.you ? 'You win!' : `${winners[0]?.name} wins!`;
  });

  function tell(event: DotsAndBoxesEvent) {
    const name = event.playerId === playerId ? 'You' : view.players.find(({ id }) => id === event.playerId)?.name ?? 'Someone';
    return event.boxes ? `${name} closed ${countBoxes(event.boxes)}.` : `${name} drew a line.`;
  }

  async function draw(line: number) {
    if (pending) return;
    pending = true;
    error = '';
    try {
      const reply = await socket.timeout(5000).emitWithAck('game:action', { type: 'draw', line });
      if (!reply.ok) error = reply.message;
    } catch {
      error = 'The table did not respond. Try again.';
    } finally {
      pending = false;
    }
  }
</script>

{#snippet mark(seat: number)}
  <span class="mark pen-{seatTone(seat)}" aria-hidden="true">{marks[seat]}</span>
{/snippet}

<div class="room">
  <CardBoard label="Dots and Boxes game" wide>
    {#if view.phase === 'game-over'}
      <div class="finish">
        <GameOver {headline} detail={isHost ? 'Every line is drawn.' : 'Every line is drawn. The host can start another game.'} {standings}
          onplayagain={isHost ? () => socket.emit('lobby:restartGame') : undefined}
          onlobby={isHost ? () => socket.emit('lobby:resetGame') : undefined} />
        <div class="paper"><PaperGrid {view} /></div>
      </div>
    {:else}
      <div class="game">
        <div class="head"><TurnBanner mine={view.canAct} {title} {detail} {spoken} /></div>
        <ul class="seats" aria-label="Players">
          {#each view.players as player (player.id)}
            <li><SeatChip wide name={player.name} seat={player.seat} bot={player.bot} you={player.id === playerId}
              connected={player.connected} active={player.id === view.activePlayerId} stat={countBoxes(player.boxes)}>
              {@render mark(player.seat)}{player.boxes}</SeatChip></li>
          {/each}
        </ul>
        <div class="paper">
          <PaperGrid {view} bind:pencil busy={pending} ondraw={draw} />
          {#if error}<p class="error" role="alert">{error}</p>{/if}
          <p class="left">{countBoxes(left)} left</p>
        </div>
        {#if view.log.length}
          <section class="turns" aria-labelledby="turns-title">
            <h2 id="turns-title">Latest turns</h2>
            <ol>
              {#each view.log.slice(-6).reverse() as event (event.seq)}
                <li>{@render mark(view.players.find(({ id }) => id === event.playerId)?.seat ?? 0)}{tell(event)}</li>
              {/each}
            </ol>
          </section>
        {/if}
      </div>
    {/if}
  </CardBoard>
</div>

<style>
  p, ul, ol, h2 { margin: 0; }
  ul, ol { padding: 0; list-style: none; }
  .room { --board-max: max(880px, min(1160px, 135dvh)); }
  .game { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }
  .seats { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
  .seats li { min-width: 0; }
  /* What this player writes in their boxes, on a scrap of the same paper. */
  .mark { display: inline-grid; place-items: center; flex: none; box-sizing: border-box; min-width: 24px; height: 24px; padding: 0 3px;
    border: 1.5px solid var(--color-espresso); border-radius: 5px; background: var(--color-paper); color: var(--pen);
    font: 900 .875rem/1 var(--font-heading, Nunito, sans-serif); }

  .paper { position: relative; width: 100%; max-width: max(280px, calc(100dvh - 330px)); margin: 0 auto; }
  .left { margin-top: 8px; text-align: center; font-size: .9375rem; font-weight: 600; color: var(--color-ink-muted); }
  .error { margin-top: 8px; padding: 8px 12px; border: 2px solid var(--color-espresso); border-radius: 12px; background: var(--color-paper); color: var(--color-danger); font-weight: 700; text-align: center; }

  .turns { display: none; }
  h2 { font: 900 1.125rem/1.1 var(--font-heading, Nunito, sans-serif); }
  .turns ol { display: grid; gap: 6px; margin-top: 8px; }
  .turns li { display: flex; align-items: center; gap: 9px; line-height: 1.35; }
  .finish { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }

  /* Room beside the paper: it takes the full height and everything else stacks on the right. */
  @media (min-width: 700px) {
    .game { grid-template-columns: minmax(0, 1fr) clamp(260px, 34%, 380px); grid-template-rows: auto auto 1fr; gap: 12px 18px; align-items: start; }
    .paper { grid-column: 1; grid-row: 1 / span 3; max-width: max(280px, calc(100dvh - 160px)); }
    .head, .seats, .turns { grid-column: 2; }
    .seats { grid-template-columns: minmax(0, 1fr); }
    .turns { display: block; padding: 6px 4px; }
    .finish { grid-template-columns: minmax(0, 1fr) minmax(300px, 400px); align-items: start; }
    .finish .paper { grid-column: 1; order: -1; }
  }
</style>
