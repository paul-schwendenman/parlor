import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 } });

test("a Can't Stop phone plays while the shared screen follows the climb", async ({ page }, testInfo) => {
  await page.goto('/games');
  const game = page.getByRole('article').filter({ has: page.getByRole('heading', { name: "Can't Stop", exact: true }) });
  await game.getByRole('button', { name: /^Play / }).click();
  await page.getByPlaceholder('Enter your name').fill('Alex');
  await page.getByRole('button', { name: 'Create Room' }).click();
  const popup = page.waitForEvent('popup');
  await page.getByRole('link', { name: 'Open shared screen' }).click();
  const display = await popup;
  await display.setViewportSize({ width: 1280, height: 720 });
  await expect(display.getByRole('heading', { name: "Waiting for Can't Stop" })).toBeVisible();

  await page.getByRole('button', { name: /^Add bot to seat/ }).first().click();
  await page.getByRole('button', { name: 'Start Game' }).click();
  const table = display.getByRole('region', { name: "Can't Stop board" });
  await expect(table.getByRole('list', { name: 'Board' }).getByRole('listitem')).toHaveCount(11);
  await expect(display.getByRole('heading', { name: 'First to 3 columns' })).toBeVisible();

  const roll = page.getByRole('button', { name: 'Roll', exact: true });
  await expect(roll).toBeEnabled({ timeout: 30_000 });
  await expect(table.getByRole('heading', { name: 'Alex’s turn' })).toBeVisible();
  await roll.click();
  // The first roll of a turn, this early in the game, always has a move.
  const move = page.getByRole('list', { name: 'Pairings' }).getByRole('button').first();
  await expect(table.getByRole('list', { name: 'Pairings' })).toBeVisible();
  await page.waitForTimeout(600);
  await move.click();
  await page.getByRole('button', { name: /^Move / }).click();
  await expect(table.getByText('Roll again or stop?')).toBeVisible();
  await expect(table.getByRole('listitem', { name: /runner on/ }).first()).toBeVisible();
  await display.screenshot({ path: testInfo.outputPath('cant-stop-shared-screen.png'), animations: 'disabled' });

  // The whole table fits the screen, and the screen has no game controls.
  expect(await display.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0);
  await expect(display.getByRole('button', { name: /^(Roll|Stop)/ })).toHaveCount(0);

  await page.waitForTimeout(600);
  await page.getByRole('button', { name: /^Stop/ }).click();
  await expect(display.getByRole('region', { name: 'Latest moves' }).getByText(/Alex moved up/)).toBeVisible();
  await display.reload();
  await expect(display.getByRole('region', { name: 'Latest moves' }).getByText(/Alex moved up/)).toBeVisible();
});
