import { expect, test } from '@playwright/test';

const games = [
  { name: "Liar's Dice", bots: 1, sidebar: 'Dice left' },
  { name: "Quixx", bots: 1, sidebar: "Score pad" },
  { name: "Booty Dice", bots: 1, sidebar: "Crews" },
  { name: "Kings Corner", bots: 1, sidebar: "Score pad" },
  { name: "Crazy Eights", bots: 1, sidebar: "Score pad" },
  { name: "Hearts", bots: 3, sidebar: "Score pad" },
  { name: "Spades", bots: 3, sidebar: "Score pad" },
  { name: "Euchre", bots: 3, sidebar: "Score pad" },
  { name: "Oh Hell", bots: 2, sidebar: "Score pad" },
];

for (const { name, bots, sidebar } of games) {
  test(`${name} shows its public table on a shared screen`, async ({ page }) => {
    await page.goto('/games');
    const game = page.getByRole('article').filter({ has: page.getByRole('heading', { name, exact: true }) });
    await game.getByRole('button', { name: /^Play / }).click();
    await page.getByPlaceholder('Enter your name').fill('Alex');
    await page.getByRole('button', { name: 'Create Room' }).click();

    const popup = page.waitForEvent('popup');
    await page.getByRole('link', { name: 'Open shared screen' }).click();
    const display = await popup;
    await display.setViewportSize({ width: 1440, height: 900 });
    await expect(display.getByRole('heading', { name: `Waiting for ${name}` })).toBeVisible();

    for (let count = 1; count <= bots; count++) {
      await page.getByRole('button', { name: /^Add bot to seat/ }).first().click();
      await expect(page.getByRole('button', { name: /^Remove Bot / })).toHaveCount(count);
    }
    await page.getByRole('button', { name: 'Start Game' }).click();
    await expect(display.getByRole('region', { name: 'Public table' })).toBeVisible();
    await expect(display.getByRole('heading', { name: sidebar })).toBeVisible();
    // The scorer's rail: the score pad's table and the move log beside the table.
    await expect(display.getByRole('region', { name: sidebar }).getByRole('table')).toBeVisible();
    await expect(display.getByRole('region', { name: 'Latest moves' })).toBeVisible();
    await expect(display.getByRole('button', { name: 'Full screen' })).toBeVisible();
    await expect(display.getByRole('button')).toHaveCount(1);
  });
}
