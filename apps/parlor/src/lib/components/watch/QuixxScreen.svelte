<script lang="ts">
  import type { GameView } from '@parlor/game-types';
  import { PipDie } from '@parlor/ui';
  import { scoreRow, totalScore } from '@parlor/quixx/scoring';
  import Scoresheet from '@parlor/quixx/scoresheet';
  import '@parlor/quixx/inks.css';
  import SharedBoard from './SharedBoard.svelte';
  import ScorePad, { type PadColumn, type PadRow } from './ScorePad.svelte';
  import MoveLog, { type LogLine } from './MoveLog.svelte';

  type Quixx = GameView<'quixx'>;
  type Player = Quixx['players'][number];
  type Row = 'red' | 'yellow' | 'green' | 'blue';

  let { view }: { view: Quixx } = $props();
  const colors: Row[] = ['red', 'yellow', 'green', 'blue'];
  const rowNames: Record<Row, string> = { red: 'Red', yellow: 'Yellow', green: 'Green', blue: 'Blue' };

  let active = $derived(view.players[view.activePlayerIndex]);
  let totals = $derived(new Map(view.players.map((player) => [player.id, totalScore(player)])));
  let best = $derived(Math.max(...totals.values()));
  let winners = $derived(view.players.filter((player) => totals.get(player.id) === best));
  let choosing = $derived(view.phase === 'phase1' ? view.players.filter((player) => !player.phase1Submitted) : []);

  let title = $derived(view.gameOver ? winners.length === 1 ? `${winners[0].name} wins!` : 'Shared win!'
    : view.phase === 'phase1' ? 'Everyone can mark' : `${active?.name}’s turn`);
  let detail = $derived(view.gameOver ? `${best} ${best === 1 ? 'point' : 'points'} · ${endReason()}`
    : view.phase === 'phase1' ? 'Use the sum of both white dice'
    : view.phase === 'phase2' ? `${active?.name} can combine a white die and a coloured die`
    : view.phase === 'rolling' ? 'Rolling the dice' : undefined);

  function endReason(): string {
    if (view.lockedRows.length >= 2) return `${list(view.lockedRows.map((row) => rowNames[row].toLowerCase()))} rows locked`;
    const out = view.players.find((player) => player.penalties >= 4);
    return out ? `${out.name} took a fourth penalty` : 'Game over';
  }

  function list(items: string[]): string {
    return items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
  }

  // The scoring table printed on the sheet: one column per colour, penalties, total.
  const columns: PadColumn[] = [
    ...colors.map((row) => ({ key: row, label: rowNames[row].charAt(0), title: `${rowNames[row]} row`, swatch: `var(--row-${row})`, swatchInk: row === 'yellow' ? 'var(--color-espresso)' : undefined })),
    { key: 'penalties', label: '−5s', title: 'Penalties' },
  ];

  function rowFor(player: Player, seat: number, finale = false): PadRow {
    const cells = colors.map((row) => {
      const marks = player.sheet[row].filter(Boolean).length;
      const locked = player.lockedRows.includes(row);
      const points = scoreRow(player.sheet[row], locked);
      return {
        value: String(points),
        tone: locked ? 'made' as const : marks ? undefined : 'faint' as const,
        label: `${rowNames[row]}: ${marks} crossed${locked ? ', locked' : ''}, ${points} points`,
      };
    });
    const penalty = player.penalties * 5;
    cells.push({ value: penalty ? `−${penalty}` : '0', tone: penalty ? undefined : 'faint', label: `${player.penalties} penalties` });
    const total = totals.get(player.id) ?? 0;
    return {
      id: player.id, name: player.name, seat, cells,
      total: total < 0 ? `−${Math.abs(total)}` : total,
      leader: total === best && (finale || total > 0),
      active: !finale && !view.gameOver && player.id === active?.id,
      away: !player.connected && !player.isBot,
    };
  }

  let rows = $derived(view.players.map((player, seat) => rowFor(player, seat)));
  let finalRows = $derived(view.players.map((player, seat) => ({ player, seat }))
    .sort((a, b) => (totals.get(b.player.id) ?? 0) - (totals.get(a.player.id) ?? 0))
    .map(({ player, seat }) => rowFor(player, seat, true)));

  let lines = $derived<LogLine[]>([...view.log].reverse().map((event) => {
    const seat = view.players.findIndex((player) => player.id === event.playerId);
    const actor = { name: view.players[seat]?.name ?? 'Someone', seat: Math.max(seat, 0) };
    switch (event.kind) {
      case 'mark': return { key: event.seq, actor, text: `crossed ${rowNames[event.row].toLowerCase()} ${event.number}` };
      case 'lock': return { key: event.seq, actor, text: `locked the ${rowNames[event.row].toLowerCase()} row` };
      case 'penalty': return { key: event.seq, actor, text: `took a penalty, ${event.penalties} of 4` };
    }
  }));
