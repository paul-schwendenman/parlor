import { expect, test, type Browser } from '@playwright/test';
import { closeFindGame, openFindGame, suggestGame } from './lobbyHelpers.js';

async function phonePage(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  return { context, page: await context.newPage() };
}

test('a laptop opens a shared screen and the first phone to join hosts', async ({ page, browser }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Create a room', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox', { name: 'Use this screen as the shared table' }).check();
  await expect(dialog.getByLabel('Your name')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Open shared screen' }).click();

  // Straight to the table screen: no control page on the laptop.
  await expect(page).toHaveURL(/\/watch\/[A-Z0-9]{4}$/);
  const roomCode = new URL(page.url()).pathname.split('/').pop()!;
  await expect(page.getByLabel(`Room code ${roomCode}`, { exact: true })).toHaveClass(/\broom-code-pill\b/);
  await expect(page.getByRole('img', { name: `Scan to join room ${roomCode}` })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Join on your phone' })).toBeVisible();

  // A reload keeps watching the same room.
  await page.reload();
  await expect(page.getByLabel(`Room code ${roomCode}`, { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Join on your phone' })).toBeVisible();

  const alex = await phonePage(browser);
  const sam = await phonePage(browser);
  try {
    await alex.page.goto('/?join=' + roomCode);
    await alex.page.getByLabel('Your name').fill('Alex');
    await alex.page.getByRole('button', { name: 'Join', exact: true }).click();
    await expect(alex.page).toHaveURL(/\/lobby\//);
    await expect(page.getByRole('heading', { name: 'Waiting for Alex to choose a game' })).toBeVisible();

    await sam.page.goto('/?join=' + roomCode);
    await sam.page.getByLabel('Your name').fill('Sam');
    await sam.page.getByRole('button', { name: 'Join', exact: true }).click();
    await expect(sam.page).toHaveURL(/\/lobby\//);

    // Alex hosts from the phone, and only games with a table view are offered.
    const offered = await openFindGame(alex.page);
    await expect(offered.getByRole('button', { name: 'Pick Crazy Eights' })).toBeVisible();
    await expect(offered.getByRole('button', { name: 'Pick Golf' })).toHaveCount(0);
    await closeFindGame(alex.page);
    await expect(alex.page.getByRole('button', { name: 'Options for Sam' })).toBeVisible();
    await expect(sam.page.getByRole('button', { name: 'Options for Alex' })).toHaveCount(0);

    // The screen follows the lobby: suggestions as they come in, then the chosen game and who's ready.
    await expect(page.getByText('No suggestions yet.')).toBeVisible();
    await suggestGame(sam.page, 'Crazy Eights');
    const ballot = page.getByRole('region', { name: 'Suggested games' });
    await expect(ballot).toContainText('Crazy Eights');
    await expect(ballot.getByLabel('Suggested by Sam')).toBeVisible();
    await expect(ballot).toContainText('1 suggestion');

    const play = alex.page.locator('.play-bar').getByRole('button', { name: 'Play Crazy Eights' });
    await expect(play).toBeEnabled();
    await play.click();
    await expect(page.getByRole('heading', { name: 'Waiting for Crazy Eights' })).toBeVisible();
    await expect(page.getByText('Waiting for Sam to get ready.')).toBeVisible();
    await sam.page.getByRole('button', { name: 'Ready', exact: true }).click();
    await expect(page.getByText('Everyone’s ready. Alex can start.')).toBeVisible();
  } finally {
    await alex.context.close();
    await sam.context.close();
  }
});

test('a laptop shows an existing room by entering its code on the home page', async ({ page, browser }) => {
  const alex = await phonePage(browser);
  try {
    await alex.page.goto('/games');
    const game = alex.page.getByRole('article').filter({ has: alex.page.getByRole('heading', { name: 'Crazy Eights', exact: true }) });
    await game.getByRole('button', { name: /^Play / }).click();
    await alex.page.getByPlaceholder('Enter your name').fill('Alex');
    await alex.page.getByRole('button', { name: 'Create Room' }).click();
    await expect(alex.page).toHaveURL(/\/lobby\//);
    const roomCode = new URL(alex.page.url()).pathname.split('/').pop()!;

    await page.goto('/');
    await page.getByLabel('Room code').fill(roomCode);
    await page.getByRole('button', { name: 'Show on this screen' }).click();
    await expect(page).toHaveURL(new RegExp(`/watch/${roomCode}$`));
    await expect(page.getByRole('heading', { name: 'Waiting for Crazy Eights' })).toBeVisible();

    await alex.page.getByRole('button', { name: /^Add bot to seat/ }).first().click();
    await alex.page.getByRole('button', { name: 'Start Game' }).click();
    await expect(page.getByRole('region', { name: 'Public table' })).toBeVisible();
  } finally {
    await alex.context.close();
  }
});
