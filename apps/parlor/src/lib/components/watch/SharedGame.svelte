<script lang="ts">
  import type { GameStateEnvelope } from '@parlor/game-types';
  import FarkleScreen from './FarkleScreen.svelte';
  import CantStopScreen from './CantStopScreen.svelte';
  import DotsAndBoxesScreen from './DotsAndBoxesScreen.svelte';
  import WordSplitScreen from './WordSplitScreen.svelte';

  import LiarsDiceScreen from './LiarsDiceScreen.svelte';

  import QuixxScreen from './QuixxScreen.svelte';

  import BootyDiceScreen from './BootyDiceScreen.svelte';

  import KingsCornerScreen from './KingsCornerScreen.svelte';

  import CrazyEightsScreen from './CrazyEightsScreen.svelte';

  import HeartsScreen from './HeartsScreen.svelte';

  import SpadesScreen from './SpadesScreen.svelte';

  import EuchreScreen from './EuchreScreen.svelte';

  import OhHellScreen from './OhHellScreen.svelte';

  let { state }: { state: GameStateEnvelope } = $props();
</script>

{#if state.gameId === 'farkle'}
  <FarkleScreen view={state.view} />
{:else if state.gameId === 'cant-stop'}
  <CantStopScreen view={state.view} />
{:else if state.gameId === 'dots-and-boxes'}
  <DotsAndBoxesScreen view={state.view} />
{:else if state.gameId === 'word-split'}
  <WordSplitScreen view={state.view} />
{:else if state.gameId === 'liars-dice'}
  <LiarsDiceScreen view={state.view} />
{:else if state.gameId === 'quixx'}
  <QuixxScreen view={state.view} />
{:else if state.gameId === 'booty-dice'}
  <BootyDiceScreen view={state.view} />
{:else if state.gameId === 'kings-corner'}
  <KingsCornerScreen view={state.view} />
{:else if state.gameId === 'crazy-eights'}
  <CrazyEightsScreen view={state.view} />
{:else if state.gameId === 'hearts'}
  <HeartsScreen view={state.view} />
{:else if state.gameId === 'spades'}
  <SpadesScreen view={state.view} />
{:else if state.gameId === 'euchre'}
  <EuchreScreen view={state.view} />
{:else if state.gameId === 'oh-hell'}
  <OhHellScreen view={state.view} />
{/if}
