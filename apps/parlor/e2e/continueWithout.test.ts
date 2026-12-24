import { expect, test } from '@playwright/test';
import { suggestGame } from './lobbyHelpers.js';

test.use({ viewport: { width: 390, height: 844 } });

// A locked phone shouldn't freeze the table for a minute: after a short wait
// the host can carry on without whoever dropped off.
test('the host can continue without a player who dropped off', async ({ page, browser }) => {
	await page.goto('/');
	await page.getByRole('button', { name: 'Create a room', exact: true }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByLabel('Your name').fill('Host');
	await dialog.getByRole('button', { name: 'Create Room' }).click();
	await expect(page.getByRole('heading', { name: 'Pick a game' })).toBeVisible();
	const roomCode = new URL(page.url()).pathname.split('/').pop();

	const joinAs = async (name: string) => {
		const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
		const guest = await context.newPage();
		await guest.goto('/?join=' + roomCode);
		await guest.getByLabel('Your name').fill(name);
		await guest.getByRole('button', { name: 'Join', exact: true }).click();
		await expect(guest.getByRole('heading', { name: 'Suggest a game' })).toBeVisible();
		return { context, guest };
	};
	const ruth = await joinAs('Ruth');
	const joe = await joinAs('Joe');
	try {
		await suggestGame(page, 'Quixx');
		await page.getByRole('button', { name: 'Play Quixx', exact: true }).click();
		await ruth.guest.getByRole('button', { name: 'Ready', exact: true }).click();

		// Joe's phone goes away mid-lobby.
		await joe.context.close();
		await expect(page.getByText('Waiting for Joe to reconnect.', { exact: true })).toBeVisible();
		const start = page.getByRole('button', { name: 'Start Game', exact: true });
		await expect(start).toBeDisabled();
		// "Reconnecting" alone: no Ready or Not-ready status beside it.
		const joeRow = page.locator('.player', { hasText: 'Joe' });
		await expect(joeRow).toContainText('Reconnecting');
		await expect(joeRow).not.toContainText('ready');

		// Not straight away: a reload or a quick app switch comes back by itself.
		const without = page.getByRole('button', { name: 'Continue without Joe', exact: true });
		await expect(without).toHaveCount(0);
		await expect(without).toBeVisible({ timeout: 14_000 });
		await expect(without).toHaveAccessibleDescription(
			'Joe has dropped off. Wait, or carry on and they can rejoin with the code.',
		);

		await without.click();
		await expect(page.locator('.player', { hasText: 'Joe' })).toHaveCount(0);
		await expect(ruth.guest.locator('.player', { hasText: 'Joe' })).toHaveCount(0);
		await expect(start).toBeEnabled();
	} finally {
		await ruth.context.close();
		await joe.context.close().catch(() => {});
	}
});
