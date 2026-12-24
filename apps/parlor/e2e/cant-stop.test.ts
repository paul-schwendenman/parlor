import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 } });

test("a Can't Stop player rolls, moves, and stops", async ({ page }) => {
  await page.goto('/games');
  const game = page.getByRole('article').filter({ has: page.getByRole('heading', { name: "Can't Stop", exact: true }) });
  await game.getByRole('button', { name: 'How to play' }).click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Pair the dice' })).toBeVisible();
  await page.keyboard.press('Escape');
  await game.getByRole('button', { name: "Play Can't Stop", exact: true }).click();
  await page.getByPlaceholder('Enter your name').fill('Alex');
  await page.getByRole('button', { name: 'Create Room' }).click();
  await page.getByRole('button', { name: /^Add bot to seat/ }).first().click();
  await page.getByRole('button', { name: 'Start Game' }).click();

  const roll = page.getByRole('button', { name: 'Roll', exact: true });
  await expect(roll).toBeVisible({ timeout: 20_000 });
  await roll.click();
  const pairings = page.getByRole('list', { name: 'Pairings' });
  const move = pairings.getByRole('button').first();
  const busted = page.getByText('You busted!');
  await expect(move.or(busted)).toBeVisible();
  if (await busted.isVisible()) return;
  // Tapping the same move over and over only ever selects it.
  await move.click({ clickCount: 4, delay: 40 });
  await expect(move).toHaveAttribute('aria-pressed', 'true');
  const stop = page.getByRole('button', { name: /^Stop/ });
  await expect(stop).toBeDisabled();

  // Nor do extra taps on Move spill into a roll.
  const confirm = page.getByRole('button', { name: /^Move / });
  await page.waitForTimeout(600);
  const box = (await confirm.boundingBox())!;
  for (let tap = 0; tap < 5; tap++) {
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(120);
  }
  await expect(stop).toContainText(/^Stop\s+Bank \d spaces?/);
  await expect(page.getByRole('button', { name: /^Roll/ })).toBeInViewport({ ratio: 1 });
  await page.waitForTimeout(600);
  await stop.click();
  await expect(page.getByRole('listitem', { name: /Alex on \d/ }).first()).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('board.png'), fullPage: true });
});
