<script lang="ts">
  import type { GameView } from '@parlor/game-types';
  import { DiceTray, PipDie } from '@parlor/ui';
  import { scoringSelections } from '@parlor/farkle/rules';
  import SharedBoard from './SharedBoard.svelte';
  import ScorePad, { type PadColumn, type PadRow } from './ScorePad.svelte';
  import MoveLog, { type LogLine } from './MoveLog.svelte';

  type Farkle = GameView<'farkle'>;

  let { view }: { view: Farkle } = $props();
  /** The rail fits this many rounds of turns. */
  const RAIL_ROUNDS = 6;

  let names = $derived(new Map(view.players.map(({ id, name }) => [id, name])));
  let seats = $derived(new Map(view.players.map(({ id }, seat) => [id, seat])));
  let active = $derived(view.players.find(({ id }) => id === view.activePlayerId));
  let next = $derived(view.players.find(({ id }) => id === view.nextPlayerId));
  let over = $derived(view.phase === 'game-over');
  let best = $derived(Math.max(...view.players.filter(({ out }) => !out).map(({ score }) => score)));
  let winners = $derived(view.players.filter(({ id }) => view.winnerIds.includes(id)));
  let scoringDice = $derived(new Set(scoringSelections(view.dice, view.rules).flatMap(({ indices }) => indices)));
  let turns = $derived(view.turns ?? []);

  let title = $derived(
    over ? winners.length > 1 ? 'Shared win!' : winners.length ? `${winners[0].name} wins!` : 'Game over'
      : view.phase === 'bust' ? 'Farkle!'
      : view.phase === 'banked' ? `${active?.name} banks`
      : `${active?.name}’s turn`,
  );
  let detail = $derived(
    over ? `${best.toLocaleString()} points after ${view.round} ${view.round === 1 ? 'round' : 'rounds'}`
      : view.phase === 'bust' ? view.penalty ? `Third farkle in a row: ${active?.name} loses the turn and ${view.penalty} more` : `${active?.name} loses their turn points`
      : view.phase === 'banked' ? 'Points go on the pad'
      : view.phase === 'selecting' ? 'Choosing dice to keep'
      : view.kept.length && view.diceToRoll === 6 ? 'Hot dice! All six can roll again'
      : view.canBank ? 'Roll again or bank' : `Ready to roll ${view.diceToRoll} dice`,
  );

  function points(value: number): string {
    return value < 0 ? `−${Math.abs(value)}` : String(value);
  }

  // A column per round round the table: what each player banked, or F for a farkle.
  let firstRound = $derived(Math.max(1, view.round - RAIL_ROUNDS + 1));
  let columns = $derived<PadColumn[]>(Array.from({ length: Math.min(view.round, RAIL_ROUNDS) }, (_, index) => {
    const round = firstRound + index;
    return { key: `round-${round}`, label: String(round), title: `Round ${round}`, current: !over && round === view.round };
  }));

  let rows = $derived<PadRow[]>(view.players.map((player, seat) => ({
    id: player.id, name: player.name, seat,
    cells: columns.map((_column, index) => {
      const round = firstRound + index;
      const turn = turns.find((entry) => entry.round === round && entry.playerId === player.id);
      if (turn?.farkle) {
        return turn.penalty
          ? { value: points(-turn.penalty), label: `Third farkle, ${turn.penalty} penalty` }
          : { value: 'F', tone: 'faint' as const, label: 'Farkle' };
      }
      if (turn) return { value: String(turn.points), label: `Banked ${turn.points}` };
      if (!over && round === view.round && player.id === view.activePlayerId && view.turnScore) {
        return { value: `+${view.turnScore}`, tone: 'faint' as const, label: `${view.turnScore} unbanked` };
      }
      return { value: '', label: player.out ? 'Left' : 'No turn yet' };
    }),
    total: points(player.score),
    leader: !player.out && player.score > 0 && player.score === best,
    active: !over && player.id === view.activePlayerId,
    away: player.out || (!player.connected && !player.bot),
  })));

  const finalColumns: PadColumn[] = [
    { key: 'best', label: 'Best turn', title: 'Biggest single bank' },
    { key: 'banks', label: 'Banked', title: 'Turns banked, of turns taken' },
    { key: 'farkles', label: 'Farkles', title: 'Turns lost to a farkle' },
  ];

  let finalRows = $derived<PadRow[]>(view.players.map((player, seat) => ({ player, seat }))
    .sort((a, b) => Number(a.player.out) - Number(b.player.out) || b.player.score - a.player.score)
    .map(({ player, seat }) => {
      const mine = turns.filter((turn) => turn.playerId === player.id);
      const banked = mine.filter((turn) => !turn.farkle);
      const top = Math.max(0, ...banked.map((turn) => turn.points));
      return {
        id: player.id, name: player.name, seat,
        cells: [
          { value: top ? String(top) : '–', tone: top ? undefined : 'faint' as const },
          { value: `${banked.length}/${mine.length}`, label: `Banked ${banked.length} of ${mine.length} turns` },
          { value: String(mine.length - banked.length), tone: mine.length - banked.length ? undefined : 'faint' as const },
        ],
        total: points(player.score),
        leader: view.winnerIds.includes(player.id),
        away: player.out,
      };
    }));

  let lines = $derived<LogLine[]>([...(view.log ?? [])].reverse().map((event) => {
    const actor = { name: names.get(event.playerId) ?? 'Someone', seat: seats.get(event.playerId) ?? 0 };
    switch (event.kind) {
      case 'bank':
        return { key: event.seq, actor, text: event.firstBank ? `banked ${event.points} and is on the board` : `banked ${event.points}, now ${event.total}` };
      case 'farkle':
        return { key: event.seq, actor, text: `farkled${event.lost ? ` and lost ${event.lost}` : ''}${event.penalty ? `, plus a ${event.penalty} penalty for three in a row` : ''}` };
      case 'hot-dice':
        return { key: event.seq, actor, text: `has hot dice with ${event.turnScore} riding` };
      case 'final-round':
        return { key: event.seq, actor, text: `reached ${event.total}. Everyone else gets one last turn` };
    }
  }));
