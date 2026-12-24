import { defineGame, scheduleAbsentTurn, type GameContext, type TypedGameDefinition } from '@parlor/multiplayer';
import { LiarsDiceEngine } from './game/LiarsDiceEngine.js';
import { createPlayer } from '../types/game.js';
import { AIPlayer } from './ai/AIPlayer.js';
import { validateLiarsDiceAction } from './validateAction.js';
import { liarsDiceMeta } from '../../meta.js';

export { LiarsDiceEngine, createPlayer };

type Game = GameContext<LiarsDiceEngine>;

const aiPlayer = new AIPlayer();
const AI_TURN_TIMEOUT = 30_000;
const REVEAL_DELAY_MS = 3000;

const running = new WeakSet<object>();

function commit(game: Game, kind: string, actorId?: string, details?: unknown) {
  if (game.state.currentPhase === 'game-over') {
    game.state.botTurn = null;
    game.state.revealAt = null;
    game.roomManager.finishGame(game.roomCode, game.state);
  }
  game.roomManager.commitRoom(game.roomCode, { kind, actorId, details });
}

/**
 * After any change of turn: a bot's turn is scheduled; a disconnected player's
 * bidding turn gets its stand-in (plan 3.9). Eliminated (and removed) seats are
 * skipped by the engine.
 */
function driveTurn(game: Game): void {
  const engine = game.state;
  const state = engine.getState();
  const activePlayer = state.players[state.activePlayerIndex];
  if (engine.revealAt !== null && !state.gameOver) return scheduleNextRound(game);
  if (state.gameOver || state.phase !== 'bidding' || activePlayer.eliminated) return;
  if (activePlayer.isAI) {
    const now = Date.now();
    engine.botTurn ??= { due: now + 1500 + Math.floor(Math.random() * 1000), expires: now + AI_TURN_TIMEOUT };
    const turn = engine.botTurn;
    if (!running.has(turn)) {
      running.add(turn);
      game.instance.schedule(() => {
        if (engine.botTurn === turn) return handleAITurn(game);
      }, 0, 'bot-turn');
    }
    return;
  }

  scheduleAbsentTurn(game, {
    activePlayer: () => {
      const current = engine.getState();
      return current.gameOver || current.phase !== 'bidding' ? null : engine.getActivePlayerId();
    },
    isAbsent: (playerId) => engine.isAbsent(playerId),
    anyonePresent: () => engine.hasPresentPlayer(),
    takeTurn: (playerId) => {
      const moved = standInTurn(game, playerId);
      if (moved) {
        driveTurn(game);
        commit(game, 'stand-in-move', playerId);
      }
      return moved;
    },
  });
}

/** Bind the reveal timer to its round because a player can advance it early. */
function scheduleNextRound(game: Game): void {
  const engine = game.state;
  if (engine.getState().gameOver) return;
  engine.revealAt ??= Date.now() + REVEAL_DELAY_MS;
  const round = engine.getState().round;
  game.instance.schedule(() => {
    const state = engine.getState();
    if (state.round !== round || state.gameOver) return;
    engine.revealAt = null;
    engine.startNextRound();
    driveTurn(game);
    commit(game, 'next-round');
    game.broadcast();
  }, Math.max(0, engine.revealAt - Date.now()), 'round-reveal');
}

async function handleAITurn(game: Game): Promise<void> {
  const { state: engine, instance } = game;
  const state = engine.getState();
  const activePlayer = state.players[state.activePlayerIndex];
  if (state.gameOver || state.phase !== 'bidding' || !activePlayer.isAI || activePlayer.eliminated) return;

  const turn = engine.botTurn;
  if (!turn) return;
  function canAct(): boolean {
    if (!instance.isCurrent() || engine.botTurn !== turn) return false;
    const current = engine.getState();
    return !current.gameOver && current.phase === 'bidding' && current.round === state.round
      && current.currentBid === state.currentBid
      && current.players[current.activePlayerIndex].id === activePlayer.id;
  }

  // The bot sees its own dice and the public table only (CORE-AUDIT D-11 / F-30).
  const outcome = await instance.runWithTimeout((signal) => aiPlayer.takeTurn(engine.getBotView(activePlayer.id), {
    onBid: (quantity, faceValue) => {
      if (signal.aborted || !canAct()) return;
      engine.placeBid(activePlayer.id, quantity, faceValue);
      engine.botTurn = null;
      driveTurn(game);
      commit(game, 'bot-move', activePlayer.id, { type: 'bid', quantity, faceValue });
      game.broadcast();
    },
    onChallenge: () => {
      if (signal.aborted || !canAct()) return;
      engine.challenge(activePlayer.id);
      engine.botTurn = null;
      scheduleNextRound(game);
      commit(game, 'bot-move', activePlayer.id, { type: 'challenge' });
      game.broadcast();
    },
    onSpotOn: () => {
      if (signal.aborted || !canAct()) return;
      engine.spotOn(activePlayer.id);
      engine.botTurn = null;
      scheduleNextRound(game);
      commit(game, 'bot-move', activePlayer.id, { type: 'spot-on' });
      game.broadcast();
    },
  }, signal, instance, Math.max(0, turn.due - Date.now())), Math.max(0, turn.expires - Date.now()));

  if (outcome !== 'timed-out' || !canAct()) return;
  if (engine.getState().currentBid) {
    engine.challenge(activePlayer.id);
    engine.botTurn = null;
    scheduleNextRound(game);
    commit(game, 'bot-move', activePlayer.id, { type: 'challenge' });
    game.broadcast();
  } else {
    engine.placeBid(activePlayer.id, 1, 2);
    engine.botTurn = null;
    driveTurn(game);
    commit(game, 'bot-move', activePlayer.id, { type: 'bid', quantity: 1, faceValue: 2 });
    game.broadcast();
  }
}

