<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    variant?: 'primary' | 'secondary' | 'danger';
    disabled?: boolean;
    /** The one uppercase Nunito 900 action on a screen (DESIGN.md: Shout Once). */
    shout?: boolean;
    /** Makes it a toggle (aria-pressed); pressed is printed on butter. */
    pressed?: boolean;
    /** Fills its container and stacks its content centred: a label over a short note, as in a menu grid. */
    block?: boolean;
    onclick?: () => void;
    children: Snippet;
  }

  let { variant = 'primary', disabled = false, shout = false, pressed, block = false, onclick, children }: Props = $props();
</script>

<button type="button" class="btn btn-{variant}" class:shout class:block aria-pressed={pressed} {disabled} {onclick}>
  {@render children()}
</button>

<style>
  /*
   * DESIGN.md: every button is an ink-outlined pill. Tokens fall back for standalone games.
   * The ink follows the surface: espresso on the cream page, cream on a Felt table
   * (Felt sets the --surface-* ink, on-ink, ink-press, muted and disabled-fill).
   */
  .btn {
    min-height: 46px;
    padding: 0 20px;
    border: 2px solid var(--surface-ink, var(--color-espresso, #3B2F2F));
    border-radius: 999px;
    font-family: var(--font-body, 'DM Sans', system-ui, sans-serif);
    font-size: 1rem;
    font-weight: 700;
    cursor: pointer;
    transition: background 0.2s ease, border-color 0.2s ease, transform 0.1s ease;
  }

  .btn.block {
    width: 100%;
    display: grid;
    justify-items: center;
    align-content: center;
    gap: 1px;
    padding-block: 6px;
    line-height: 1.15;
  }

  .btn:active:not(:disabled) {
    transform: scale(0.98);
  }

  .btn:disabled {
    background: var(--surface-disabled-fill, var(--color-linen, #F5EDE0));
    border-color: var(--surface-muted, var(--color-espresso, #3B2F2F));
    border-style: dashed;
    color: var(--surface-muted, var(--color-ink-muted, #71625A));
    cursor: not-allowed;
  }

  .btn.shout {
    min-height: 56px;
    padding: 0 28px;
    font-family: var(--font-heading, 'Nunito', system-ui, sans-serif);
    font-size: 1.1875rem;
    font-weight: 900;
    letter-spacing: 0.02em;
    text-transform: uppercase;
  }

  .btn-primary {
    background: var(--surface-ink, var(--color-espresso, #3B2F2F));
    color: var(--surface-on-ink, var(--color-cream, #FDF6EC));
  }

  .btn-primary:hover:not(:disabled) {
    background: var(--surface-ink-press, #2E2727);
  }

  /* --btn-rest: a game may tint a resting secondary button (pressed and disabled still win). */
  .btn-secondary {
    background: var(--btn-rest, transparent);
    color: var(--surface-ink, var(--color-espresso, #3B2F2F));
  }

  .btn-secondary:hover:not(:disabled) {
    background: color-mix(in srgb, var(--surface-ink, #3B2F2F) 10%, transparent);
  }

  /* Pressed is printed on butter, so its ink is always espresso, whatever the surface. */
  .btn-secondary[aria-pressed='true'],
  .btn-secondary[aria-pressed='true']:hover:not(:disabled) {
    background: var(--color-mustard-tint, #F3E2B6);
    border-color: var(--color-espresso, #3B2F2F);
    border-width: 3px;
    color: var(--color-espresso, #3B2F2F);
    box-shadow: 0 0 0 2px var(--surface-ink, transparent);
  }

  .btn-danger {
    background: var(--color-danger, #991B1B);
    border-color: var(--color-danger, #991B1B);
    color: var(--color-cream, #FDF6EC);
  }

  .btn-danger:hover:not(:disabled) {
    background: #771D1A;
    border-color: #771D1A;
  }
</style>
