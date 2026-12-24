import type { CantStopView } from './types.js';

/** Long enough for the dice to land, so they break the news of a bust before the words do. */
const DICE_LAND_MS = 650;

/** Whether a bust can be announced yet. Call while a component initialises. */
export function bustReveal(view: () => CantStopView) {
  let landed = $state(false);
  const busted = $derived(view().phase === 'busted');
  $effect(() => {
    landed = false;
    if (!busted) return;
    const timer = setTimeout(() => { landed = true; }, DICE_LAND_MS);
    return () => clearTimeout(timer);
  });
  return {
    /** The roll is a bust and the dice have landed. */
    get busted() { return busted && landed; },
    /** The roll is a bust but the dice are still settling. */
    get landing() { return busted && !landed; },
  };
}
