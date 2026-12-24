import { secureRandomInt, type RandomInt } from './random.js';
import { randomUUID } from 'node:crypto';
import { MAX_BOTS, type GameMeta, type HouseRules, type LobbyPlayer } from '@parlor/game-types';
import { GameInstance } from './gameInstance.js';
import { foldPlayerName } from './playerNames.js';
import { GameRuleError } from './errors.js';
import { logServerError, recordMetric } from './observability.js';
import { generateRoomCode } from './utils.js';

const MAX_ROOMS = 512;
const MAX_SPECTATORS = 16;
const ROOM_CODE_ATTEMPTS = 16;
/** How long a disconnected host keeps the role before it passes on. */
const HOST_GRACE_MS = 10_000;
/** How long a shared-screen room waits for its first player before it closes. */
const UNCLAIMED_SCREEN_MS = 30 * 60_000;

type GameRules = Pick<GameMeta, 'id' | 'minPlayers' | 'maxPlayers' | 'supportsBots'> & Partial<Pick<GameMeta, 'displayModes'>>;

/** How many game starts a room remembers for its ballot. */
export const MAX_PLAY_HISTORY = 50;

export interface GameRoom {
  code: string;
  /** Empty in a shared-screen room until the first player joins. */
  hostId: string;
  /**
   * Opened from a shared screen: only games with a table view, and the room
   * waits (with no players) for as long as a screen is watching it.
   */
  sharedScreen: boolean;
  players: Map<string, LobbyPlayer>;
  spectators: Set<string>;
  gameData: unknown;
  gameId: string | null;
  houseRules?: HouseRules;
  gameRules: GameRules | null;
  gameParticipants: Set<string>;
  defaultMaxPlayers: number;
  maxPlayers: number;
  status: 'waiting' | 'playing' | 'finished';
  createdAt: number;
  /** playerId -> reconnect token. Never sent to clients. */
  reconnectTokens: Map<string, string>;
  /**
   * Game ids in the order this room started them (restarts count). The lobby
   * survives between games, so the ballot can offer what the group has played.
   */
  playHistory: string[];
}

export interface DisconnectResult {
  roomCode: string;
  playerId: string;
  wasHost: boolean;
  wasInGame: boolean;
  /** True when the player was kept during the grace window (a timer is now pending). */
  retained: boolean;
  newHostId?: string;
}

/** Outcome reported to the lobby layer when a grace timer expires and a player is really removed. */
export interface ExpiryOutcome {
  roomCode: string;
  playerId: string;
  wasInGame: boolean;
  wasHost: boolean;
  /** Set when the host was reassigned to this player id. */
  newHostId?: string;
  /** True when the room was destroyed (no humans left). */
  roomDestroyed: boolean;
}

/**
 * Reported when a disconnected host's grace ends and the role passes to a
 * connected human (plan 8.7). Not reported when nobody connected is left to
 * take it: the first human back then becomes host.
 */
export interface HostHandoffOutcome {
  roomCode: string;
  previousHostId: string;
  newHostId: string;
}

export type TransferHostResult = { success: true } | { success: false; error: string };

export interface CreateScreenRoomResult {
  roomCode: string;
  previousSeat: DisconnectResult | null;
}

export interface CreateRoomResult {
  roomCode: string;
  playerId: string;
  reconnectToken: string;
  previousSeat: DisconnectResult | null;
}

export interface JoinRoomResult {
  success: boolean;
  error?: string;
  playerId?: string;
  reconnectToken?: string;
  previousSeat?: DisconnectResult | null;
  newHostId?: string;
}

export interface ReconnectResult {
  reconnectToken: string;
  supersededSocketId?: string;
  previousSeat: DisconnectResult | null;
  newHostId?: string;
}

export interface RoomChange {
  kind: string;
  actorId?: string;
  details?: unknown;
}

export interface RoomPersistence {
  save(room: GameRoom, change: RoomChange): void;
  delete(room: GameRoom, change: RoomChange): void;
  has(room: GameRoom): boolean;
}

export class RoomManager {
  persistence?: RoomPersistence;
  draining = false;

  commitRoom(roomCode: string, change: RoomChange): void {
    const room = this.getRoom(roomCode);
    if (room && !this.draining) this.persistence?.save(room, change);
  }

  drain(): void {
    this.draining = true;
    for (const room of this.rooms.values()) this.invalidateGame(room);
    for (const id of this.disconnectTimers.keys()) this.clearDisconnectTimer(id);
    for (const code of this.hostHandoffTimers.keys()) this.clearHostHandoff(code);
    for (const timer of this.emptyRoomTimers.values()) clearTimeout(timer);
    this.emptyRoomTimers.clear();
  }