</script>

{#snippet rail()}
  <ScorePad title="Score pad" {columns} {rows} totalLabel="Points" />
  <p class="goal">{view.finalRound ? 'Final turns' : `Playing to ${view.rules.target.toLocaleString()}`}{next ? ` · ${next.name} is up next` : ''}</p>
  <MoveLog {lines} />
{/snippet}

{#snippet finale()}
  <ScorePad title="Final score pad" large columns={finalColumns} rows={finalRows} totalLabel="Points" />
{/snippet}

<SharedBoard label="Farkle dice table" {title} {detail} sidebar={over ? undefined : rail} finale={over ? finale : undefined}>
  {#if !over}
    <div class="stage">
      <div class="dice">
        <DiceTray dice={view.dice} count={view.diceToRoll} rollId={view.rollNumber}
          eligible={view.phase === 'selecting' ? scoringDice : undefined} />
      </div>
      <div class="turn-total">
        <strong>{view.turnScore.toLocaleString()}</strong>
        <span>{view.phase === 'bust' ? 'points lost' : view.phase === 'banked' ? 'points banked' : 'unbanked points'}</span>
      </div>
      {#if view.kept.length}
        <div class="kept" aria-label="Kept this turn">
          <span>Kept</span>
          {#each view.kept as group, index (index)}
            <span class="kept-group">
              {#each group.dice as die, dieIndex (dieIndex)}<PipDie value={die} />{/each}
              <strong>+{group.points.toLocaleString()}</strong>
            </span>
          {/each}
        </div>
      {/if}
    </div>
  {/if}
</SharedBoard>

<style>
  .stage { display: grid; justify-items: center; gap: clamp(14px, 2.2vw, 30px); width: 100%; }
  .dice { --die-size: clamp(39px, 5.4vw, 96px); --dice-gap: clamp(5px, 0.85vw, 14px); }
  .turn-total { display: grid; gap: 2px; }
  .turn-total strong { font: 900 clamp(3rem, 6vw, 7rem)/.9 var(--font-heading); font-variant-numeric: tabular-nums; }
  .turn-total span { font-size: clamp(1rem, 1.5vw, 1.5rem); }
  .kept { display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 8px; max-height: 8rem; overflow: auto; padding: 10px; border: 2px solid var(--color-espresso); border-radius: 12px; background: var(--color-linen); color: var(--color-espresso); }
  .kept-group { --die-size: clamp(19px, 2vw, 30px); display: inline-flex; align-items: center; gap: 3px; margin-inline: 4px; }
  .goal { margin: -8px 0 0; font-size: clamp(.95rem, 1.2vw, 1.25rem); font-weight: 600; color: var(--color-ink-muted); }
</style>
