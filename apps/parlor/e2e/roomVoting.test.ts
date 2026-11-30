import { expect, test } from '@playwright/test';
import { closeFindGame, openFindGame, rulesFromSheet, suggestGame } from './lobbyHelpers.js';

test.use({ viewport: { width: 390, height: 844 } });

test('friends suggest games and the host picks what to play', async ({ page, browser }) => {
	await page.goto('/');
	await page.getByRole('button', { name: 'Create a room', exact: true }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByLabel('Your name').fill('Host');
	await dialog.getByRole('button', { name: 'Create Room' }).click();
	await expect(page.getByRole('heading', { name: 'Pick a game' })).toBeVisible();
	const roomCode = new URL(page.url()).pathname.split('/').pop();

	const guestContexts = await Promise.all([
		browser.newContext({ viewport: { width: 390, height: 844 } }),
		browser.newContext({ viewport: { width: 390, height: 844 } })
	]);
	try {
		const [guest, friend] = await Promise.all(guestContexts.map(async (context, index) => {
			const player = await context.newPage();
			await player.goto('/?join=' + roomCode);
			await player.getByLabel('Your name').fill(index === 0 ? 'Guest' : 'Friend');
			await player.getByRole('button', { name: 'Join', exact: true }).click();
			await expect(player.getByRole('heading', { name: 'Suggest a game' })).toBeVisible();
			return player;
		}));

		// Any game can be suggested from the browse sheet, by keyboard too; it
		// lands on everyone's table.
		const sheet = await openFindGame(guest, 'quixx');
		await sheet.getByRole('button', { name: 'Suggest Quixx' }).press('Space');
		await expect(sheet).toBeHidden();
		const quixxVote = guest.getByRole('button', { name: 'Suggest Quixx' });
		await expect(quixxVote).toHaveAttribute('aria-pressed', 'true');
		await expect(quixxVote).toBeFocused();
		await guest.reload();
		await expect(quixxVote).toHaveAttribute('aria-pressed', 'true');
		await suggestGame(friend, 'Crazy Eights');

		// Everyone sees who voted for what, not just how many.
		await expect(page.getByRole('button', { name: 'Pick Quixx', exact: true }))
			.toHaveAccessibleDescription('Quixx: 1 suggestion, Guest.');
		await expect(page.getByRole('button', { name: 'Pick Crazy Eights', exact: true }))
			.toHaveAccessibleDescription('Crazy Eights: 1 suggestion, Friend.');

		// With no pick from the host, a tie offers the first tied game on the shelf.
		await expect(page.getByText('Tied · Quixx, Crazy Eights, 1 suggestion each', { exact: true })).toBeVisible();
		await expect(page.getByText('Tied with Crazy Eights. Pick one to settle it.', { exact: true })).toBeVisible();
		// Guests only ever suggest: no Play button, and no Play in the rules sheet,
		// where their suggestion shows as a pressed toggle.
		await expect(guest.getByRole('button', { name: /^Play / })).toHaveCount(0);
		await guest.getByRole('button', { name: 'How to play Quixx', exact: true }).click();
		const guestRules = guest.getByRole('dialog');
		await expect(guestRules.getByText('2–5 players · bots can fill seats', { exact: true })).toBeVisible();
		await expect(guestRules.getByRole('button', { name: /^Play / })).toHaveCount(0);
		await expect(guestRules.getByRole('button', { name: 'You suggested', exact: true })).toHaveAttribute('aria-pressed', 'true');
		await guest.keyboard.press('Escape');

		// The host's pick is final: Play follows it, whatever the room
		// suggested, and it never counts as a suggestion.
		await suggestGame(page, 'Hearts');
		const heartsVote = page.getByRole('button', { name: 'Pick Hearts', exact: true });
		// The pick is the headline; what the room suggested is one quiet line.
		await expect(page.getByText('Your pick · Hearts', { exact: true })).toBeVisible();
		await expect(page.getByText('Guest suggested Quixx. Friend suggested Crazy Eights.', { exact: true })).toBeVisible();
		await expect(page.getByRole('button', { name: 'Play Hearts', exact: true })).toBeEnabled();
		await expect(guest.getByText('Host’s pick · Hearts', { exact: true })).toBeVisible();
		await expect(guest.getByText('Friend suggested Crazy Eights. You suggested Quixx.', { exact: true })).toBeVisible();
		await expect(guest.getByRole('button', { name: 'Suggest Hearts', exact: true })).toContainText('Host’s pick');
		await heartsVote.click();
		// Hearts was only on the table because of that pick.
		await expect(heartsVote).toHaveCount(0);
		await expect(page.getByRole('button', { name: 'Play Quixx', exact: true })).toBeEnabled();
		await page.getByRole('button', { name: 'Play Quixx', exact: true }).click();
		await expect(page.getByRole('heading', { name: 'Quixx', exact: true })).toBeFocused();
		await expect(guest.getByRole('heading', { name: 'Quixx', exact: true })).toBeVisible();
		await expect(friend.getByRole('button', { name: 'Ready', exact: true })).toBeVisible();

		// Ready is one toggle: pressed it shows a check and says how to undo;
		// the row reads plain "Not ready yet" until then.
		const friendReady = friend.getByRole('button', { name: 'Ready', exact: true });
		await expect(friendReady).toHaveAttribute('aria-pressed', 'false');
		await expect(page.locator('.player', { hasText: 'Friend' }).getByText('Not ready yet', { exact: true })).toBeVisible();
		await friendReady.click();
		await expect(friendReady).toHaveAttribute('aria-pressed', 'true');
		await expect(friendReady).toHaveAccessibleDescription("Click again if you're not ready.");
		await expect(friend.getByRole('button', { name: 'Not ready', exact: true })).toHaveCount(0);
		await expect(page.locator('.player', { hasText: 'Friend' }).getByText('Ready', { exact: true })).toBeVisible();
		await friendReady.click();
		await expect(friendReady).toHaveAttribute('aria-pressed', 'false');
		await expect(page.locator('.player', { hasText: 'Friend' }).getByText('Not ready yet', { exact: true })).toBeVisible();
		await friendReady.click();
		await expect(friendReady).toHaveAttribute('aria-pressed', 'true');

		// Change game reopens the ballot without losing Quixx: it is marked
		// current, stays the default until the host picks another, and Keep backs out.
		await page.getByRole('button', { name: 'Change game', exact: true }).click();
		await expect(page.getByRole('heading', { name: 'Pick a game' })).toBeFocused();
		await expect(page.getByText('Current game · Quixx', { exact: true })).toBeVisible();
		// Quixx has its panel, not a row on the table; the sheet marks it current.
		await expect(page.locator('.picker-list').getByRole('button', { name: 'Pick Quixx', exact: true })).toHaveCount(0);
		const current = await openFindGame(page, 'quixx');
		await expect(current.getByRole('button', { name: 'Pick Quixx', exact: true }))
			.toHaveAccessibleDescription('Quixx: current game, no suggestions.');
		await closeFindGame(page);
		await expect(guest.getByText('Host is choosing again. Quixx stays unless another game is played.', { exact: true })).toBeVisible();
		await expect(friend.getByText('Host is choosing again. You stay ready if Quixx stays.', { exact: true })).toBeVisible();
		await expect((await openFindGame(guest, 'hearts')).getByRole('button', { name: 'Suggest Hearts', exact: true })).toBeVisible();
		await closeFindGame(guest);
		await expect(guest.getByText(/^[1-9]\d* suggestions?$/)).toHaveCount(0);
		await expect(guest.getByRole('button', { name: /^Keep / })).toHaveCount(0);
		// Picking another game: PLAY would un-ready Friend, and says so.
		await suggestGame(page, 'Crazy Eights');
		const eightsVote = page.getByRole('button', { name: 'Pick Crazy Eights', exact: true });
		await expect(page.locator('.play-bar').getByText('Everyone gets ready again for Crazy Eights.', { exact: true })).toBeVisible();
		await expect(friend.getByText("Host is choosing again. If Crazy Eights is played, you'll get ready again.", { exact: true })).toBeVisible();
		await eightsVote.click();
		await expect(page.getByText('Current game · Quixx', { exact: true })).toBeVisible();
		await expect(page.getByText('Everyone gets ready again for Crazy Eights.', { exact: true })).toHaveCount(0);
		// Readiness shows while choosing again: the strip says who is ready.
		await expect(page.locator('.strip-avatars').getByText('Friend, ready', { exact: true })).toBeAttached();
		await page.getByRole('button', { name: 'Keep Quixx', exact: true }).click();
		await expect(page.getByRole('heading', { name: 'Quixx', exact: true })).toBeFocused();
		await expect(friend.getByRole('button', { name: 'Ready', exact: true, pressed: true })).toBeVisible();

		// The host can play any game the room fits from its rules sheet; a
		// different game asks everyone to get ready again.
		await page.getByRole('button', { name: 'Change game', exact: true }).click();
		const rules = await rulesFromSheet(page, 'Crazy Eights');
		await rules.getByRole('button', { name: 'Play Crazy Eights', exact: true }).click();
		await expect(friend.getByRole('heading', { name: 'Crazy Eights', exact: true })).toBeVisible();
		await expect(friend.getByRole('button', { name: 'Ready', exact: true, pressed: false })).toBeVisible();
	} finally {
		await Promise.all(guestContexts.map(context => context.close()));
	}
});

test('rules open from the confirmed game, and a room that outgrows it cannot keep it', async ({ page, browser }) => {
	await page.goto('/');
	await page.getByRole('button', { name: 'Create a room', exact: true }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByLabel('Your name').fill('Host');
	await dialog.getByRole('button', { name: 'Create Room' }).click();
	await expect(page.getByRole('heading', { name: 'Pick a game' })).toBeVisible();
	// Alone, the standing line asks for an invite first, and the bottom bar's
	// one shouted button invites (headless Chromium has no share sheet, so it
	// copies), with the QR code beside it. There is no PLAY yet.
	await expect(page.getByText('Share the code so others can join, or add a bot.', { exact: true })).toBeVisible();
	await expect(page.getByText('Needs 1 more player', { exact: true })).toHaveCount(0);
	const playBar = page.locator('.play-bar');
	await expect(playBar.getByRole('button', { name: 'Copy invite link', exact: true })).toBeVisible();
	await expect(playBar.getByRole('button', { name: 'Show QR code', exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: /^Play/ })).toHaveCount(0);
	await playBar.getByRole('button', { name: 'Show QR code', exact: true }).click();
	await expect(page.getByRole('dialog', { name: 'Scan to join' })).toBeVisible();
	await page.keyboard.press('Escape');
	const roomCode = new URL(page.url()).pathname.split('/').pop();

	const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
	try {
		const guest = await context.newPage();
		await guest.goto('/?join=' + roomCode);
		await guest.getByLabel('Your name').fill('Guest');
		await guest.getByRole('button', { name: 'Join', exact: true }).click();
		await expect(guest.getByRole('heading', { name: 'Suggest a game' })).toBeVisible();
		// A second player: PLAY is back, and the invite lives in the lid's code pill.
		await expect(playBar.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
		await expect(playBar.getByRole('button', { name: 'Copy invite link', exact: true })).toHaveCount(0);
		await expect(guest.locator('.play-bar')).toHaveCount(0);
		await guest.getByRole('button', { name: `Room code ${roomCode}`, exact: true }).click();
		const invite = guest.getByRole('dialog', { name: 'Invite players' });
		await expect(invite.getByRole('img')).toBeVisible();
		await expect(invite.getByRole('button', { name: 'Copy invite link' })).toBeVisible();
		await invite.getByRole('button', { name: 'Close' }).click();

		await suggestGame(guest, 'Hearts');
		await expect(guest.getByText('You suggested: Hearts', { exact: true })).toBeVisible();
		await expect(page.getByText('Most suggested · Hearts, 1 suggestion (needs 2 more players)', { exact: true })).toBeVisible();
		await page.getByRole('button', { name: 'Play Hearts', exact: true }).click();
		await page.getByRole('button', { name: 'Add bot to seat 3', exact: true }).click();
		await page.getByRole('button', { name: 'Add bot to seat 4', exact: true }).click();
		await guest.getByRole('button', { name: 'Ready', exact: true }).click();
		await expect(page.getByText("Everyone's ready", { exact: true })).toBeVisible();

		// Rules from the panel: guests only close; the host can change the game.
		await guest.getByRole('button', { name: 'How to play Hearts', exact: true }).click();
		const guestRules = guest.getByRole('dialog');
		await expect(guestRules.getByRole('heading', { name: 'How to play Hearts' })).toBeVisible();
		await expect(guestRules.getByRole('button')).toHaveText(['Close']);
		await guestRules.getByRole('button', { name: 'Close', exact: true }).click();
		await page.getByRole('button', { name: 'How to play Hearts', exact: true }).click();
		// The host's Change game is on the panel already, so the sheet only closes.
		const hostRules = page.getByRole('dialog');
		await expect(hostRules.getByRole('button')).toHaveText(['Close']);
		await hostRules.getByRole('button', { name: 'Close', exact: true }).click();
		await page.getByRole('button', { name: 'Change game', exact: true }).click();
		await expect(page.getByRole('heading', { name: 'Pick a game' })).toBeFocused();
		await expect(page.getByRole('button', { name: 'Keep Hearts', exact: true })).toBeVisible();

		// Six at a four-seat game: Hearts loses its lead and Keep says why.
		const addBot = page.locator('.table-strip').getByRole('button', { name: 'Add bot', exact: true });
		await addBot.click();
		await expect(page.getByText('5 players', { exact: true })).toBeVisible();
		await addBot.click();
		await expect(page.getByText('6 players', { exact: true })).toBeVisible();
		await expect(page.getByRole('button', { name: 'Keep Hearts', exact: true })).toHaveCount(0);
		await expect(page.getByText('Hearts seats 4. Remove 2 bots to keep it.', { exact: true })).toBeVisible();
		await expect(page.getByText('No suggestions yet', { exact: true })).toBeVisible();
		await expect(guest.getByText("Host is choosing again. Hearts seats 4, so it can't stay as things are.", { exact: true })).toBeVisible();

		// Removing the extra bots makes it keepable again.
		await page.getByRole('button', { name: /^Remove Bot / }).first().click();
		await expect(page.getByText('Hearts seats 4. Remove 1 bot to keep it.', { exact: true })).toBeVisible();
		await page.getByRole('button', { name: /^Remove Bot / }).first().click();
		await expect(page.getByText('Current game · Hearts', { exact: true })).toBeVisible();
		await suggestGame(guest, 'Crazy Eights');
		await expect(page.getByText('Guest suggested Crazy Eights.', { exact: true })).toBeVisible();
		await page.getByRole('button', { name: 'Keep Hearts anyway', exact: true }).click();
		await expect(guest.getByTestId('room-toast')).toHaveText('Host kept Hearts.');
		await expect(page.getByRole('heading', { name: 'Hearts', exact: true })).toBeFocused();
		await expect(guest.getByRole('button', { name: 'Ready', exact: true, pressed: true })).toBeVisible();
	} finally {
		await context.close();
	}
});
