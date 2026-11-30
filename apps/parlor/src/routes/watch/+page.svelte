<script lang="ts">
  import { page } from '$app/state';
  import SharedScreen from '$lib/components/watch/SharedScreen.svelte';

  // Read once: the screen swaps the address to its room code after opening it.
  const gameId = page.url.searchParams.get('game');
</script>

<!-- A new shared screen: opens a room and shows its code until players join. -->
<SharedScreen {gameId} />
