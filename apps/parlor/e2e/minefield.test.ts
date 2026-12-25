import { test, expect } from '@playwright/test';

for (const mode of ['Solo', 'Cooperative', 'Competitive']) {
  test(`Minefield opens a safe clearing in ${mode}`, async ({ page }) => {
    if (mode === 'Solo') await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/games');
    await page.getByRole('button', { name: 'Play Minefield', exact: true }).click();
    await page.getByPlaceholder('Enter your name').fill('Alex');
    await page.getByRole('button', { name: 'Create Room' }).click();
    if (mode !== 'Solo')
      await page
        .getByRole('button', { name: /^Add bot/ })
        .first()
        .click();
    await page.getByRole('button', { name: 'Start Game' }).click();
    if (mode !== 'Solo') await page.getByRole('button', { name: mode, exact: true }).click();
    await page.getByRole('button', { name: /Hard.*16 mines/ }).click();
    await page.getByRole('button', { name: 'Start digging' }).click();
    await page.getByRole('button', { name: 'D4 hidden' }).click();
    await expect(page.getByRole('button', { name: 'D4 0' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^⚑ Flag/ })).toBeEnabled();
    if (mode === 'Competitive') await expect(page.getByText('Alex · 1 pts')).toBeVisible();
  });
}
