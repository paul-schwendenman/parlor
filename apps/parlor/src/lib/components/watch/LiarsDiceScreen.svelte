<script lang="ts">
  import type { GameView } from '@parlor/game-types';
  import { PipDie } from '@parlor/ui';
  import SharedBoard from './SharedBoard.svelte';
  import ScorePad, { type PadColumn, type PadRow } from './ScorePad.svelte';
  import MoveLog, { type LogLine } from './MoveLog.svelte';

  type Liars = GameView<'liars-dice'>;
  type Player = Liars['players'][number];

  let { view }: { view: Liars } = $props();

  /** The rail fits this many finished rounds; the finale counts the whole game instead. */
  const RAIL_ROUNDS = 6;
  const FACES = ['', 'ones', 'twos', 'threes', 'fours', 'fives', 'sixes'];

  let names = $derived(new Map(view.players.map(({ id, name }) => [id, name])));
  let active = $derived(view.players[view.activePlayerIndex]);
  let challenge = $derived(view.challengeResult);
  let spotOn = $derived(view.spotOnResult);
  let title = $derived(view.gameOver ? `${names.get(view.winner ?? '') ?? 'Nobody'} wins!`
    : challenge ? `${names.get(challenge.challengerId)} called liar`
    : spotOn ? `${names.get(spotOn.callerId)} called spot-on`
    : `${active?.name}’s turn`);
  let detail = $derived(view.gameOver ? `Last one holding dice after ${view.rounds.length} ${view.rounds.length === 1 ? 'round' : 'rounds'}`
    : challenge ? `${names.get(challenge.loserId)} loses a die`
    : spotOn ? spotOn.wasExact ? 'The count was exact' : 'The count was off'
    : `Round ${view.round} · ${view.totalDiceInPlay} dice in play`);

  /** "3 × 4s" → "three fours": how a bid is said out loud at the table. */
  function sayBids(text: string): string {
    return text.replace(/(\d+)x (\d)s/g, (_all, quantity: string, face: string) => `${quantity} ${FACES[Number(face)]}`);
  }

  // Each finished round: dice left afterwards. The one who lost a die shows in full ink;
  // a caller who called it right gets their count ringed.
  let shownRounds = $derived(view.rounds.slice(-RAIL_ROUNDS));
  let columns = $derived<PadColumn[]>(shownRounds.map((round) => ({
    key: `round-${round.round}`,
    label: String(round.round),
    title: `Round ${round.round}`,
  })));

  /** The round a seat ran out of dice, or Infinity while it still has some. */
  function outRound(id: string): number {
    return view.rounds.find((round) => round.diceAfter[id] === 0)?.round ?? Infinity;
  }

  let rows = $derived<PadRow[]>(view.players.map((player, seat) => ({
    id: player.id, name: player.name, seat,
    cells: shownRounds.map((round) => {
      const left = round.diceAfter[player.id] ?? 0;
      const lost = round.loserIds.includes(player.id);
      const called = round.callerId === player.id;
      const wasOut = round.round > outRound(player.id);
      if (wasOut) return { value: '', label: 'Out' };
      return {
        value: left === 0 ? 'Out' : String(left),
        tone: called && round.callerWon ? 'made' as const : lost ? undefined : 'faint' as const,
        label: `${left} dice${lost ? ', lost a die' : ''}${called ? round.callerWon ? ', called it right' : ', called it wrong' : ''}`,
      };
    }),
    total: player.eliminated ? 'Out' : player.diceCount,
    leader: !player.eliminated && player.diceCount === Math.max(...view.players.map(({ diceCount }) => diceCount)),
    active: !view.gameOver && view.phase === 'bidding' && player.id === active?.id,
    away: !player.connected && !player.isBot,
  })));

  // The finale tells the story per player rather than per round: a long game runs past twenty rounds.
  function calls(id: string) {
    const made = view.rounds.filter((round) => round.callerId === id);
    return { made: made.length, won: made.filter((round) => round.callerWon).length };
  }

  function place(player: Player): number {
    // Later out ranks higher; a seat that left without losing its dice ranks last.
    if (player.id === view.winner) return 1e9;
    const out = outRound(player.id);
    return Number.isFinite(out) ? out : player.eliminated ? 0 : 1e8;
  }

  const finalColumns: PadColumn[] = [
    { key: 'lost', label: 'Dice lost', title: 'Dice lost' },
    { key: 'calls', label: 'Calls won', title: 'Liar or spot-on calls that were right, of calls made' },
    { key: 'out', label: 'Out in', title: 'Round they ran out of dice' },
  ];

  let finalRows = $derived<PadRow[]>(view.players.map((player, seat) => ({ player, seat }))
    .sort((a, b) => place(b.player) - place(a.player) || b.player.diceCount - a.player.diceCount)
    .map(({ player, seat }) => {
      const lost = view.rounds.reduce((sum, round) => sum + round.loserIds.filter((id) => id === player.id).length, 0);
      const { made, won } = calls(player.id);
      const out = outRound(player.id);
      return {
        id: player.id, name: player.name, seat,
        cells: [
          { value: String(lost), label: `Lost ${lost} dice` },
          { value: made ? `${won}/${made}` : '–', tone: made ? undefined : 'faint' as const, label: `${won} of ${made} calls right` },
          { value: Number.isFinite(out) ? `R${out}` : '–', tone: Number.isFinite(out) ? undefined : 'faint' as const, label: Number.isFinite(out) ? `Out in round ${out}` : 'Never ran out' },
        ],
        total: player.diceCount,
        leader: player.id === view.winner,
      };
    }));

  let lines = $derived<LogLine[]>([...view.gameLog].reverse()
    .filter((entry) => entry.type !== 'win')
    .map((entry, index) => {
      const seat = view.players.findIndex((player) => player.id === entry.playerId);
      const name = view.players[seat]?.name;
      const message = sayBids(entry.message);
      const key = entry.seq ?? `${entry.timestamp}-${index}`;
      // The engine writes "Mia bids…"; the log line already leads with Mia.
      if (name && entry.type !== 'round' && message.startsWith(`${name} `)) {
        return { key, actor: { name, seat }, text: message.slice(name.length + 1) };
      }
      return { key, text: message };
    }));
