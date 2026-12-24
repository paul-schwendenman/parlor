import { defineGame, GameRuleError, type GameContext, type TypedGameDefinition } from '@parlor/multiplayer';
import { DEFAULT_CONFIG, type QuixxAction } from '../types/game.js';
import { QuixxEngine } from './game/QuixxEngine.js';
import { scheduleBotActions } from './game/botController.js';
import { validateQuixxAction } from './validateAction.js';
import { quixxMeta } from '../../meta.js';

export { QuixxEngine };

type Game = GameContext<QuixxEngine>;

const PHASE_TIMER = 'phase';
const ABSENT = 'absent-turn';

function commit(game: Game, kind: string, actorId?: string, details?: unknown): void {
  const { state, instance, roomManager, roomCode } = game;
  instance.cancel(PHASE_TIMER);
  instance.cancel(ABSENT);
  if (state.getPhase() === 'phase1' && state.allPhase1Submitted()) state.resolvePhase1();
  if (state.getPhase() === 'turn-end') state.advanceTurn();
  if (state.isGameOver()) {
    instance.cancel('bot');
    state.phaseAt = state.botAt = null;
    roomManager.finishGame(roomCode, state);
  } else {
    schedulePhase(game);
    scheduleBotActions(instance, state, (id, action) => {
      apply(game, id, action, 'bot-move');
      game.broadcast();
    });
    scheduleStandIn(game);
  }
  roomManager.commitRoom(roomCode, { kind, actorId, details });
}

function apply(game: Game, id: string, action: QuixxAction, kind: string): void {
  const engine = game.state;
  switch (action.type) {
    case 'roll-dice':
      if (engine.getActivePlayerId() !== id) throw new GameRuleError('Not your turn', 'NOT_YOUR_TURN');
      engine.rollDice();
      break;
    case 'phase1-pass':
    case 'phase1-mark':
      engine.submitPhase1(id, action);
      break;
    case 'phase2-pass':
    case 'phase2-mark':
      engine.submitPhase2(id, action);
      break;
  }
  commit(game, kind, id, action);
}

function playerMove(game: Game & { playerId: string }, action: QuixxAction): void {
  apply(game, game.playerId, action, 'player-move');
}

function schedulePhase(game: Game): void {
  const engine = game.state;
  const phase = engine.getPhase();
  const { phase1Timer, turnTimer } = engine.getConfig();
  const seconds = phase === 'phase1' ? phase1Timer : turnTimer;
  const delay = phase === 'rolling' ? (engine.shouldAutoRoll() ? 500 : 0) : (seconds ?? 0) * 1000;
  if (!delay) return;
  engine.phaseAt ??= Date.now() + delay;
  game.instance.schedule(() => {
    if (engine.getPhase() !== phase || engine.isGameOver()) return;
    if (phase === 'rolling') engine.rollDice();
    if (phase === 'phase1') {
      for (const player of engine.getPlayers()) {
        if (player.phase1Decision === null) engine.submitPhase1(player.id, { type: 'phase1-pass' });
      }
    }
    if (phase === 'phase2') engine.submitPhase2(engine.getActivePlayerId(), { type: 'phase2-pass' });
    commit(game, phase === 'rolling' ? 'auto-roll' : 'phase-timeout', undefined, { phase });
    game.broadcast();
  }, Math.max(0, engine.phaseAt - Date.now()), PHASE_TIMER);
}

function standInNeeded(engine: QuixxEngine): boolean {
  if (engine.isGameOver()) return false;
  const activeId = engine.getActivePlayerId();
  switch (engine.getPhase()) {
    case 'phase1':
      return engine.getPlayers().some((p) => p.phase1Decision === null && engine.isAbsent(p.id));
    case 'rolling':
      return engine.isAbsent(activeId) && (engine.isRemoved(activeId) || !engine.shouldAutoRoll());
    case 'phase2':
      return engine.isAbsent(activeId);
    default:
      return false;
  }
}

/**
 * The stand-in moves for absent seats. None of them penalises the seat: phase 1
 * is passed (no cost on its own); an absent active seat's phase 2 is skipped
 * with no penalty, although a present player passing both phases takes one; in
 * player-roll mode the roll is made for them (it costs nothing, and the table
 * needs it); a removed active seat is skipped without a roll. Runs the
 * follow-up for whatever transition it caused.
 */
function standIn(game: Game): void {
  const engine = game.state;
  const activeId = engine.getActivePlayerId();
  switch (engine.getPhase()) {
    case 'phase1': {
      for (const player of engine.getPlayers()) {
        if (player.phase1Decision === null && engine.isAbsent(player.id)) {
          engine.submitPhase1(player.id, { type: 'phase1-pass' });
        }
      }
      return;
    }
    case 'rolling':
      if (engine.isRemoved(activeId)) engine.skipAbsentTurn();
      else engine.rollDice();
      return;
    case 'phase2':
      engine.skipAbsentTurn();
  }
}

function scheduleStandIn(game: Game): void {
  const engine = game.state;
  if (!standInNeeded(engine) || !engine.hasPresentPlayer()) return;
  game.instance.schedule(() => {
    if (!standInNeeded(engine) || !engine.hasPresentPlayer()) return;
    const active = engine.getActivePlayerId();
    standIn(game);
    commit(game, 'stand-in-move', active);
    game.broadcast();
  }, 0, ABSENT);
}

/** Quixx on the typed game contract (plan 3.1b). Servers use `quixxDefinition`. */
export const quixxGame: TypedGameDefinition<'quixx', QuixxEngine> = {
  meta: quixxMeta,

  validateAction: validateQuixxAction,

  createState: (roomCode, players) =>
    new QuixxEngine(
      players.map((p) => ({ id: p.id, name: p.name, isBot: p.isBot })),
      roomCode,
      DEFAULT_CONFIG,
    ),

  beforeFirstBroadcast: (game) => commit(game, 'initial-deal'),

  actions: {
    'roll-dice': playerMove,
    'phase1-mark': playerMove,
    'phase1-pass': playerMove,
    'phase2-mark': playerMove,
    'phase2-pass': playerMove,
  },

  getPlayerView: (engine, playerId) => engine.getPlayerView(playerId),
  getSpectatorView: (engine) => engine.getSpectatorView(),
  isGameOver: (engine) => engine.isGameOver(),

  // A disconnected player keeps their seat for the grace window: they pass
  // phase 1, pass phase 2 when it is their turn, and (player-roll mode) have
  // their roll made for them, now and until they return.
  onPlayerDisconnect: (game) => {
    game.state.setConnected(game.playerId, false);
    if (standInNeeded(game.state)) standIn(game);
    commit(game, 'seat-disconnected', game.playerId);
  },
  onPlayerReconnect: (game) => {
    game.state.setConnected(game.playerId, true);
    // Stand-ins pause while nobody is present; a return resumes them.
    commit(game, 'player-connected', game.playerId);
  },

  // The seat is gone for good: it passes phase 1 from now on and its turns are
  // skipped. With one seat left, the game ends and is scored.
  onPlayerRemoved: (game) => {
    game.state.removePlayer(game.playerId);
    if (standInNeeded(game.state)) standIn(game);
    commit(game, 'player-removed', game.playerId);
  },

  // Timers and bots live on the game instance, which the core has already invalidated.
  onRoomDestroyed: () => undefined,
};

export const quixxDefinition = defineGame(quixxGame);
