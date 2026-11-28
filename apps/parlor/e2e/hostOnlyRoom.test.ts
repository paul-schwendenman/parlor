import { expect, test } from '@playwright/test';

test('a laptop hosts the shared table while a phone takes the player seat', async ({ page, browser }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Create a room', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox', { name: 'Host on this screen and join from a phone' }).check();
  await dialog.getByRole('button', { name: 'Create room' }).click();

  const selectGame = page.getByRole('button', { name: 'Select Crazy Eights', exact: true });
  await expect(selectGame).toBeVisible();
  const openDisplay = page.getByRole('link', { name: 'Open shared screen' });
  await expect(openDisplay).toBeVisible();
  const roomCode = new URL(page.url()).pathname.split('/').pop();
  const lobbyCode = page.getByLabel(`Room code ${roomCode}`, { exact: true });
  await expect(lobbyCode).toBeVisible();
  await expect(lobbyCode).toHaveClass(/\broom-code-pill\b/);
  await expect(page.getByRole('button', { name: 'Select Golf', exact: true })).toHaveCount(0);
  await selectGame.click();
  await expect(lobbyCode).toBeVisible();
  const popup = page.waitForEvent('popup');
  await openDisplay.click();
  const display = await popup;
  await expect(display.getByLabel(`Room code ${roomCode}`, { exact: true })).toHaveClass(/\broom-code-pill\b/);
  await expect(display.getByRole('img', { name: `Scan to join room ${roomCode}` })).toBeVisible();

  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  try {
    const player = await phone.newPage();
    await player.goto('/?join=' + roomCode);
    await player.getByLabel('Your name').fill('Alex');
    await player.getByRole('button', { name: 'Join', exact: true }).click();

    await expect(page.getByText('Alex', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: /^Add bot to seat/ }).click();
    const start = page.getByRole('button', { name: 'Start Game' });
    await expect(start).toBeDisabled();
    await player.getByRole('button', { name: 'Ready', exact: true }).click();
    await start.click();
    await expect(player).toHaveURL(/\/game\//);
    await expect(display.getByRole('region', { name: 'Public table' })).toBeVisible();
    await expect(page).toHaveURL(/\/lobby\//);

    await page.reload();
    await page.getByRole('button', { name: 'End game' }).click();
    const confirm = page.getByRole('dialog', { name: 'End Crazy Eights for everyone?' });
    await confirm.getByRole('button', { name: 'Keep playing' }).click();
    await expect(confirm).toHaveCount(0);
    await expect(player).toHaveURL(/\/game\//);
    await page.getByRole('button', { name: 'End game' }).click();
    await confirm.getByRole('button', { name: 'End game' }).click();
    await expect(display.getByRole('heading', { name: 'Waiting for Crazy Eights' })).toBeVisible();
    await expect(player).toHaveURL(/\/lobby\//);
  } finally {
    await phone.close();
  }
});