/**
 * The stand-in bidding turn for an absent player. In the grace window it must
 * not cost them a die, so it never challenges or calls: it opens with the
 * minimum bid, or raises the standing bid by the smallest legal amount (see
 * `LiarsDiceEngine.getStandInBid`). Only if no raise were possible would it
 * call the bid. Returns false when it was not their bidding turn.
 */
function standInTurn(game: Game, playerId: string): boolean {
  const state = game.state.getState();
  const activePlayer = state.players[state.activePlayerIndex];
  if (activePlayer.id !== playerId || state.phase !== 'bidding' || state.gameOver) return false;
  const bid = game.state.getStandInBid();
  if (bid) {
    game.state.placeBid(playerId, bid.quantity, bid.faceValue);
  } else {
    game.state.challenge(playerId);
    scheduleNextRound(game);
  }
  return true;
}

/** Liar's Dice on the typed game contract (plan 3.1b). Servers use `liarsDiceDefinition`. */
export const liarsDiceGame: TypedGameDefinition<'liars-dice', LiarsDiceEngine> = {
  meta: liarsDiceMeta,

  validateAction: validateLiarsDiceAction,

  createState: (roomCode, players) =>
    new LiarsDiceEngine(players.map((p) => createPlayer(p.id, p.name, p.isBot)), roomCode),

  // If the first player is a bot, start its turn.
  beforeFirstBroadcast: (game) => {
    driveTurn(game);
    commit(game, 'initial-deal');
  },

  actions: {
    bid: (game, action) => {
      game.state.placeBid(game.playerId, action.quantity, action.faceValue);
      driveTurn(game);
      commit(game, 'player-move', game.playerId, action);
    },
    challenge: (game, action) => {
      game.state.challenge(game.playerId);
      commit(game, 'player-move', game.playerId, action);
    },
    'spot-on': (game, action) => {
      game.state.spotOn(game.playerId);
      commit(game, 'player-move', game.playerId, action);
    },
    nextRound: (game, action) => {
      // Any player at the table (eliminated players included, they still see
      // the reveal) may advance, but only from a reveal phase; the engine checks both.
      game.state.requestNextRound(game.playerId);
      game.state.revealAt = null;
      game.instance.cancel('round-reveal');
      driveTurn(game);
      commit(game, 'player-move', game.playerId, action);
    },
  },

  getPlayerView: (engine, playerId) => engine.getPlayerView(playerId),
  getSpectatorView: (engine) => engine.getSpectatorView(),
  isGameOver: (engine) => engine.getState().gameOver,

  // A disconnected player keeps their seat for the grace window: their bidding
  // turn gets a stand-in now and each time it comes round until they return.
  onPlayerDisconnect: (game) => {
    game.state.setConnected(game.playerId, false);
    standInTurn(game, game.playerId);
    driveTurn(game);
    commit(game, 'seat-disconnected', game.playerId);
  },
  onPlayerReconnect: (game) => {
    game.state.setConnected(game.playerId, true);
    // Stand-ins pause while nobody is connected; a return resumes them.
    driveTurn(game);
    commit(game, 'player-connected', game.playerId);
  },

  // The seat is gone for good: it is eliminated with its dice, and the last
  // player standing wins.
  onPlayerRemoved: (game) => {
    game.state.forfeit(game.playerId);
    driveTurn(game);
    commit(game, 'player-removed', game.playerId);
  },

  // Bot turns and the reveal timer live on the game instance, which the core
  // has already invalidated. Nothing else to release.
  onRoomDestroyed: () => undefined,
};

export const liarsDiceDefinition = defineGame(liarsDiceGame);