</script>

{#snippet rail()}
  <ScorePad title="Dice left" {columns} {rows} totalLabel="Now" />
  <MoveLog {lines} />
{/snippet}

{#snippet finale()}
  <ScorePad title="Final table" large columns={finalColumns} rows={finalRows} totalLabel="Dice" />
{/snippet}

<SharedBoard {title} {detail} sidebar={view.gameOver ? undefined : rail} finale={view.gameOver ? finale : undefined}>
  {#if view.gameOver}
    <!-- The final table below says it all. -->
  {:else}
    {#if view.currentBid}
      <div class="bid" aria-label="Current bid">
        <strong>{view.currentBid.quantity} ×</strong>
        <PipDie value={view.currentBid.faceValue} />
        <span>{names.get(view.currentBid.playerId)}’s bid</span>
      </div>
    {:else}
      <p>Waiting for the opening bid.</p>
    {/if}
    {#if view.revealedDice}
      <div class="reveal" aria-label="Revealed dice">
        <h3>{view.actualCount ?? challenge?.actualCount ?? spotOn?.actualCount ?? 0} matching dice</h3>
        {#each view.players as player (player.id)}
          {@const dice = view.revealedDice[player.id]}
          {#if dice?.length}
            <div class="dice"><strong>{player.name}</strong>{#each dice as value, index (index)}<PipDie {value} />{/each}</div>
          {/if}
        {/each}
      </div>
    {/if}
  {/if}
</SharedBoard>

<style>
  .bid, .dice { display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 10px; }
  .bid { --die-size: clamp(55px, 8vw, 115px); }
  .bid strong { font: 900 clamp(2rem, 5vw, 6rem)/1 var(--font-heading); }
  .bid span { flex-basis: 100%; font-size: 1.25rem; }
  .reveal { display: grid; gap: 8px; width: min(100%, 44rem); }
  .dice { --die-size: clamp(25px, 4vw, 52px); }
  .dice strong { margin-right: 6px; overflow-wrap: anywhere; }
  .reveal h3 { margin: 0 0 6px; font-size: 1.5rem; }
  p { margin: 0; font-size: clamp(1rem, 1.6vw, 1.45rem); }
</style>