  /** @param onAbandoned as for `createScreenRoom`. */
  restoreRoom(room: GameRoom, onExpire: (outcome: ExpiryOutcome) => void, onAbandoned?: (roomCode: string) => void): void {
    const identities = [...room.players.values()];
    if (this.rooms.has(room.code) || identities.some(({ id }) => this.playerToRoom.has(id))) {
      throw new Error('Duplicate restored room or seat');
    }
    this.rooms.set(room.code, room);
    const status = room.status;
    const participants = room.gameParticipants;
    const playHistory = [...room.playHistory];
    this.beginGame(room, []);
    room.status = status;
    // Resuming a game is not another play of it.
    room.playHistory = playHistory;
    if (onAbandoned) this.roomAbandonedCallbacks.set(room, () => onAbandoned(room.code));
    room.gameParticipants = participants;
    recordMetric('rooms');
    for (const player of identities) {
      if (RoomManager.isBotPlayer(player.id)) {
        this.botCounter = Math.max(this.botCounter, Number(player.id.slice(4)) || 0);
      } else {
        this.playerToRoom.set(player.id, room.code);
        player.connected = false;
        this.scheduleDisconnectTimer(room.code, player.id, onExpire);
      }
    }
  }

  private rooms = new Map<string, GameRoom>();
  private readonly instances = new WeakMap<GameRoom, GameInstance>();
  private readonly roomDestroyCallbacks = new WeakMap<GameRoom, () => void>();
  /** stable playerId -> roomCode */
  private playerToRoom = new Map<string, string>();
  /** socketId -> stable playerId */
  private socketToPlayer = new Map<string, string>();
  /** socketId -> roomCode (spectators are tracked by socket id) */
  private spectatorToRoom = new Map<string, string>();
  /** playerId -> pending disconnect grace timer */
  private disconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** roomCode -> pending hand-off of a disconnected host's role */
  private hostHandoffTimers = new Map<string, { playerId: string; timer: ReturnType<typeof setTimeout> }>();
  /** roomCode -> pending close of a shared-screen room nobody is playing in */
  private emptyRoomTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly roomAbandonedCallbacks = new WeakMap<GameRoom, () => void>();
  private botCounter = 0;

  /**
   * @param graceMs disconnect grace window before a player is really removed.
   * @param hostGraceMs how long a disconnected host keeps the role before it
   *   passes to a connected human. Never longer than `graceMs` by default:
   *   seat expiry reassigns the host anyway.
   * @param unclaimedScreenMs how long a watched shared-screen room waits for
   *   its first player (or for players to come back) before it closes.
   */
  constructor(
    private readonly graceMs = 60_000,
    private readonly randomInt: RandomInt = secureRandomInt,
    private readonly hostGraceMs = Math.min(HOST_GRACE_MS, graceMs),
    private readonly unclaimedScreenMs = UNCLAIMED_SCREEN_MS,
  ) {}

  static isBotPlayer(id: string): boolean {
    return id.startsWith('bot-');
  }

  createRoom(
    hostSocketId: string,
    hostName: string,
    maxPlayers = 8,
    onDestroyed?: (roomCode: string) => void,
  ): CreateRoomResult {
    const playerId = randomUUID();
    const reconnectToken = randomUUID();
    const room = this.openRoom(playerId, maxPlayers, false, onDestroyed);
    room.players.set(playerId, { id: playerId, name: hostName, connected: true, isReady: false, isBot: false, tone: 0 });
    room.reconnectTokens.set(playerId, reconnectToken);
    this.playerToRoom.set(playerId, room.code);
    const previousSeat = this.replaceSeat(hostSocketId, playerId);
    return { roomCode: room.code, playerId, reconnectToken, previousSeat };
  }

  /**
   * A shared screen opens a room and watches it. Nobody holds a seat or the
   * host role yet: the first player to join becomes the host.
   *
   * @param onAbandoned the room closed because nobody joined it in time, or
   *   its screen left while it was empty.
   */
  createScreenRoom(
    screenSocketId: string,
    maxPlayers = 8,
    onDestroyed?: (roomCode: string) => void,
    onAbandoned?: (roomCode: string) => void,
  ): CreateScreenRoomResult {
    const room = this.openRoom('', maxPlayers, true, onDestroyed);
    if (onAbandoned) this.roomAbandonedCallbacks.set(room, () => onAbandoned(room.code));
    const previousPlayer = this.socketToPlayer.get(screenSocketId);
    const oldRoomCode = this.spectatorToRoom.get(screenSocketId);
    this.socketToPlayer.delete(screenSocketId);
    room.spectators.add(screenSocketId);
    this.spectatorToRoom.set(screenSocketId, room.code);
    const previousSeat = this.releaseSeat(screenSocketId, previousPlayer, oldRoomCode);
    this.refreshEmptyRoomTimer(room);
    return { roomCode: room.code, previousSeat };
  }

