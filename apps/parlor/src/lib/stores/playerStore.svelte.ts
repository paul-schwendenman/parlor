class PlayerState {
	id = $state('');
	name = $state('');
	roomCode = $state('');
	hostOnly = $state(false);

	set(data: { id: string; name: string; roomCode: string; hostOnly?: boolean }) {
		this.id = data.id;
		this.name = data.name;
		this.roomCode = data.roomCode;
		this.hostOnly = !!data.hostOnly;
	}

	reset() {
		this.id = '';
		this.name = '';
		this.roomCode = '';
		this.hostOnly = false;
	}
}

export const playerState = new PlayerState();
