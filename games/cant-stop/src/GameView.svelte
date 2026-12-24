<script lang="ts">
  import { tick } from 'svelte';
  import type { GameSocket } from '@parlor/multiplayer/client';
  import { Button, CardBoard, DiceTray, Felt, GameOver, PipDie, SeatChip, TurnBanner, seatTone } from '@parlor/ui';
  import ColumnBoard from './ColumnBoard.svelte';
  import {
    COLUMNS, HEIGHT, list, MAX_RUNNERS, moveKey, moveLabel, spaces, spacesAtRisk, tryPlace, type Move, type PairingOption,
  } from './rules.js';
  import type { CantStopAction, CantStopView } from './types.js';

  let { view, socket, playerId, isHost }: {
    view: CantStopView; socket: GameSocket<'cant-stop'>; playerId: string; isHost: boolean;
  } = $props();

  /** After your own action changes the buttons, a tap still landing from it does nothing. */
  const SETTLE_MS = 500;

  let pending = $state(false);
  let error = $state('');
  let lifted = $state<string | null>(null);
  let controls = $state<HTMLElement>();
  let settledAt = 0;

  let active = $derived(view.players.find(({ id }) => id === view.activePlayerId));
  let mine = $derived(view.canAct);
  let choosing = $derived(mine && view.phase === 'choosing');

  /** One tile per different pair of totals: two ways to make 6 and 8 are the same move. */
  let options = $derived.by(() => {
    const seen: string[] = [];
    return (view.pairings ?? []).filter(({ sums }) => {
      const key = moveKey([...sums].sort((a, b) => a - b));
      return !seen.includes(key) && seen.push(key);
    });
  });
  let moves = $derived(options.flatMap((option) => option.moves));
  let liftedMove = $derived(choosing ? moves.find((move) => moveKey(move) === lifted) ?? null : null);
  let preview = $derived(liftedMove && active
    ? tryPlace(liftedMove, { runners: view.runners, markers: active.markers, claimed: view.claimedBy }) : null);

  let atRisk = $derived(active ? spacesAtRisk({ runners: view.runners, markers: active.markers }) : 0);
  let runnersLeft = $derived(MAX_RUNNERS - Object.keys(preview ?? view.runners).length);
  let topped = $derived(COLUMNS.filter((column) => view.runners[column] === HEIGHT[column]));

  let progress = (markers: CantStopView['players'][number]['markers']) =>
    COLUMNS.reduce((sum, column) => sum + (markers[column] ?? 0) / HEIGHT[column], 0);
  let standings = $derived(view.players.map((player) => ({
    ...player, you: player.id === playerId, winner: view.winnerId === player.id,
    place: player.id === view.winnerId ? 1 : 1 + view.players.filter((other) => other.id === view.winnerId ||
      other.claimed.length > player.claimed.length ||
      (other.claimed.length === player.claimed.length && progress(other.markers) > progress(player.markers))).length,
    detail: `${player.claimed.length} ${player.claimed.length === 1 ? 'column' : 'columns'}`,
  })).sort((a, b) => a.place - b.place));

  // A primitive key, so a fresh view object alone does not clear a selection.
  let turnKey = $derived(`${view.turn}|${view.rollId}|${view.phase}`);
  $effect(() => {
    void turnKey;
    // With nothing to choose between, the move is ready to confirm.
    lifted = moves.length === 1 ? moveKey(moves[0]) : null;
  });

  let title = $derived(view.phase === 'busted' ? `${mineBust() ? 'You' : active?.name} busted!` : mine ? 'Your turn' : `${active?.name}’s turn`);
  let detail = $derived.by(() => {
    if (view.phase === 'busted') return atRisk ? `${spaces(atRisk)} lost.` : 'Nothing to lose this time.';
    if (view.phase === 'first-roll') return mine ? 'Roll to start your turn.' : 'About to roll';
    if (view.phase === 'choosing') {
      if (!mine) return 'Choosing a move…';
      return moves.length === 1 ? 'Only one move fits.' : 'Pick which columns to climb.';
    }
    if (!mine) return `${spaces(atRisk)} at risk`;
    if (view.certainBust) return 'Every runner is at the top. Rolling will bust.';
    return view.stopWins ? 'Stop now to win!' : 'Roll again, or stop and keep your climb?';
  });

  /** How the last turn ended, for anyone who looked away. */
  let lastTurn = $derived.by(() => {
    const event = view.log.at(-1);
    if (!event) return `First to claim ${view.goal} columns wins.`;
    const name = event.playerId === playerId ? 'You' : view.players.find(({ id }) => id === event.playerId)?.name ?? 'Someone';
    if (event.kind === 'bust') return `${name} busted${event.lost ? ` and lost ${spaces(event.lost)}` : ''}.`;
    const others = event.moved.filter((column) => !event.claimed.includes(column));
    if (!event.claimed.length) return `${name} moved up ${list(event.moved)}.`;
    return `${name} claimed ${list(event.claimed)}${others.length ? ` and moved up ${list(others)}` : ''}.`;
  });

  let spoken = $derived.by(() => {
    if (view.phase === 'first-roll') return lastTurn;
    if (!view.dice || !view.pairings) return undefined;
    const rolled = `${mine || mineBust() ? 'You' : active?.name} rolled ${list(view.dice)}.`;
    return choosing ? `${rolled} Moves: ${moves.map(moveLabel).join('; ')}.` : rolled;
  });

  function mineBust() {
    return view.phase === 'busted' && view.activePlayerId === playerId;
  }

  /** Taps that keep coming keep being ignored until they pause. */
  function settling() {
    const now = performance.now();
    if (now >= settledAt) return false;
    settledAt = Math.max(settledAt, now + SETTLE_MS / 2);
    return true;
  }

  async function send(action: CantStopAction) {
    if (pending || settling()) return;
    pending = true;
    error = '';
    try {
      const reply = await socket.timeout(5000).emitWithAck('game:action', action);
      if (!reply.ok) error = reply.message;
    } catch {
      error = 'The table did not respond. Try again.';
    } finally {
      pending = false;
      settledAt = performance.now() + SETTLE_MS;
      // The button just used is gone or changed: keep a keyboard at the controls.
      await tick();
      const next = controls?.querySelector<HTMLElement>('.moves button, .confirm button:not(:disabled)') ?? controls;
      next?.focus({ preventScroll: true });
    }
  }

  function lift(move: Move) {
    lifted = moveKey(move);
  }

  function pairsLabel({ pairs, sums }: PairingOption) {
    return pairs.map(([a, b], index) => `${view.dice?.[a]} and ${view.dice?.[b]} make ${sums[index]}`).join(', ');
  }
