import type { GameInstance } from '@parlor/multiplayer';
import type { QuixxAction } from '../../types/game.js';
import type { QuixxEngine } from './QuixxEngine.js';
import { chooseBotPhase1Action, chooseBotPhase2Action } from './botStrategy.js';

export function scheduleBotActions(
  instance: GameInstance,
  engine: QuixxEngine,
  act: (id: string, action: QuixxAction) => void,
): void {
  instance.cancel('bot');
  const phase = engine.getPhase();
  const active = engine.getPlayers()[engine.getActivePlayerIndex()];
  const waiting = engine.getPlayers().filter(p => p.isBot && p.phase1Decision === null);
  if (phase === 'phase1' ? !waiting.length : !active.isBot || (phase === 'rolling' && engine.shouldAutoRoll())) {
    engine.botAt = null;
    return;
  }

  engine.botAt ??= Date.now() + 700 + Math.floor(Math.random() * 500);
  instance.schedule(() => {
    if (engine.getPhase() !== phase || engine.isGameOver() || engine.getActivePlayerId() !== active.id) return;
    engine.botAt = null;
    if (phase === 'rolling') act(active.id, { type: 'roll-dice' });
    if (phase === 'phase1') {
      for (const bot of waiting) {
        if (bot.phase1Decision === null) act(bot.id, chooseBotPhase1Action(bot.sheet, engine.getDice(), engine.getLockedRows()));
      }
    }
    if (phase === 'phase2') {
      act(active.id, chooseBotPhase2Action(active.sheet, engine.getDice(), engine.getLockedRows(), engine.getRemovedDice()));
    }
  }, Math.max(0, engine.botAt - Date.now()), 'bot');
}
