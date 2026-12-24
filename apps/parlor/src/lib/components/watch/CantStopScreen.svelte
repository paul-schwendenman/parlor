<script lang="ts">
  import type { GameView } from '@parlor/game-types';
  import ColumnBoard from '@parlor/cant-stop/column-board';
  import { bustReveal } from '@parlor/cant-stop/reveal';
  import { list, moveLabel, spaces } from '@parlor/cant-stop/rules';
  import { DiceTray, Felt, PipDie, seatTone } from '@parlor/ui';
  import MoveLog, { type LogLine } from './MoveLog.svelte';
  import SeatDot from './SeatDot.svelte';

  type CantStop = GameView<'cant-stop'>;

  let { view }: { view: CantStop } = $props();

  let over = $derived(view.phase === 'game-over');
  const bust = bustReveal(() => view);
  let active = $derived(view.players.find(({ id }) => id === view.activePlayerId));
  let winner = $derived(view.players.find(({ id }) => id === view.winnerId));
  let lastEvent = $derived(view.log.at(-1));

  let title = $derived(
    over ? `${winner?.name} wins!`
      : bust.busted ? `${active?.name} busts!`
      : view.phase === 'claimed' && lastEvent?.kind === 'stop' ? `${active?.name} claims ${list(lastEvent.claimed)}!`
      : `${active?.name}’s turn`,
  );
  let detail = $derived.by(() => {
    if (over) return `Claimed ${list(winner?.claimed ?? [])}`;
    if (bust.landing) return 'Rolling…';
    if (view.phase === 'claimed') return `${active?.claimed.length} of ${view.goal} columns`;
    if (bust.busted) return lastEvent?.kind === 'bust' && lastEvent.lost ? `${spaces(lastEvent.lost)} lost` : 'Nothing to lose yet';
    if (view.phase === 'first-roll') return 'Ready to roll';
    if (view.phase === 'choosing') return 'Choosing a move';
    return view.stopWins ? 'Stop now to win!' : 'Roll again or stop?';
  });

  let lines = $derived<LogLine[]>([...view.log].reverse().map((event) => {
    const seat = view.players.findIndex(({ id }) => id === event.playerId);
    const actor = { name: view.players[seat]?.name ?? 'Someone', seat: Math.max(0, seat) };
    if (event.kind === 'bust') {
      return { key: event.seq, actor, text: event.lost ? `busted on roll ${event.rolls} and lost ${spaces(event.lost)}` : 'busted on the first roll' };
    }
    const others = event.moved.filter((column) => !event.claimed.includes(column));
    if (event.claimed.length) {
      return { key: event.seq, actor, text: `claimed ${list(event.claimed)}${others.length ? ` and moved up ${list(others)}` : ''}` };
    }
    return { key: event.seq, actor, text: `moved up ${list(event.moved)}` };
  }));
</script>

