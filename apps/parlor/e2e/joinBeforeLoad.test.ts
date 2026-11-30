import { expect, test } from '@playwright/test';

// On a slow phone (or CI) the server-rendered join form is on screen before
// the page's scripts run. A name typed in that gap must survive the page
// coming to life, rather than being swapped for the remembered (empty) name.
test('a name typed while the page is still loading is kept', async ({ page, browser }) => {
	await page.goto('/');
	await page.getByRole('button', { name: 'Create a room', exact: true }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByLabel('Your name').fill('Host');
	await dialog.getByRole('button', { name: 'Create Room' }).click();
	await expect(page).toHaveURL(/\/lobby\/[A-Z2-9]{4}$/);
	const roomCode = new URL(page.url()).pathname.split('/').pop()!;

	const context = await browser.newContext();
	try {
		const guest = await context.newPage();
		// Hold back every script so the form is typed into before hydration.
		let release!: () => void;
		const scriptsHeld = new Promise<void>((resolve) => (release = resolve));
		await guest.route('**/*', async (route) => {
			if (route.request().resourceType() === 'script') await scriptsHeld;
			await route.continue();
		});

		await guest.goto(`/?join=${roomCode}`, { waitUntil: 'domcontentloaded' });
		await guest.getByPlaceholder('Your name').fill('Early Bird');
		release();

		await guest.getByRole('button', { name: 'Join', exact: true }).click();
		await expect(guest).toHaveURL(`/lobby/${roomCode}`);
		await expect(page.getByRole('region', { name: /^Players/ })).toContainText('Early Bird');
	} finally {
		await context.close();
	}
});
