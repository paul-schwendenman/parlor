<script lang="ts">
  import type { GameSocket } from '@parlor/multiplayer/client';
  import { Button, CardBoard, CharacterCard, Countdown, Felt, GameOver, SeatChip, TurnBanner } from '@parlor/ui';
  import { ACTION_INFO, CHARACTER_INFO, type Character, type CourtAction } from './rules.js';
  import type { CoupActionMsg, CoupView } from './types.js';
  import CourtMark from './CourtMark.svelte';

  let { view, socket, playerId, isHost }: {
    view: CoupView; socket: GameSocket<'coup'>; playerId: string; isHost: boolean;
  } = $props();

  let pending = $state(false);
  let error = $state('');
  let chosen = $state<CourtAction | null>(null);
  let target = $state<string | null>(null);
  let lifted = $state<number | null>(null);
  let handEl = $state<HTMLElement>();
  let keep = $state<number[]>([]);

  const charName = (character: Character) => CHARACTER_INFO[character].name;
  let name = (id: string | null) => id === playerId ? 'you' : view.players.find((player) => player.id === id)?.name ?? '';
  const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
  /** The verb form that agrees with the player: "Carol shows", "You show". */
  const verb = (id: string | null, third: string, second: string) => id === playerId ? second : third;
  const whose = (id: string | null) => id === playerId ? 'your' : `${name(id)}’s`;
  let iAmOut = $derived(!!view.players.find((player) => player.id === playerId)?.out);
  /** The character a pending challenge is about. */
  let challenged = $derived.by(() => {
    const p = view.pending;
    if (!p?.challenge) return null;
    return p.challenge.about === 'block' ? p.block?.character ?? null : p.claim;
  });
  let me = $derived(view.me);
  let option = $derived(me?.actions.find(({ action }) => action === chosen));
  let deadline = $derived(view.window?.endsInMs == null ? null : Date.now() + view.window.endsInMs);
  let mine = $derived(!!me && ((me.actions.length > 0) || !!me.respond || me.canExpose || !!me.exchangeOptions));
  let standings = $derived(view.players.map((player) => ({
    ...player, you: player.id === playerId, winner: player.id === view.winnerId,
    place: player.id === view.winnerId ? 1 : 1 + view.outOrder.length - view.outOrder.indexOf(player.id),
    detail: player.id === view.winnerId ? `${player.hiddenCount} ${player.hiddenCount === 1 ? 'card' : 'cards'} left` : 'Out',
  })).sort((a, b) => a.place - b.place));

  let turnKey = $derived(`${view.phase}|${view.turnNumber}|${view.window?.id ?? ''}|${view.awaitingId}`);
  $effect(() => {
    void turnKey;
    chosen = null;
    target = null;
    lifted = null;
    keep = [];
  });

  let claimLine = $derived.by(() => {
    const p = view.pending;
    if (!p) return '';
    const who = cap(name(view.actorId));
    const on = p.targetId ? ` on ${name(p.targetId)}` : '';
    return `${who} ${p.claim ? `${view.actorId === playerId ? 'claim' : 'claims'} the ${charName(p.claim)}: ` : view.actorId === playerId ? 'take ' : 'takes '}${ACTION_INFO[p.action].name}${on}`;
  });

  let title = $derived.by(() => {
    const p = view.pending;
    if (view.phase === 'choose-action') return view.actorId === playerId ? 'Your turn' : `${name(view.actorId)}’s turn`;
    if (view.phase === 'reveal' && view.reveal) {
      const { claimantId, claim, proved } = view.reveal;
      return `${cap(name(claimantId))} ${proved ? verb(claimantId, 'shows', 'show') : 'can’t show'} the ${charName(claim)}`;
    }
    if (view.phase === 'answer-challenge' && p?.challenge) {
      const { challengerId, claimantId } = p.challenge;
      return `${cap(name(challengerId))} ${verb(challengerId, 'challenges', 'challenge')} ${name(claimantId)}`;
    }
    if (view.phase === 'expose') return view.awaitingId === playerId ? 'You lose a card' : `${cap(name(view.awaitingId))} ${verb(view.awaitingId, 'is', 'are')} losing a card`;
    if (view.phase === 'exchange') return view.awaitingId === playerId ? 'Choose cards to keep' : `${cap(name(view.awaitingId))} is exchanging`;
    if (view.phase === 'block' && p) return me?.respond ? `${claimLine}. Block?` : claimLine;
    if (view.phase === 'challenge-block' && p?.block) return `${cap(name(p.block.blockerId))} ${p.block.blockerId === playerId ? 'block' : 'blocks'} as ${charName(p.block.character)}`;
    return claimLine;
  });

  let detail = $derived.by(() => {
    if (me?.mustCoup) return 'With 10 or more coins you have to Coup.';
    if (view.phase === 'choose-action' && view.actorId === playerId) {
      if (!option) return 'Pick an action.';
      if (option.targets.length && !target) return `Pick who to ${ACTION_INFO[option.action].name.toLowerCase()}.`;
      return `${ACTION_INFO[option.action].effect}.${option.bluff ? ' This is a bluff.' : ''}`;
    }
    if (me?.respond) return me.respond.challenge ? 'Challenge or let it go.' : 'Block or let it go.';
    if (view.window) {
      const waiting = view.window.eligibleIds.filter((id) => !view.window!.passedIds.includes(id));
      return waiting.length ? `Waiting for ${waiting.map(name).join(', ')}.` : undefined;
    }
    const p = view.pending;
    if (view.phase === 'answer-challenge' && p?.challenge && challenged) {
      const { challengerId, claimantId } = p.challenge;
      if (claimantId !== playerId) return `Does ${name(claimantId)} have the ${charName(challenged)}?`;
      return me?.canProve
        ? `Show the ${charName(challenged)} and ${name(challengerId)} loses a card. Or give up a card.`
        : `You don’t have the ${charName(challenged)}. Pick a card to give up.`;
    }
    if (view.phase === 'reveal' && view.reveal) {
      const { claimantId, proved } = view.reveal;
      if (proved && p?.challenge) {
        const loser = p.challenge.challengerId;
        return `${cap(name(loser))} ${verb(loser, 'was', 'were')} wrong and ${verb(loser, 'loses', 'lose')} a card.`;
      }
      const off = p?.challenge?.about === 'block' ? 'the block fails' : p ? `the ${ACTION_INFO[p.action].name} is off` : '';
      return `It was a bluff: ${name(claimantId)} ${verb(claimantId, 'loses', 'lose')} a card${off ? ` and ${off}` : ''}.`;
    }
    if (view.phase === 'expose') {
      const reason = view.loseReason === 'challenge' && p?.challenge && challenged
        ? `${cap(name(p.challenge.claimantId))} had the ${charName(challenged)}.`
        : view.loseReason === 'coup' ? `${cap(name(view.actorId))} ${verb(view.actorId, 'stages', 'stage')} a Coup on ${name(view.awaitingId)}.`
        : view.loseReason === 'assassinate' ? `${cap(whose(view.actorId))} Assassin gets through.` : '';
      return view.awaitingId === playerId ? `${reason} Pick a card to give up. Everyone will see it.`.trim() : reason || undefined;
    }
    if (view.phase === 'exchange' && me?.exchangeOptions) return `Tap ${me.keepCount} ${me.keepCount === 1 ? 'card' : 'cards'} to keep.`;
    return view.log.at(-1)?.text;
  });

  async function send(action: CoupActionMsg) {
    if (pending) return;
    pending = true;
    error = '';
    try {
      const reply = await socket.timeout(5000).emitWithAck('game:action', action);
      if (!reply.ok) error = reply.message;
    } catch {
      error = 'The table did not respond. Try again.';
    } finally {
      pending = false;
    }
  }

  function pickAction(action: CourtAction) {
    chosen = chosen === action ? null : action;
    target = null;
  }

  function declare() {
    if (!option) return;
    void send(option.targets.length ? { type: 'declare', action: option.action, targetId: target! } : { type: 'declare', action: option.action });
  }

  /** Answering a challenge without the card: point at the hand. */
  function giveUp() {
    const hidden = me?.hand.flatMap((card, i) => card.exposed ? [] : [i]) ?? [];
    if (hidden.length === 1) lifted = hidden[0];
    handEl?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    handEl?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true });
  }

  function tapHand(index: number) {
    if (!me?.canExpose || me.hand[index].exposed) return;
    if (lifted === index) void send({ type: 'expose', index });
    else lifted = index;
  }