  private openRoom(
    hostId: string,
    maxPlayers: number,
    sharedScreen: boolean,
    onDestroyed?: (roomCode: string) => void,
  ): GameRoom {
    if (this.rooms.size >= MAX_ROOMS) throw new GameRuleError('The server has reached its room limit');
    let code = generateRoomCode(undefined, this.randomInt);
    for (let attempt = 1; attempt < ROOM_CODE_ATTEMPTS && this.rooms.has(code); attempt++) {
      code = generateRoomCode(undefined, this.randomInt);
    }
    if (this.rooms.has(code)) throw new GameRuleError('Could not allocate a new room code. Try again.');

    const room: GameRoom = {
      code,
      hostId,
      sharedScreen,
      players: new Map(),
      spectators: new Set(),
      gameData: null,
      gameId: null,
      gameRules: null,
      gameParticipants: new Set(),
      defaultMaxPlayers: maxPlayers,
      maxPlayers,
      status: 'waiting',
      createdAt: Date.now(),
      reconnectTokens: new Map(),
      playHistory: [],
    };
    this.rooms.set(code, room);
    recordMetric('rooms');
    if (onDestroyed) this.roomDestroyCallbacks.set(room, () => onDestroyed(code));
    return room;
  }

  private hasHumans(room: GameRoom): boolean {
    return [...room.players.values()].some((player) => !player.isBot);
  }

  /**
   * A shared-screen room with no players closes on its own: soon after its
   * last screen leaves (a reload has time to come back), or after a long wait
   * while a screen is still showing the code.
   */
  private refreshEmptyRoomTimer(room: GameRoom): void {
    const pending = this.emptyRoomTimers.get(room.code);
    if (pending) {
      clearTimeout(pending);
      this.emptyRoomTimers.delete(room.code);
    }
    if (this.draining || !room.sharedScreen || this.rooms.get(room.code) !== room || this.hasHumans(room)) return;
    const delay = room.spectators.size > 0 ? this.unclaimedScreenMs : this.graceMs;
    const timer = setTimeout(() => {
      this.emptyRoomTimers.delete(room.code);
      if (this.rooms.get(room.code) !== room || this.hasHumans(room)) return;
      const onAbandoned = this.roomAbandonedCallbacks.get(room);
      try {
        onAbandoned?.();
      } catch (error) {
        recordMetric('caughtRoomFailures');
        logServerError('room_abandoned_callback_failed', this.getErrorContext(room.code), error);
      }
      this.destroyRoom(room);
    }, delay);
    (timer as { unref?: () => void }).unref?.();
    this.emptyRoomTimers.set(room.code, timer);
  }

  /** The lowest seat colour nobody in the room is using (see `LobbyPlayer.tone`). */
  private freeTone(room: GameRoom): number {
    const used = new Set([...room.players.values()].map((player) => player.tone));
    let tone = 0;
    while (used.has(tone)) tone++;
    return tone;
  }

  joinRoom(code: string, socketId: string, name: string): JoinRoomResult {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return { success: false, error: 'Room not found' };
    if (room.players.size >= room.maxPlayers) return { success: false, error: 'Room is full' };
    if (room.status !== 'waiting') return { success: false, error: 'Game already in progress' };

    const nameKey = foldPlayerName(name);
    const nameTaken = [...room.players.values()].some((player) => foldPlayerName(player.name) === nameKey);
    if (nameTaken) return { success: false, error: 'Name already taken in this room' };

    const playerId = randomUUID();
    const reconnectToken = randomUUID();

    const player: LobbyPlayer = {
      id: playerId,
      name,
      connected: true,
      isReady: false,
      isBot: false,
      tone: this.freeTone(room),
    };
    room.players.set(playerId, player);
    room.reconnectTokens.set(playerId, reconnectToken);
    this.playerToRoom.set(playerId, code.toUpperCase());
    const previousSeat = this.replaceSeat(socketId, playerId);
    const newHostId = this.assignHostIfAbsent(room, playerId);
    this.refreshEmptyRoomTimer(room);
    return { success: true, playerId, reconnectToken, previousSeat, newHostId };
  }

  addBot(code: string, botName: string): { success: boolean; error?: string; botId?: string } {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return { success: false, error: 'Room not found' };
    if (room.status !== 'waiting') {
      return { success: false, error: 'Bots can only join between games. Add one when you are back in the lobby.' };
    }
    if (room.players.size >= room.maxPlayers) {
      return { success: false, error: 'The room is full. Remove a bot or a player to make space.' };
    }
    // With no game chosen yet (voting), bots may fill seats early; a game
    // without bot support is caught at selection/start instead.
    if (room.gameRules && !room.gameRules.supportsBots) {
      return { success: false, error: 'This game does not use bots. Invite someone instead, or choose another game.' };
    }

    const botCount = [...room.players.values()].filter((player) => player.isBot).length;
    if (botCount >= MAX_BOTS) {
      return { success: false, error: `A room can have ${MAX_BOTS} bots at most. Invite someone for the next seat.` };
    }

    const botId = `bot-${++this.botCounter}`;
    const bot: LobbyPlayer = {
      id: botId,
      name: botName,
      connected: true,
      isReady: true,
      isBot: true,
      tone: this.freeTone(room),
    };
    room.players.set(botId, bot);
    return { success: true, botId };
  }

