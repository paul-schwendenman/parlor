<script lang="ts">
  import { tick } from 'svelte';
  import type { GameSocket } from '@parlor/multiplayer/client';
  import { Button, CardBoard, DiceTray, Felt, GameOver, PipDie, SeatChip, TurnBanner, seatTone } from '@parlor/ui';
  import ColumnBoard from './ColumnBoard.svelte';
  import { bustReveal } from './reveal.svelte.js';
  import {
    COLUMNS, HEIGHT, list, MAX_RUNNERS, moveKey, moveLabel, spaces, spacesAtRisk, tryPlace, type Move, type PairingOption,
  } from './rules.js';
  import type { CantStopAction, CantStopEvent, CantStopView } from './types.js';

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
  const bust = bustReveal(() => view);
  /** A bust or claim of yours is on show: still your moment, with nothing to press. */
  let showing = $derived(view.activePlayerId === playerId && (view.phase === 'busted' || view.phase === 'claimed'));
  let choosing = $derived(mine && view.phase === 'choosing');

  /** One tile per different pair of totals: two ways to make 6 and 8 are the same move. */
  let options = $derived.by(() => {
    if (bust.landing) return [];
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
    // A keyboard left at the dock when the last turn ended picks up where it was.
    if (mine && document.activeElement === controls) void focusNext();
  });

  let title = $derived.by(() => {
    const you = view.activePlayerId === playerId;
    const who = you ? 'You' : active?.name;
    if (bust.busted) return `${who} busted!`;
    if (view.phase === 'claimed') return `${who} claimed ${list(claimed)}!`;
    return you ? 'Your turn' : `${active?.name}’s turn`;
  });
  let claimed = $derived.by(() => {
    const event = view.log.at(-1);
    return event?.kind === 'stop' ? event.claimed : [];
  });
  let newcomer = $derived(!!active && !active.busts && !active.claimed.length && !Object.keys(active.markers).length);
  let detail = $derived.by(() => {
    if (bust.landing) return 'Rolling…';
    if (bust.busted) return atRisk ? `${spaces(atRisk)} lost.` : 'Nothing to lose this time.';
    if (view.phase === 'claimed') {
      const count = active?.claimed.length ?? 0;
      return count >= view.goal ? `That makes ${view.goal}!` : `${count} of ${view.goal} columns`;
    }
    if (!mine) return atRisk ? `${spaces(atRisk)} at risk` : 'Starting a climb';
    if (view.phase === 'first-roll') return newcomer ? 'Roll four dice, then pair them up to climb.' : 'Roll to start your turn.';
    if (view.phase === 'choosing') return moves.length === 1 ? 'Only one move fits.' : 'Each pair’s total climbs that column.';
    if (view.certainBust) return 'Every runner is at the top, so stop.';
    if (view.stopWins) return 'Stop now to win!';
    return topped.length ? `Stop now to claim ${list(topped)}.` : 'Roll again, or stop and keep your climb?';
  });

  function tell(event: CantStopEvent) {
    const name = event.playerId === playerId ? 'You' : view.players.find(({ id }) => id === event.playerId)?.name ?? 'Someone';
    if (event.kind === 'bust') return `${name} busted${event.lost ? ` and lost ${spaces(event.lost)}` : ''}.`;
    const others = event.moved.filter((column) => !event.claimed.includes(column));
    if (!event.claimed.length) return `${name} moved up ${list(event.moved)}.`;
    return `${name} claimed ${list(event.claimed)}${others.length ? ` and moved up ${list(others)}` : ''}.`;
  }

  /** What the dock says when there is nothing to pick: how the last turn or move went. */
  let story = $derived.by(() => {
    if (bust.landing) return '';
    if (view.phase === 'deciding' && view.lastMove) return `${mine ? 'You' : active?.name} moved ${moveLabel(view.lastMove)}.`;
    const event = view.log.at(-1);
    return event ? tell(event) : `First to claim ${view.goal} columns wins.`;
  });

  // Read aloud, not printed. Other players' rolls stay quiet: the banner already speaks each time.
  let spoken = $derived.by(() => {
    if (view.phase === 'first-roll') return story;
    if (!mine) return undefined;
    if (view.phase === 'deciding') return `${story} ${spaces(atRisk)} at risk, ${left}.`;
    if (liftedMove && preview && moves.length > 1) {
      return `${[...new Set(liftedMove)].map((column) => `Column ${column} to space ${preview[column]} of ${HEIGHT[column]}`).join(', ')}.`;
    }
    return view.dice ? `You rolled ${list(view.dice)}. Moves: ${moves.map(moveLabel).join('; ')}.` : undefined;
  });
  let left = $derived(`${runnersLeft} ${runnersLeft === 1 ? 'runner' : 'runners'} left`);
  let claims = $derived(list(topped).replace(' and ', ' & '));
  let banked = $derived(atRisk - topped.reduce((sum, column) => sum + HEIGHT[column] - (active?.markers[column] ?? 0), 0));

  /** Taps that keep coming keep being ignored until they pause. */
  function settling() {
    const now = performance.now();
    if (now >= settledAt) return false;
    settledAt = Math.max(settledAt, now + 400);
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
      await focusNext();
    }
  }

  async function focusNext() {
    await tick();
    const next = controls?.querySelector<HTMLElement>('.moves button, .confirm button:not(:disabled)') ?? controls;
    next?.focus({ preventScroll: true });
  }

  function lift(move: Move, event: MouseEvent) {
    lifted = moveKey(move);
    // Picked from a keyboard (no pointer clicks to count): go straight to the button that confirms it.
    if (event.detail === 0) void tick().then(() => controls?.querySelector<HTMLElement>('.confirm button')?.focus({ preventScroll: true }));
  }

  /** A held Enter repeats its click: one press must not pick a move, make it and roll again. */
  function ignoreRepeat(event: KeyboardEvent) {
    if (event.repeat && event.key === 'Enter') event.preventDefault();
  }

  function pairLabel({ pairs, sums }: PairingOption, index: number) {
    const [a, b] = pairs[index];
    return `${view.dice?.[a]} and ${view.dice?.[b]} make ${sums[index]}`;
  }

  function optionLabel(option: PairingOption) {
    return `${pairLabel(option, 0)}, ${pairLabel(option, 1)}${option.reason ? `. ${option.reason}` : ''}`;
  }
