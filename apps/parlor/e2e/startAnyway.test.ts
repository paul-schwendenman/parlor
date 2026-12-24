import { expect, test } from '@playwright/test';
import { suggestGame } from './lobbyHelpers.js';

test.use({ viewport: { width: 390, height: 844 } });

// One distracted guest shouldn't hold the table all evening: once the only
// thing missing is their Ready, the host can start without them.
test('the host can start anyway when the only thing missing is a Ready', async ({ page, browser }) => {
	await page.goto('/');
	await page.getByRole('button', { name: 'Create a room', exact: true }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByLabel('Your name').fill('Host');
	await dialog.getByRole('button', { name: 'Create Room' }).click();
	await expect(page.getByRole('heading', { name: 'Pick a game' })).toBeVisible();
	const roomCode = new URL(page.url()).pathname.split('/').pop();

	const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
	try {
		const guest = await context.newPage();
		await guest.goto('/?join=' + roomCode);
		await guest.getByLabel('Your name').fill('Ruth');
		await guest.getByRole('button', { name: 'Join', exact: true }).click();
		await expect(guest.getByRole('heading', { name: 'Suggest a game' })).toBeVisible();

		await suggestGame(page, 'Quixx');
		await page.getByRole('button', { name: 'Play Quixx', exact: true }).click();
		await expect(page.getByText('Waiting for Ruth to get ready.', { exact: true })).toBeVisible();
		const start = page.getByRole('button', { name: 'Start Game', exact: true });
		await expect(start).toBeDisabled();

		// Not straight away: the room gets a moment to ready up first.
		const anyway = page.getByRole('button', { name: 'Start anyway', exact: true });
		await expect(anyway).toHaveCount(0);
		await expect(anyway).toBeVisible({ timeout: 12_000 });
		await expect(anyway).toHaveAccessibleDescription('Waiting for Ruth to get ready. You can start anyway.');

		// Ruth readies up after all: the offer goes, and START is back.
		await guest.getByRole('button', { name: 'Ready', exact: true }).click();
		await expect(anyway).toHaveCount(0);
		await expect(start).toBeEnabled();
		await guest.getByRole('button', { name: 'Ready', exact: true }).click();
		await expect(anyway).toBeVisible({ timeout: 12_000 });

		await anyway.click();
		await expect(page).toHaveURL(`/game/${roomCode}`);
		await expect(guest).toHaveURL(`/game/${roomCode}`);
	} finally {
		await context.close();
	}
});
