<script lang="ts" module>
  export interface ScoreTableRow {
    label: string;
    /** One cell per player, in the order of `players`. */
    values: (string | number)[];
    /** A worked-out line (a bonus) on linen, or the bold total. */
    kind?: 'band' | 'total';
  }
</script>

<script lang="ts">
  /**
   * Every player's pad, box by box, for the end of a fill-the-pad game: a
   * paper sheet under the same mustard header as ScorePad, with the box
   * names pinned while a wide table scrolls.
   */
  let { title = 'Scorecards', players, rows }: {
    title?: string;
    players: { id: string; name: string }[];
    rows: ScoreTableRow[];
  } = $props();

  const uid = $props.id();
</script>

<section class="sheet" aria-labelledby={`${uid}-title`}>
  <header><h3 id={`${uid}-title`}>{title}</h3></header>
  <!-- Focusable so the arrow keys can scroll a wide table. -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div class="compare" role="region" aria-label="Box by box comparison" tabindex="0">
    <table>
      <thead><tr><th scope="col" class="corner">Box</th>{#each players as player (player.id)}<th scope="col">{player.name}</th>{/each}</tr></thead>
      <tbody>
        {#each rows as row (row.label)}
          <tr class={row.kind}><th scope="row">{row.label}</th>{#each row.values as value, i (i)}<td>{value}</td>{/each}</tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>

<style>
  .sheet { --rule: color-mix(in srgb, var(--color-espresso) 26%, transparent); box-sizing: border-box; width: 100%; max-width: 640px; min-width: 0; margin: 0 auto;
    overflow: hidden; background: var(--color-paper); color: var(--color-espresso); border: 2.5px solid var(--color-espresso); border-radius: 18px; }
  header { display: flex; align-items: center; min-height: 44px; padding: 0 14px; background: var(--score-head, var(--color-mustard)); border-bottom: 2.5px solid var(--color-espresso); }
  h3 { min-width: 0; margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 900 1.125rem var(--font-heading); }
  .compare { overflow-x: auto; }
  .compare:focus-visible { outline: 3px solid var(--color-espresso); outline-offset: -3px; }
  table { width: 100%; border-collapse: collapse; font-size: .875rem; font-variant-numeric: tabular-nums; }
  th, td { padding: 4px; text-align: center; border-bottom: 1px solid var(--rule); }
  th[scope='row'], .corner { position: sticky; left: 0; padding-left: 12px; background: var(--color-paper); text-align: left; }
  /* Labels hold one line until larger text would crowd out the scores. */
  th[scope='row'] { min-width: min(8.4em, 37vw); line-height: 1.15; }
  thead th { max-width: 8em; vertical-align: bottom; line-height: 1.15; overflow-wrap: break-word; hyphens: auto; }
  .band th, .band td { background: var(--color-linen); }
  .total { font-weight: 900; }
</style>
