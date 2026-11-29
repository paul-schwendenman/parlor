import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { GameBallotSnapshot, GameStateEnvelope, HouseRules } from '@parlor/game-types';
import { RoomManager, type AppServer } from '@parlor/multiplayer';
import { Server } from 'socket.io';
import { io as connect, type Socket } from 'socket.io-client';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { setupParlorSocketHandlers } from './socketServer.js';

let io: AppServer;
let rm: RoomManager;
let url: string;
const clients: Socket[] = [];

beforeEach(async () => {
	const http = createServer();
	io = new Server(http);
	// The host hands over (100ms) well before its seat expires (500ms).
	rm = new RoomManager(500, undefined, 100);
	setupParlorSocketHandlers(io, rm);
	await new Promise<void>(resolve => http.listen(0, resolve));
	url = `http://localhost:${(http.address() as AddressInfo).port}`;
});

afterEach(async () => {
	for (const socket of clients.splice(0)) socket.close();
	await io.close();
});

async function participant() {
	const socket = connect(url, { transports: ['websocket'], reconnection: false });
	clients.push(socket);
	let ballot: GameBallotSnapshot | null = null;
	let houseRules: HouseRules = {};
	let game: GameStateEnvelope | undefined;
	socket.on('lobby:houseRules', (_roomCode, _gameId, rules) => { houseRules = rules; });
	socket.on('game:state', (state) => { game = state; });
	socket.on('lobby:ballot', (_roomCode, snapshot) => { ballot = snapshot; });
	await new Promise<void>((resolve, reject) => {
		socket.once('connect', resolve);
		socket.once('connect_error', reject);
	});
	return { request: socket.timeout(2000), socket, ballot: () => ballot, houseRules: () => houseRules, game: () => game };
}

it('keeps one private vote per seat and rejects conflicting room changes', async () => {
	const host = await participant();
	const { roomCode } = await host.request.emitWithAck('lobby:create', 'Host');
	const guest = await participant();
	expect(await guest.request.emitWithAck('lobby:join', roomCode, 'Guest')).toMatchObject({ success: true });
	const watcher = await participant();
	expect(await watcher.request.emitWithAck('lobby:spectate', roomCode)).toBe(true);
	await expect.poll(watcher.ballot).toMatchObject({ totals: {}, votes: {}, myVote: null, currentGameId: null, played: [] });
	const round = watcher.ballot()!.roundId;

	expect(await watcher.request.emitWithAck('lobby:vote', round, 'quixx')).toBe(false);
	expect(await guest.request.emitWithAck('lobby:confirmGame', round, 'quixx')).toBe(false);
	expect(await guest.request.emitWithAck('lobby:vote', round, 'unknown')).toBe(false);
	expect(await guest.request.emitWithAck('lobby:vote', round, 'quixx')).toBe(true);
	expect(await guest.request.emitWithAck('lobby:vote', round, 'quixx')).toBe(true);
	await expect.poll(guest.ballot).toMatchObject({ totals: { quixx: 1 }, myVote: 'quixx' });
	await expect.poll(watcher.ballot).toMatchObject({ totals: { quixx: 1 }, myVote: null });
	expect(await guest.request.emitWithAck('lobby:vote', round, 'kings-corner')).toBe(true);

	for (const name of ['Friend A', 'Friend B', 'Friend C']) {
		const friend = await participant();
		expect(await friend.request.emitWithAck('lobby:join', roomCode, name)).toMatchObject({ success: true });
	}
	expect(await host.request.emitWithAck('lobby:confirmGame', round, 'kings-corner')).toBe(false);
	await expect.poll(host.ballot).toMatchObject({ totals: { 'kings-corner': 1 }, roundId: round });
	expect(await guest.request.emitWithAck('lobby:vote', round, null)).toBe(true);
	await expect.poll(host.ballot).toMatchObject({ totals: {} });
	expect(await host.request.emitWithAck('lobby:confirmGame', round, 'quixx')).toBe(true);
	await expect.poll(guest.ballot).toBeNull();
	expect(await host.request.emitWithAck('lobby:selectGame', null)).toBe(true);
	await expect.poll(guest.ballot).toMatchObject({ roundId: expect.any(String), totals: {} });
	expect(guest.ballot()?.roundId).not.toBe(round);
	expect(await guest.request.emitWithAck('lobby:vote', round, 'quixx')).toBe(false);
});

