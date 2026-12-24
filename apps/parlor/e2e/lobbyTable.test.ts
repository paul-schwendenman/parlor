import { expect, test, type Page } from '@playwright/test';
import { openFindGame } from './lobbyHelpers.js';

test.use({ viewport: { width: 390, height: 844 } });

const tableRows = (page: Page) => page.locator('.picker-list > li');
const tableNames = (page: Page) => page.locator('.picker-list .row-name').allTextContents();

test('the ballot is a short shared table, and the whole shelf is in a private sheet', async ({ page, browser }) => {
	await page.goto('/');
	await page.getByRole('button', { name: 'Create a room', exact: true }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByLabel('Your name').fill('Host');
	await dialog.getByRole('button', { name: 'Create Room' }).click();
	await expect(page.getByRole('heading', { name: 'Pick a game' })).toBeVisible();
	const roomCode = new URL(page.url()).pathname.split('/').pop();
	// The table is dealt once for the round, so a game the host names aloud
	// is still there when the people they're talking to arrive.
	await expect(tableRows(page)).toHaveCount(8);
	const dealt = await tableNames(page);

	const contexts = await Promise.all([0, 1].map(() => browser.newContext({ viewport: { width: 390, height: 844 } })));
	try {
		const [guest, friend] = await Promise.all(contexts.map(async (context, index) => {
			const player = await context.newPage();
			await player.goto('/?join=' + roomCode);
			await player.getByLabel('Your name').fill(index === 0 ? 'Guest' : 'Friend');
			await player.getByRole('button', { name: 'Join', exact: true }).click();
			await expect(player.getByRole('heading', { name: 'Suggest a game' })).toBeVisible();
			return player;
		}));

		// Everyone sees the same short table, whatever the size of the shelf.
		await expect(tableRows(page)).toHaveCount(8);
		const table = await tableNames(page);
		expect(table).toEqual(dealt);
		expect(await tableNames(guest)).toEqual(table);
		await expect(page.getByRole('button', { name: /^Find another game/ })).toContainText(/\d+ on the shelf/);

		// A room of three: under "3 or more", games bots can fill are offered and say so.
		const sheet = await openFindGame(guest, 'hearts');
		await expect(sheet.getByRole('heading', { name: /games? for 3 or more/ })).toBeVisible();
		const hearts = sheet.getByRole('button', { name: 'Suggest Hearts', exact: true });
		await expect(hearts).toContainText('Needs 1 more player · bots can fill');
		// "Just the 3 of us" leaves only what the room can start as it is.
		await sheet.getByRole('button', { name: /^More questions/ }).click();
		await sheet.getByRole('button', { name: 'Just the 3 of us', exact: true }).click();
		await expect(hearts).toHaveCount(0);
		await expect(sheet.getByRole('heading', { name: 'No games for just the 3 of you' })).toBeVisible();
		await sheet.getByRole('button', { name: 'Start over', exact: true }).first().click();
		await expect(sheet.getByRole('heading', { name: /^\d+ games for 3 or more$/ })).toBeVisible();
		await sheet.getByRole('searchbox', { name: 'Search games' }).fill('hearts');
		await expect(hearts).toBeVisible();

		// Filtering is private: the host's table and sheet don't change.
		await sheet.getByRole('button', { name: /^Dice/ }).click();
		expect(await tableNames(page)).toEqual(table);
		const hostSheet = await openFindGame(page);
		await expect(hostSheet.getByRole('button', { name: 'Any kind', exact: true })).toHaveAttribute('aria-pressed', 'true');
		await page.keyboard.press('Escape');
		await sheet.getByRole('button', { name: 'Any kind', exact: true }).click();

		// Suggesting from the sheet closes it and adds the game to everyone's
		// table, after the rows already there (nothing moves under a finger).
		await hearts.click();
		await expect(sheet).toBeHidden();
		await expect(guest.getByRole('button', { name: 'Suggest Hearts', exact: true })).toBeFocused();
		await expect.poll(() => tableNames(page)).toEqual([...table, 'Hearts']);
		expect(await tableNames(friend)).toEqual([...table, 'Hearts']);
		await expect(page.getByText('Most suggested · Hearts, 1 suggestion (needs 1 more player)', { exact: true })).toBeVisible();

		// A suggestion for a row already on the table leaves it where it is.
		await friend.getByRole('button', { name: `Suggest ${table[2]}`, exact: true }).click();
		await expect.poll(() => tableNames(page)).toEqual([...table, 'Hearts']);

		// The sheet marks what's on the table, and the host can play anything
		// from its rules sheet.
		const again = await openFindGame(page, 'hearts');
		await expect(again.getByRole('button', { name: 'Pick Hearts', exact: true })).toContainText('On the table');
		await again.getByRole('button', { name: 'How to play Hearts', exact: true }).click();
		await page.getByRole('dialog', { name: 'How to play Hearts' }).getByRole('button', { name: 'Play Hearts', exact: true }).click();
		await expect(page.getByRole('heading', { name: 'Hearts', exact: true })).toBeVisible();
		await expect(page.getByRole('dialog', { name: 'Find a game' })).toBeHidden();
		await expect(guest.getByRole('heading', { name: 'Hearts', exact: true })).toBeVisible();
	} finally {
		await Promise.all(contexts.map((context) => context.close()));
	}
});