  removeBot(code: string, botId: string): { success: boolean; error?: string } {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return { success: false, error: 'Room not found' };
    if (room.status !== 'waiting') return { success: false, error: 'Game already in progress' };

    const player = room.players.get(botId);
    if (!player) return { success: false, error: 'Bot not found' };
    if (!player.isBot) return { success: false, error: 'Player is not a bot' };

    room.players.delete(botId);
    return { success: true };
  }

  /** Set the room's max player count (e.g. from the selected game's meta). */
  setMaxPlayers(roomCode: string, maxPlayers: number): void {
    const room = this.rooms.get(roomCode.toUpperCase());
    if (room) {
      room.maxPlayers = maxPlayers;
    }
  }

  setPlayerReady(playerId: string, isReady: boolean): boolean {
    const room = this.getRoomByPlayer(playerId);
    if (!room || room.status !== 'waiting') return false;

    const player = room.players.get(playerId);
    if (!player?.connected) return false;
    player.isReady = isReady;
    return true;
  }

  /**
   * Readiness is for a particular game: when the room switches to another one,
   * every human seat is asked again (bots stay ready). Only in the lobby.
   */
  clearReadiness(roomCode: string): boolean {
    const room = this.getRoom(roomCode);
    if (!room || room.status !== 'waiting') return false;
    for (const player of room.players.values()) player.isReady = player.isBot;
    return true;
  }

  /**
   * Pressing START is the host's ready; every other seat must be connected
   * and ready. `waitForReady: false` is the host's "Start anyway": readiness
   * is skipped, but seats, bots and connections still have to be right.
   */
  canStartGame(roomCode: string, { waitForReady = true }: { waitForReady?: boolean } = {}): boolean {
    const room = this.getRoom(roomCode);
    if (!room || room.status !== 'waiting') return false;
    const players = [...room.players.values()];
    return this.meetsGameRequirements(room, players)
      && players.every((p) => p.connected && (!waitForReady || p.isReady || p.id === room.hostId));
  }

  startGame(roomCode: string, onFailure?: () => void, options?: { waitForReady?: boolean }): LobbyPlayer[] | null {
    const room = this.getRoom(roomCode);
    if (!room || !this.canStartGame(roomCode, options)) return null;

    return this.beginGame(room, [...room.players.values()], onFailure);
  }

  /** Validate before resetting or asking the game to clean up the old engine. */
  restartGame(roomCode: string, onReset: () => void, onFailure?: () => void): LobbyPlayer[] | null {
    const room = this.getRoom(roomCode);
    if (!room || room.status === 'waiting') return null;
    const players = [...room.players.values()].filter((player) => player.connected);
    if (!this.meetsGameRequirements(room, players)) return null;

    this.resetGame(roomCode, true);
    onReset();
    for (const player of players) player.isReady = true;
    return this.beginGame(room, players, onFailure);
  }

  private meetsGameRequirements(room: GameRoom, players: LobbyPlayer[]): boolean {
    const rules = room.gameRules;
    return !!rules && room.gameId === rules.id
      && players.length >= rules.minPlayers
      && players.length <= room.maxPlayers
      && players.length <= rules.maxPlayers
      && (!!rules.supportsBots || players.every((player) => !player.isBot));
  }

  private beginGame(room: GameRoom, players: LobbyPlayer[], onFailure?: () => void): LobbyPlayer[] {
    const instance = new GameInstance((error) => {
      recordMetric('caughtRoomFailures');
      logServerError('scheduled_game_task_failed', {
        roomCode: room.code, gameId: room.gameId, instanceId: instance.id,
      }, error);
      if (onFailure) onFailure();
      else this.resetGame(room.code);
    });
    this.instances.set(room, instance);
    room.status = 'playing';
    if (room.gameId) {
      room.playHistory.push(room.gameId);
      // A marathon room only needs its recent games.
      if (room.playHistory.length > MAX_PLAY_HISTORY) room.playHistory.shift();
    }
    room.gameParticipants = new Set(players.map((player) => player.id));
    return players;
  }

  resetGame(roomCode: string, restarting = false): boolean {
    const room = this.rooms.get(roomCode.toUpperCase());
    if (!room) return false;

    if (!restarting) this.persistence?.delete(room, { kind: 'return-to-lobby' });
    this.invalidateGame(room);
    room.gameData = null;
    room.status = 'waiting';
    room.gameParticipants.clear();

    for (const player of room.players.values()) {
      player.isReady = player.isBot;
    }

    return true;
  }

  getGameInstance(roomCode: string): GameInstance | undefined {
    const room = this.getRoom(roomCode);
    return room && this.instances.get(room);
  }

  getErrorContext(roomCode?: string, playerId?: string) {
    const room = typeof roomCode === 'string' ? this.getRoom(roomCode) : undefined;
    return {
      roomCode: room?.code ?? roomCode,
      gameId: room?.gameId,
      playerId,
      instanceId: room && this.instances.get(room)?.id,
    };
  }

  private invalidateGame(room: GameRoom): void {
    const instance = this.instances.get(room);
    this.instances.delete(room);
    instance?.invalidate();
  }