it('keeps a disconnected host vote through migration and drops it on seat expiry', async () => {
	const host = await participant();
	const { roomCode } = await host.request.emitWithAck('lobby:create', 'Host');
	const guest = await participant();
	const { playerId } = await guest.request.emitWithAck('lobby:join', roomCode, 'Guest');
	await expect.poll(guest.ballot).toMatchObject({ totals: {} });
	const round = guest.ballot()!.roundId;
	expect(await host.request.emitWithAck('lobby:vote', round, 'quixx')).toBe(true);
	await expect.poll(guest.ballot).toMatchObject({ totals: { quixx: 1 } });
	const hostId = Object.keys(guest.ballot()!.votes)[0];
	expect(guest.ballot()!.votes).toEqual({ [hostId]: 'quixx' });

	const hostChanged = new Promise(resolve => guest.socket.once('lobby:hostChanged', resolve));
	host.socket.close();
	expect(await hostChanged).toBe(playerId);
	expect(guest.ballot()?.totals).toEqual({ quixx: 1 });
	await expect.poll(() => guest.ballot()?.totals).toEqual({});
	expect(guest.ballot()?.votes).toEqual({});
	expect(await guest.request.emitWithAck('lobby:confirmGame', round, 'quixx')).toBe(true);
});

it('shows every recipient who voted for what, and only their own vote as theirs', async () => {
	const host = await participant();
	const { roomCode, playerId: hostId } = await host.request.emitWithAck('lobby:create', 'Host');
	const guest = await participant();
	const { playerId: guestId } = await guest.request.emitWithAck('lobby:join', roomCode, 'Guest');
	const friend = await participant();
	const { playerId: friendId } = await friend.request.emitWithAck('lobby:join', roomCode, 'Friend');
	const watcher = await participant();
	expect(await watcher.request.emitWithAck('lobby:spectate', roomCode)).toBe(true);
	await expect.poll(watcher.ballot).toMatchObject({ votes: {} });
	const round = watcher.ballot()!.roundId;

	expect(await host.request.emitWithAck('lobby:vote', round, 'hearts')).toBe(true);
	expect(await guest.request.emitWithAck('lobby:vote', round, 'hearts')).toBe(true);
	expect(await friend.request.emitWithAck('lobby:vote', round, 'quixx')).toBe(true);

	const votes = { [hostId]: 'hearts', [guestId]: 'hearts', [friendId]: 'quixx' };
	const totals = { hearts: 2, quixx: 1 };
	const table = watcher.ballot()!.table;
	await expect.poll(host.ballot).toEqual({ roundId: round, totals, votes, myVote: 'hearts', currentGameId: null, played: [], table });
	await expect.poll(guest.ballot).toEqual({ roundId: round, totals, votes, myVote: 'hearts', currentGameId: null, played: [], table });
	await expect.poll(friend.ballot).toEqual({ roundId: round, totals, votes, myVote: 'quixx', currentGameId: null, played: [], table });
	await expect.poll(watcher.ballot).toEqual({ roundId: round, totals, votes, myVote: null, currentGameId: null, played: [], table });

	// Clearing a vote removes the voter, not just the count.
	expect(await friend.request.emitWithAck('lobby:vote', round, null)).toBe(true);
	await expect.poll(() => watcher.ballot()?.votes).toEqual({ [hostId]: 'hearts', [guestId]: 'hearts' });
	expect(watcher.ballot()?.totals).toEqual({ hearts: 2 });

	// The host can still play a game nobody voted for, which closes the ballot.
	expect(await host.request.emitWithAck('lobby:confirmGame', round, 'quixx')).toBe(true);
	await expect.poll(watcher.ballot).toBeNull();
});