</script>

{#snippet pairOf(option: PairingOption, index: number)}
  <span class="pair" class:spare-pair={!option.fits[index]} aria-hidden="true">
    <span class="two">{#each option.pairs[index] as die (die)}<PipDie value={view.dice?.[die] ?? 1} />{/each}</span>
    <strong>{option.sums[index]}</strong>
  </span>
{/snippet}

{#snippet pairs(option: PairingOption)}
  <span class="pairs">{@render pairOf(option, 0)}{@render pairOf(option, 1)}</span>
  {#if option.reason}<span class="reason" aria-hidden="true">{option.reason}</span>{/if}
{/snippet}

<div class="room">
  <CardBoard label="Can't Stop game" wide>
    {#if view.phase === 'game-over'}
      <div class="finish">
        <GameOver headline={standings[0].you ? 'You win!' : `${standings[0].name} wins!`}
          detail={`Claimed ${list(standings[0].claimed)}.${isHost ? '' : ' The host can start another game.'}`}
          {standings} onplayagain={isHost ? () => socket.emit('lobby:restartGame') : undefined}
          onlobby={isHost ? () => socket.emit('lobby:resetGame') : undefined} />
        <div class="final">
          <Felt label="Final board"><div class="scene"><ColumnBoard {view} /></div></Felt>
        </div>
      </div>
    {:else}
      <div class="game">
        <div class="head"><TurnBanner mine={mine || showing} {title} {detail} {spoken} /></div>
        <ul class="seats" class:many={view.players.length > 2} aria-label={`Players, first to ${view.goal} columns`}>
          {#each view.players as player (player.id)}
            <li><SeatChip wide name={player.name} seat={player.seat} bot={player.bot} you={player.id === playerId}
              connected={player.connected} active={player.id === view.activePlayerId}
              stat={`${player.claimed.length} of ${view.goal} columns`}>
              <!-- Every bot's avatar is ink; the dot is the colour of its pieces. -->
              {#if player.bot}<i class="dot {seatTone(player.seat)}" aria-hidden="true"></i>{/if}
              {player.claimed.length}/{view.goal}</SeatChip></li>
          {/each}
        </ul>

        <div class="peak">
          <Felt label="Board">
            <div class="scene">
              <p class="spare">
                <span class="pieces" aria-hidden="true">
                  {#each { length: MAX_RUNNERS }, index}<i class="piece" class:used={index >= runnersLeft}></i>{/each}
                </span>
                {left}
              </p>
              <div class="dice">
                <DiceTray dice={view.dice ?? []} count={4} rollId={view.rollId} rolledAt={Array(4).fill(view.rollId)} />
              </div>
              <ColumnBoard {view} {preview} />
            </div>
          </Felt>
        </div>

        <div class="dock">
          <Felt label={mine ? 'Your move' : 'This turn'}>
            <!-- Not a control itself: it only filters key repeats from the buttons inside. -->
            <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
            <div class="controls" bind:this={controls} tabindex="-1" role="group" aria-label="Turn controls" onkeydown={ignoreRepeat}>
              {#if error}<p class="error" role="alert">{error}</p>{/if}
              <div class="offer">
                {#if options.length}
                  <ul class="moves" aria-label="Pairings">
                    {#each options as option (moveKey(option.sums))}
                      <li class:unusable={!option.moves.length}>
                        {#if choosing && option.moves.length === 1}
                          {@const move = option.moves[0]}
                          <button type="button" class="tile" aria-pressed={lifted === moveKey(move)} onclick={(event) => lift(move, event)}
                            aria-label={`${moveLabel(move)}: ${optionLabel(option)}`}>{@render pairs(option)}</button>
                        {:else if option.moves.length === 2}
                          <!-- One runner left: this pairing is one total or the other. -->
                          <div class="either">
                            {#each option.sums as sum, index (sum)}
                              {@const move = option.moves.find(([column]) => column === sum)!}
                              {#if index}<span class="or">or</span>{/if}
                              {#if choosing}
                                <button type="button" class="tile" aria-pressed={lifted === moveKey(move)} onclick={(event) => lift(move, event)}
                                  aria-label={`Only ${sum}: ${pairLabel(option, index)}`}>{@render pairOf(option, index)}</button>
                              {:else}
                                <div class="tile">{@render pairOf(option, index)}<span class="sr-only">{pairLabel(option, index)}</span></div>
                              {/if}
                            {/each}
                          </div>
                        {:else}
                          <div class="tile">{@render pairs(option)}<span class="sr-only">{optionLabel(option)}</span></div>
                        {/if}
                      </li>
                    {/each}
                  </ul>
                {:else}
                  <p class="story">{story}</p>
                {/if}
              </div>

              {#if mine}
                <!-- Stop always sits on the left and the next step on the right, so neither turns into the other. -->
                {@const calm = topped.length > 0 && view.phase === 'deciding'}
                <div class="actions">
                  <div>
                    <Button shout={calm} variant={calm ? 'primary' : 'secondary'}
                      disabled={pending || !view.canStop} onclick={() => send({ type: 'stop' })}>
                      Stop
                      {#if view.phase === 'deciding'}
                        <small>{topped.length ? `Claim ${claims}${banked ? `, bank ${banked}` : ''}` : `Bank ${spaces(atRisk)}`}</small>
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

        {#if view.log.length}
          <section class="turns" aria-labelledby="turns-title">
            <h2 id="turns-title">Latest turns</h2>
            <ol>
              {#each view.log.slice(-5).reverse() as event (event.seq)}
                <li><i class="dot {seatTone(view.players.find(({ id }) => id === event.playerId)?.seat ?? 0)}" aria-hidden="true"></i>{tell(event)}</li>
              {/each}
            </ol>
          </section>
        {/if}
      </div>
    {/if}
  </CardBoard>
</div>

<style>
  .game { --row: clamp(14px, calc((100dvh - 514px) / 14), 27px); display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }
  p, ul, ol, h2 { margin: 0; }
  ul, ol { padding: 0; list-style: none; }
  .seats { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
  .seats li { min-width: 0; }
  /* The cream ring keeps a green dot visible on the active player's green chip. */
  .dot { display: inline-block; flex: none; box-sizing: border-box; width: 12px; height: 12px; border-radius: 50%; border: 1.5px solid var(--color-espresso); outline: 1.5px solid var(--color-cream); }
  .clay { background: var(--color-terracotta-deep, #a9532d); }
  .felt { background: var(--color-forest-deep, #2f5a3e); }
  .mustard { background: var(--color-mustard, #d4a843); }
  .ink { background: var(--color-espresso, #3b2f2f); }

  /* Felt pads for cards; this board wants the width. */
  .scene { position: relative; width: 100%; margin: -12px -8px -10px; container-type: inline-size; }
  /* The peak leaves two corners free: spare runners on the left, dice on the right. */
  .spare { position: absolute; top: 0; left: 0; display: grid; gap: 4px; font-size: .875rem; font-weight: 700; }
  .pieces { display: flex; gap: 4px; }
  .piece { box-sizing: border-box; width: 18px; height: 18px; border: 2.5px solid var(--color-espresso); border-radius: 50%; background: var(--color-cream); }
  .piece.used { background: transparent; border: 2px dashed var(--surface-muted); }
  .dice { position: absolute; top: 0; right: 0; --die-size: min(calc(var(--row) * 1.8), 15cqi); --dice-gap: 6px; width: calc(var(--die-size) * 2 + 7px); }
  .finish { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
  .final { --row: 18px; width: 100%; max-width: 480px; margin: 0 auto; }

  .dock { position: sticky; bottom: max(8px, env(safe-area-inset-bottom)); z-index: 1; }
  .controls { display: grid; gap: 10px; width: 100%; margin: -12px -4px -6px; border-radius: 12px; outline-offset: 4px; }
  /* One height through every phase, so the buttons below never move. */
  .offer { --tile: 92px; container-type: inline-size; display: grid; align-items: center; min-height: var(--tile); }
  .story { text-align: center; font-weight: 700; font-size: 1.0625rem; text-wrap: balance; }
  .error { padding: 8px 12px; border: 2px solid var(--color-espresso); border-radius: 12px; background: var(--color-cream); color: var(--color-danger); font-weight: 700; text-align: center; }

  .moves { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 6px; }
  .moves li { display: grid; min-width: 0; }
  .tile { box-sizing: border-box; display: grid; justify-items: center; align-content: center; gap: 3px; width: 100%; min-width: 0; min-height: var(--tile); padding: 3px;
    border: 2px solid var(--color-espresso); border-radius: 14px; background: var(--color-paper); color: var(--color-espresso); font: inherit; }
  button.tile { cursor: pointer; transition: background .15s ease, transform .1s ease; }
  button.tile:active { transform: scale(.98); }
  .tile[aria-pressed='true'] { background: var(--color-mustard); box-shadow: 0 0 0 2px var(--color-cream); }
  .pairs { display: flex; justify-content: center; gap: 7px; }
  .pair { display: grid; justify-items: center; gap: 3px; --die-size: min(22px, 5.6cqi); }
  .two { display: flex; gap: 1px; }
  .pair strong { font: 900 1.375rem/1 var(--font-heading, Nunito, sans-serif); font-variant-numeric: tabular-nums; }
  .spare-pair .two { opacity: .45; }
  .spare-pair strong { font-weight: 700; text-decoration: line-through; text-decoration-thickness: 2px; }
  .either { position: relative; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 3px; }
  .either .tile { border-radius: 14px 8px 8px 14px; }
  .either .tile:last-child { border-radius: 8px 14px 14px 8px; }
  .or { position: absolute; left: 50%; bottom: -5px; z-index: 1; translate: -50%; padding: 0 5px 1px; border: 1.5px solid var(--color-espresso); border-radius: 999px; background: var(--color-cream); color: var(--color-espresso); font-size: .75rem; font-weight: 700; line-height: 1.2; }
  .unusable .tile { background: transparent; border: 2px dashed var(--surface-muted); color: var(--color-cream); }
  .reason { font-size: .8125rem; font-weight: 600; line-height: 1.1; text-align: center; }

  .actions { display: grid; grid-template-columns: 2fr 3fr; gap: 10px; }
  .actions :global(.btn.btn) { width: 100%; min-height: 64px; padding-inline: 6px; }
  small { display: block; margin-top: 3px; font: 700 .8125rem/1.1 var(--font-body, 'DM Sans', sans-serif); letter-spacing: 0; text-transform: none; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

  .turns { display: none; }
  h2 { font: 900 1.125rem/1.1 var(--font-heading, Nunito, sans-serif); }
  .turns ol { display: grid; gap: 6px; margin-top: 8px; }
  .turns li { display: flex; align-items: baseline; gap: 9px; line-height: 1.35; }

  /* A short phone: tighten the dock before it covers the board. */
  @media (max-width: 699px) and (max-height: 740px) {
    .game { gap: 7px; }
    .offer { --tile: 84px; }
    .controls { gap: 7px; margin-block: -16px -10px; }
    .actions :global(.btn.btn) { min-height: 54px; }
  }
  /* The shortest phones: seats wait below, the board's banners already show who claimed what. */
  @media (max-width: 699px) and (max-height: 600px) { .seats { order: 1; } }

  .room { --board-max: max(880px, min(1160px, 135dvh)); }

  /* Room beside the board: it takes the full height and everything else stacks on the right. */
  @media (min-width: 700px) {
    .game { --row: clamp(14px, calc((100dvh - 150px) / 13.9), 52px); grid-template-columns: minmax(0, 1fr) clamp(320px, 38%, 410px); grid-template-rows: auto auto auto 1fr; gap: 12px 14px; align-items: start; }
    .peak { grid-column: 1; grid-row: 1 / span 4; }
    .head, .seats, .dock, .turns { grid-column: 2; }
    .dock { position: static; }
    .turns { display: block; padding: 6px 4px; }
    .piece { width: 22px; height: 22px; }
    .spare { font-size: 1rem; }
    .confirm :global(.btn.btn) { font-size: 1.0625rem; }
    .finish { grid-template-columns: minmax(0, 1fr) minmax(300px, 400px); align-items: start; }
    .final { --row: clamp(14px, calc((100dvh - 150px) / 13.9), 44px); max-width: none; order: -1; }
  }
  @media (min-width: 1100px) and (min-height: 740px) {
    .offer { --tile: 104px; }
    .pair { --die-size: min(25px, 6.4cqi); }
    .pair strong { font-size: 1.625rem; }
  }
  /* Tall enough to give every player a full row. */
  @media (min-width: 700px) and (min-height: 740px) { .seats { grid-template-columns: minmax(0, 1fr); } }
  /* A phone on its side. */
  @media (min-width: 700px) and (max-height: 560px) {
    .game { gap: 8px 12px; --row: clamp(12px, calc((100dvh - 136px) / 13.9), 52px); }
    .piece { width: 16px; height: 16px; }
    .spare { font-size: .8125rem; }
    .offer { --tile: 84px; }
    .controls { gap: 7px; margin-block: -16px -11px; }
    .actions :global(.btn.btn) { min-height: 52px; }
    .dock { grid-row: 2; }
    .head :global(.turn) { min-height: 0; padding-block: 6px; }
    /* One line for everyone. With three or four, the avatar stands for the name. */
    .seats { grid-row: 3; grid-template-columns: none; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); }
    .many :global(.name), .many :global(.meta) { display: none; }
    .many :global(.seat) { gap: 5px; padding-right: 8px; }
    .many li { position: relative; }
    .many .dot { position: absolute; left: 28px; bottom: 4px; width: 14px; height: 14px; }
    .turns { display: none; }
  }
  @media (prefers-reduced-motion: reduce) { button.tile { transition: none; } }
</style>