  finishGame(roomCode: string, engine: unknown): void {
    const room = this.getRoom(roomCode);
    if (room?.status === 'playing' && room.gameData === engine) room.status = 'finished';
  }

  isGameParticipant(roomCode: string, playerId: string): boolean {
    return this.getRoom(roomCode)?.gameParticipants.has(playerId) ?? false;
  }

  getGamePlayers(roomCode: string): LobbyPlayer[] {
    const room = this.getRoom(roomCode);
    if (!room) return [];
    return [...room.players.values()].filter((player) => room.gameParticipants.has(player.id));
  }

  /** Grace seats excluded from a restart receive the same view as spectators if they return. */
  getGameSpectators(roomCode: string): string[] {
    const room = this.getRoom(roomCode);
    if (!room) return [];
    const returningPlayers = [...room.players.values()]
      .filter((player) => player.connected && !room.gameParticipants.has(player.id))
      .map((player) => player.id);
    return [...room.spectators, ...returningPlayers];
  }

  getRoom(code: string): GameRoom | undefined {
    return this.rooms.get(code.toUpperCase());
  }

  getRoomByPlayer(playerId: string): GameRoom | undefined {
    const code = this.playerToRoom.get(playerId);
    return code ? this.rooms.get(code) : undefined;
  }

  /** Resolve the stable playerId currently bound to a live socket. */
  getPlayerIdBySocket(socketId: string): string | undefined {
    return this.socketToPlayer.get(socketId);
  }

  addSpectator(code: string, socketId: string): { success: boolean; error?: string; previousSeat?: DisconnectResult | null } {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return { success: false, error: 'Room not found' };

    const oldRoomCode = this.spectatorToRoom.get(socketId);
    if (oldRoomCode === room.code) return { success: true };

    if (room.spectators.size >= MAX_SPECTATORS) {
      return { success: false, error: 'Room has reached its spectator limit' };
    }

    const previousPlayer = this.socketToPlayer.get(socketId);
    if (previousPlayer && room.players.has(previousPlayer) &&
      ![...room.players.values()].some((player) => !player.isBot && player.id !== previousPlayer)) {
      return { success: false, error: 'The last player cannot spectate their own room' };
    }

    room.spectators.add(socketId);
    this.spectatorToRoom.set(socketId, room.code);
    this.socketToPlayer.delete(socketId);
    const previousSeat = this.releaseSeat(socketId, previousPlayer, oldRoomCode);
    this.refreshEmptyRoomTimer(room);
    return { success: true, previousSeat };
  }

  removeSpectator(socketId: string): void {
    const code = this.spectatorToRoom.get(socketId);
    this.spectatorToRoom.delete(socketId);
    if (code) this.dropSpectator(code, socketId);
  }

  private dropSpectator(roomCode: string, socketId: string): void {
    const room = this.rooms.get(roomCode);
    if (!room) return;
    room.spectators.delete(socketId);
    this.refreshEmptyRoomTimer(room);
  }

  isSpectator(socketId: string): boolean {
    return this.spectatorToRoom.has(socketId);
  }

  /**
   * True when `playerId` holds a human seat in `roomCode`. With `socketId`, also
   * requires that socket to be bound to that player and not to be a spectator,
   * so a socket can't act for a seat it doesn't own.
   */
  isSeatedPlayer(roomCode: string, playerId: string | undefined, socketId?: string): boolean {
    if (!playerId) return false;
    const code = roomCode.toUpperCase();
    const room = this.rooms.get(code);
    if (!room || !room.players.has(playerId)) return false;
    if (RoomManager.isBotPlayer(playerId)) return false;
    if (this.playerToRoom.get(playerId) !== code) return false;
    if (socketId !== undefined) {
      if (this.spectatorToRoom.has(socketId)) return false;
      if (this.socketToPlayer.get(socketId) !== playerId) return false;
    }
    return true;
  }

  canManageRoom(roomCode: string, playerId: string, socketId: string): boolean {
    const room = this.getRoom(roomCode);
    if (!room || !playerId || room.hostId !== playerId) return false;
    return this.isSeatedPlayer(roomCode, playerId, socketId);
  }

  getSpectatorsInRoom(roomCode: string): string[] {
    const room = this.rooms.get(roomCode);
    return room ? [...room.spectators] : [];
  }

  getPlayersInRoom(roomCode: string): LobbyPlayer[] {
    const room = this.rooms.get(roomCode);
    return room ? [...room.players.values()] : [];
  }

  isHost(roomCode: string, playerId: string): boolean {
    const room = this.rooms.get(roomCode);
    return room?.hostId === playerId;
  }

