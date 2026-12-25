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
  await expect(page.getByRole('group', { name: '12 by 12 ocean' }).getByRole('button')).toHaveCount(144);
  await button('A1 water').click();
  await button('B1 water').click();
  await button('C1 water').click();
  await button('Lock in').click();
  await button('Sonar').click();
  await page.getByRole('button', { name: /^H8 / }).click();
  await button('Sonar H8').click();
  await expect(page.getByText(/Enemy contacts at scan time/)).toBeVisible();
  await expect(button('Sonar')).toBeDisabled();
  await expect(button('Fire')).toBeVisible();
  const water = page.getByRole('button', { name: /^[A-P]\d+ water$/ }).first();
  const cell = (await water.getAttribute('aria-label'))!.split(' ')[0];
  await water.click();
  await button('Fire ' + cell).click();
  await expect(page.getByRole('button', { name: new RegExp('^' + cell + ' (hit|miss)') })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('both captains see launch damage and a shared wreck after ramming', async ({ page, browser }) => {
  const guest = await browser.newPage();
  try {
    await page.goto('/games');
    await page.getByRole('button', { name: 'Play Fleet Royale', exact: true }).click();
    await page.getByPlaceholder('Enter your name').fill('Alex');
    await page.getByRole('button', { name: 'Create Room' }).click();
    await expect(page).toHaveURL(/\/lobby\/[A-Z2-9]{4}$/);
    await guest.goto('/');
    await guest.getByLabel('Room code').fill(page.url().split('/').pop()!);
    await guest.getByPlaceholder('Your name').fill('Bea');
    await guest.getByRole('button', { name: 'Join', exact: true }).click();
    await guest.getByRole('button', { name: 'Ready', exact: true }).click();
    await page.getByRole('button', { name: 'Start Game' }).click();
    for (const [captain, cells] of [
      [page, ['A1', 'B1', 'C1']],
      [guest, ['A3', 'D1', 'E1']],
    ] as const) {
      for (const cell of cells)
        await captain.getByRole('button', { name: cell + ' water', exact: true }).click();
      await captain.getByRole('button', { name: 'Lock in' }).click();
    }
    for (const captain of [page, guest])
      await expect(captain.getByRole('button', { name: 'A3 your ship hit in collision' })).toBeVisible();
    await expect(page.locator('.ship-hull')).toHaveCount(3);
    await expect(page.getByRole('group', { name: '10 by 10 ocean' }).getByRole('button')).toHaveCount(100);
    await page.getByRole('button', { name: 'Relocate', exact: true }).click();
    await page.getByRole('button', { name: 'D1 water' }).click();
    await page.getByRole('button', { name: 'Relocate D1' }).click();
    for (const captain of [page, guest])
      await expect(captain.getByRole('button', { name: /^D1 .*wrecks Alex, Bea/ })).toBeVisible();
    await expect(guest.locator('.ship-hull.sunk')).toHaveCount(2);
    await guest.getByText(/Battle log/).click();
    await expect(guest.getByRole('list', { name: /Recent turns/ })).toContainText('Alex lost 1 ship');
  } finally {
    await guest.close();
  }
});
