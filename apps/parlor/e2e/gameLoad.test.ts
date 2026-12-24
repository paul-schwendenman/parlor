import { expect, test } from '@playwright/test';

// Boards download one game at a time, so a dropped connection can lose one.
test('a board that fails to download says so, and a reload brings it back', async ({ page }) => {
  const board = /yahtzee\/src\/GameView\.svelte(\?.*)?$/;
  await page.route(board, (route) => route.abort());
  await page.goto('/games');
  await page.getByRole('button', { name: 'Play Yahtzee', exact: true }).click();
  await page.getByPlaceholder('Enter your name').fill('Alex');
  await page.getByRole('button', { name: 'Create Room' }).click();
  await page.getByRole('button', { name: /^Add bot to seat/ }).first().click();
  await page.getByRole('button', { name: 'Start Game' }).click();

  await expect(page.getByRole('alert').filter({ hasText: 'The game didn’t load.' })).toBeVisible();
  await page.unroute(board);
  await page.getByRole('button', { name: 'Reload', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Yahtzee game' })).toBeVisible();
});
