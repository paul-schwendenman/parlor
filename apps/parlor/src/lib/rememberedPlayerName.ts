import { PLAYER_NAME_MAX_LENGTH } from '@parlor/game-types';

const storageKey = 'parlor:player-name';
const retentionMs = 30 * 24 * 60 * 60 * 1000;

export function readRememberedPlayerName(): string {
	try {
		const saved = localStorage.getItem(storageKey);
		if (!saved) return '';

		const { name, expiresAt } = JSON.parse(saved);
		if (typeof expiresAt === 'number' && expiresAt > Date.now() &&
			typeof name === 'string' && name.trim() && name.length <= PLAYER_NAME_MAX_LENGTH) {
			return name;
		}
		localStorage.removeItem(storageKey);
	} catch {
		// Browser storage can be unavailable or contain an unreadable value.
	}
	return '';
}

export function rememberPlayerName(name: string): void {
	try {
		localStorage.setItem(storageKey, JSON.stringify({ name, expiresAt: Date.now() + retentionMs }));
	} catch {
		// A storage failure should never prevent someone from playing.
	}
}
