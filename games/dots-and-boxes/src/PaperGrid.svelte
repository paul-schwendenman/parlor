<script lang="ts">
  import { tick } from 'svelte';
  import { seatTone } from '@parlor/ui';
  import { boxesClosedBy, countBoxes, lineAt, lineLabel, playerMarks } from './rules.js';
  import type { DotsAndBoxesView } from './types.js';
  import './pens.css';

  /**
   * The sheet of graph paper. Without `ondraw` it is only a picture (the shared
   * screen, the final board). With it, every open line is a button: the first
   * tap pencils a line in, the second inks it.
   */
  let { view, pencil = $bindable(null), busy = false, ondraw }: {
    view: DotsAndBoxesView;
    pencil?: number | null;
    busy?: boolean;
    ondraw?: (line: number) => void;
  } = $props();

  const CELL = 100;
  const MARGIN = 30;

  let size = $derived(view.size);
  let span = $derived(size * CELL + MARGIN * 2);
  let marks = $derived(playerMarks(view.players.map(({ name }) => name)));
  let mySeat = $derived(view.players.find(({ id }) => id === view.activePlayerId)?.seat ?? 0);
  let drawable = $derived(!!ondraw && view.canAct);
  let grid = $state<HTMLElement>();
  let focused = $state<number | null>(null);
  /** The one line Tab lands on; arrow keys move between the rest. */
  let cursor = $state<number | null>(null);
  let open = $derived(view.lines.flatMap((seat, line) => seat === null ? [line] : []));
  let tabStop = $derived(cursor !== null && view.lines[cursor] === null ? cursor : open[0]);

  function ends(line: number) {
    const { row, col, horizontal } = lineAt(line, size);
    const x = col * CELL;
    const y = row * CELL;
    return { x, y, x2: horizontal ? x + CELL : x, y2: horizontal ? y : y + CELL };
  }

  /** A hand-drawn stroke: bowed a little, and always the same way for the same line. */
  function stroke(line: number) {
    const { x, y, x2, y2 } = ends(line);
    const wobble = (salt: number) => ((line * 37 + salt * 53) % 11) - 5;
    const bow = (salt: number) => x === x2 ? `${x + wobble(salt)} ${y + CELL * salt / 3}` : `${x + CELL * salt / 3} ${y + wobble(salt)}`;
    return `M${x} ${y}C${bow(1)} ${bow(2)} ${x2} ${y2}`;
  }

  /** The tap area is the diamond between a line's dots and the middles of the boxes beside it. */
  function place(line: number) {
    const { x, y, x2, y2 } = ends(line);
    const percent = (value: number) => `${value / span * 100}%`;
    return `left:${percent((x + x2 - CELL) / 2 + MARGIN)};top:${percent((y + y2 - CELL) / 2 + MARGIN)};width:${percent(CELL)};height:${percent(CELL)}`;
  }

  function label(line: number) {
    const closes = boxesClosedBy(line, view.lines, size).length;
    return `${lineLabel(line, size)}${closes ? `, closes ${countBoxes(closes)}` : ''}`;
  }

  function choose(line: number) {
    if (busy) return;
    cursor = line;
    if (pencil !== line) {
      pencil = line;
      return;
    }
    ondraw?.(line);
  }

  const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

  async function focusLine(line: number) {
    cursor = line;
    await tick();
    grid?.querySelector<HTMLElement>(`[data-line="${line}"]`)?.focus();
  }

  function keydown(event: KeyboardEvent, line: number) {
    // A held Enter must not pencil a line and ink it in one press.
    if (event.repeat && (event.key === 'Enter' || event.key === ' ')) return event.preventDefault();
    if (event.key === 'Escape' && pencil !== null) {
      pencil = null;
      return;
    }
    const arrow = ARROWS[event.key];
    if (!arrow) return;
    event.preventDefault();
    const middle = (at: number) => { const { x, y, x2, y2 } = ends(at); return [(x + x2) / 2, (y + y2) / 2]; };
    const [x, y] = middle(line);
    const [dx, dy] = arrow;
    const next = open.flatMap((other) => {
      const [ox, oy] = middle(other);
      const ahead = (ox - x) * dx + (oy - y) * dy;
      const aside = Math.abs((ox - x) * dy) + Math.abs((oy - y) * dx);
      return ahead > 0 ? [{ other, cost: ahead + aside * 2 }] : [];
    }).sort((a, b) => a.cost - b.cost)[0];
    if (next) void focusLine(next.other);
  }

  // Line buttons go when a line is drawn or the turn passes. A keyboard that was on one
  // waits on the sheet, then picks up at the nearest open line.
  let refocus = false;
  $effect.pre(() => {
    void [view.lines, drawable];
    const at = document.activeElement;
    refocus = !!grid && (at === grid || (grid.contains(at) && !!at?.matches(':focus-visible')));
  });
  $effect(() => {
    void [view.lines, drawable];
    const at = document.activeElement;
    if (!refocus || (at !== document.body && at !== grid)) return;
    if (!drawable || !open.length) return grid?.focus({ preventScroll: true });
    const from = ends(cursor ?? open[0]);
    const distance = (line: number) => {
      const to = ends(line);
      return Math.abs(to.x + to.x2 - from.x - from.x2) + Math.abs(to.y + to.y2 - from.y - from.y2);
    };
    void focusLine(open.reduce((best, line) => distance(line) < distance(best) ? line : best));
  });
