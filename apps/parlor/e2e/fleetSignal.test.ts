import { test, expect } from '@playwright/test';

test('a rival sees a wreck only after the last ship section is hit', async ({ page, browser }) => {
  const guest = await browser.newPage();
  try {
    await page.goto('/games');
    await page.getByRole('button', { name: 'Play Fleet Signal', exact: true }).click();
    await page.getByPlaceholder('Enter your name').fill('Alex');
    await page.getByRole('button', { name: 'Create Room' }).click();
    await expect(page).toHaveURL(/\/lobby\/[A-Z2-9]{4}$/);
    await guest.goto('/');
    await guest.getByLabel('Room code').fill(page.url().split('/').pop()!);
    await guest.getByPlaceholder('Your name').fill('Bea');
    await guest.getByRole('button', { name: 'Join', exact: true }).click();
    await guest.getByRole('button', { name: 'Ready', exact: true }).click();
    await page.getByRole('button', { name: 'Start Game' }).click();
    for (const captain of [page, guest]) {
      await captain.getByRole('button', { name: 'A1 unknown' }).click();
      await captain.getByRole('button', { name: 'B1 unknown' }).click();
      await captain.getByRole('button', { name: 'Lock in' }).click();
    }
    const enemy = page.locator('section').filter({ has: page.getByRole('heading', { name: /Bea/ }) }).last();
    await enemy.getByRole('button', { name: 'B1 unknown' }).click();
    await expect(enemy.getByRole('button', { name: 'B1 hit' })).toBeVisible();
    await expect(enemy.locator('.ship-hull')).toHaveCount(0);
    await guest.getByRole('button', { name: 'F6 unknown' }).first().click();
    await enemy.getByRole('button', { name: 'B2 unknown' }).click();
    await expect(enemy.locator('.ship-hull.sunk')).toBeVisible();
    await expect(enemy.locator('.ship-hull')).toHaveCount(1);
  } finally {
    await guest.close();
  }
});
