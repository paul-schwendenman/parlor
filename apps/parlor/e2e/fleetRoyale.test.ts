import { test, expect } from '@playwright/test';

test('a captain deploys, scans and fires on a shared ocean with two bots', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/games');
  await page.getByRole('button', { name: 'Play Fleet Royale', exact: true }).click();
  await page.getByPlaceholder('Enter your name').fill('Alex');
  await page.getByRole('button', { name: 'Create Room' }).click();
  for (let i = 0; i < 2; i++)
    await page
      .getByRole('button', { name: /^Add bot/ })
      .first()
      .click();
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Start Game').click();
  await button('A1 water').click();
  await button('B1 water').click();
  await button('C1 water').click();
  await button('Lock in').click();
  await button('Sonar').click();
  await button('H8 water').click();
  await button('Sonar H8').click();
  await expect(page.getByText(/Enemy contacts at scan time/)).toBeVisible();
  await expect(button('Sonar')).toBeDisabled();
  await button('P16 water').click();
  await button('Fire P16').click();
  await expect(page.getByRole('button', { name: /^P16 (hit|miss)/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