</script>

<div class="sheet" bind:this={grid} role="group" tabindex="-1"
  aria-label={`${size} by ${size} grid, ${open.length} ${open.length === 1 ? 'line' : 'lines'} left`}>
  <svg viewBox="{-MARGIN} {-MARGIN} {span} {span}" aria-hidden="true">
    <g class="ruling">
      {#each { length: size * 4 + 3 }, step}
        {@const at = (step - 1) * CELL / 4}
        <path d="M{at} {-MARGIN}V{span}M{-MARGIN} {at}H{span}" />
      {/each}
    </g>

    {#each view.owners as owner, box (box)}
      {#if owner !== null}
        {@const x = box % size * CELL}
        {@const y = Math.floor(box / size) * CELL}
        <g class="claimed pen-{seatTone(owner)}">
          <rect {x} {y} width={CELL} height={CELL} />
          <text x={x + CELL / 2} y={y + CELL / 2} dy=".36em" class:pair={marks[owner].length > 1}>{marks[owner]}</text>
        </g>
      {/if}
    {/each}

    {#if view.lastLine !== null && view.phase !== 'game-over'}<path class="latest" d={stroke(view.lastLine)} />{/if}
    {#each view.lines as seat, line (line)}
      {#if seat !== null}
        <path class="line pen-{seatTone(seat)}" class:fresh={line === view.lastLine} pathLength="1" d={stroke(line)} />
      {/if}
    {/each}
    {#if drawable && pencil !== null && view.lines[pencil] === null}
      <path class="pencil pen-{seatTone(mySeat)}" d={stroke(pencil)} />
    {/if}
    {#if drawable && focused !== null && view.lines[focused] === null}
      {@const { x, y, x2, y2 } = ends(focused)}
      <rect class="focus" x={x - 13} y={y - 13} width={x2 - x + 26} height={y2 - y + 26} rx="13" />
    {/if}

    {#each { length: (size + 1) ** 2 }, dot}
      <circle cx={dot % (size + 1) * CELL} cy={Math.floor(dot / (size + 1)) * CELL} r="8" />
    {/each}
  </svg>

  {#if drawable}
    {#each open as line (line)}
      <button type="button" class="pen-{seatTone(mySeat)}" class:upright={!lineAt(line, size).horizontal} data-line={line}
        style={place(line)} tabindex={line === tabStop ? 0 : -1}
        aria-label={label(line)} aria-pressed={pencil === line} onclick={() => choose(line)}
        onkeydown={(event) => keydown(event, line)}
        onfocus={(event) => { focused = event.currentTarget.matches(':focus-visible') ? line : null; }}
        onblur={() => { focused = null; }}></button>
    {/each}
  {/if}
</div>

<style>
  .sheet { position: relative; width: 100%; aspect-ratio: 1; box-sizing: border-box; overflow: hidden;
    border: 2.5px solid var(--color-espresso, #3b2f2f); border-radius: 18px; background: var(--color-paper, #fff); }
  svg { display: block; width: 100%; height: 100%; }
  .ruling path { stroke: var(--color-espresso, #3b2f2f); stroke-width: 1; opacity: .07; }
  circle { fill: var(--color-espresso, #3b2f2f); }

  .line, .pencil, .latest { fill: none; stroke-linecap: round; }
  .line { stroke: var(--pen); stroke-width: 9; }
  .latest { stroke: var(--color-mustard, #d4a843); stroke-width: 26; opacity: .55; }
  .pencil { stroke: var(--pen); stroke-width: 8; stroke-dasharray: 13 15; }
  .focus { fill: none; stroke: var(--color-espresso, #3b2f2f); stroke-width: 4; }

  .claimed rect { fill: var(--pen); opacity: .2; }
  .claimed text { fill: var(--pen); font: 900 58px var(--font-heading, Nunito, sans-serif); text-anchor: middle; }
  .claimed text.pair { font-size: 44px; }

  button { position: absolute; margin: 0; padding: 0; border: 0; background: transparent; cursor: pointer; touch-action: manipulation;
    clip-path: polygon(50% 0, 100% 50%, 50% 100%, 0 50%); -webkit-tap-highlight-color: transparent; }
  button:focus { outline: none; }
  /* Where the line would go, for a mouse. */
  @media (hover: hover) {
    button:hover:not([aria-pressed='true'])::before { content: ''; position: absolute; inset: 46% 12%; border-radius: 99px; background: var(--pen); opacity: .35; }
    button.upright:hover:not([aria-pressed='true'])::before { inset: 12% 46%; }
  }

  @media (prefers-reduced-motion: no-preference) {
    .fresh { stroke-dasharray: 1; animation: draw .28s ease-out; }
    .claimed { animation: claim .3s .12s ease-out backwards; }
  }
  @keyframes draw { from { stroke-dashoffset: 1; } }
  @keyframes claim { from { opacity: 0; } }
</style>
