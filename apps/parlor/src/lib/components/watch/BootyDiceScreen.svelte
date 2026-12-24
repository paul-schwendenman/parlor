<script lang="ts">
  import type { GameView } from '@parlor/game-types';
  import FaceIcon from '@parlor/booty-dice/face-icon';
  import SharedBoard from './SharedBoard.svelte';
  import ScorePad, { type PadColumn, type PadRow } from './ScorePad.svelte';
  import MoveLog, { type LogLine } from './MoveLog.svelte';

  type Booty = GameView<'booty-dice'>;
  type Player = Booty['players'][number];

  let { view }: { view: Booty } = $props();
  /** Doubloons that win outright. */
  const RICHES = 25;

  let active = $derived(view.players[view.currentPlayerIndex]);
  let winner = $derived(view.players.find(({ id }) => id === view.winnerId));
  let over = $derived(view.phase === 'ended');
  let title = $derived(over ? winner ? `${winner.name} wins!` : 'Game over' : `${active?.name}’s turn`);
  let detail = $derived(over ? winner ? winner.doubloons >= RICHES ? `${winner.doubloons} doubloons, rich enough to sail home` : 'The last crew afloat' : undefined
    : view.turnPhase === 'selecting_targets' ? 'Choosing a target'
    : view.turnPhase === 'resolving' ? 'Resolving the roll'
    : `${view.rollsRemaining} ${view.rollsRemaining === 1 ? 'roll' : 'rolls'} left`);
  const labels: Record<Booty['dice'][number]['face'], string> = {
    doubloon: 'Doubloon', x_marks_spot: 'X Marks the Spot', jolly_roger: 'Jolly Roger',
    cutlass: 'Cutlass', walk_plank: 'Walk the Plank', shield: 'Shield',
  };

  function tally(id: string) {
    return view.tallies?.[id] ?? { hits: 0, stolen: 0, outOnTurn: null };
  }

  let richest = $derived(Math.max(...view.players.filter((player) => !player.isEliminated).map(({ doubloons }) => doubloons)));

  const columns: PadColumn[] = [
    { key: 'lives', label: 'Lives', title: 'Lives left' },
    { key: 'shields', label: 'Shields', title: 'Shields up' },
  ];

  let rows = $derived<PadRow[]>(view.players.map((player, seat) => ({
    id: player.id, name: player.name, seat,
    cells: player.isEliminated
      ? [{ value: 'Out', tone: 'faint' as const }, { value: '', label: 'Out' }]
      : [
        { value: String(player.lives), label: `${player.lives} lives` },
        { value: String(player.shields), tone: player.shields ? undefined : 'faint' as const, label: `${player.shields} shields` },
      ],
    total: player.isEliminated ? '–' : player.doubloons,
    leader: !player.isEliminated && player.doubloons === richest,
    active: !over && player.id === active?.id,
    away: !player.isConnected && !player.isAI,
  })));

  // Best first: the winner, crews still afloat by doubloons, then the sunk, last to go first.
  function rank(player: Player): number {
    if (player.id === view.winnerId) return 1e9;
    if (!player.isEliminated) return 1e6 + player.doubloons;
    return tally(player.id).outOnTurn ?? 0;
  }

  const finalColumns: PadColumn[] = [
    { key: 'lives', label: 'Lives', title: 'Lives left' },
    { key: 'hits', label: 'Hits', title: 'Lives other crews lost to their attacks' },
    { key: 'stolen', label: 'Stolen', title: 'Doubloons taken from other crews' },
    { key: 'out', label: 'Sunk on', title: 'Turn they went down' },
  ];

  let finalRows = $derived<PadRow[]>(view.players.map((player, seat) => ({ player, seat }))
    .sort((a, b) => rank(b.player) - rank(a.player))
    .map(({ player, seat }) => {
      const { hits, stolen, outOnTurn } = tally(player.id);
      return {
        id: player.id, name: player.name, seat,
        cells: [
          { value: player.isEliminated ? '0' : String(player.lives), tone: player.isEliminated ? 'faint' as const : undefined },
          { value: String(hits), tone: hits ? undefined : 'faint' as const },
          { value: String(stolen), tone: stolen ? undefined : 'faint' as const },
          { value: outOnTurn ? String(outOnTurn) : '–', tone: outOnTurn ? undefined : 'faint' as const, label: outOnTurn ? `Sunk on turn ${outOnTurn}` : 'Still afloat' },
        ],
        total: player.doubloons,
        leader: player.id === view.winnerId,
      };
    }));

  const combos: Record<string, string> = { MUTINY: 'a Mutiny', SHIPWRECK: 'a Shipwreck', "BLACKBEARD'S CURSE": 'Blackbeard’s Curse' };

  /** The engine's sentences, recast to follow the player's name in the log. */
  function line(entry: Booty['gameLog'][number], name: string | undefined): { actor: boolean; text: string } | null {
    const message = entry.message;
    if (entry.type === 'roll' || entry.type === 'win') return null;
    if (entry.type === 'combo') {
      const combo = /\((.+)!\)$/.exec(message)?.[1];
      return combo ? { actor: true, text: `rolled ${combos[combo] ?? combo.toLowerCase()}` } : null;
    }
    if (entry.type === 'summary' && name) {
      const rest = message.slice(`${name}'s turn: `.length).replace(/\.$/, '').replace(/\. (?=[a-z])/g, ', ');
      return { actor: true, text: rest === 'nothing happened' ? 'had a quiet turn' : rest };
    }
    const plunder = message.replace(/^Captain's Plunder! /, '');
    if (name && plunder.startsWith(`${name} `)) {
      const rest = plunder.slice(name.length + 1)
        .replace(/^has been eliminated!$/, 'is sunk')
        .replace(/^takes (.+)!$/, plunder === message ? 'takes $1' : 'plunders $1');
      return { actor: true, text: rest };
    }
    if (name && message.startsWith(`${name}'s shield`)) return { actor: true, text: 'blocked a hit with a shield' };
    return { actor: false, text: message };
  }

  let lines = $derived<LogLine[]>([...view.gameLog].reverse().flatMap((entry, index) => {
    const seat = view.players.findIndex((player) => player.id === entry.playerId);
    const name = view.players[seat]?.name;
    const recast = line(entry, name);
    if (!recast) return [];
    return [{ key: entry.seq ?? `${entry.timestamp}-${index}`, actor: recast.actor && name ? { name, seat } : undefined, text: recast.text }];
  }));
</script>

{#snippet rail()}
  <ScorePad title="Crews" {columns} {rows} totalLabel="Coins" />
  <p class="goal">{RICHES} doubloons wins, or be the last crew afloat.</p>
  <MoveLog {lines} />
{/snippet}

{#snippet finale()}
  <ScorePad title="Final tally" large columns={finalColumns} rows={finalRows} totalLabel="Coins" />
{/snippet}

<SharedBoard {title} {detail} sidebar={over ? undefined : rail} finale={over ? finale : undefined}>
  {#if !over}
    <ul class="dice" aria-label="Pirate dice">
      {#each view.dice as die (die.id)}
        <li class:locked={die.locked}>
          <FaceIcon face={die.face} size="62%" />
          <span>{labels[die.face]}{die.locked ? ' · Kept' : ''}</span>
        </li>
      {/each}
    </ul>
  {/if}
</SharedBoard>

<style>
  ul { margin: 0; padding: 0; list-style: none; }
  .dice { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; }
  .dice li { display: grid; justify-items: center; align-content: center; gap: 4px; width: clamp(65px, 8vw, 120px); aspect-ratio: 1; padding: 4px; border: 2px solid var(--color-espresso); border-radius: 14px; background: var(--color-cream); color: var(--color-espresso); font-weight: 800; }
  .dice li.locked { background: var(--color-mustard-tint); }
  .dice span { font-size: clamp(.65rem, 1vw, .9rem); }
  .goal { margin: -8px 0 0; font-size: clamp(.95rem, 1.2vw, 1.25rem); font-weight: 600; color: var(--color-ink-muted); }
</style>
