import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 } });

test('a Harbor Dice player holds a die, rerolls, and records a category', async ({ page }) => {
  await page.goto('/games');
  const game = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Harbor Dice', exact: true }) });
  await game.getByRole('button', { name: 'How to play' }).click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Roll and hold' })).toBeVisible();
  await page.keyboard.press('Escape');
  await game.getByRole('button', { name: "Play Harbor Dice", exact: true }).click();
  await page.getByPlaceholder('Enter your name').fill('Alex');
  await page.getByRole('button', { name: 'Create Room' }).click();
  await page.getByRole('button', { name: /^Add bot to seat/ }).first().click();
  await page.getByRole('button', { name: 'Start Game' }).click();

  const roll = page.getByRole('button', { name: 'Roll', exact: true });
  await expect(roll).toBeEnabled({ timeout: 20_000 });
  await roll.click();
  await expect(page.getByText(/^Your turn · 2 rolls left$/)).toBeVisible();
  const first = page.getByRole('group', { name: 'Rolled dice' }).getByRole('button').first();
  await first.click();
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  const face = (await first.getAttribute('aria-label'))!.replace(', held', '');
  await page.getByRole('button', { name: 'Roll again' }).click();
  await expect(page.getByText(/^Your turn · 1 roll left$/)).toBeVisible();
  await expect(first).toHaveAttribute('aria-label', `${face}, held`);

  // A box is picked first; the shouted button scores it, so a stray tap never ends the turn.
  const log = page.getByRole('region', { name: 'Your harbour log' });
  const box = log.getByRole('button', { name: /^Ones, / });
  await box.click();
  await expect(box).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText(/^(Score \d+ in Ones\?|Scratch Ones for 0\?)$/)).toBeVisible();
  await page.getByRole('button', { name: /^(Score \d+|Scratch for 0)$/ }).click();
  await expect(page.getByText(/^You (scored \d+|scratched Ones)$/)).toBeVisible();
});
