<script lang="ts">
  // With a stride, anchor to the corresponding CSS grid tracks. Otherwise
  // the caller supplies an already positioned wrapper (e.g. a labeled chart).
  let {
    cells,
    stride,
    sunk = false,
  }: {
    cells: number[];
    stride?: number;
    sunk?: boolean;
  } = $props();

  let first = $derived(Math.min(...cells));
  let vertical = $derived(!cells.includes(first + 1));
  let length = $derived(cells.length * 40);
  let placement = $derived(
    stride
      ? `grid-column: ${(first % stride) + 1} / span ${vertical ? 1 : cells.length}; grid-row: ${Math.floor(first / stride) + 1} / span ${vertical ? cells.length : 1}`
      : '',
  );
</script>

<svg
  aria-hidden="true"
  class="ship-hull"
  class:sunk
  style={placement}
  viewBox={vertical ? `0 0 40 ${length}` : `0 0 ${length} 40`}
  preserveAspectRatio="none"
>
  <g transform={vertical ? 'translate(40 0) rotate(90)' : undefined}>
    <path
      d={`M4 10 L13 6 H${length - 31} Q${length - 16} 6 ${length - 3} 20 Q${length - 16} 34 ${length - 31} 34 H13 L4 30 Z`}
      fill="currentColor"
      stroke="#09283a"
      stroke-width="2.5"
      stroke-linejoin="round"
    />
    <path
      d={`M8 26 H${length - 28} L${length - 7} 20 L${length - 23} 31 H14 L8 29 Z`}
      fill="#122b40"
      opacity=".22"
    />
    <path
      d={`M13 10 H${length - 31} L${length - 17} 14`}
      fill="none"
      stroke="white"
      stroke-width="2"
      opacity=".65"
    />
    <g fill="#102f40" opacity=".82">
      <rect x="10" y="14" width="4" height="12" rx="1" />
      <rect x={length / 2 - 12} y="13" width="19" height="14" rx="3" />
      <rect x={length / 2 + 3} y="10" width="6" height="20" rx="2" />
      <circle cx={length - 22} cy="20" r="5" />
      <rect x={length - 22} y="18.5" width="12" height="3" rx="1" />
      {#if cells.length > 2}
        <circle cx="25" cy="20" r="5" />
        <rect x="16" y="18.5" width="10" height="3" rx="1" />
      {/if}
    </g>
    <rect x={length / 2 - 9} y="16" width="9" height="8" rx="1" fill="currentColor" />
    {#if sunk}
      <path d="M34 6 L42 15 L35 22 L44 34" stroke="#311d27" stroke-width="4" fill="none" />
    {/if}
  </g>
</svg>

<style>
  svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
    z-index: 1;
    color: var(--ship-color, #81e5d0);
    filter: drop-shadow(0 1px 1px #04182d88);
  }
  svg.sunk {
    color: var(--wreck-color, #da704c);
  }
</style>
