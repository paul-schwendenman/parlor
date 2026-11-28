import type { GameBallotSnapshot, HouseRules, LobbyPlayer } from '@parlor/game-types';

class LobbyState {
	players = $state<LobbyPlayer[]>([]);
	ballot = $state<GameBallotSnapshot | null>(null);
	houseRules = $state<{ gameId: string | null; values: HouseRules } | null>(null);
	canStart = $state(false);
	hostId = $state('');
	gameStarting = $state(false);
	selectedGameId = $state<string | null>(null);

	setLobbyState(players: LobbyPlayer[], canStart: boolean) {
		this.players = players;
		this.canStart = canStart;
	}

	setHost(hostId: string) {
		this.hostId = hostId;
	}

	setGameStarting() {
		this.gameStarting = true;
	}

	setSelectedGame(gameId: string | null) {
		this.selectedGameId = gameId;
	}

	reset() {
		this.players = [];
		this.ballot = null;
		this.houseRules = null;
		this.canStart = false;
		this.hostId = '';
		this.gameStarting = false;
		this.selectedGameId = null;
	}
}

export const lobbyState = new LobbyState();
