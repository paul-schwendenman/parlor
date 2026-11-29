<script lang="ts" module>
  export interface PadColumn {
    key: string;
    /** Short header, as written across the top of a score pad. */
    label: string;
    /** Spoken header, when the short one is cryptic ("3" → "Hand 3, 3 cards"). */
    title?: string;
    /** A printed colour swatch behind the header (Quixx row inks). */
    swatch?: string;
    /** Text on the swatch: cream by default, espresso on a light ink (yellow). */
    swatchInk?: string;
    /** The hand or round being played now. */
    current?: boolean;
  }

  export interface PadCell {
    value: string;
    /** made: circled, as a scorer rings a made bid. faint: not counted yet or missed. */
    tone?: 'made' | 'faint';
    label?: string;
  }

  export interface PadRow {
    id: string;
    name: string;
    seat: number;
    /** A team row: each partner's seat colour, overlapped, in place of the single dot. */
    members?: { name: string; seat: number }[];
    cells: PadCell[];
    total: string | number;
    /** Holding the lead (or the win, at the end). */
    leader?: boolean;
    /** Whose turn it is. */
    active?: boolean;
    /** Not at the table right now. */
    away?: boolean;
  }
</script>

<script lang="ts">
  import SeatDot from './SeatDot.svelte';

  let { title, columns, rows, totalLabel = 'Total', large = false }: {
    title: string;
    columns: PadColumn[];
    rows: PadRow[];
    totalLabel?: string;
    /** The full-width finale size. */
    large?: boolean;
  } = $props();

  // Header text runs at 0.85 of the cell size, so the widest value usually sets the column.
  let totalChars = $derived(Math.max(String(totalLabel).length * 0.76, ...rows.map((row) => String(row.total).length)));
</script>

<section class="pad" class:large aria-label={title}>
  <h3>{title}</h3>
  <div class="sheet">
    <table style:--cols={columns.length} style:--total-chars={totalChars}>
      <thead>
        <tr>
          <th scope="col" class="who"><span class="sr-only">Player</span></th>
          {#each columns as column (column.key)}
            <th scope="col" class:current={column.current} aria-label={column.title}>
              {#if column.swatch}
                <span class="swatch" style:--swatch={column.swatch} style:--swatch-ink={column.swatchInk}>{column.label}</span>
              {:else}
                {column.label}
              {/if}
            </th>
          {/each}
          <th scope="col" class="total">{totalLabel}</th>
        </tr>
      </thead>
      <tbody>
        {#each rows as row (row.id)}
          <tr class:active={row.active} class:away={row.away}>
            <th scope="row" class="who">
              <span class="name">
                {#if row.members?.length}
                  <span class="dots">{#each row.members as member (member.seat)}<SeatDot name={member.name} seat={member.seat} />{/each}</span>
                {:else}
                  <SeatDot name={row.name} seat={row.seat} />
                {/if}
                <span class="text">{row.name}</span>
              </span>
            </th>
            {#each row.cells as cell, index (columns[index]?.key ?? index)}
              <td class:current={columns[index]?.current} class:faint={cell.tone === 'faint'} aria-label={cell.label}>
                {#if cell.tone === 'made'}<span class="ring">{cell.value}</span>{:else}{cell.value}{/if}
              </td>
            {/each}
            <td class="total" class:leader={row.leader}>{row.total}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>

<style>
  .pad { display: grid; gap: 10px; min-width: 0; container-type: inline-size; }
  h3 { margin: 0; font: 900 clamp(1.3rem, 1.8vw, 2rem)/1.1 var(--font-heading); }

  /* A sheet off the pad: paper, ink outline, ruled lines. */
  .sheet { border: 2.5px solid var(--color-espresso); border-radius: 14px; background: var(--color-paper); color: var(--color-espresso); overflow-x: auto; overscroll-behavior-x: contain; }
  table {
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
    /* Twelve-ish columns share a rail a third of a TV wide: size from the sheet, not the screen. */
    font: 800 clamp(0.8rem, min(calc(58cqi / (var(--cols) + 10)), 3.6cqi), 1.45rem)/1.1 var(--font-heading);
    font-variant-numeric: tabular-nums;
    /* Never squeeze a column below a ringed two-digit score; past that the sheet scrolls under the names. */
    min-width: calc((var(--cols) * 2.1 + 9) * 1em);
  }
  .large table { font-size: clamp(0.9rem, min(calc(90cqi / (var(--cols) + 7)), 3.4cqi), 2.1rem); }

  th, td { padding: 0.5em 0.15em; text-align: center; white-space: nowrap; }
  thead th { padding-block: 0.45em; border-bottom: 2px solid var(--color-espresso); font-weight: 900; font-size: 0.85em; color: var(--color-ink-muted); }
  tbody tr + tr :is(th, td) { border-top: 1px solid rgba(59, 47, 47, 0.18); }

  /* Names get what the score columns leave: wide with a few columns, a third or less with a full pad. */
  .who { width: clamp(26%, calc(48% - var(--cols) * 2.2%), 42%); padding-inline: 0.6em 0.3em; text-align: left; }
  .large .who { width: clamp(20%, calc(40% - var(--cols) * 2%), 36%); }
  /* Names stay put while a narrow sheet scrolls. */
  .who { position: sticky; left: 0; z-index: 1; background: var(--color-paper); }
  .name { display: flex; align-items: center; gap: 0.45em; min-width: 0; font-weight: 900; }
  .text { min-width: 0; overflow: hidden; white-space: normal; overflow-wrap: anywhere; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; }
  .dots { display: inline-flex; flex: none; }
  .dots > :global(* + *) { margin-left: -0.55em; }
  .away .text { color: var(--color-ink-muted); }

  /* Whose turn: the name row lifts onto butter. */
  tr.active :is(th, td) { background: var(--color-mustard-tint); }

  /* The hand in play: a faint column band down the sheet. */
  .current { background: var(--color-linen); }
  thead .current { color: var(--color-espresso); }

  .faint { color: var(--color-ink-muted); font-weight: 700; }

  /* A made bid is ringed in pen, the way a scorer marks it. */
  .ring { display: inline-flex; align-items: center; justify-content: center; min-width: 1.75em; height: 1.55em; margin-block: -0.25em; box-sizing: border-box; padding-inline: 0.12em; border: 1.5px solid currentColor; border-radius: 999px; }
  .large .ring { border-width: 2px; }

  .total { width: max(3.4em, calc(var(--total-chars) * 0.62em + 1em)); border-left: 2px solid var(--color-espresso); font-weight: 900; font-size: 1.12em; }
  thead .total { font-size: 0.85em; }
  td.leader { background: var(--color-mustard-tint); }
  tr.active td.leader { background: var(--color-mustard); }

  .swatch { display: inline-block; min-width: 1.9em; padding: 0.15em 0.25em; border: 2px solid var(--color-espresso); border-radius: 6px; background: var(--swatch); color: var(--swatch-ink, var(--color-cream)); font-size: 0.9em; }

  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
</style>