it('reopens the ballot with the current game kept, and Keep restores the room exactly', async () => {
	const host = await participant();
	const { roomCode } = await host.request.emitWithAck('lobby:create', 'Host');
	const guest = await participant();
	expect(await guest.request.emitWithAck('lobby:join', roomCode, 'Guest')).toMatchObject({ success: true });
	const friend = await participant();
	expect(await friend.request.emitWithAck('lobby:join', roomCode, 'Friend')).toMatchObject({ success: true });
	const watcher = await participant();
	expect(await watcher.request.emitWithAck('lobby:spectate', roomCode)).toBe(true);
	expect(await host.request.emitWithAck('lobby:addBot')).toBe(true);
	await expect.poll(guest.ballot).toMatchObject({ currentGameId: null, played: [] });
	const firstRound = guest.ballot()!.roundId;
	expect(await host.request.emitWithAck('lobby:confirmGame', firstRound, 'quixx')).toBe(true);
	await expect.poll(guest.ballot).toBeNull();
	expect(await guest.request.emitWithAck('lobby:ready', true)).toBe(true);
	const confirmed = structuredClone(rm.getRoom(roomCode));
	expect(confirmed).toMatchObject({ gameId: 'quixx', maxPlayers: 5 });
	expect(confirmed?.players.size).toBe(4);

	// Rejected requests leave the confirmed room untouched.
	expect(await guest.request.emitWithAck('lobby:selectGame', null)).toBe(false);
	expect(await watcher.request.emitWithAck('lobby:selectGame', null)).toBe(false);
	expect(await host.request.emitWithAck('lobby:keepGame', firstRound)).toBe(false);
	expect(rm.getRoom(roomCode)).toEqual(confirmed);

	// Change game: the ballot reopens naming the current game; readiness stays.
	expect(await host.request.emitWithAck('lobby:selectGame', null)).toBe(true);
	await expect.poll(guest.ballot).toMatchObject({ currentGameId: 'quixx', totals: {}, votes: {} });
	await expect.poll(watcher.ballot).toMatchObject({ currentGameId: 'quixx', myVote: null });
	const round = guest.ballot()!.roundId;
	expect(round).not.toBe(firstRound);
	expect(rm.getRoom(roomCode)?.gameId).toBeNull();
	expect(rm.getPlayersInRoom(roomCode).find(p => p.name === 'Guest')?.isReady).toBe(true);
	expect(await friend.request.emitWithAck('lobby:vote', round, 'kings-corner')).toBe(true);
	await expect.poll(host.ballot).toMatchObject({ totals: { 'kings-corner': 1 } });

	// Only the host, on this round, can keep it.
	const reopened = structuredClone(rm.getRoom(roomCode));
	expect(await guest.request.emitWithAck('lobby:keepGame', round)).toBe(false);
	expect(await watcher.request.emitWithAck('lobby:keepGame', round)).toBe(false);
	expect(await host.request.emitWithAck('lobby:keepGame', firstRound)).toBe(false);
	expect(await host.request.emitWithAck('lobby:keepGame', 42)).toBe(false);
	expect(rm.getRoom(roomCode)).toEqual(reopened);
	expect(host.ballot()?.roundId).toBe(round);

	const state = new Promise<boolean>(resolve => guest.socket.once('lobby:state', (_players, canStart) => resolve(canStart)));
	expect(await host.request.emitWithAck('lobby:keepGame', round)).toBe(true);
	expect(await state).toBe(false);
	await expect.poll(guest.ballot).toBeNull();
	await expect.poll(watcher.ballot).toBeNull();
	expect(rm.getRoom(roomCode)).toEqual(confirmed);
	expect(await host.request.emitWithAck('lobby:keepGame', round)).toBe(false);
	expect(rm.getRoom(roomCode)).toEqual(confirmed);

	// A valid change afterwards still works; a different game asks guests to ready again.
	expect(await host.request.emitWithAck('lobby:selectGame', null)).toBe(true);
	await expect.poll(guest.ballot).toMatchObject({ currentGameId: 'quixx' });
	expect(await host.request.emitWithAck('lobby:confirmGame', guest.ballot()!.roundId, 'kings-corner')).toBe(true);
	await expect.poll(guest.ballot).toBeNull();
	expect(rm.getRoom(roomCode)?.gameId).toBe('kings-corner');
	expect(Object.fromEntries(rm.getPlayersInRoom(roomCode).map(p => [p.isBot ? 'bot' : p.name, p.isReady])))
		.toEqual({ Host: false, Guest: false, Friend: false, bot: true });
});

it('keeps readiness when the host plays the current game from a reopened ballot', async () => {
	const host = await participant();
	const { roomCode } = await host.request.emitWithAck('lobby:create', 'Host');
	const guest = await participant();
	expect(await guest.request.emitWithAck('lobby:join', roomCode, 'Guest')).toMatchObject({ success: true });
	await expect.poll(guest.ballot).toMatchObject({ currentGameId: null, played: [] });
	expect(await host.request.emitWithAck('lobby:confirmGame', guest.ballot()!.roundId, 'quixx')).toBe(true);
	expect(await guest.request.emitWithAck('lobby:ready', true)).toBe(true);
	await expect.poll(guest.ballot).toBeNull();
	const confirmed = structuredClone(rm.getRoom(roomCode));

	expect(await host.request.emitWithAck('lobby:selectGame', null)).toBe(true);
	await expect.poll(guest.ballot).toMatchObject({ currentGameId: 'quixx' });
	expect(await host.request.emitWithAck('lobby:confirmGame', guest.ballot()!.roundId, 'quixx')).toBe(true);
	await expect.poll(guest.ballot).toBeNull();
	expect(rm.getRoom(roomCode)).toEqual(confirmed);
});