  /**
   * The host hands the role to another player (plan 8.6). Only in the lobby:
   * the in-game host actions (play again, back to lobby) are covered by the
   * automatic hand-off, and the lobby is where the player list lives.
   */
  transferHost(roomCode: string, fromPlayerId: string, toPlayerId: string): TransferHostResult {
    const room = this.getRoom(roomCode);
    if (!room) return { success: false, error: 'Room not found' };
    if (room.hostId !== fromPlayerId || !room.players.get(fromPlayerId)?.connected) {
      return { success: false, error: 'Only the host can pass the host role on' };
    }
    if (room.status !== 'waiting') {
      return { success: false, error: 'You can pass the host role on in the lobby, between games' };
    }
    if (toPlayerId === fromPlayerId) return { success: false, error: 'You are already the host' };
    const target = room.players.get(toPlayerId);
    if (!target) return { success: false, error: 'That player is not in this room' };
    if (target.isBot || RoomManager.isBotPlayer(toPlayerId)) {
      return { success: false, error: 'A bot cannot be the host' };
    }
    if (this.playerToRoom.get(toPlayerId) !== room.code) {
      return { success: false, error: 'That player is not in this room' };
    }
    if (!target.connected) {
      return { success: false, error: `${target.name} is offline. Try again when they are back.` };
    }

    room.hostId = toPlayerId;
    this.clearHostHandoff(room.code);
    return { success: true };
  }

  selectGame(roomCode: string, rules: GameRules | null): boolean {
    const room = this.getRoom(roomCode);
    if (!room || room.status !== 'waiting' || (rules && room.players.size > rules.maxPlayers)) return false;
    if (room.sharedScreen && rules && !rules.displayModes?.includes('jackbox')) return false;
    if (room.gameId !== (rules?.id ?? null)) this.invalidateGame(room);
    room.gameId = rules?.id ?? null;
    room.gameRules = rules;
    room.maxPlayers = rules?.maxPlayers ?? room.defaultMaxPlayers;
    return true;
  }

  /**
   * A shared screen's room with nobody left in it starts over for the next
   * group: no game chosen, no house rules, no leftover bots. Only between games.
   */
  resetEmptyScreenRoom(roomCode: string): boolean {
    const room = this.getRoom(roomCode);
    if (!room?.sharedScreen || room.status !== 'waiting' || this.hasHumans(room)) return false;
    for (const [id, player] of room.players) {
      if (player.isBot) room.players.delete(id);
    }
    delete room.houseRules;
    this.selectGame(room.code, null);
    return true;
  }

  getGameId(roomCode: string): string | null {
    const room = this.rooms.get(roomCode.toUpperCase());
    return room?.gameId ?? null;
  }

  /**
   * Record the running game's state. The core only compares it by identity
   * (is this still the game that started?); typed access goes through the
   * game definition's `typed.getState()`.
   */
  setGameData(roomCode: string, data: unknown): void {
    const room = this.rooms.get(roomCode.toUpperCase());
    if (room) {
      room.gameData = data;
    }
  }

  /**
   * Remove a player from its room entirely: clear any pending timer, reassign the
   * host among the remaining connected humans, and GC an empty / bot-only room.
   */
  private removePlayer(
    room: GameRoom,
    playerId: string,
  ): { wasHost: boolean; newHostId?: string; roomDestroyed: boolean } {
    const wasHost = room.hostId === playerId;
    room.players.delete(playerId);
    room.reconnectTokens.delete(playerId);
    this.playerToRoom.delete(playerId);
    this.clearDisconnectTimer(playerId);
    // Removal reassigns the host below; a pending delayed hand-off must not run too.
    if (wasHost) this.clearHostHandoff(room.code);

    const humans = [...room.players.values()].filter((p) => !p.isBot);
    if (humans.length === 0 && !(room.sharedScreen && room.spectators.size > 0)) {
      // No humans left (empty or bot-only), and no screen waiting for more:
      // tear the room down.
      this.destroyRoom(room);
      return { wasHost, roomDestroyed: true };
    }
    if (humans.length === 0) {
      // A screen still shows the code: the next player to join hosts.
      room.hostId = '';
      this.refreshEmptyRoomTimer(room);
    }

    let newHostId: string | undefined;
    if (wasHost && humans.length) {
      const nextHost = humans.find((p) => p.connected) ?? humans[0];
      room.hostId = nextHost.id;
      newHostId = nextHost.id;
    }

    // With no humans left the shared screen returns to its lobby, which drops the snapshot.
    if (humans.length) this.commitRoom(room.code, { kind: 'seat-removed', actorId: playerId });
    return { wasHost, newHostId, roomDestroyed: false };
  }

  /** Destroy a room, clearing every pending disconnect timer bound to its players. */
  private destroyRoom(room: GameRoom): void {
    const context = this.getErrorContext(room.code);
    this.persistence?.delete(room, { kind: 'room-closed' });
    this.invalidateGame(room);
    const onDestroyed = this.roomDestroyCallbacks.get(room);
    this.roomDestroyCallbacks.delete(room);
    try {
      onDestroyed?.();
    } catch (error) {
      recordMetric('caughtRoomFailures');
      logServerError('room_destroy_callback_failed', context, error);
    }
    this.clearHostHandoff(room.code);
    const emptyTimer = this.emptyRoomTimers.get(room.code);
    if (emptyTimer) {
      clearTimeout(emptyTimer);
      this.emptyRoomTimers.delete(room.code);
    }
    for (const pid of room.players.keys()) {
      this.clearDisconnectTimer(pid);
      this.playerToRoom.delete(pid);
      room.reconnectTokens.delete(pid);
    }
    for (const socketId of room.spectators) {
      if (this.spectatorToRoom.get(socketId) === room.code) {
        this.spectatorToRoom.delete(socketId);
      }
    }
    this.rooms.delete(room.code);
    recordMetric('rooms', -1);
  }

