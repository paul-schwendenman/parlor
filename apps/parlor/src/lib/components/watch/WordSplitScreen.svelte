<script lang="ts">
  import { onMount } from 'svelte';
  import type { GameView } from '@parlor/game-types';
  import SharedBoard from './SharedBoard.svelte';
  import ScorePad, { type PadColumn, type PadRow } from './ScorePad.svelte';
  import MoveLog, { type LogLine } from './MoveLog.svelte';

  type WordSplit = GameView<'word-split'>;
  type Player = WordSplit['players'][number];

  let { view }: { view: WordSplit } = $props();
  let now = $state(Date.now());
  let localDeadline = $derived(Date.now() + view.deadline - view.serverNow);
  let seconds = $derived(Math.max(0, Math.ceil((localDeadline - now) / 1000)));
  let names = $derived(new Map(view.players.map(({ id, name }) => [id, name])));
  let seats = $derived(new Map(view.players.map(({ id }, seat) => [id, seat])));
  let over = $derived(view.phase === 'game-over');
  let best = $derived(Math.max(...view.players.map(({ score }) => score)));
  let winners = $derived(view.players.filter(({ score }) => score === best));
  let waiting = $derived(view.phase === 'writing' ? view.players.filter((player) => !player.ready && player.connected) : []);

  // The game's best word: the longest one only its finder spotted.
  let topWord = $derived(view.rounds.reduce<WordSplit['rounds'][number]['best']>((top, round) =>
    round.best && (!top || round.best.points > top.points) ? round.best : top, null));

  let title = $derived(over
    ? winners.length === 1 ? `${winners[0].name} wins!` : 'Shared win!'
    : view.phase === 'writing' ? `Round ${view.round} of ${view.totalRounds}` : `Round ${view.round} reveal`);
  let detail = $derived(over
    ? topWord ? `Best word: ${topWord.word.toUpperCase()} by ${names.get(topWord.playerId)}` : `Final scores after ${view.totalRounds} rounds`
    : view.phase === 'writing' ? 'Find words on your phone' : 'Shared words score zero');

  function list(items: string[]): string {
    return items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
  }

  let columns = $derived<PadColumn[]>(Array.from({ length: view.totalRounds }, (_, index) => ({
    key: `round-${index + 1}`,
    label: `R${index + 1}`,
    title: `Round ${index + 1}`,
    current: !over && view.phase === 'writing' && index + 1 === view.round,
  })));

  function rowFor(player: Player, seat: number, finale = false): PadRow {
    const cells = columns.map((_column, index) => {
      const round = view.rounds[index];
      const score = round?.scores.find((entry) => entry.playerId === player.id);
      if (score) {
        // The round's top scorer gets the pen ring.
        const top = score.points > 0 && score.points === Math.max(...round.scores.map(({ points }) => points));
        return { value: String(score.points), tone: top ? 'made' as const : score.points ? undefined : 'faint' as const,
          label: `${score.points} points from ${score.words} ${score.words === 1 ? 'word' : 'words'}${top ? ', top score this round' : ''}` };
      }
      if (!finale && index + 1 === view.round && view.phase === 'writing') {
        // Counts only: which words stay secret until the reveal.
        // Still looking: faint. Done: full ink.
        return { value: `${player.found} found`, tone: player.ready ? undefined : 'faint' as const,
          label: `${player.found} ${player.found === 1 ? 'word' : 'words'} so far${player.ready ? ', done' : ''}` };
      }
      return { value: '', label: 'Not played yet' };
    });
    return {
      id: player.id, name: player.name, seat, cells, total: player.score,
      leader: best > 0 && player.score === best,
      away: !player.connected,
    };
  }

  let rows = $derived(view.players.map((player, seat) => rowFor(player, seat)));

  // Words scored across the game, for the final pad.
  let wordTotals = $derived(new Map(view.players.map(({ id }) => [id,
    view.rounds.reduce((sum, round) => sum + (round.scores.find((score) => score.playerId === id)?.words ?? 0), 0)])));
  let finalRows = $derived(view.players.map((player, seat) => ({ player, seat }))
    .sort((a, b) => b.player.score - a.player.score)
    .map(({ player, seat }) => {
      const row = rowFor(player, seat, true);
      const words = wordTotals.get(player.id) ?? 0;
      return { ...row, cells: [...row.cells, { value: String(words), label: `${words} scoring ${words === 1 ? 'word' : 'words'}` }] };
    }));

  // Recaps, newest round first: its best word, then the words that clashed.
  let recaps = $derived<LogLine[]>([...view.rounds].reverse().flatMap((round) => {
    const lines: LogLine[] = [round.best
      ? { key: `${round.round}-best`, actor: { name: names.get(round.best.playerId) ?? 'Someone', seat: seats.get(round.best.playerId) ?? 0 },
        text: `found ${round.best.word.toUpperCase()}, round ${round.round}’s best word (+${round.best.points})` }
      : { key: `${round.round}-best`, text: `Round ${round.round}: nobody scored` }];
    if (round.shared.length) {
      lines.push({ key: `${round.round}-shared`, text: `Round ${round.round}: ${list(round.shared.map((word) => word.toUpperCase()))} ${round.shared.length === 1 ? 'was' : 'were'} shared and scored zero` });
    }
    return lines;
  }));

  onMount(() => {
    const timer = setInterval(() => { now = Date.now(); }, 250);
    return () => clearInterval(timer);
  });
