import { expect, type Locator, type Page } from '@playwright/test';

/**
 * The lobby ballot shows a short table of games; the rest of the shelf is in
 * the "Find another game" sheet. Tests that need a particular game go through
 * the sheet, since the table's picks vary by round.
 */
export async function openFindGame(page: Page, query = ''): Promise<Locator> {
  await page.getByRole('button', { name: /^Find another game/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Find a game' });
  await expect(sheet).toBeVisible();
  if (query) await sheet.getByRole('searchbox', { name: 'Search games' }).fill(query);
  return sheet;
}

/** A game's row button: "Pick X" for the host, "Suggest X" for everyone else. */
export function gameRow(scope: Page | Locator, name: string): Locator {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return scope.getByRole('button', { name: new RegExp(`^(Pick|Suggest) ${escaped}$`) });
}

/** Pick (host) or suggest (guest) a game from the sheet; the sheet closes on the table. */
export async function suggestGame(page: Page, name: string): Promise<void> {
  const sheet = await openFindGame(page, name);
  await gameRow(sheet, name).click();
  await expect(sheet).toBeHidden();
  await expect(gameRow(page, name)).toHaveAttribute('aria-pressed', 'true');
}

/** Open a game's rules sheet from the browse sheet, for Play this / Suggest. */
export async function rulesFromSheet(page: Page, name: string): Promise<Locator> {
  const sheet = await openFindGame(page, name);
  await sheet.getByRole('button', { name: `How to play ${name}`, exact: true }).click();
  const rules = page.getByRole('dialog', { name: `How to play ${name}` });
  await expect(rules).toBeVisible();
  return rules;
}

/** Close the browse sheet. (Escape in a search field with text clears it first.) */
export async function closeFindGame(page: Page): Promise<void> {
  const sheet = page.getByRole('dialog', { name: 'Find a game' });
  await sheet.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(sheet).toBeHidden();
}