  private clearDisconnectTimer(playerId: string): void {
    const timer = this.disconnectTimers.get(playerId);
    if (timer) {
      clearTimeout(timer);
      this.disconnectTimers.delete(playerId);
    }
  }

  private clearHostHandoff(roomCode: string): void {
    const pending = this.hostHandoffTimers.get(roomCode);
    if (pending) {
      clearTimeout(pending.timer);
      this.hostHandoffTimers.delete(roomCode);
    }
  }

  /**
   * A disconnected host keeps the role for `hostGraceMs`, so a quick reconnect
   * (a page reload, a network switch) doesn't hand it away (plan 8.7). When the
   * window ends the role goes to a connected human chosen at that moment.
   */
  private scheduleHostHandoff(
    roomCode: string,
    playerId: string,
    onHostChange?: (outcome: HostHandoffOutcome) => void,
  ): void {
    this.clearHostHandoff(roomCode);
    const timer = setTimeout(() => {
      this.hostHandoffTimers.delete(roomCode);
      const outcome = this.handOffHost(roomCode, playerId);
      if (outcome) onHostChange?.(outcome);
    }, this.hostGraceMs);
    (timer as { unref?: () => void }).unref?.();
    this.hostHandoffTimers.set(roomCode, { playerId, timer });
  }

  private handOffHost(roomCode: string, playerId: string): HostHandoffOutcome | null {
    const room = this.rooms.get(roomCode);
    // The host came back, left, or the role already moved: nothing to do.
    if (!room || room.hostId !== playerId || room.players.get(playerId)?.connected) return null;
    const next = [...room.players.values()].find((p) => !p.isBot && p.connected);
    if (!next) return null;
    room.hostId = next.id;
    this.commitRoom(room.code, { kind: 'host-handoff', actorId: next.id });
    return { roomCode, previousHostId: playerId, newHostId: next.id };
  }

  /** True while a disconnected host still holds the role (the 8.7 window). */
  hasPendingHostHandoff(roomCode: string): boolean {
    return this.hostHandoffTimers.has(roomCode.toUpperCase());
  }

  private scheduleDisconnectTimer(
    roomCode: string,
    playerId: string,
    onExpire?: (outcome: ExpiryOutcome) => void,
  ): void {
    this.clearDisconnectTimer(playerId);
    const timer = setTimeout(() => {
      this.disconnectTimers.delete(playerId);
      const outcome = this.expireDisconnectedPlayer(roomCode, playerId);
      if (outcome) onExpire?.(outcome);
    }, this.graceMs);
    // Do not keep the event loop alive purely for a grace timer.
    (timer as { unref?: () => void }).unref?.();
    this.disconnectTimers.set(playerId, timer);
  }

  /**
   * The host's "Continue without Joe": end a disconnected player's grace now.
   * Lobby only (a game in progress has its own seat handling); the player can
   * rejoin with the code like anyone else.
   */
  releaseAwayPlayer(
    code: string,
    playerId: string,
  ): { success: true; outcome: ExpiryOutcome } | { success: false; error: string } {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return { success: false, error: 'Room not found' };
    if (room.status !== 'waiting') return { success: false, error: 'Game already in progress' };
    const player = room.players.get(playerId);
    if (!player || player.isBot) return { success: false, error: 'Player not found' };
    if (player.connected) return { success: false, error: `${player.name} is back` };
    if (room.hostId === playerId) return { success: false, error: 'The host can\'t be released' };

    this.clearDisconnectTimer(playerId);
    const outcome = this.expireDisconnectedPlayer(room.code, playerId);
    if (!outcome) return { success: false, error: 'Player not found' };
    return { success: true, outcome };
  }

  private expireDisconnectedPlayer(roomCode: string, playerId: string): ExpiryOutcome | null {
    const room = this.rooms.get(roomCode);
    if (!room) return null;
    const player = room.players.get(playerId);
    // Reconnected (or already gone) before the timer fired: nothing to do.
    if (!player || player.connected) return null;

    const wasInGame = room.status === 'playing';
    const { wasHost, newHostId, roomDestroyed } = this.removePlayer(room, playerId);
    return { roomCode, playerId, wasInGame, wasHost, newHostId, roomDestroyed };
  }

