import type { Component } from 'svelte';
import type { GameId, GameViewMap } from '@parlor/game-types';
import type { GameSocket } from '@parlor/multiplayer/client';

export interface GameViewProps<Id extends GameId> {
	view: GameViewMap[Id];
	socket: GameSocket<Id>;
	playerId: string;
	isHost: boolean;
}

/**
 * Every game's board, each in its own download. The mapped type holds each
 * board to its own view, and a new game does not compile until it is listed.
 */
const loaders: { [Id in GameId]: () => Promise<{ default: Component<GameViewProps<Id>> }> } = {
	'quixx': () => import('@parlor/quixx/game-view'),
	'crazy-eights': () => import('@parlor/crazy-eights/game-view'),
	'booty-dice': () => import('@parlor/booty-dice/game-view'),
	'liars-dice': () => import('@parlor/liars-dice/game-view'),
	'euchre': () => import('@parlor/euchre/game-view'),
	'oh-hell': () => import('@parlor/oh-hell/game-view'),
	'spades': () => import('@parlor/spades/game-view'),
	'president': () => import('@parlor/president/game-view'),
	'gin-rummy': () => import('@parlor/gin-rummy/game-view'),
	'golf': () => import('@parlor/golf/game-view'),
	'hearts': () => import('@parlor/hearts/game-view'),
	'council-ledger': () => import('@parlor/council-ledger/game-view'),
	'cipher-post': () => import('@parlor/cipher-post/game-view'),
	'fault-line': () => import('@parlor/fault-line/game-view'),
	'fleet-royale': () => import('@parlor/fleet-royale/game-view'),
	'fleet-signal': () => import('@parlor/fleet-signal/game-view'),
	'minefield': () => import('@parlor/minefield/game-view'),
	battleship: () => import('@parlor/battleship/game-view'),
	'signal-relay': () => import('@parlor/signal-relay/game-view'),
	'night-market': () => import('@parlor/night-market/game-view'),
	'ridge-run': () => import('@parlor/ridge-run/game-view'),
	'boggle': () => import('@parlor/boggle/game-view'),
	'coup': () => import('@parlor/coup/game-view'),
	'the-mind': () => import('@parlor/the-mind/game-view'),
	'sushi-go': () => import('@parlor/sushi-go/game-view'),
	'love-letter': () => import('@parlor/love-letter/game-view'),
	'skull': () => import('@parlor/skull/game-view'),
	'yahtzee': () => import('@parlor/yahtzee/game-view'),
	'dots-and-boxes': () => import('@parlor/dots-and-boxes/game-view'),
	'cant-stop': () => import('@parlor/cant-stop/game-view'),
	'harbor-dice': () => import('@parlor/harbor-dice/game-view'),
	'farkle': () => import('@parlor/farkle/game-view'),
	'word-split': () => import('@parlor/word-split/game-view'),
	'kings-corner': () => import('@parlor/kings-corner/game-view'),
};

const loading = new Map<string, Promise<Component<GameViewProps<never>>>>();

/** The board for a game, fetched once. Undefined for a game this build does not know. */
export function loadGameView(id: string): Promise<Component<GameViewProps<never>>> | undefined {
	if (!Object.hasOwn(loaders, id)) return undefined;
	let view = loading.get(id);
	if (!view) {
		// Any board accepts `never` props; GameRenderer supplies the view that matches the id.
		const load: () => Promise<{ default: Component<GameViewProps<never>> }> = loaders[id as GameId];
		view = load().then((module) => module.default);
		// A failed download must not be remembered, or a retry could never work.
		view.catch(() => loading.delete(id));
		loading.set(id, view);
	}
	return view;
}