</script>

{#snippet rail()}
  <ScorePad title="Score pad" {columns} {rows} />
  <MoveLog {lines} />
{/snippet}

{#snippet finale()}
  <ScorePad title="Final scores" large {columns} rows={finalRows} />
{/snippet}

<div class="quixx-inks">
  <SharedBoard {title} {detail} sidebar={view.gameOver ? undefined : rail} finale={view.gameOver ? finale : undefined}>
    {#if view.gameOver}
      <!-- The winning sheet, crosses and all, the way it would be passed round the table. -->
      <div class="winning" class:tied={winners.length > 1}>
        {#each winners as winner (winner.id)}
          <figure>
            <Scoresheet sheet={winner.sheet} penalties={winner.penalties} score={totals.get(winner.id) ?? 0}
              lockedRows={winner.lockedRows} closedRows={view.lockedRows} label={`${winner.name}’s scoresheet`} />
            {#if winners.length > 1}<figcaption>{winner.name}</figcaption>{/if}
          </figure>
        {/each}
      </div>
    {:else}
      {#if view.dice.rolled}
        <div class="dice" aria-label="White dice">
          <PipDie value={view.dice.white1} /><PipDie value={view.dice.white2} />
          <strong>= {view.dice.white1 + view.dice.white2}</strong>
        </div>
        <div class="dice" aria-label="Coloured dice">
          {#each colors as color (color)}
            {#if !view.removedDice.includes(color)}
              <div class={color}><PipDie value={view.dice[color]} label={`${color} die showing ${view.dice[color]}`} /></div>
            {/if}
          {/each}
        </div>
      {/if}
      {#if choosing.length}
        <p class="waiting">Waiting on {list(choosing.map((player) => player.name))}</p>
      {/if}
      {#if view.lockedRows.length}<p>Locked: {list(view.lockedRows.map((row) => rowNames[row].toLowerCase()))}</p>{/if}
    {/if}
  </SharedBoard>
</div>

<style>
  .dice { --die-size: clamp(45px, 7vw, 95px); display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 12px; }
  strong { font: 900 clamp(2rem, 4vw, 4rem)/1 var(--font-heading); }
  .red { --die-face: #f3b9ae; } .yellow { --die-face: #f5d26d; }
  .green { --die-face: #a7d4a6; } .blue { --die-face: #a9cee8; }
  p { margin: 0; font-size: clamp(1rem, 1.6vw, 1.45rem); }
  .waiting { font-weight: 800; }

  .winning { --sheet-cell: clamp(40px, 4.6vw, 76px); --sheet-num: clamp(1rem, 2vw, 2rem); --sheet-foot: clamp(.8125rem, 1.2vw, 1.25rem); --sheet-pbox: clamp(26px, 2.6vw, 40px); --sheet-score: clamp(1.75rem, 3vw, 3rem); display: grid; justify-items: center; gap: 20px; width: min(100%, 64rem); }
  .winning.tied { --sheet-cell: clamp(34px, 2.8vw, 52px); --sheet-num: clamp(.9rem, 1.3vw, 1.4rem); grid-template-columns: repeat(auto-fit, minmax(min(100%, 26rem), 1fr)); width: 100%; }
  figure { display: grid; gap: 10px; width: 100%; margin: 0; color: var(--color-espresso); }
  figcaption { color: var(--color-cream); font: 900 clamp(1.2rem, 2vw, 2rem) var(--font-heading); }
</style>