it('refuses to keep a current game the room has outgrown, and keeps it once it fits again', async () => {
	const host = await participant();
	const { roomCode } = await host.request.emitWithAck('lobby:create', 'Host');
	const guest = await participant();
	expect(await guest.request.emitWithAck('lobby:join', roomCode, 'Guest')).toMatchObject({ success: true });
	for (let i = 0; i < 2; i++) expect(await host.request.emitWithAck('lobby:addBot')).toBe(true);
	await expect.poll(guest.ballot).toMatchObject({ currentGameId: null, played: [] });
	expect(await host.request.emitWithAck('lobby:confirmGame', guest.ballot()!.roundId, 'hearts')).toBe(true);
	expect(await guest.request.emitWithAck('lobby:ready', true)).toBe(true);
	await expect.poll(guest.ballot).toBeNull();

	// Change game, then two more bots: six at a four-seat game.
	expect(await host.request.emitWithAck('lobby:selectGame', null)).toBe(true);
	await expect.poll(guest.ballot).toMatchObject({ currentGameId: 'hearts' });
	const round = guest.ballot()!.roundId;
	for (let i = 0; i < 2; i++) expect(await host.request.emitWithAck('lobby:addBot')).toBe(true);
	expect(rm.getRoom(roomCode)?.players.size).toBe(6);

	const outgrown = structuredClone(rm.getRoom(roomCode));
	expect(await host.request.emitWithAck('lobby:keepGame', round)).toBe(false);
	expect(rm.getRoom(roomCode)).toEqual(outgrown);
	expect(host.ballot()).toMatchObject({ roundId: round, currentGameId: 'hearts' });

	// Two bots leave: Hearts fits again and Keep restores it with readiness intact.
	const bots = rm.getPlayersInRoom(roomCode).filter(p => p.isBot).slice(-2);
	for (const bot of bots) expect(await host.request.emitWithAck('lobby:removeBot', bot.id)).toBe(true);
	expect(await host.request.emitWithAck('lobby:keepGame', round)).toBe(true);
	await expect.poll(guest.ballot).toBeNull();
	expect(rm.getRoom(roomCode)?.gameId).toBe('hearts');
	expect(rm.getPlayersInRoom(roomCode).find(p => p.name === 'Guest')?.isReady).toBe(true);
});

it('applies and preserves house rules, then clears them on a switch', async () => {
	const host = await participant();
	const { roomCode } = await host.request.emitWithAck('lobby:create', 'Host');
	expect(await host.request.emitWithAck('lobby:selectGame', 'oh-hell')).toBe(true);
	const guests = [];
	for (const name of ['Guest', 'Friend', 'Neighbor']) {
		const player = await participant();
		expect(await player.request.emitWithAck('lobby:join', roomCode, name)).toMatchObject({ success: true });
		guests.push(player);
	}
	const [guest] = guests;

	const change = (client: typeof host, gameId: string, value: string) =>
		client.request.emitWithAck('lobby:setHouseRule', roomCode, gameId, 'scoring', value);
	expect(await change(guest, 'oh-hell', 'exact-only')).toBe(false);
	expect(await change(host, 'euchre', 'exact-only')).toBe(false);
	expect(await change(host, 'oh-hell', 'invented')).toBe(false);
	for (const player of guests) await player.request.emitWithAck('lobby:ready', true);
	expect(rm.canStartGame(roomCode)).toBe(true);

	expect(await change(host, 'oh-hell', 'tricks-plus-bonus')).toBe(true);
	await expect.poll(guest.houseRules).toEqual({ scoring: 'tricks-plus-bonus' });
	expect(rm.canStartGame(roomCode)).toBe(false);
	expect(host.game()).toBeUndefined();

	expect(await host.request.emitWithAck('lobby:selectGame', null)).toBe(true);
	expect(await host.request.emitWithAck('lobby:keepGame', host.ballot()!.roundId)).toBe(true);
	await expect.poll(guest.houseRules).toEqual({ scoring: 'tricks-plus-bonus' });

	for (const player of guests) await player.request.emitWithAck('lobby:ready', true);
	expect(await change(host, 'oh-hell', 'tricks-plus-bonus')).toBe(true);
	expect(rm.canStartGame(roomCode)).toBe(true);
	expect(await host.request.emitWithAck('lobby:startGame')).toBe(true);
	await expect.poll(guest.game).toMatchObject({ gameId: 'oh-hell', view: { scoring: 'tricks-plus-bonus' } });
	expect(await change(host, 'oh-hell', 'exact-only')).toBe(false);

	host.socket.emit('lobby:resetGame');
	await expect.poll(() => rm.getRoom(roomCode)?.status).toBe('waiting');
	expect(rm.getRoom(roomCode)?.houseRules).toEqual({ scoring: 'tricks-plus-bonus' });
	expect(await host.request.emitWithAck('lobby:selectGame', 'euchre')).toBe(true);
	expect(await host.request.emitWithAck('lobby:selectGame', 'oh-hell')).toBe(true);
	await expect.poll(guest.houseRules).toEqual({});
});

