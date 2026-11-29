<script lang="ts">
  import type { GameView } from '@parlor/game-types';
  import { cardName, SUIT_NAMES } from '@parlor/ui';
  import SharedTrickScreen from './SharedTrickScreen.svelte';
  import ScorePad, { type PadColumn, type PadCell, type PadRow } from './ScorePad.svelte';
  import MoveLog, { type LogLine } from './MoveLog.svelte';
  import SeatDot from './SeatDot.svelte';

  type Euchre = GameView<'euchre'>;
  type Hand = Euchre['hands'][number];
  type Team = 0 | 1;

  let { view }: { view: Euchre } = $props();
  const TEAMS: Team[] = [0, 1];
  let names = $derived(new Map(view.players.map(({ id, name }) => [id, name])));
  let seats = $derived(new Map(view.players.map(({ id }, seat) => [id, seat])));
  let teamOf = $derived(new Map(view.players.map(({ id, team }) => [id, team])));
  let active = $derived(names.get(view.activePlayerId ?? ''));
  let playing = $derived(view.phase === 'playing' || view.phase === 'trick-won');
  let over = $derived(view.phase === 'game-over');
  let scoring = $derived(view.phase === 'round-scoring');
  let lastHand = $derived(view.hands.at(-1));
  let best = $derived(Math.max(...view.teams));

  function members(team: number) {
    return view.players.map((player, seat) => ({ ...player, seat })).filter((player) => player.team === team);
  }
  function teamName(team: number): string {
    return members(team).map(({ name }) => name).join(' & ');
  }

  let title = $derived(over && view.winningTeam !== null ? `${teamName(view.winningTeam)} win!`
    : scoring ? `Hand ${view.round} scores`
    : view.phase === 'order-up' || view.phase === 'name-trump' ? `${active} to call trump`
    : view.phase === 'discard' ? `${active} to discard`
    : view.trickWinnerId ? `${names.get(view.trickWinnerId)} takes the trick` : `${active} to play`);
  let detail = $derived(over ? `Final scores after ${view.hands.length} hands · first to ${view.goal}`
    : scoring && lastHand ? outcome(lastHand)
    : view.lonerId ? `${names.get(view.lonerId)} is going alone`
    : view.makerId && view.trump ? `${names.get(view.makerId)} called ${SUIT_NAMES[view.trump].toLowerCase()}`
    : view.phase === 'name-trump' ? `${SUIT_NAMES[view.turnedSuit]} was turned down` : undefined);

  function outcome(hand: Hand): string {
    const makers = teamOf.get(hand.makerId) ?? 0;
    const { result } = hand;
    switch (result.outcome) {
      case 'euchred': return `${teamName(result.team)} euchred ${teamName(makers)} for ${result.points}`;
      case 'made': return `${teamName(makers)} made it for ${result.points}`;
      case 'march': return `${teamName(makers)} took all five for ${result.points}`;
      case 'lone-march': return `${names.get(hand.lonerId ?? '')} went alone and took all five for ${result.points}`;
    }
  }

  // One column per hand dealt so far.
  let columns = $derived<PadColumn[]>(Array.from({ length: over ? view.hands.length : view.round }, (_, index) => {
    const hand = view.hands[index];
    return {
      key: `hand-${index + 1}`,
      label: String(index + 1),
      title: hand ? `Hand ${index + 1}, ${SUIT_NAMES[hand.trump]} trump, called by ${names.get(hand.makerId)}` : `Hand ${index + 1}`,
      current: !over && index + 1 === view.round,
    };
  }));

  function cellFor(team: Team, index: number): PadCell {
    const hand = view.hands[index];
    if (hand) {
      const makers = teamOf.get(hand.makerId) === team;
      const scored = hand.result.team === team ? hand.result.points : 0;
      if (makers && hand.result.outcome === 'euchred') return { value: '0', tone: 'faint', label: 'Called trump and got euchred' };
      if (makers) return { value: String(scored), tone: 'made', label: `Called trump and scored ${scored}` };
      return scored
        ? { value: String(scored), label: `Euchred the makers for ${scored}` }
        : { value: '0', tone: 'faint', label: 'Defended, no points' };
    }
    // The hand in play: tricks taken so far, once trump is set.
    if (!view.trump) return { value: '', label: 'Calling trump' };
    return { value: String(view.tricks[team]), tone: view.tricks[team] ? undefined : 'faint', label: `${view.tricks[team]} tricks this hand` };
  }

  function rowFor(team: Team, finale = false): PadRow {
    const [first] = members(team);
    return {
      id: String(team), name: teamName(team), seat: first?.seat ?? team,
      members: members(team).map(({ name, seat }) => ({ name, seat })),
      cells: columns.map((_column, index) => cellFor(team, index)),
      total: view.teams[team],
      leader: (finale || view.hands.length > 0) && view.teams[team] === best,
      active: !finale && members(team).some((player) => player.id === view.activePlayerId),
      away: members(team).every((player) => !player.connected && !player.bot),
    };
  }

  let rows = $derived(TEAMS.map((team) => rowFor(team)));
  let finalRows = $derived([...TEAMS].sort((a, b) => view.teams[b] - view.teams[a]).map((team) => {
    const row = rowFor(team, true);
    const calls = view.hands.filter((hand) => teamOf.get(hand.makerId) === team);
    const made = calls.filter((hand) => hand.result.outcome !== 'euchred').length;
    return { ...row, leader: view.winningTeam === team,
      cells: [...row.cells, { value: `${made}/${calls.length}`, label: `Made ${made} of ${calls.length} calls` }] };
  }));

  function actor(id: string) {
    return { name: names.get(id) ?? 'Someone', seat: seats.get(id) ?? 0 };
  }

  let lines = $derived<LogLine[]>([...view.log].reverse().map((event) => {
    switch (event.kind) {
      case 'deal': return { key: event.seq, actor: actor(event.dealerId), text: `dealt hand ${event.round} and turned up the ${cardName(event.upCard.rank, event.upCard.suit)}` };
      case 'order-up': return { key: event.seq, actor: actor(event.playerId), text: `ordered up the ${cardName(event.card.rank, event.card.suit)}${event.alone ? ' and is going alone' : ''}` };
      case 'name-trump': return { key: event.seq, actor: actor(event.playerId), text: `named ${SUIT_NAMES[event.suit].toLowerCase()} trump${event.alone ? ' and is going alone' : ''}` };
      case 'redeal': return { key: event.seq, text: 'Everyone passed, so the cards are dealt again.' };
      case 'trick': return { key: event.seq, actor: actor(event.playerId), text: 'took a trick' };
      case 'hand': {
        const hand = view.hands.find((entry) => entry.round === event.round);
        return { key: event.seq, text: `Hand ${event.round}: ${hand ? outcome(hand) : 'scored'}.` };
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
      {#each TEAMS as team (team)}
        {@const scored = lastHand.result.team === team}
        {@const makers = teamOf.get(lastHand.makerId) === team}
        <li class:scored>
          <span class="who">
            {#each members(team) as player (player.id)}<SeatDot name={player.name} seat={player.seat} />{/each}
            {teamName(team)}
          </span>
          <span class="tally">{makers ? `Called ${SUIT_NAMES[lastHand.trump].toLowerCase()}` : 'Defended'} · took {lastHand.tricks[team]} of 5</span>
          <strong>{scored ? lastHand.result.points : 0}</strong>
        </li>
      {/each}
    </ul>
  {/if}
{/snippet}

{#snippet finale()}
  <ScorePad title="Final score pad" large
    columns={[...columns, { key: 'calls', label: 'Calls', title: 'Trump calls made' }]}
    rows={finalRows} />
{/snippet}

<SharedTrickScreen {title} {detail} round={view.round} trickNumber={playing ? view.trickNumber : undefined} trump={view.trump}
  exposedCard={view.phase === 'order-up' ? view.upCard : undefined} players={view.players} plays={view.trick}
  winnerId={view.trickWinnerId} {rail} finale={over ? finale : undefined} scene={scoring ? handResults : undefined} />

<style>
  .results { display: grid; gap: 12px; width: min(100%, 50rem); margin: 0; padding: 0; list-style: none; }
  .results li { display: grid; grid-template-columns: minmax(0, 1fr) 4.5ch; grid-template-areas: 'who points' 'tally points'; align-items: center; gap: 4px 16px; padding: 14px 22px; border: 2.5px solid var(--color-espresso); border-radius: 24px; background: var(--color-linen); color: var(--color-espresso); font-size: clamp(1.05rem, 1.8vw, 1.7rem); text-align: left; }
  .results li.scored { background: var(--color-paper); }
  .who { grid-area: who; display: flex; align-items: center; gap: 8px; min-width: 0; font: 900 1em var(--font-heading); overflow-wrap: anywhere; }
  .tally { grid-area: tally; font-weight: 700; font-size: .85em; color: var(--color-ink-muted); }
  .scored .tally { color: var(--color-espresso); }
  strong { grid-area: points; justify-self: end; font: 900 1.35em/1 var(--font-heading); font-variant-numeric: tabular-nums; }
  .scored strong { display: inline-flex; align-items: center; justify-content: center; min-width: 2em; height: 1.6em; padding-inline: .2em; box-sizing: border-box; border: 2.5px solid currentColor; border-radius: 999px; }
</style>
