import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 } });

test('a Dots and Boxes phone pencils then inks a line while the shared screen follows', async ({ page }, testInfo) => {
  await page.goto('/games');
  const game = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Dots and Boxes', exact: true }) });
  await game.getByRole('button', { name: 'How to play' }).click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Close a box, go again' })).toBeVisible();
  await page.keyboard.press('Escape');
  await game.getByRole('button', { name: /^Play / }).click();
  await page.getByPlaceholder('Enter your name').fill('Alex');
  await page.getByRole('button', { name: 'Create Room' }).click();
  const popup = page.waitForEvent('popup');
  await page.getByRole('link', { name: 'Open shared screen' }).click();
  const display = await popup;
  await display.setViewportSize({ width: 1280, height: 720 });

  await page.getByRole('button', { name: /^Add bot to seat/ }).first().click();
  await page.getByRole('combobox', { name: 'Grid size' }).selectOption('4');
  await page.getByRole('button', { name: 'Start Game' }).click();

  const grid = page.getByRole('group', { name: /^4 by 4 grid/ });
  await expect(page.getByText('Tap a gap between two dots.')).toBeVisible({ timeout: 30_000 });
  const open = grid.getByRole('button');
  const before = await open.count();
  const line = grid.getByRole('button', { name: 'Row 3, box 2, top' });
  const other = grid.getByRole('button', { name: 'Row 3, box 3, top' });
  await other.click();
  await line.click();
  await expect(other).toHaveAttribute('aria-pressed', 'false');
  await expect(line).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Tap it again to ink it.')).toBeVisible();
  expect(await open.count()).toBe(before);
  await line.click();
  await expect(line).toHaveCount(0);

  const paper = display.getByRole('region', { name: 'Dots and Boxes grid' });
  await expect(paper.getByRole('group', { name: /^4 by 4 grid/ })).toBeVisible();
  await expect(display.getByRole('region', { name: 'Latest turns' }).getByText(/Alex drew a line/)).toBeVisible();
  await expect(paper.getByRole('button')).toHaveCount(0);
  expect(await display.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0);
  await display.screenshot({ path: testInfo.outputPath('dots-shared-screen.png'), animations: 'disabled' });
});

test('a keyboard keeps its place on the grid from turn to turn', async ({ page }) => {
  await page.goto('/games');
  const game = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Dots and Boxes', exact: true }) });
  await game.getByRole('button', { name: /^Play / }).click();
  await page.getByPlaceholder('Enter your name').fill('Alex');
  await page.getByRole('button', { name: 'Create Room' }).click();
  await page.getByRole('button', { name: /^Add bot to seat/ }).first().click();
  await page.getByRole('button', { name: 'Start Game' }).click();

  const grid = page.getByRole('group', { name: /^5 by 5 grid/ });
  await expect(page.getByText('Tap a gap between two dots.')).toBeVisible({ timeout: 30_000 });
  const start = grid.getByRole('button', { name: 'Row 3, box 3, top' });
  await start.focus();
  await page.keyboard.press('ArrowDown');
  const below = grid.getByRole('button', { name: 'Row 4, box 3, top' });
  // The bot may have opened on that line, in which case the arrow lands beside it.
  if (await below.count()) await expect(below).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(grid.locator('[aria-pressed="true"]')).toBeFocused();
  await page.keyboard.press('Enter');
  // The bot plays, then the keyboard is back on an open line.
  await expect(grid).toBeFocused();
  await expect(grid.locator('button:focus')).toHaveCount(1, { timeout: 5000 });
});