it('sends the games this room has played with the ballot, most recent first', async () => {
	const host = await participant();
	const { roomCode } = await host.request.emitWithAck('lobby:create', 'Host');
	expect(await host.request.emitWithAck('lobby:addBot')).toBe(true);
	await expect.poll(host.ballot).toMatchObject({ played: [] });

	async function play(gameId: string) {
		const round = host.ballot()!.roundId;
		expect(await host.request.emitWithAck('lobby:confirmGame', round, gameId)).toBe(true);
		const [started] = await new Promise<[boolean, string?]>((resolve) => host.socket.emit('lobby:startGame', (success: boolean, error?: string) => resolve([success, error])));
		expect(started).toBe(true);
		host.socket.emit('lobby:resetGame');
		await expect.poll(() => rm.getRoom(roomCode)?.status).toBe('waiting');
		expect(await host.request.emitWithAck('lobby:selectGame', null)).toBe(true);
		await expect.poll(host.ballot).toMatchObject({ currentGameId: gameId });
	}

	await play('quixx');
	expect(host.ballot()?.played).toEqual([{ gameId: 'quixx', count: 1 }]);
	await play('kings-corner');
	await play('quixx');
	expect(host.ballot()?.played).toEqual([{ gameId: 'quixx', count: 2 }, { gameId: 'kings-corner', count: 1 }]);
});

it('deals the table once per round and keeps it as people join and leave', async () => {
	const host = await participant();
	const { roomCode } = await host.request.emitWithAck('lobby:create', 'Host');
	const first = await participant();
	expect(await first.request.emitWithAck('lobby:join', roomCode, 'Ann')).toMatchObject({ success: true });
	await expect.poll(() => first.ballot()?.table.length).toBe(8);
	const dealt = first.ballot()!.table;
	const round = first.ballot()!.roundId;

	const guests = [first];
	for (const name of ['Bea', 'Cal', 'Dee', 'Eve']) {
		const guest = await participant();
		expect(await guest.request.emitWithAck('lobby:join', roomCode, name)).toMatchObject({ success: true });
		guests.push(guest);
	}
	await expect.poll(() => guests[4].ballot()?.table).toEqual(dealt);
	expect(host.ballot()?.table).toEqual(dealt);
	expect(await guests[0].request.emitWithAck('room:leave')).toBe(true);
	await expect.poll(() => host.ballot()?.roundId).toBe(round);
	expect(host.ballot()?.table).toEqual(dealt);

	// A new round deals afresh.
	expect(await host.request.emitWithAck('lobby:confirmGame', round, 'quixx')).toBe(true);
	expect(await host.request.emitWithAck('lobby:selectGame', null)).toBe(true);
	await expect.poll(() => host.ballot()?.roundId).not.toBe(round);
	expect(host.ballot()?.table).toHaveLength(8);
});

it('lets the host start anyway while a guest has not tapped Ready, and nobody else', async () => {
	const host = await participant();
	const { roomCode } = await host.request.emitWithAck('lobby:create', 'Host');
	const guest = await participant();
	expect(await guest.request.emitWithAck('lobby:join', roomCode, 'Guest')).toMatchObject({ success: true });
	await expect.poll(() => guest.ballot()?.roundId).toBeTruthy();
	expect(await host.request.emitWithAck('lobby:confirmGame', guest.ballot()!.roundId, 'quixx')).toBe(true);

	expect(await host.request.emitWithAck('lobby:startGame')).toEqual(false);
	expect(await guest.request.emitWithAck('lobby:startAnyway')).toBe(false);
	expect(rm.getRoom(roomCode)?.status).toBe('waiting');
	expect(await host.request.emitWithAck('lobby:startAnyway')).toBe(true);
	await expect.poll(() => rm.getRoom(roomCode)?.status).toBe('playing');
});
