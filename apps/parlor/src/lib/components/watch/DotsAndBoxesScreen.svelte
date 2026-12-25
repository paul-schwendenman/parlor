<script lang="ts">
  import type { GameView } from '@parlor/game-types';
  import PaperGrid from '@parlor/dots-and-boxes/paper-grid';
  import { countBoxes, playerMarks } from '@parlor/dots-and-boxes/rules';
  import { seatTone } from '@parlor/ui';
  import MoveLog, { type LogLine } from './MoveLog.svelte';

  let { view }: { view: GameView<'dots-and-boxes'> } = $props();

  let over = $derived(view.phase === 'game-over');
  let active = $derived(view.players.find(({ id }) => id === view.activePlayerId));
  let winners = $derived(view.players.filter(({ id }) => view.winnerIds.includes(id)));
  let marks = $derived(playerMarks(view.players.map(({ name }) => name)));
  let left = $derived(view.owners.filter((owner) => owner === null).length);

  let title = $derived(!over ? `${active?.name}’s turn` : winners.length > 1 ? 'It’s a tie!' : `${winners[0]?.name} wins!`);
  let detail = $derived(over
    ? winners.length > 1 ? `${winners.map(({ name }) => name).join(' and ')} have ${countBoxes(winners[0].boxes)} each` : countBoxes(winners[0]?.boxes ?? 0)
    : view.turnBoxes ? `${countBoxes(view.turnBoxes)} so far. Go again!` : `${countBoxes(left)} left`);

  let lines = $derived<LogLine[]>([...view.log].reverse().map((event) => {
    const player = view.players.find(({ id }) => id === event.playerId);
    return {
      key: event.seq, actor: { name: player?.name ?? 'Someone', seat: player?.seat ?? 0 },
      text: event.boxes ? `closed ${countBoxes(event.boxes)}` : 'drew a line',
    };
  }));
</script>

<div class="layout">
  <section class="paper" aria-label="Dots and Boxes grid"><PaperGrid {view} /></section>
  <aside aria-label="Scores and moves">
    <div class="call" role="status"><h2>{title}</h2><p>{detail}</p></div>
    <ul aria-label="Boxes">
      {#each view.players as player (player.id)}
        <li class:active={!over && player.id === view.activePlayerId} class:winner={view.winnerIds.includes(player.id)}>
          <span class="mark pen-{seatTone(player.seat)}" aria-hidden="true">{marks[player.seat]}</span>
          <span class="who"><span class="name">{player.name}</span>{#if !player.connected && !player.bot}<span class="note">Away</span>{/if}</span>
          <strong>{player.boxes}</strong>
        </li>
      {/each}
    </ul>
    <MoveLog {lines} title="Latest turns" limit={5} />
  </aside>
</div>

<style>
  /* The paper is square, so its height under the lid sets its width. */
  .layout { --side: min(64vw, calc(100dvh - 150px)); display: grid; grid-template-columns: var(--side) minmax(17rem, 34rem); justify-content: center; gap: clamp(16px, 2vw, 36px); }
  h2, p, ul { margin: 0; }
  ul { display: grid; gap: 6px; padding: 0; list-style: none; }
  aside { height: 0; min-height: 100%; overflow: hidden; box-sizing: border-box; display: grid; grid-template-rows: auto auto minmax(0, 1fr); gap: clamp(14px, 1.6vw, 26px); padding: clamp(14px, 1.3vw, 22px);
    border: 2.5px solid var(--color-espresso); border-radius: 18px; background: var(--color-linen); color: var(--color-espresso); }
  h2 { font: 900 clamp(1.8rem, 3vw, 3.4rem)/1.05 var(--font-heading); letter-spacing: -.02em; overflow-wrap: anywhere;
    display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; padding-bottom: .08em; }
  .call p { font-size: clamp(1.05rem, 1.5vw, 1.6rem); font-weight: 700; }
  li { display: flex; align-items: center; gap: 10px; padding: 7px 10px; border: 2px solid transparent; border-radius: 14px; font-size: clamp(1.05rem, 1.5vw, 1.7rem); }
  li:is(.active, .winner) { border-color: var(--color-espresso); background: var(--color-mustard-tint); }
  .mark { display: grid; place-items: center; flex: none; box-sizing: border-box; min-width: 1.7em; height: 1.7em; padding: 0 .2em; border: 2px solid var(--color-espresso); border-radius: 5px;
    background: var(--color-paper); color: var(--pen); font: 900 1em/1 var(--font-heading); }
  .who { display: grid; flex: 1; min-width: 0; }
  .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--font-heading); font-weight: 900; }
  .note { font-size: .78em; font-weight: 600; color: var(--color-ink-muted); }
  li strong { font: 900 1.3em/1 var(--font-heading); font-variant-numeric: tabular-nums; }
  /* Turns that don't fit whole wrap out of sight rather than being cut in half. */
  aside > :global(.log) { grid-template-rows: auto minmax(0, 1fr); }
  aside > :global(.log ol) { display: flex; flex-flow: column wrap; align-content: flex-start; overflow: hidden; }
  aside > :global(.log li) { box-sizing: border-box; width: 100%; }

  @media (max-width: 900px) {
    .layout { grid-template-columns: minmax(0, 1fr); }
    aside { height: auto; min-height: 0; }
  }
</style>
