<script lang="ts">
  import { page } from '$app/state';
  import SharedScreen from '$lib/components/watch/SharedScreen.svelte';
</script>

{#key page.params.roomCode}
  <SharedScreen code={page.params.roomCode ?? ''} />
{/key}
