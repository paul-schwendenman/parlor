import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 } });

test('a Yahtzee player rolls, holds, scores and gets another turn after the bot plays', async ({ page }) => {
  await page.goto('/games');
  const game = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Yahtzee', exact: true }) });
  await game.getByRole('button', { name: 'How to play' }).click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Fill one box' })).toBeVisible();
  await page.keyboard.press('Escape');
  await game.getByRole('button', { name: "Play Yahtzee", exact: true }).click();
  await page.getByPlaceholder('Enter your name').fill('Alex');
  await page.getByRole('button', { name: 'Create Room' }).click();
  await page.getByRole('button', { name: /^Add bot to seat/ }).first().click();
  await page.getByRole('button', { name: 'Start Game' }).click();

  const roll = page.getByRole('button', { name: 'Roll', exact: true });
  await expect(roll).toBeEnabled({ timeout: 30_000 });
  // A seat opens that player's card, and rolling brings your own back.
  await page.getByRole('button', { name: /^Show Bot/ }).click();
  const botCard = page.getByRole('region', { name: /^Bot .*scorecard$/ });
  await expect(botCard).toBeVisible();
  // The bot may have gone first.
  const filledBoxes = botCard.getByRole('listitem').locator('.box.filled');
  const initialCount = await filledBoxes.count();
  await roll.press('Enter');
  await expect(page.getByRole('region', { name: 'Your scorecard' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Roll again' })).toBeFocused();
  const tray = page.getByRole('group', { name: 'Rolled dice' });
  await tray.getByRole('button').first().click();
  await expect(tray.getByRole('button', { pressed: true })).toHaveCount(1);
  const card = page.getByRole('region', { name: 'Your scorecard' });
  // A double tap picks a box; its second half must not undo the pick.
  await card.getByRole('button', { name: /^Chance, \d+ points/ }).dblclick();
  await page.getByRole('button', { name: /^Score \d+/ }).click();
  await expect(card.getByRole('listitem').filter({ hasText: 'Chance' })).toContainText(/\d/);
  await page.screenshot({ path: test.info().outputPath('board.png'), fullPage: true });
  await expect(roll).toBeEnabled({ timeout: 15_000 });
  await page.getByRole('button', { name: /^Show Bot/ }).click();
  await expect(filledBoxes).toHaveCount(initialCount + 1);
});

test('a rolled Yahtzee is picked, and a double tap cannot roll it away or score it', async ({ page }) => {
  // The dice are random, so rewrite the host's own view to five alike.
  const sent: string[] = [];
  await page.routeWebSocket(/socket\.io/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((message) => {
      if (String(message).includes('"game:action"')) sent.push(String(message));
      server.send(message);
    });
    server.onMessage((message) => {
      const text = String(message);
      const start = text.indexOf('[');
      if (!text.includes('"game:state"') || !text.includes('"yahtzee"')) return ws.send(message);
      const packet = JSON.parse(text.slice(start));
      const { view } = packet[1];
      if (view.canScore) {
        view.dice = [4, 4, 4, 4, 4];
        for (const option of view.scoreOptions) option.points = option.category === 'yahtzee' ? 50 : 0;
      }
      ws.send(text.slice(0, start) + JSON.stringify(packet));
    });
  });
  await page.goto('/games');
  await page.getByRole('button', { name: 'Play Yahtzee', exact: true }).click();
  await page.getByPlaceholder('Enter your name').fill('Alex');
  await page.getByRole('button', { name: 'Create Room' }).click();
  await page.getByRole('button', { name: /^Add bot to seat/ }).first().click();
  await page.getByRole('button', { name: 'Start Game' }).click();
  await page.getByRole('button', { name: 'Roll', exact: true }).click({ timeout: 30_000 });

  await expect(page.getByRole('button', { name: 'Score 50' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Yahtzee, 50 points' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Roll again' }).click();
  await page.getByRole('button', { name: 'Score 50' }).click();
  await page.waitForTimeout(1000);
  expect(sent).toHaveLength(1);
  await page.getByRole('button', { name: 'Score 50' }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1]).toContain('"score"');
});

test('five dice stay on one row on a phone held sideways', async ({ page }) => {
  await page.setViewportSize({ width: 740, height: 360 });
  await page.goto('/games');
  await page.getByRole('button', { name: 'Play Yahtzee', exact: true }).click();
  await page.getByPlaceholder('Enter your name').fill('Alex');
  await page.getByRole('button', { name: 'Create Room' }).click();
  await page.getByRole('button', { name: /^Add bot to seat/ }).first().click();
  await page.getByRole('button', { name: 'Start Game' }).click();
  await page.getByRole('button', { name: 'Roll', exact: true }).click({ timeout: 20_000 });

  const dice = page.getByRole('button', { name: /^Die \d showing/ });
  await expect(dice).toHaveCount(5);
  await expect.poll(async () => {
    const tops = await dice.evaluateAll((all) => all.map((die) => die.getBoundingClientRect().top));
    return Math.max(...tops) - Math.min(...tops);
  }).toBeLessThan(20);
});
