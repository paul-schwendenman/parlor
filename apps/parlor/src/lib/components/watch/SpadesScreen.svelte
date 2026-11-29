<script lang="ts">
  import type { GameView } from '@parlor/game-types';
  import SharedTrickScreen from './SharedTrickScreen.svelte';
  import ScorePad, { type PadColumn, type PadRow } from './ScorePad.svelte';
  import MoveLog, { type LogLine } from './MoveLog.svelte';
  import SeatDot from './SeatDot.svelte';

  type Spades = GameView<'spades'>;
  type Hand = Spades['hands'][number];
  type TeamIndex = 0 | 1;

  let { view }: { view: Spades } = $props();
  let names = $derived(new Map(view.players.map(({ id, name }) => [id, name])));
  let seats = $derived(new Map(view.players.map(({ id }, seat) => [id, seat])));
  let playing = $derived(view.phase === 'playing' || view.phase === 'trick-won');
  let over = $derived(view.phase === 'game-over');
  let scoring = $derived(view.phase === 'round-scoring');
  let lastHand = $derived(view.hands.at(-1));
  let best = $derived(Math.max(...view.teams.map(({ score }) => score)));

  function members(team: number) {
    return view.players.map((player, seat) => ({ ...player, seat })).filter((player) => player.team === team);
  }
  function teamName(team: number): string {
    return members(team).map(({ name }) => name).join(' & ');
  }

  let title = $derived(over && view.winningTeam !== null ? `${teamName(view.winningTeam)} win!`
    : scoring ? `Hand ${view.round} scores`
    : view.trickWinnerId ? `${names.get(view.trickWinnerId)} takes the trick`
    : view.phase === 'bidding' ? `${names.get(view.activePlayerId ?? '')} to bid`
    : `${names.get(view.activePlayerId ?? '')} to play`);
  let detail = $derived(over ? `Final scores after ${view.hands.length} hands · first to ${view.goal}`
    : view.phase === 'bidding' ? `Hand ${view.round} · ${names.get(view.dealerId)} dealt`
    : scoring ? madeSummary(lastHand)
    : playing ? view.spadesBroken ? 'Spades are broken' : 'Spades are still unbroken' : undefined);

  function madeSummary(hand: Hand | undefined): string {
    if (!hand) return '';
    return hand.teams.map((team) => team.bid === 0 ? `${teamName(team.team)} bid nil`
      : `${teamName(team.team)} ${team.made ? 'made' : 'missed'} ${team.bid}`).join(' · ');
  }

  function signed(points: number): string {
    return points < 0 ? `−${Math.abs(points)}` : String(points);
  }

  function bidText(amount: number): string {
    return amount === 0 ? 'nil' : String(amount);
  }

  // One column per hand dealt so far, then the bags carried toward the next penalty.
  let handColumns = $derived<PadColumn[]>(Array.from({ length: over ? view.hands.length : view.round }, (_, index) => ({
    key: `hand-${index + 1}`,
    label: String(index + 1),
    title: `Hand ${index + 1}`,
    current: !over && index + 1 === view.round,
  })));
  let columns = $derived<PadColumn[]>([...handColumns, { key: 'bags', label: 'Bags', title: 'Bags toward the next 100-point penalty' }]);

  function rowFor(team: Spades['teams'][number], finale = false): PadRow {
    const cells = handColumns.map((_column, index) => {
      const result = view.hands[index]?.teams.find((entry) => entry.team === team.team);
      if (result) {
        return {
          value: signed(result.score.total),
          tone: result.bid > 0 && result.made ? 'made' as const : result.made ? undefined : 'faint' as const,
          label: `Bid ${result.bid}, took ${result.tricks}, ${signed(result.score.total)} points`,
        };
      }
      // The hand in play: the team's tricks over its combined bid.
      return team.bid === null
        ? { value: '–', tone: 'faint' as const, label: 'Still bidding' }
        : { value: `${team.tricks}/${team.bid}`, label: `${team.tricks} of ${team.bid} tricks` };
    });
    cells.push({ value: String(team.bags), tone: team.bags ? undefined : 'faint', label: `${team.bags} bags` });
    const [first] = members(team.team);
    return {
      id: String(team.team), name: teamName(team.team), seat: first?.seat ?? team.team, cells,
      members: members(team.team).map(({ name, seat }) => ({ name, seat })),
      total: signed(team.score),
      leader: (finale || view.hands.length > 0) && team.score === best,
      active: !finale && members(team.team).some((player) => player.id === view.activePlayerId),
      away: members(team.team).every((player) => !player.connected && !player.bot),
    };
  }

  let rows = $derived(view.teams.map((team) => rowFor(team)));
  let finalRows = $derived([...view.teams].sort((a, b) => b.score - a.score).map((team) => {
    const row = rowFor(team, true);
    const contracts = view.hands.map((hand) => hand.teams.find((entry) => entry.team === team.team)).filter((entry) => entry && entry.bid > 0);
    const made = contracts.filter((entry) => entry?.made).length;
    return { ...row, leader: view.winningTeam === team.team,
      cells: [...row.cells, { value: `${made}/${contracts.length}`, label: `Made ${made} of ${contracts.length} bids` }] };
  }));

  function actor(id: string) {
    return { name: names.get(id) ?? 'Someone', seat: seats.get(id) ?? 0 };
  }

  let lines = $derived<LogLine[]>([...view.log].reverse().map((event) => {
    switch (event.kind) {
      case 'deal': return { key: event.seq, actor: actor(event.dealerId), text: `dealt hand ${event.round}` };
      case 'bid': return { key: event.seq, actor: actor(event.playerId), text: `bid ${bidText(event.amount)}` };
      case 'broken': return { key: event.seq, actor: actor(event.playerId), text: 'broke spades' };
      case 'nil-broken': return { key: event.seq, actor: actor(event.playerId), text: 'took a trick and lost their nil' };
      case 'hand': {
        const hand = view.hands.find((entry) => entry.round === event.round);
        const bags = event.bagPenalty.map((team: TeamIndex) => `${teamName(team)} lost 100 for bags.`).join(' ');
        return { key: event.seq, text: `Hand ${event.round} scored. ${madeSummary(hand)}.${bags ? ` ${bags}` : ''}` };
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
      {#each lastHand.teams as result (result.team)}
        {@const made = result.bid > 0 && result.made}
        {@const nils = lastHand.nils.filter((nil) => members(result.team).some((player) => player.id === nil.playerId))}
        <li class:made>
          <span class="who">
            {#each members(result.team) as player (player.id)}<SeatDot name={player.name} seat={player.seat} />{/each}
            {teamName(result.team)}
          </span>
          <span class="tally">
            {result.bid > 0 ? `Bid ${result.bid} · took ${result.tricks}` : 'No trick bid'}{#each nils as nil (nil.playerId)}{` · ${names.get(nil.playerId)} ${nil.made ? 'made' : 'lost'} nil`}{/each}{result.score.bagPenalty ? ' · bag penalty' : ''}
          </span>
          <strong>{signed(result.score.total)}</strong>
        </li>
      {/each}
    </ul>
  {/if}
{/snippet}

{#snippet finale()}
  <ScorePad title="Final score pad" large
    columns={[...columns, { key: 'made', label: 'Made', title: 'Bids made' }]}
    rows={finalRows} />
{/snippet}

<SharedTrickScreen {title} {detail}
  round={view.round} trickNumber={playing ? view.trickNumber : undefined} trump="spades"
  players={view.players} plays={view.trick} winnerId={view.trickWinnerId}
  {rail} finale={over ? finale : undefined} scene={scoring ? handResults : undefined} />

<style>
  .results { display: grid; gap: 12px; width: min(100%, 50rem); margin: 0; padding: 0; list-style: none; }
  .results li { display: grid; grid-template-columns: minmax(0, 1fr) 5.5ch; grid-template-areas: 'who points' 'tally points'; align-items: center; gap: 4px 16px; padding: 14px 22px; border: 2.5px solid var(--color-espresso); border-radius: 24px; background: var(--color-linen); color: var(--color-espresso); font-size: clamp(1.05rem, 1.8vw, 1.7rem); text-align: left; }
  .results li.made { background: var(--color-paper); }
  .who { grid-area: who; display: flex; align-items: center; gap: 8px; min-width: 0; font: 900 1em var(--font-heading); overflow-wrap: anywhere; }
  .tally { grid-area: tally; font-weight: 700; font-size: .85em; color: var(--color-ink-muted); }
  .made .tally { color: var(--color-espresso); }
  strong { grid-area: points; justify-self: end; font: 900 1.35em/1 var(--font-heading); font-variant-numeric: tabular-nums; }
  .made strong { display: inline-flex; align-items: center; justify-content: center; min-width: 2.2em; height: 1.6em; padding-inline: .25em; box-sizing: border-box; border: 2.5px solid currentColor; border-radius: 999px; }
</style>