  /**
   * @param onExpire the seat's grace ended and the player was removed.
   * @param onHostChange the disconnected host's short grace ended and the role
   *   moved to a connected human.
   */
  handleDisconnect(
    socketId: string,
    onExpire?: (outcome: ExpiryOutcome) => void,
    onHostChange?: (outcome: HostHandoffOutcome) => void,
  ): DisconnectResult | null {
    // Spectator disconnect — immediate, no grace window.
    if (this.spectatorToRoom.has(socketId)) {
      const code = this.spectatorToRoom.get(socketId)!;
      this.spectatorToRoom.delete(socketId);
      this.dropSpectator(code, socketId);
      return {
        roomCode: code,
        playerId: socketId,
        wasHost: false,
        wasInGame: false,
        retained: false,
      };
    }

    const playerId = this.socketToPlayer.get(socketId);
    if (!playerId || this.draining) return null;
    this.socketToPlayer.delete(socketId);

    const room = this.getRoomByPlayer(playerId);
    if (!room) return null;

    const player = room.players.get(playerId);
    const wasHost = room.hostId === playerId;
    const wasInGame = room.status === 'playing';

    if (!player) {
      return { roomCode: room.code, playerId, wasHost, wasInGame, retained: false };
    }

    // Keep the seat; mark disconnected and start the grace timer. Whether the room
    // is in a game or still in the lobby, removal now only happens on expiry.
    // The host keeps the role for a short window first (scheduled before the
    // seat timer so that, with equal delays, the hand-off runs first).
    player.connected = false;
    if (wasHost) this.scheduleHostHandoff(room.code, playerId, onHostChange);
    this.scheduleDisconnectTimer(room.code, playerId, onExpire);

    return { roomCode: room.code, playerId, wasHost, wasInGame, retained: true };
  }

  /** Explicit leave: always removes the player immediately regardless of game status. */
  leaveRoom(socketId: string): DisconnectResult | null {
    const playerId = this.socketToPlayer.get(socketId);
    const spectatorRoomCode = this.spectatorToRoom.get(socketId);
    this.socketToPlayer.delete(socketId);
    this.spectatorToRoom.delete(socketId);
    return this.releaseSeat(socketId, playerId, spectatorRoomCode);
  }

  private replaceSeat(socketId: string, playerId: string): DisconnectResult | null {
    const previousPlayer = this.socketToPlayer.get(socketId);
    const spectatorRoomCode = this.spectatorToRoom.get(socketId);
    this.socketToPlayer.set(socketId, playerId);
    this.spectatorToRoom.delete(socketId);
    if (previousPlayer === playerId) return null;
    return this.releaseSeat(socketId, previousPlayer, spectatorRoomCode);
  }

  private releaseSeat(
    socketId: string,
    playerId: string | undefined,
    spectatorRoomCode: string | undefined,
  ): DisconnectResult | null {
    if (spectatorRoomCode) {
      this.dropSpectator(spectatorRoomCode, socketId);
      return { roomCode: spectatorRoomCode, playerId: socketId, wasHost: false, wasInGame: false, retained: false };
    }
    if (!playerId) return null;
    const room = this.getRoomByPlayer(playerId);
    if (!room) return null;

    const wasInGame = room.status === 'playing';
    const { wasHost, newHostId } = this.removePlayer(room, playerId);
    return { roomCode: room.code, playerId, wasHost, wasInGame, retained: false, newHostId };
  }

  handleReconnect(
    roomCode: string,
    playerId: string,
    token: string,
    newSocketId: string,
  ): ReconnectResult | null {
    const room = this.rooms.get(roomCode.toUpperCase());
    const player = room?.players.get(playerId);
    if (!room || !player || room.reconnectTokens.get(playerId) !== token) return null;

    let supersededSocketId: string | undefined;
    for (const [socketId, boundPlayerId] of this.socketToPlayer) {
      if (boundPlayerId === playerId && socketId !== newSocketId) {
        this.socketToPlayer.delete(socketId);
        supersededSocketId = socketId;
        break;
      }
    }

    const reconnectToken = this.persistence?.has(room) ? token : randomUUID();
    room.reconnectTokens.set(playerId, reconnectToken);
    this.clearDisconnectTimer(playerId);
    if (this.hostHandoffTimers.get(room.code)?.playerId === playerId) this.clearHostHandoff(room.code);
    player.connected = true;
    const previousSeat = this.replaceSeat(newSocketId, playerId);

    const newHostId = this.assignHostIfAbsent(room, playerId);
    this.commitRoom(room.code, { kind: 'seat-reconnected', actorId: playerId });
    return { reconnectToken, supersededSocketId, previousSeat, newHostId };
  }

  private assignHostIfAbsent(room: GameRoom, playerId: string): string | undefined {
    if (room.players.get(room.hostId)?.connected) return undefined;
    // The disconnected host is still inside its window: the hand-off decides.
    if (this.hostHandoffTimers.has(room.code)) return undefined;
    room.hostId = playerId;
    return playerId;
  }

  getRoomCodeForPlayer(playerId: string): string | undefined {
    return this.playerToRoom.get(playerId);
  }
}