</script>

{#snippet dicePairs(option: PairingOption)}
  <span class="pairs" aria-hidden="true">
    {#each option.pairs as pair, p (p)}
      <span class="pair">{#each pair as die (die)}<PipDie value={view.dice?.[die] ?? 1} />{/each}</span>
    {/each}
  </span>
{/snippet}

<CardBoard label="Can't Stop game" wide={view.phase !== 'game-over'}>
  {#if view.phase === 'game-over'}
    <GameOver headline={standings[0].you ? 'You win!' : `${standings[0].name} wins!`}
      detail={`Claimed ${list(standings[0].claimed)}.${isHost ? '' : ' The host can start another game.'}`}
      {standings} onplayagain={isHost ? () => socket.emit('lobby:restartGame') : undefined}
      onlobby={isHost ? () => socket.emit('lobby:resetGame') : undefined} />
  {:else}
    <div class="game" style:--seat-rows={view.players.length > 2 ? 2 : 1}>
      <TurnBanner mine={mine || mineBust()} {title} {detail} {spoken} />
      <ul class="seats" aria-label={`Players, first to ${view.goal} columns`}>
        {#each view.players as player (player.id)}
          <li><SeatChip name={player.name} seat={player.seat} bot={player.bot} you={player.id === playerId}
            connected={player.connected} active={player.id === view.activePlayerId}
            stat={`${player.claimed.length} of ${view.goal} columns`}><i class="dot {seatTone(player.seat)}" aria-hidden="true"></i>
            {player.claimed.length}/{view.goal}</SeatChip></li>
        {/each}
      </ul>

      <div class="table">
        <Felt label="Board">
          <div class="scene">
            <p class="spare" aria-label={`${runnersLeft} ${runnersLeft === 1 ? 'runner' : 'runners'} left`}>
              <span class="pieces" aria-hidden="true">
                {#each { length: MAX_RUNNERS }, index}<i class="piece" class:used={index >= runnersLeft}></i>{/each}
              </span>
              <span aria-hidden="true">{runnersLeft} {runnersLeft === 1 ? 'runner' : 'runners'} left</span>
            </p>
            <div class="dice">
              <DiceTray dice={view.dice ?? []} count={4} rollId={view.rollId} rolledAt={Array(4).fill(view.rollId)} />
            </div>
            <ColumnBoard {view} {preview} />
          </div>
        </Felt>

        <div class="dock">
          <Felt label="Your move">
            <div class="controls" bind:this={controls} tabindex="-1">
              {#if error}<p class="error" role="alert">{error}</p>{/if}
              <div class="offer">
                {#if options.length}
                  <ul class="moves" aria-label="Pairings">
                    {#each options as option (moveKey(option.sums))}
                      <li class:unusable={!option.moves.length}>
                        {#if choosing && option.moves.length === 1}
                          {@const move = option.moves[0]}
                          <button type="button" class="tile" aria-pressed={lifted === moveKey(move)} onclick={() => lift(move)}
                            aria-label={`${moveLabel(move)}: ${pairsLabel(option)}`}>
                            {@render dicePairs(option)}<strong>{moveLabel(move)}</strong>
                          </button>
                        {:else}
                          <div class="tile">
                            {@render dicePairs(option)}
                            <span class="sr-only">{pairsLabel(option)}</span>
                            {#if choosing && option.moves.length}
                              <span class="split">
                                {#each option.moves as move (moveKey(move))}
                                  <button type="button" aria-pressed={lifted === moveKey(move)} onclick={() => lift(move)}
                                    aria-label={`Only ${moveLabel(move)}`}>{moveLabel(move)}</button>
                                {/each}
                              </span>
                            {:else if option.moves.length}
                              <strong>{option.moves.map(moveLabel).join(' or ')}</strong>
                            {:else}
                              <span class="reason">{option.reason}</span>
                            {/if}
                          </div>
                        {/if}
                      </li>
                    {/each}
                  </ul>
                {:else}
                  <p class="story">{view.phase === 'deciding' && view.lastMove
                    ? `${mine ? 'You' : active?.name} moved ${moveLabel(view.lastMove)}.` : lastTurn}</p>
                {/if}
              </div>

              {#if mine}
                <!-- Stop always sits on the left and the next step on the right, so neither turns into the other. -->
                <div class="actions">
                  <div>
                    <Button shout={view.phase === 'deciding' && (view.stopWins || view.certainBust)}
                      variant={view.stopWins || view.certainBust ? 'primary' : 'secondary'}
                      disabled={pending || !view.canStop} onclick={() => send({ type: 'stop' })}>
                      Stop
                      {#if view.phase === 'deciding'}
                        <small>{topped.length ? `Claim ${list(topped)}` : `Bank ${spaces(atRisk)}`}</small>
                      {/if}
                    </Button>
                  </div>
                  <div class="confirm">
                    {#if view.phase === 'choosing'}
                      <Button shout={!!liftedMove} disabled={pending || !liftedMove}
                        onclick={() => liftedMove && send({ type: 'place', columns: liftedMove })}>
                        {liftedMove ? `Move ${moveLabel(liftedMove).replace(' and ', ' & ')}` : 'Pick a move'}
                      </Button>
                    {:else}
                      {@const calm = view.stopWins || view.certainBust}
                      <Button shout={!calm} variant={calm ? 'secondary' : 'primary'} disabled={pending}
                        onclick={() => send({ type: 'roll' })}>
                        Roll
                        {#if view.phase === 'deciding'}<small>{view.certainBust ? 'Certain bust' : `Risk ${spaces(atRisk)}`}</small>{/if}
                      </Button>
                    {/if}
                  </div>
                </div>
              {/if}
            </div>
          </Felt>
        </div>
      </div>
    </div>
  {/if}
</CardBoard>

<style>
  .game { --row: clamp(14px, calc((100dvh - 416px - var(--seat-rows) * 46px) / 14), 27px); display: grid; gap: 10px; }
  p, ul { margin: 0; }
  .seats { display: flex; flex-wrap: wrap; gap: 6px; justify-content: center; list-style: none; padding: 0; }
  /* The cream ring keeps a green dot visible on the active player's green chip. */
  .dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; border: 1.5px solid var(--color-espresso); outline: 1.5px solid var(--color-cream); margin-right: 2px; }
  .clay { background: var(--color-terracotta-deep, #a9532d); }
  .felt { background: var(--color-forest-deep, #2f5a3e); }
  .mustard { background: var(--color-mustard, #d4a843); }
  .ink { background: var(--color-espresso, #3b2f2f); }

  .table { display: grid; gap: 10px; min-width: 0; }
  /* Felt pads for cards; this board wants the width. */
  .scene { position: relative; width: 100%; margin: -12px -8px -10px; container-type: inline-size; }
  /* The peak leaves two corners free: spare runners on the left, dice on the right. */
  .spare { position: absolute; top: 0; left: 0; display: grid; gap: 4px; font-size: .875rem; font-weight: 700; }
  .pieces { display: flex; gap: 4px; }
  .piece { box-sizing: border-box; width: 18px; height: 18px; border: 2.5px solid var(--color-espresso); border-radius: 50%; background: var(--color-cream); }
  .piece.used { background: transparent; border: 2px dashed var(--surface-muted); }
  .dice { position: absolute; top: 0; right: 0; --die-size: min(calc(var(--row) * 1.8), 15cqi); --dice-gap: 6px; width: calc(var(--die-size) * 2 + 7px); }

  .dock { position: sticky; bottom: max(8px, env(safe-area-inset-bottom)); z-index: 1; }
  .controls { display: grid; gap: 10px; width: 100%; margin: -12px -4px -6px; outline: none; }
  /* One height through every phase, so the buttons below never move. */
  .offer { display: grid; align-items: center; min-height: 88px; }
  .story { text-align: center; font-weight: 700; font-size: 1.0625rem; text-wrap: balance; }
  .error { padding: 8px 12px; border: 2px solid var(--color-espresso); border-radius: 12px; background: var(--color-cream); color: var(--color-danger); font-weight: 700; text-align: center; }

  .moves { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 6px; list-style: none; padding: 0; }
  .moves li { display: grid; }
  .tile { box-sizing: border-box; display: grid; justify-items: center; align-content: center; gap: 6px; width: 100%; min-height: 88px; padding: 6px 4px;
    border: 2px solid var(--color-espresso); border-radius: 14px; background: var(--color-paper); color: var(--color-espresso); font: inherit; }
  .tile strong, .split button { font: 900 1.125rem/1.1 var(--font-heading, Nunito, sans-serif); font-variant-numeric: tabular-nums; }
  button { cursor: pointer; transition: background .15s ease, transform .1s ease; }
  button:active { transform: scale(.98); }
  .split { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 4px; width: 100%; }
  .split button { min-height: 46px; padding: 0; border: 2px solid var(--color-espresso); border-radius: 10px; background: var(--color-paper); color: inherit; }
  .tile[aria-pressed='true'], .split [aria-pressed='true'] { background: var(--color-mustard); box-shadow: 0 0 0 2px var(--color-cream); }
  .pairs { display: flex; gap: 6px; --die-size: min(18px, 4.6vw); }
  .pair { display: flex; gap: 1px; }
  .unusable .tile { background: transparent; border: 2px dashed var(--surface-muted); color: var(--color-cream); }
  .unusable .pairs { opacity: .6; }
  .reason { font-size: .8125rem; font-weight: 600; line-height: 1.2; text-align: center; }

  .actions { display: grid; grid-template-columns: 2fr 3fr; gap: 10px; }
  .actions :global(.btn.btn) { width: 100%; min-height: 60px; padding-inline: 6px; }
  small { display: block; margin-top: 3px; font: 700 .8125rem/1.1 var(--font-body, 'DM Sans', sans-serif); letter-spacing: 0; text-transform: none; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

  /* A short phone: tighten the dock before it covers the board. */
  @media (max-width: 759px) and (max-height: 740px) {
    .game, .table { gap: 7px; }
    .offer, .tile { min-height: 76px; }
    .controls { gap: 7px; margin-block: -16px -10px; }
    .actions :global(.btn.btn) { min-height: 52px; }
  }
  @media (min-width: 760px) {
    .game { --row: clamp(20px, calc((100dvh - 300px) / 14), 42px); gap: 14px; }
    .table { grid-template-columns: minmax(0, 1fr) 330px; align-items: start; gap: 14px; }
    .piece { width: 24px; height: 24px; }
    .spare { font-size: 1rem; }
    .dock { top: 12px; bottom: auto; }
  }
  @media (prefers-reduced-motion: reduce) { button { transition: none; } }
</style>
