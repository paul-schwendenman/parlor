<script lang="ts">
  import type { GameSocket } from '@parlor/multiplayer/client';
  import { tick } from 'svelte';
  import { Button, CardBoard, CharacterCard, Countdown, Felt, GameOver, SeatChip, TurnBanner } from '@parlor/ui';
  import { ACTION_INFO, BLOCKERS, CHARACTER_INFO, CLAIM, COST, type Character, type CourtAction } from './rules.js';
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
  let confirmEl = $state<HTMLElement>();
  let keep = $state<number[]>([]);

  const charName = (character: Character) => CHARACTER_INFO[character].name;
  let name = (id: string | null) => id === playerId ? 'you' : view.players.find((player) => player.id === id)?.name ?? '';
  const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
  /** The verb form that agrees with the player: "Carol shows", "You show". */
  const verb = (id: string | null, third: string, second: string) => id === playerId ? second : third;
  const whose = (id: string | null) => id === playerId ? 'your' : `${name(id)}’s`;
  let iAmOut = $derived(!!view.players.find((player) => player.id === playerId)?.out);
  /**
   * The claim on the table: whose, which character, and where its challenge
   * stands. It stays up from the moment it is made until the turn ends, so
   * the card everyone is arguing about never leaves the table.
   */
  let onTable = $derived.by(() => {
    const p = view.pending;
    if (!p) return null;
    if (view.window?.kind === 'challenge-block' && p.block) return { by: p.block.blockerId, character: p.block.character, status: 'open' as const };
    const c = p.challenge;
    if (c) {
      const character = c.about === 'block' ? p.block?.character : p.claim;
      if (!character) return null;
      const status = c.proved === null ? 'challenged' as const : c.proved ? 'proved' as const : 'bluff' as const;
      return { by: c.claimantId, character, status, challengerId: c.challengerId };
    }
    if (view.window && p.claim) return { by: view.actorId, character: p.claim, status: 'open' as const };
    return null;
  });
  /** The character a pending challenge is about. */
  let challenged = $derived.by(() => {
    const p = view.pending;
    if (!p?.challenge) return null;
    return p.challenge.about === 'block' ? p.block?.character ?? null : p.claim;
  });
  let me = $derived(view.me);
  let option = $derived(me?.actions.find(({ action }) => action === chosen));
  /**
   * The menu in Coup's own two kinds: what anyone may do, and what you may
   * do by claiming a character. Each claim names its character, and actions
   * you can't afford stay, greyed, saying what they cost.
   */
  const MENU: { label: string; actions: CourtAction[] }[] = [
    { label: 'Anyone', actions: ['income', 'foreign-aid', 'coup'] },
    { label: 'Claim a character', actions: ['tax', 'steal', 'exchange', 'assassinate'] },
  ];
  let menu = $derived.by(() => {
    if (!me?.actions.length) return [];
    return MENU.map((group) => ({
      label: group.label,
      items: group.actions.flatMap((action) => {
        const legal = me.actions.find((option) => option.action === action);
        if (me.mustCoup && !legal) return [];
        const claim = CLAIM[action] ?? null;
        const cost = COST[action] ?? 0;
        const note = !legal ? `needs ${cost} coins`
          : [claim && charName(claim), legal.cost && `pay ${legal.cost}`].filter(Boolean).join(' · ');
        return [{ action, legal, claim, bluff: !!legal?.bluff, note }];
      }),
    })).filter((group) => group.items.length);
  });
  /**
   * The target of a blockable action is asked to challenge first and only
   * offered the block once that window closes, so say so up front: "Let it
   * go" must not read as accepting the Assassin.
   */
  let blockNext = $derived.by(() => {
    const p = view.pending;
    if (view.window?.kind !== 'challenge-action' || !p || p.targetId !== playerId || !me?.respond) return null;
    const blockers = BLOCKERS[p.action];
    return blockers?.length ? blockers.map(charName).join(' or ') : null;
  });
  /** What happens when nobody steps in before the clock runs out. */
  let goesThrough = $derived.by(() => {
    const p = view.pending;
    if (!view.window || !p) return '';
    if (blockNext) return 'Your chance to block comes';
    if (view.window.kind === 'challenge-block') return 'The block stands';
    return `${cap(whose(view.actorId))} ${ACTION_INFO[p.action].name} goes through`;
  });
  let deadline = $derived(view.window?.endsInMs == null ? null : Date.now() + view.window.endsInMs);
  /*
   * The clock as a band that drains under the timer and turns clay in its last five seconds.
   * Its full length is the window as first seen, or as extended by "I need a moment".
   */
  let clock = $state(Date.now());
  let windowTotal = $state(0);
  let seenWindow = -1;
  let seenDeadline = 0;
  $effect.pre(() => {
    if (!view.window || deadline === null) return;
    if (view.window.id !== seenWindow || deadline > seenDeadline + 2000) windowTotal = deadline - Date.now();
    seenWindow = view.window.id;
    seenDeadline = deadline;
  });
  $effect(() => {
    if (deadline === null) return;
    const tick = setInterval(() => (clock = Date.now()), 200);
    return () => clearInterval(tick);
  });
  let left = $derived(deadline === null ? 0 : Math.max(0, deadline - clock));
  let fraction = $derived(windowTotal > 0 ? Math.min(1, left / windowTotal) : 0);
  let urgent = $derived(deadline !== null && left <= 5000);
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
    if (view.phase === 'exchange') {
      if (view.awaitingId !== playerId) return `${cap(name(view.awaitingId))} is exchanging`;
      return me?.keepCount === 1 ? 'Keep 1 card' : `Keep ${me?.keepCount ?? 2} cards`;
    }
    if (view.phase === 'block' && p) return claimLine;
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
    if (blockNext && onTable) {
      return `Let it go and you can block as the ${blockNext} next. Challenge only if you think ${name(onTable.by)} doesn’t have the ${charName(onTable.character)}.`;
    }
    if (me?.respond && onTable && me.respond.challenge) {
      return `If ${name(onTable.by)} ${verb(onTable.by, 'has', 'have')} the ${charName(onTable.character)}, challenging costs you a card. If not, ${verb(onTable.by, 'they lose', 'you lose')} one.`;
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
    if (view.phase === 'exchange' && me?.exchangeOptions) return `Tap ${me.keepCount === 1 ? 'the card' : `the ${me.keepCount} cards`} you want. The rest go back in the deck.`;
    // An out player already has the note under their cards; the banner doesn't repeat it from the log.
    return iAmOut ? undefined : view.log.at(-1)?.text;
  });

  const claimsLabel = (claims: CoupView['players'][number]['claims']) => claims.length
    ? `, claimed ${claims.map((c) => `${charName(c.character)}${c.count > 1 ? ` ${c.count} times` : ''}${c.disproved ? ' (caught bluffing)' : ''}`).join(', ')}`
    : '';

  function bluffLine(bluffs: number, caught: number) {
    if (!bluffs) return 'Never bluffed';
    const times = (n: number) => n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`;
    return `Bluffed ${times(bluffs)}${caught ? `, caught ${times(caught)}` : ', never caught'}`;
  }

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

  /** Picking a target moves focus on to the confirm button, wherever the seat was. */
  async function pickTarget(id: string) {
    target = id;
    await tick();
    confirmEl?.querySelector('button')?.focus();
  }

  function tapHand(index: number) {
    if (!me?.canExpose || me.hand[index].exposed) return;
    if (lifted === index) void send({ type: 'expose', index });
    else lifted = index;
  }
</script>

<CardBoard label="Coup game" wide={view.phase !== 'game-over'}>
  {#if view.phase === 'game-over'}
    <GameOver headline={view.winnerId === playerId ? 'You win!' : `${name(view.winnerId)} wins!`}
      detail={`${cap(name(view.winnerId))} ${verb(view.winnerId, 'is', 'are')} the last with a card still hidden.`}
      {standings} onplayagain={isHost ? () => socket.emit('lobby:restartGame') : undefined}
      onlobby={isHost ? () => socket.emit('lobby:resetGame') : undefined}>
      {#snippet more()}
        <section class="reveal-all" aria-labelledby="coup-hands">
          <h3 id="coup-hands">Hands on the table</h3>
          <ul>
            {#each standings as player (player.id)}
              {#if player.final}
                <li>
                  <span class="who">{player.id === playerId ? 'You' : player.name}</span>
                  <span class="final-cards">
                    {#each player.final.hand as card, i (i)}
                      <span class="final-card" class:kept={!card.exposed}>
                        <CharacterCard compact spent={card.exposed} marked={!card.exposed} label={`${charName(card.character)}${card.exposed ? ', lost' : ', kept hidden'}`}>
                          {#snippet mark()}<CourtMark character={card.character} />{/snippet}
                        </CharacterCard>
                        <span class="final-name" aria-hidden="true">{charName(card.character)}</span>
                        <span class="final-state" aria-hidden="true">{card.exposed ? 'lost' : 'kept'}</span>
                      </span>
                    {/each}
                  </span>
                  <span class="tally">{bluffLine(player.final.bluffs, player.final.caught)}</span>
                </li>
              {/if}
            {/each}
          </ul>
        </section>
      {/snippet}
    </GameOver>
  {:else}
    <div class="layout">
    <div class="main">
    <TurnBanner {mine} {title} {detail} />
    <Felt label="Stage" tone="night">
      <div class="stage">
        {#if onTable}
          {@const claimed = onTable.character}
          {@const stamp = onTable.status === 'challenged' && onTable.challengerId ? `Challenged by ${name(onTable.challengerId)}`
            : onTable.status === 'proved' ? 'Proved' : onTable.status === 'bluff' ? 'Bluff' : ''}
          <figure class="claim {onTable.status}">
            <CharacterCard name={charName(claimed)} effect={CHARACTER_INFO[claimed].ability} dimmed={onTable.status === 'bluff'}
              label={`${cap(whose(onTable.by))} claim: the ${charName(claimed)}${stamp ? `, ${stamp.toLowerCase()}` : ''}`}>
              {#snippet mark()}<CourtMark character={claimed} />{/snippet}
            </CharacterCard>
            {#if stamp}<span class="stamp" aria-hidden="true">{stamp}</span>{/if}
            <figcaption>{cap(whose(onTable.by))} claim</figcaption>
          </figure>
        {/if}
        {#if view.window}
          <p class="timer">
            {#if deadline !== null}
              <span class="goes">{goesThrough} in <Countdown {deadline} /></span>
              <span class="drain" class:urgent aria-hidden="true"><span style:transform={`scaleX(${fraction})`}></span></span>
            {/if}
            {#each view.window.passedIds as id (id)}<span class="tick">{name(id)} let it go</span>{/each}
          </p>
        {/if}
        {#if me?.respond && view.window}
          {@const windowId = view.window.id}
          <div class="actions">
            {#if me.respond.challenge}
              <Button variant="secondary" disabled={pending} onclick={() => send({ type: 'challenge', windowId })}>Challenge</Button>
            {/if}
            {#each me.respond.blocks as block (block.character)}
              <Button variant="secondary" disabled={pending} onclick={() => send({ type: 'block', windowId, character: block.character })}>
                Block as {charName(block.character)}{#if block.bluff}<span class="bluff-tag">bluff</span>{/if}
              </Button>
            {/each}
            <Button variant="secondary" disabled={pending} onclick={() => send({ type: 'pass', windowId })}>{blockNext ? 'Let it go, block next' : 'Let it go'}</Button>
          </div>
          {#if me.respond.canWait}
            <button type="button" class="moment" disabled={pending} onclick={() => send({ type: 'wait', windowId })}>
              <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="11" r="7" /><path d="M10 7.5V11l2.5 1.5M8 2.5h4" /></svg>
              I need a moment <span class="plus">+15 s</span>
            </button>
          {/if}
        {:else if me?.actions.length}
          <div class="menu" role="group" aria-label="Actions">
            {#each menu as group (group.label)}
              <div class="menu-group" role="group" aria-label={group.label}>
                <p class="menu-label" aria-hidden="true">{group.label}</p>
                <div class="picker">
                  {#each group.items as item (item.action)}
                    <span class="pick">
                      <Button variant="secondary" block pressed={item.legal ? chosen === item.action : undefined} disabled={pending || !item.legal}
                        onclick={() => pickAction(item.action)}>
                        <span class="act">{#if item.claim}<CourtMark character={item.claim} />{/if}{ACTION_INFO[item.action].name}</span>
                        {#if item.note || item.bluff}<span class="act-note">{item.note}{#if item.bluff}<span class="bluff-tag">bluff</span>{/if}</span>{/if}
                      </Button>
                    </span>
                  {/each}
                </div>
              </div>
            {/each}
          </div>
          {#if option && (!option.targets.length || target)}
            <div class="confirm" bind:this={confirmEl}><Button shout disabled={pending} onclick={declare}>
              {target ? `${option.action === 'steal' ? 'Steal from' : ACTION_INFO[option.action].name} ${name(target)}` : `${ACTION_INFO[option.action].name}: ${ACTION_INFO[option.action].effect.toLowerCase()}`}
            </Button></div>
          {/if}
        {:else if me?.exchangeOptions}
          <div class="keep" class:pairs={me.exchangeOptions.length === 4} role="group" aria-label="Cards to keep">
            {#each me.exchangeOptions as character, i (i)}
              {@const yours = i < me.exchangeOwn}
              <span class="option">
                <span class="origin" class:drawn={!yours} aria-hidden="true">{yours ? 'Yours' : 'Drawn'}</span>
                <CharacterCard name={charName(character)} effect={CHARACTER_INFO[character].ability}
                  label={`${charName(character)}, ${yours ? 'yours' : 'drawn'}`}
                  playable={!pending} selected={keep.includes(i)}
                  onclick={() => (keep = keep.includes(i) ? keep.filter((at) => at !== i) : [...keep, i].slice(-me.keepCount))}>
                  {#snippet mark()}<CourtMark {character} />{/snippet}
                </CharacterCard>
              </span>
            {/each}
          </div>
          {#if keep.length === me.keepCount}
            <Button shout disabled={pending} onclick={() => send({ type: 'keep', indices: [...keep] })}>{me.keepCount === 1 ? 'Keep this one' : 'Keep these two'}</Button>
          {/if}
        {/if}
        {#if view.phase === 'answer-challenge' && view.awaitingId === playerId && me?.canProve && challenged}
          <div class="actions">
            <Button shout disabled={pending} onclick={() => send({ type: 'prove' })}>Show the {charName(challenged)}</Button>
            <Button variant="secondary" disabled={pending} onclick={giveUp}>Give up a card instead</Button>
          </div>
        {/if}
        {#if !onTable && !view.window && !me?.actions.length && !me?.exchangeOptions}
          <div class="court" role="img" aria-label={`Court deck, ${view.deckCount} cards`}>
            <span class="pile" aria-hidden="true">
              {#each [0, 1, 2] as layer (layer)}<CharacterCard faceDown />{/each}
            </span>
            <span class="pile-count" aria-hidden="true">Court deck · {view.deckCount}</span>
          </div>
        {/if}
      </div>
    </Felt>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    {#if me}{@render hand(me)}{/if}
    </div>

    <aside class="side">
    <ul class="seats" aria-label="Players">
      {#each view.players as player (player.id)}
        {@const pickable = !!option && option.targets.includes(player.id)}
        <li>
          <SeatChip name={player.name} seat={player.seat} bot={player.bot} connected={player.connected} you={player.id === playerId}
            active={player.id === (view.awaitingId ?? view.actorId)} out={player.out} wide targetable={pickable}
            onclick={pickable ? () => pickTarget(player.id) : undefined}
            stat={`${player.coins} ${player.coins === 1 ? 'coin' : 'coins'}${claimsLabel(player.claims)}${target === player.id ? ', target' : ''}`}>
            {#if target === player.id}<span class="target-tag">Target</span>{/if}
            <span class="coins">
              <svg class="coin" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8.5" /><circle cx="10" cy="10" r="5" /></svg>{player.coins}
            </span>
          </SeatChip>
          <span class="cards">
            {#each Array.from({ length: player.hiddenCount }) as _, i (i)}<CharacterCard faceDown />{/each}
            {#each player.exposed as character, i (i)}
              <CharacterCard compact spent label={`${charName(character)}, lost`}>{#snippet mark()}<CourtMark {character} />{/snippet}</CharacterCard>
            {/each}
          </span>
          {#if player.claims.length}
            <span class="claims" aria-hidden="true">
              <span class="claims-label">Claimed</span>
              {#each player.claims as claim (claim.character)}
                <span class="chip" class:disproved={claim.disproved} title={charName(claim.character)}>
                  <CourtMark character={claim.character} />{#if claim.count > 1}<b>×{claim.count}</b>{/if}
                </span>
              {/each}
            </span>
          {/if}
        </li>
      {/each}
    </ul>

    {#if view.log.length}
      <ol class="log" aria-label="Recent moves">
        {#each view.log.slice(-4) as entry (entry.id)}<li>{entry.text}</li>{/each}
      </ol>
    {/if}
    </aside>
    </div>
  {/if}
</CardBoard>

    {#snippet hand(me: NonNullable<CoupView['me']>)}
      <section class="hand" class:choose={me.canExpose && !pending} class:swapping={!!me.exchangeOptions} aria-label="Your cards" bind:this={handEl}>
        {#if me.exchangeOptions}<p class="hand-note">Your hidden cards are in the exchange above.</p>{/if}
        <div class="row">
          {#each me.hand as card, i (i)}
            <CharacterCard name={charName(card.character)} effect={CHARACTER_INFO[card.character].ability}
              spent={card.exposed} dimmed={!!me.exchangeOptions && !card.exposed} selected={lifted === i} playable={me.canExpose && !card.exposed && !pending}
              onclick={me.canExpose && !card.exposed ? () => tapHand(i) : undefined}>
              {#snippet mark()}<CourtMark character={card.character} />{/snippet}
              {#snippet art()}<CourtMark character={card.character} />{/snippet}
            </CharacterCard>
          {/each}
        </div>
        {#if iAmOut}<p class="out-note">You’re out. Stay and watch who takes the court.</p>{/if}
        {#if me.canExpose && lifted !== null}
          <Button variant="danger" disabled={pending} onclick={() => send({ type: 'expose', index: lifted! })}>Lose the {charName(me.hand[lifted].character)}</Button>
        {/if}
      </section>
    {/snippet}

<style>
  .stage { width: 100%; container-type: inline-size; display: grid; gap: 12px; justify-items: center; text-align: center; }
  .stage p { margin: 0; }
  .claim { margin: 0; display: grid; justify-items: center; gap: 6px; --card-w: min(7.5rem, 46vw); position: relative; }
  .claim figcaption { margin-top: 6px; font-weight: 800; font-size: .9rem; }
  /* The verdict is stamped across the foot of the card, a little askew, like ink on a court document. */
  .stamp { position: absolute; top: calc(var(--card-w) * 1.42 - 2.25rem); left: 50%; translate: -50% 0; rotate: -5deg; white-space: nowrap;
    padding: 3px 10px; border: 2px solid var(--color-espresso); border-radius: 6px; font-family: var(--font-heading); font-weight: 900;
    font-size: .8rem; letter-spacing: .02em; box-shadow: 0 2px 6px rgb(0 0 0 / .3); }
  .claim.challenged .stamp { background: var(--color-mustard); color: var(--color-espresso); }
  .claim.proved .stamp { background: var(--color-cream); color: var(--color-forest-deep); }
  .claim.bluff .stamp { background: var(--color-terracotta); color: var(--color-cream); }
  .goes { font-weight: 700; }
  .drain { display: block; width: min(100%, 240px); height: 6px; border-radius: 999px; overflow: hidden;
    background: color-mix(in srgb, var(--color-cream) 18%, transparent); }
  .drain > span { display: block; height: 100%; border-radius: inherit; background: var(--color-mustard); transform-origin: left;
    transition: transform .2s linear, background-color .3s ease; }
  .drain.urgent > span { background: var(--color-terracotta); }
  @media (prefers-reduced-motion: reduce) { .drain > span { transition: none; } }
  .confirm { display: contents; }
  /* The court deck: three backs stacked a little askew, cream-edged on the espresso table. */
  .court { display: grid; justify-items: center; gap: 10px; padding: 6px 0 2px; --card-w: 3.625rem; --card-back: var(--color-espresso); }
  .pile { display: grid; }
  .pile > :global(.card) { grid-area: 1 / 1; border-color: var(--color-cream); }
  .pile > :global(:nth-child(1)) { transform: rotate(-7deg) translate(-4px, 2px); }
  .pile > :global(:nth-child(2)) { transform: rotate(4deg) translate(3px, 1px); }
  .pile-count { font-weight: 800; font-size: .9rem; color: var(--surface-muted); }
  .timer { display: flex; flex-wrap: wrap; gap: 6px; justify-content: center; align-items: center; font-size: .9rem; }
  .tick { padding: 1px 8px; border-radius: 999px; background: var(--color-cream); color: var(--color-espresso); }
  .actions { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; }
  .menu { display: grid; gap: 12px; width: 100%; max-width: 420px; }
  .menu-group { display: grid; gap: 6px; }
  .menu-label { font-weight: 800; font-size: .8rem; color: var(--surface-muted); text-align: left; }
  /* Two columns while the labels fit; at large text sizes each action takes its own row. */
  .picker { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 9.5rem), 1fr)); gap: 6px; }
  .picker > .pick:last-child:nth-child(odd) { grid-column: 1 / -1; }
  .pick { display: grid; }
  .act { display: inline-flex; align-items: center; gap: 6px; }
  .act :global(.mark) { font-size: 1.1em; flex-shrink: 0; }
  /* Butter only ever means picked. A bluff is named with a mustard tag; a claim you can back up stays plain. */
  .bluff-tag { margin-left: 6px; padding: 0 7px; border-radius: 999px; background: var(--color-mustard); color: var(--color-espresso);
    font-size: .75rem; font-weight: 800; line-height: 1.5; vertical-align: .08em; white-space: nowrap; }
  .row { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
  /* Exchange options: three in a row, four as two pairs, so none is left on a line alone. */
  .keep { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; --card-w: min(7.5rem, calc((100cqi - 10px) / 2)); --card-lift: 0px; }
  /* Options are big enough to read: two to a row on a phone (three fit in a row on a wide table), four always as two pairs. */
  .keep.pairs { max-width: calc(var(--card-w) * 2 + 10px); }
  .option { display: grid; justify-items: center; gap: 4px; }
  .origin { font-size: .75rem; font-weight: 800; color: var(--surface-muted); }
  .origin.drawn { color: var(--color-mustard); }
  /* Your own hand is read most: big enough that the ability line is real text on a phone. */
  /* Sized against the hand's own width, so both cards stay side by side at any text size. */
  .hand .row { --card-w: min(clamp(6.5rem, 30vw, 7.75rem), calc((100cqi - 12px) / 2)); gap: 12px; }
  .act-note { font-size: .75rem; font-weight: 700; }
  .moment { display: inline-flex; align-items: center; gap: 8px; min-height: 44px; padding: 6px 16px; font: inherit; font-size: .9rem;
    font-weight: 700; color: var(--surface-ink); background: color-mix(in srgb, var(--color-cream) 8%, transparent); border: 2px dashed var(--surface-muted);
    border-radius: 999px; cursor: pointer; }
  .moment svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; }
  .moment .plus { color: var(--color-mustard); font-weight: 800; white-space: nowrap; }
  .moment:disabled { opacity: .5; cursor: default; }
  .hand-note { margin: 0; font-size: .85rem; color: var(--color-ink-muted); }
  .log { list-style: none; margin: 0; padding: 12px 0 0; border-top: 2px solid var(--color-linen); font-size: .85rem; color: var(--color-ink-muted); display: grid; gap: 4px; text-align: center; }
  .log li:last-child { color: var(--color-espresso); font-weight: 600; }
  .layout, .main, .side { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
  /* On a wide screen the table and your hand take the left, the seats and moves a column on the right. */
  @media (min-width: 960px) {
    .layout { display: grid; grid-template-columns: minmax(0, 1fr) clamp(320px, 20rem, 30vw); align-items: start; gap: 24px; }
    .side { position: sticky; top: 16px; }
    .side .log { border-top: 0; padding-top: 0; text-align: left; }
  }
  .error { margin: 0; padding: 8px 12px; border: 2px solid var(--color-danger); border-radius: 12px; color: var(--color-danger); font-weight: 700; text-align: center; }
  /* The column never grows to a long name's full width; the chip truncates the name instead. */
  .seats { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; }
  .seats li { flex-wrap: wrap; row-gap: 2px; }
  /* What each seat has claimed so far, on its own line so it never squeezes the name. */
  .claims { flex-basis: 100%; display: flex; flex-wrap: wrap; align-items: center; gap: 2px 10px; padding-left: 48px; font-size: .75rem; color: var(--color-ink-muted); }
  .claims-label { font-weight: 700; }
  .chip { display: inline-flex; align-items: center; gap: 2px; font-size: 15px; color: var(--color-espresso); }
  .chip b { font-size: .75rem; font-weight: 800; }
  .chip.disproved { opacity: .45; text-decoration: line-through; }
  .reveal-all { display: grid; gap: 10px; }
  .reveal-all h3 { margin: 0; font-family: var(--font-heading); font-weight: 900; font-size: 1.1rem; text-align: center; }
  .reveal-all ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
  .reveal-all li { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 2px 10px; padding: 8px 12px;
    border: 2px solid var(--color-espresso); border-radius: 14px; background: var(--color-paper); }
  .who { font-weight: 800; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* Each card says what it was; the kept card wears the forest ring, lost cards fade to linen. */
  .final-cards { display: flex; gap: 8px; grid-row: span 2; --card-w: 40px; --card-mark: .6; --card-strike: none; }
  .final-card { display: grid; justify-items: center; gap: 2px; min-width: 52px; }
  .final-name { font-size: .75rem; font-weight: 800; line-height: 1.1; }
  .final-state { font-size: .7rem; font-weight: 700; color: var(--color-ink-muted); }
  .final-card.kept .final-state { color: var(--color-forest-deep); }
  .tally { font-size: .85rem; color: var(--color-ink-muted); }
  .coins { display: inline-flex; align-items: center; gap: 4px; font-weight: 800; font-variant-numeric: tabular-nums; }
  .coin { width: 16px; height: 16px; fill: var(--color-mustard); stroke: var(--color-espresso); stroke-width: 1.5; }
  .coin circle + circle { fill: none; stroke-opacity: .55; }
  .target-tag { margin-right: 8px; padding: 1px 8px; border-radius: 999px; background: var(--color-mustard); color: var(--color-espresso); font-size: .75rem; font-weight: 800; }
  .seats li { display: flex; align-items: center; gap: 6px; }
  .seats li > :global(:first-child) { flex: 1; min-width: 0; }
  /* Face up already means lost in Coup, so the trail drops the strike and lets the mark fill the card;
     backs this small skip the pattern so they read as cards, not holes. */
  .cards { display: flex; gap: 3px; --card-w: 32px; --card-mark: .66; --card-strike: none; --card-back-pattern: none; }
  .hand { display: grid; justify-items: center; gap: 10px; container-type: inline-size; }
  /* The hand is where to act: the board kit's mustard ring, as on target seats. */
  .hand.choose { --card-ring: 3px solid var(--color-mustard); }
  .out-note { margin: 0; font-weight: 700; text-align: center; }
</style>