</script>

<CardBoard label="Coup game">
  {#if view.phase === 'game-over'}
    <GameOver headline={view.winnerId === playerId ? 'You win!' : `${name(view.winnerId)} wins!`}
      {standings} onplayagain={isHost ? () => socket.emit('lobby:restartGame') : undefined}
      onlobby={isHost ? () => socket.emit('lobby:resetGame') : undefined} />
  {:else}
    <TurnBanner {mine} {title} {detail} />
    <Felt label="Stage">
      <div class="stage">
        {#if view.window}
          <p class="claim">{claimLine}{view.pending?.block ? ` · blocked as ${charName(view.pending.block.character)}` : ''}</p>
          <p class="timer">
            {#if deadline !== null}<Countdown {deadline} />{/if}
            {#each view.window.passedIds as id (id)}<span class="tick">{name(id)} let it go</span>{/each}
          </p>
        {/if}
        {#if me?.respond && view.window}
          {@const windowId = view.window.id}
          <div class="actions">
            {#if me.respond.challenge}
              <Button shout disabled={pending} onclick={() => send({ type: 'challenge', windowId })}>Challenge</Button>
            {/if}
            {#each me.respond.blocks as block (block.character)}
              <Button disabled={pending} onclick={() => send({ type: 'block', windowId, character: block.character })}>
                Block as {charName(block.character)}{block.bluff ? ' (bluff)' : ''}
              </Button>
            {/each}
            <Button variant="secondary" disabled={pending} onclick={() => send({ type: 'pass', windowId })}>Let it go</Button>
          </div>
        {:else if me?.actions.length}
          <div class="picker" role="group" aria-label="Actions">
            {#each me.actions as action (action.action)}
              <Button variant="secondary" pressed={chosen === action.action} disabled={pending} onclick={() => pickAction(action.action)}>
                {ACTION_INFO[action.action].name}{action.cost ? ` · ${action.cost}` : ''}{action.bluff ? ' · bluff' : ''}
              </Button>
            {/each}
          </div>
          {#if option && (!option.targets.length || target)}
            <Button shout disabled={pending} onclick={declare}>
              {target ? `${option.action === 'steal' ? 'Steal from' : ACTION_INFO[option.action].name} ${name(target)}` : `${ACTION_INFO[option.action].name}: ${ACTION_INFO[option.action].effect.toLowerCase()}`}
            </Button>
          {/if}
        {:else if view.reveal}
          <div class="reveal">
            {#if view.reveal.shown}{@const shown = view.reveal.shown}
              <CharacterCard name={charName(shown)}>{#snippet mark()}<CourtMark character={shown} />{/snippet}</CharacterCard>
            {/if}
          </div>
        {:else if me?.exchangeOptions}
          <div class="row" role="group" aria-label="Cards to keep">
            {#each me.exchangeOptions as character, i (i)}
              <CharacterCard name={charName(character)} effect={CHARACTER_INFO[character].ability}
                playable={!pending} selected={keep.includes(i)}
                onclick={() => (keep = keep.includes(i) ? keep.filter((at) => at !== i) : [...keep, i].slice(-me.keepCount))}>
                {#snippet mark()}<CourtMark {character} />{/snippet}
              </CharacterCard>
            {/each}
          </div>
          {#if keep.length === me.keepCount}
            <Button shout disabled={pending} onclick={() => send({ type: 'keep', indices: [...keep] })}>Keep these</Button>
          {/if}
        {/if}
        {#if view.phase === 'answer-challenge' && view.awaitingId === playerId && me?.canProve && challenged}
          <div class="actions">
            <Button shout disabled={pending} onclick={() => send({ type: 'prove' })}>Show the {charName(challenged)}</Button>
            <Button variant="secondary" disabled={pending} onclick={giveUp}>Give up a card instead</Button>
          </div>
        {/if}
        <ol class="log" aria-label="Recent moves">
          {#each view.log.slice(-3) as entry (entry.id)}<li>{entry.text}</li>{/each}
        </ol>
      </div>
    </Felt>

    <ul class="seats" aria-label="Players">
      {#each view.players as player (player.id)}
        {@const pickable = !!option && option.targets.includes(player.id)}
        <li>
          <SeatChip name={player.name} seat={player.seat} bot={player.bot} connected={player.connected} you={player.id === playerId}
            active={player.id === (view.awaitingId ?? view.actorId)} out={player.out} wide targetable={pickable}
            onclick={pickable ? () => (target = player.id) : undefined}
            stat={`${player.coins} ${player.coins === 1 ? 'coin' : 'coins'}${target === player.id ? ' · target' : ''}`} />
          <span class="cards">
            {#each Array.from({ length: player.hiddenCount }) as _, i (i)}<CharacterCard faceDown />{/each}
            {#each player.exposed as character, i (i)}
              <CharacterCard compact spent label={`${charName(character)}, lost`}>{#snippet mark()}<CourtMark {character} />{/snippet}</CharacterCard>
            {/each}
          </span>
        </li>
      {/each}
    </ul>

    {#if me}
      <section class="hand" class:choose={me.canExpose && !pending} aria-label="Your cards" bind:this={handEl}>
        <div class="row">
          {#each me.hand as card, i (i)}
            <CharacterCard name={charName(card.character)} effect={CHARACTER_INFO[card.character].ability}
              spent={card.exposed} selected={lifted === i} playable={me.canExpose && !card.exposed && !pending}
              onclick={me.canExpose && !card.exposed ? () => tapHand(i) : undefined}>
              {#snippet mark()}<CourtMark character={card.character} />{/snippet}
            </CharacterCard>
          {/each}
        </div>
        {#if iAmOut}<p class="out-note">You’re out. Stay and watch who takes the court.</p>{/if}
        {#if me.canExpose && lifted !== null}
          <Button variant="danger" disabled={pending} onclick={() => send({ type: 'expose', index: lifted! })}>Lose the {charName(me.hand[lifted].character)}</Button>
        {/if}
      </section>
    {/if}
    {#if error}<p role="alert">{error}</p>{/if}
  {/if}
</CardBoard>

<style>
  .stage { width: 100%; display: grid; gap: 10px; justify-items: center; text-align: center; --card-back: var(--color-linen); }
  .stage p { margin: 0; }
  .claim { font-weight: 800; }
  .timer { display: flex; flex-wrap: wrap; gap: 6px; justify-content: center; align-items: center; font-size: .9rem; }
  .tick { padding: 1px 8px; border-radius: 999px; background: var(--color-cream); color: var(--color-espresso); }
  .actions { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; }
  .picker { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; width: 100%; max-width: 420px; }
  .reveal { --card-w: 80px; }
  .row { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; --card-w: clamp(80px, 24vw, 104px); }
  .log { list-style: none; margin: 0; padding: 0; font-size: .85rem; opacity: .85; display: grid; gap: 2px; }
  .seats { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; --card-back: var(--color-linen); }
  .seats li { display: flex; align-items: center; gap: 6px; }
  .seats li > :global(:first-child) { flex: 1; min-width: 0; }
  .cards { display: flex; gap: 3px; --card-w: 32px; }
  /* Face up already means lost in Coup, so the trail drops the strike and lets the mark fill the card. */
  .cards :global(.face.spent::after) { display: none; }
  .cards :global(.compact .corner) { font-size: calc(var(--card-w) * 0.66); }
  .hand { display: grid; justify-items: center; gap: 10px; padding-top: 12px; --card-back: var(--color-linen); }
  /* The hand is where to act: the board kit's mustard ring, as on target seats. */
  .hand.choose :global(.face.playable:not(.selected)) { outline: 3px solid var(--color-mustard, #D4A843); outline-offset: 3px; }
  .out-note { margin: 0; font-weight: 700; text-align: center; }
</style>
