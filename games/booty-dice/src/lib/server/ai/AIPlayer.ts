import type { GameEngine } from '../game/GameEngine.js';
import type { GameState, Die, PendingAction } from '../../types/game.js';
import { abortableDelay, type GameScheduling } from '@parlor/multiplayer';
import { AIStrategy } from './AIStrategy.js';

interface AICallbacks {
  onLockDice: (indices: number[]) => void;
  onRoll: () => Promise<Die[]>;
  onFinishRolling: () => void;
  onSelectTarget: (dieIndex: number, targetId: string) => void;
  getState?: () => GameState;
  onEndTurn: () => void;
}

export class AIPlayer {
  private strategy: AIStrategy;
  private thinkDelay: number = 1500;

  constructor() {
    this.strategy = new AIStrategy();
  }

  async takeTurn(
    state: GameState,
    callbacks: AICallbacks,
    signal?: AbortSignal,
    scheduler?: GameScheduling,
    progress?: NonNullable<GameEngine['botTurn']>,
  ): Promise<void> {
    const player = state.players[state.currentPlayerIndex];
    let rollsRemaining = state.rollsRemaining;
    let dice = state.dice;
    let step = progress?.step ?? 'roll';
    let delay = progress ? Math.max(0, progress.due - Date.now()) : this.thinkDelay;
    // Record the continuation before each callback persists the move.
    function next(value: typeof step, ms: number) {
      step = value;
      delay = ms;
      if (progress) {
        progress.step = value;
        progress.due = Date.now() + ms;
      }
    }

    while (!signal?.aborted) {
      if (delay && !(await abortableDelay(delay, signal, scheduler))) return;
      if (signal?.aborted) return;
      switch (step) {
        case 'roll':
          rollsRemaining--;
          if (rollsRemaining > 0) next('decide', this.thinkDelay);
          else next('finish', 0);
          dice = await callbacks.onRoll();
          break;
        case 'decide': {
          const keep = this.strategy.decideDiceToKeep(dice, player, state);
          if (this.strategy.shouldRollAgain(dice, rollsRemaining, player, state)) next('roll', 800);
          else next('finish', 0);
          callbacks.onLockDice(keep);
          break;
        }
        case 'finish':
          if (callbacks.getState?.().pendingActions.length === 0) next('end', this.thinkDelay + 1000);
          else next('target', this.thinkDelay);
          callbacks.onFinishRolling();
          break;
        case 'target': {
          const current = callbacks.getState?.();
          const actions = current?.pendingActions ?? this.detectPendingActions(dice);
          const pending = actions.filter(action => !action.resolved);
          if (pending.length === 0) {
            next('end', 1000);
            break;
          }
          for (const [index, action] of pending.entries()) {
            const target = this.strategy.selectTarget(action.face, player, callbacks.getState?.() ?? state);
            if (!target) {
              next('end', 1000);
              break;
            }
            const last = index === pending.length - 1;
            if (last) next('end', 1500);
            else next('target', 500);
            callbacks.onSelectTarget(action.dieIndex, target.id);
            if (!last && !(await abortableDelay(500, signal, scheduler))) return;
            if (signal?.aborted) return;
          }
          break;
        }
        case 'end':
          callbacks.onEndTurn();
          return;
      }
    }
  }

  private detectPendingActions(dice: Die[]): PendingAction[] {
    return dice
      .map((die, index) => ({ die, index }))
      .filter(({ die }) => die.face === 'cutlass' || die.face === 'jolly_roger')
      .map(({ die, index }) => ({
        dieIndex: index,
        face: die.face as 'cutlass' | 'jolly_roger',
        resolved: false,
      }));
  }
}
