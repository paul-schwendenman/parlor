import { expect, test, type Page } from '@playwright/test';

async function startAgainstBot(page: Page) {
  await page.goto('/games');
  const game = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Battleship', exact: true }) });
  await game.getByRole('button', { name: 'How to play' }).click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Trade shots' })).toBeVisible();
  await page.keyboard.press('Escape');
  await game.getByRole('button', { name: 'Play Battleship', exact: true }).click();
  await page.getByPlaceholder('Enter your name').fill('Alex');
  await page.getByRole('button', { name: 'Create Room' }).click();
  await page.getByRole('button', { name: /^Add bot to seat/ }).first().click();
  await page.getByRole('button', { name: 'Start Game' }).click();
}

test.describe('with a mouse', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('places, picks up, undoes and trades shots with a bot', async ({ page }) => {
    await startAgainstBot(page);
    const own = page.getByRole('group', { name: 'Your fleet' });
    await expect(page.getByText('Place your Carrier (5)')).toBeVisible();
    await expect(page.getByText('Place 5 more ships to lock in.')).toBeVisible();
    await own.getByRole('button', { name: 'A1 open water' }).click();
    await expect(own.getByRole('button', { name: 'A5 Carrier' })).toBeVisible();

    // A ship that runs off the board is refused with a reason.
    await own.getByRole('button', { name: 'C8 open water' }).click();
    await expect(page.getByText("Your Battleship doesn't fit there. Pick another square or Rotate.")).toBeVisible();
    await page.getByRole('button', { name: 'Rotate' }).click();
    await own.getByRole('button', { name: 'C8 open water' }).click();
    await expect(own.getByRole('button', { name: 'F8 Battleship' })).toBeVisible();

    // Tapping a placed ship picks it up; Undo puts it back.
    await own.getByRole('button', { name: 'A3 Carrier' }).click();
    await expect(page.getByText('Place your Carrier (5)')).toBeVisible();
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(own.getByRole('button', { name: 'A3 Carrier' })).toBeVisible();

    // Shuffle replaces the layout, and Undo brings the hand-built one back.
    await page.getByRole('button', { name: 'Shuffle' }).click();
    await expect(page.getByText('Fleet ready')).toBeVisible();
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(own.getByRole('button', { name: 'F8 Battleship' })).toBeVisible();
    await page.getByRole('button', { name: 'Shuffle' }).click();
    await page.getByRole('button', { name: 'Lock in fleet' }).click();

    const waters = page.getByRole('group', { name: /'s waters$/ });
    for (const square of ['E5', 'E6', 'F5', 'B2', 'H8']) {
      await expect(page.getByText('Your shot. Pick a square.')).toBeVisible({ timeout: 10_000 });
      await waters.getByRole('button', { name: `${square} unknown` }).click();
      await expect(waters.getByRole('button', { name: new RegExp(`^${square} (hit|miss|sunk)`) })).toBeVisible();
    }
    await expect(page.getByRole('list', { name: 'Key' })).toBeVisible();
    await expect(page.getByText(/ of 5 ships left/).first()).toBeVisible();
  });

  test('moves around the grid with the arrow keys', async ({ page }) => {
    await startAgainstBot(page);
    const own = page.getByRole('group', { name: 'Your fleet' });
    await own.getByRole('button', { name: 'A1 open water' }).focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowRight');
    await expect(own.getByRole('button', { name: 'B2 open water' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(own.getByRole('button', { name: 'B6 Carrier' })).toBeVisible();
  });
});

test.describe('on a touch phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('previews on the first tap and acts on the second', async ({ page }) => {
    await startAgainstBot(page);
    const own = page.getByRole('group', { name: 'Your fleet' });
    await own.getByRole('button', { name: 'A1 open water' }).tap();
    await expect(own.getByRole('button', { name: 'A1 open water' })).toBeVisible();
    await own.getByRole('button', { name: 'A1 open water' }).tap();
    await expect(own.getByRole('button', { name: 'A5 Carrier' })).toBeVisible();
    await page.getByRole('button', { name: 'Shuffle' }).tap();
    await page.getByRole('button', { name: 'Lock in fleet' }).tap();

    const waters = page.getByRole('group', { name: /'s waters$/ });
    await expect(page.getByText('Your shot. Pick a square.')).toBeVisible({ timeout: 10_000 });
    await waters.getByRole('button', { name: 'D4 unknown' }).tap();
    await expect(page.getByText('Tap D4 again to fire.')).toBeVisible();
    await waters.getByRole('button', { name: 'D4 unknown' }).tap();
    await expect(waters.getByRole('button', { name: /^D4 (hit|miss|sunk)/ })).toBeVisible();
  });
});