<div class="layout">
  <Felt label="Can't Stop board">
    <div class="scene">
      <div class="call" role="status">
        <h2>{title}</h2>
        <p>{detail}</p>
      </div>

      {#if !over}
        <div class="roll">
          <DiceTray dice={view.dice ?? []} count={4} rollId={view.rollId} rolledAt={Array(4).fill(view.rollId)} />
          {#if view.pairings && view.dice && !bust.landing}
            <ul class="pairings" aria-label="Pairings">
              {#each view.pairings as option, index (index)}
                <li class:unusable={!option.moves.length}>
                  <span class="pairs">
                    {#each option.pairs as pair, p (p)}
                      <span class="pair">{#each pair as die (die)}<PipDie value={view.dice[die]} />{/each}</span>
                    {/each}
                  </span>
                  <strong>{option.moves.length ? option.moves.map(moveLabel).join(' or ') : option.reason}</strong>
                </li>
              {/each}
            </ul>
          {:else if view.phase === 'deciding' && view.lastMove}
            <p class="after">Moved {moveLabel(view.lastMove)}<br />{view.turnRolls} {view.turnRolls === 1 ? 'roll' : 'rolls'} this turn</p>
          {/if}
        </div>
      {/if}

      <ColumnBoard {view} />
    </div>
  </Felt>

  <aside aria-label="Scores and moves">
    <section class="goal" aria-labelledby="goal-title">
      <h3 id="goal-title">First to {view.goal} columns</h3>
      <ul>
        {#each view.players as player (player.id)}
          <li class:active={!over && player.id === view.activePlayerId} class:winner={player.id === view.winnerId}>
            <SeatDot name={player.name} seat={player.seat} />
            <span class="who">
              <span class="name">{player.name}</span>
              {#if over}
                <span class="note">{player.busts} {player.busts === 1 ? 'bust' : 'busts'}</span>
              {:else if !player.connected && !player.bot}
                <span class="note">Away</span>
              {/if}
            </span>
            <span class="slots" role="img"
              aria-label={player.claimed.length ? `Claimed ${list(player.claimed)}` : 'No columns yet'}>
              {#each { length: Math.max(view.goal, player.claimed.length) }, slot}
                <span class="slot {player.claimed[slot] ? seatTone(player.seat) : ''}">{player.claimed[slot] ?? ''}</span>
              {/each}
            </span>
          </li>
        {/each}
      </ul>
    </section>
    <MoveLog {lines} limit={5} />
  </aside>
</div>

<style>
  .layout {
    /* Thirteen rows, the numbers and the frame fit under the lid without scrolling. */
    --row: clamp(24px, calc((100dvh - 236px) / 14), 68px);
    display: grid; grid-template-columns: minmax(0, 1fr) clamp(17rem, 22vw, 23rem); align-items: stretch; gap: clamp(14px, 1.5vw, 28px);
  }
  p, h2, h3, ul { margin: 0; }
  ul { padding: 0; list-style: none; }

  .clay { --tone: var(--color-terracotta-deep); --tone-ink: var(--color-cream); }
  .felt { --tone: var(--color-forest-deep); --tone-ink: var(--color-cream); }
  .mustard { --tone: var(--color-mustard); --tone-ink: var(--color-espresso); }
  .ink { --tone: var(--color-espresso); --tone-ink: var(--color-cream); }

  /* The short outer columns leave two corners of sky: the call on the left, the dice on the right. */
  .scene { position: relative; width: 100%; container-type: inline-size; }
  .call { position: absolute; top: 0; left: 0; width: 35cqi; }
  h2 { font: 900 clamp(1.8rem, min(4.4cqi, 6.4dvh), 4rem)/1 var(--font-heading); letter-spacing: -0.02em; overflow-wrap: anywhere;
    display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; padding-bottom: .08em; }
  .call p { width: 26cqi; margin-top: .4em; font-size: clamp(1.05rem, 2cqi, 1.7rem); font-weight: 700; line-height: 1.2; }

  .roll { position: absolute; top: 0; right: 0; width: 26.5cqi; display: grid; justify-items: stretch; gap: calc(var(--row) * .28);
    --die-size: min(5.9cqi, calc(var(--row) * 1.4)); --dice-gap: .8cqi; }
  .pairings { display: grid; gap: calc(var(--row) * .14); }
  .pairings li { display: flex; align-items: center; justify-content: space-between; gap: .6cqi; box-sizing: border-box; min-height: calc(var(--row) * 1.02);
    padding: 2px .9cqi; border: 2px solid var(--color-espresso); border-radius: 12px; background: var(--color-cream); color: var(--color-espresso);
    --die-size: min(2.3cqi, calc(var(--row) * .6)); }
  .pairs { display: flex; flex: none; gap: .7cqi; }
  .pair { display: flex; gap: 2px; }
  .pairings strong { font: 900 clamp(.95rem, 1.9cqi, 1.6rem)/1 var(--font-heading); text-align: right; font-variant-numeric: tabular-nums; }
  .pairings .unusable { background: transparent; border-color: var(--surface-muted); color: var(--color-cream); }
  .unusable strong { font-size: clamp(.85rem, 1.35cqi, 1.15rem); font-weight: 800; }
  .unusable .pairs { opacity: .6; }
  .after { text-align: center; font-size: clamp(1.05rem, 1.8cqi, 1.5rem); font-weight: 700; line-height: 1.35; }

  /* The board sets the height; the rail fits beside it. */
  aside { height: 0; min-height: 100%; overflow: hidden; display: grid; grid-template-rows: auto minmax(0, 1fr); gap: clamp(18px, 2vw, 28px); min-width: 0; box-sizing: border-box; padding: clamp(14px, 1.3vw, 22px);
    border: 2.5px solid var(--color-espresso); border-radius: 18px; background: var(--color-linen); color: var(--color-espresso); }
  /* Moves that don't fit whole wrap into a second column, out of sight, rather than being cut in half. */
  aside > :global(.log) { grid-template-rows: auto minmax(0, 1fr); }
  aside > :global(.log ol) { display: flex; flex-flow: column wrap; align-content: flex-start; overflow: hidden; }
  aside > :global(.log li) { box-sizing: border-box; width: 100%; }
  .goal { display: grid; gap: 10px; }
  h3 { font: 900 clamp(1.3rem, 1.8vw, 2rem)/1.1 var(--font-heading); }
  .goal ul { display: grid; gap: 6px; }
  .goal li { display: flex; align-items: center; gap: 8px; padding: 7px 8px; border: 2px solid transparent; border-radius: 14px; font-size: clamp(1rem, 1.25vw, 1.4rem); }
  .goal li:is(.active, .winner) { border-color: var(--color-espresso); background: var(--color-mustard-tint); }
  .who { display: grid; flex: 1; min-width: 0; }
  .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--font-heading); font-weight: 900; }
  .note { font-size: .78em; font-weight: 600; color: var(--color-ink-muted); }
  .active .note, .winner .note { color: var(--color-espresso); }
  .slots { display: flex; flex: none; gap: 4px; }
  .slot { display: grid; place-items: center; box-sizing: border-box; width: 1.75em; height: 1.95em; border: 2px dashed var(--color-ink-muted); border-radius: 5px;
    font: 900 .95em/1 var(--font-heading); font-variant-numeric: tabular-nums; }
  .slot:not(:empty) { border: 2px solid var(--color-espresso); background: var(--tone); color: var(--tone-ink); }

  @media (max-width: 900px) {
    .layout { grid-template-columns: minmax(0, 1fr); --row: clamp(22px, 4.4vw, 38px); }
    .scene { display: grid; gap: 16px; }
    aside { height: auto; min-height: 0; }
    .call, .roll { position: static; width: auto; text-align: center; }
    .call p { width: auto; }
    .roll { --die-size: 46px; --dice-gap: 8px; }
    .pairings { width: min(100%, 380px); justify-self: center; }
    .pairings li { --die-size: 22px; padding-inline: 10px; gap: 10px; }
    .pairs { gap: 8px; }
  }
</style>