</script>

{#snippet rail()}
  <ScorePad title="Score pad" {columns} rows={rows} />
  <MoveLog title="Round recaps" lines={recaps} limit={6} />
{/snippet}

{#snippet finale()}
  <ScorePad title="Final score pad" large
    columns={[...columns, { key: 'words', label: 'Words', title: 'Scoring words' }]}
    rows={finalRows.map((row) => ({ ...row, leader: winners.some(({ id }) => id === row.id) }))} />
{/snippet}

<SharedBoard {title} {detail} sidebar={over ? undefined : rail} finale={over ? finale : undefined}>
  {#if over}
    {#if topWord}
      <ul class="tiles best" style:--n={topWord.word.length} aria-label={`Best word ${topWord.word}`}>
        {#each topWord.word.split('') as letter, index (index)}<li>{letter}</li>{/each}
      </ul>
    {/if}
  {:else if view.phase === 'writing'}
    <ul class="tiles" aria-label="Shared letters">
      {#each view.letters as letter, index (index)}<li>{letter}</li>{/each}
    </ul>
    <p class="clock" role="timer" aria-label="Round time remaining">{seconds}s</p>
    {#if waiting.length && waiting.length < view.players.length}
      <p class="waiting">Still looking: {list(waiting.map((player) => player.name))}</p>
    {/if}
  {:else}
    {#if view.results.length}
      <ul class="words" aria-label="Revealed words">
        {#each view.results as result (result.word)}
          <li class:shared={result.playerIds.length > 1}>
            <strong>{result.word}</strong>
            <span>{result.playerIds.map((id) => names.get(id)).join(', ')}</span>
            <b>{result.points ? `+${result.points}` : '0'}</b>
          </li>
        {/each}
      </ul>
    {:else}
      <p>No words submitted.</p>
    {/if}
    <p role="timer" aria-label="Time to next round">Next round in {seconds}s</p>
  {/if}
</SharedBoard>

<style>
  ul { margin: 0; padding: 0; list-style: none; }
  p { margin: 0; }
  .tiles { display: grid; width: min(100%, 52rem); grid-template-columns: repeat(8, minmax(0, 1fr)); gap: clamp(4px, 1vw, 12px); }
  .tiles li { display: grid; place-items: center; aspect-ratio: 1; border: 2px solid var(--color-espresso); border-radius: 12px; background: var(--color-linen); color: var(--color-espresso); font: 900 clamp(1.15rem, 4vw, 4.5rem) var(--font-heading); text-transform: uppercase; }
  .tiles.best { width: auto; max-width: 100%; grid-template-columns: repeat(var(--n, 8), clamp(36px, 7vw, 96px)); grid-auto-flow: column; }
  .tiles.best li { background: var(--color-paper); }
  .clock { font: 900 clamp(2.4rem, 6vw, 6rem)/1 var(--font-heading); font-variant-numeric: tabular-nums; }
  .waiting { font-size: clamp(1rem, 1.6vw, 1.45rem); font-weight: 800; text-wrap: balance; }
  .words { width: min(100%, 48rem); max-height: min(40vh, 27rem); overflow: auto; border: 2px solid var(--color-espresso); border-radius: 12px; background: var(--color-paper); color: var(--color-espresso); }
  .words li { display: grid; grid-template-columns: 1fr 1.4fr auto; gap: 12px; padding: 8px 14px; text-align: left; overflow-wrap: anywhere; font-size: clamp(1rem, 1.55vw, 1.5rem); }
  .words li + li { border-top: 1px solid rgba(59, 47, 47, 0.18); }
  .words strong { font: 900 1em var(--font-heading); text-transform: uppercase; letter-spacing: 0.04em; }
  .words li.shared { color: var(--color-ink-muted); }
  .words li.shared strong { text-decoration: line-through; text-decoration-thickness: 2px; }
  .words b { font-variant-numeric: tabular-nums; }
</style>
