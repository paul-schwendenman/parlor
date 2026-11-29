import { describe, expect, it } from 'vitest';
import { FarkleEngine } from '../../../../../games/farkle/src/engine.js';
import { LiarsDiceEngine } from '../../../../../games/liars-dice/src/lib/server/game/LiarsDiceEngine.js';
import { createPlayer as liarsPlayer } from '../../../../../games/liars-dice/src/lib/types/game.js';
import { GameEngine as BootyEngine } from '../../../../../games/booty-dice/src/lib/server/game/GameEngine.js';
import { createPlayer as bootyPlayer } from '../../../../../games/booty-dice/src/lib/types/game.js';

/** Plays back the given values, then repeats the last one. */
function scripted(values: number[]) {
  let index = 0;
  return (max: number) => Math.min(values[Math.min(index++, values.length - 1)], max - 1);
}

describe('shared-screen history', () => {
  it('Farkle records banks, farkles, hot dice and rounds', () => {
    // Seat 0 starts and rolls six ones; seat 1 rolls 2 3 4 6 2 3, a farkle.
    const engine = new FarkleEngine(
      [{ id: 'a', name: 'Alex', bot: false }, { id: 'b', name: 'Blair', bot: false }],
      scripted([0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 5, 1, 2]),
    );
    engine.act('a', { type: 'roll' });
    engine.act('a', { type: 'keep', indices: [0, 1, 2, 3, 4, 5] });
    engine.act('a', { type: 'bank' });
    engine.advanceReveal();
    expect(engine.view().round).toBe(1);
    engine.act('b', { type: 'roll' });
    expect(engine.view().phase).toBe('bust');
    engine.advanceReveal();

    const view = engine.view();
    const banked = view.turns[0].points;
    expect(banked).toBeGreaterThan(0);
    expect(view.round).toBe(2);
    expect(view.turns).toEqual([
      { round: 1, playerId: 'a', points: banked, farkle: false, penalty: 0 },
      { round: 1, playerId: 'b', points: 0, farkle: true, penalty: 0 },
    ]);
    expect(view.log.map((event) => event.kind)).toEqual(['hot-dice', 'bank', 'farkle']);
    expect(view.log[1]).toMatchObject({ kind: 'bank', playerId: 'a', points: banked, total: banked, firstBank: true });
  });

  it("Liar's Dice records each called round and numbers its log", () => {
    // Every die shows a one (wild), so any bid of twos is true and the challenger loses.
    const engine = new LiarsDiceEngine([liarsPlayer('a', 'Alex'), liarsPlayer('b', 'Blair')], 'ROOM', () => 0);
    const [first, second] = engine.getSpectatorView().players.map(({ id }) => id);
    engine.placeBid(first, 3, 2);
    engine.challenge(second);
    const view = engine.getSpectatorView();
    expect(view.rounds).toEqual([{
      round: 1, kind: 'challenge', callerId: second, callerWon: false,
      bid: { playerId: first, quantity: 3, faceValue: 2 }, actualCount: 10,
      loserIds: [second], diceAfter: { [first]: 5, [second]: 4 },
    }]);
    const seqs = view.gameLog.map((entry) => entry.seq);
    expect(seqs).toEqual([1, 2, 3]);
  });

  it('Booty Dice tallies hits, steals and when a crew went down', () => {
    // Six cutlasses at the other crew: six lives gone.
    const fight = new BootyEngine([bootyPlayer('a', 'Alex'), bootyPlayer('b', 'Blair')], 'ROOM', (max) => Math.min(3, max - 1));
    const attacker = fight.getCurrentPlayer().id;
    const target = attacker === 'a' ? 'b' : 'a';
    fight.roll();
    fight.finishRolling();
    for (let die = 0; die < 6; die++) fight.selectTarget(die, target);
    fight.resolveTurn();
    expect(fight.getSpectatorView().tallies[attacker]).toEqual({ hits: 6, stolen: 0, outOnTurn: null });

    // Six Jolly Rogers: the tally counts what the thief gains. (Each die steals up to two
    // of the target's pre-turn coins, so a five-coin crew can be robbed of more than five.)
    const raid = new BootyEngine([bootyPlayer('a', 'Alex'), bootyPlayer('b', 'Blair')], 'ROOM', (max) => Math.min(2, max - 1));
    const thief = raid.getCurrentPlayer().id;
    const mark = thief === 'a' ? 'b' : 'a';
    raid.roll();
    raid.finishRolling();
    for (let die = 0; die < 6; die++) raid.selectTarget(die, mark);
    raid.resolveTurn();
    const thiefNow = raid.getSpectatorView().players.find(({ id }) => id === thief)!;
    expect(raid.getSpectatorView().tallies[thief].stolen).toBe(thiefNow.doubloons - 5);
    expect(raid.getSpectatorView().tallies[thief].stolen).toBeGreaterThan(0);

    raid.forfeit(mark);
    const view = raid.getSpectatorView();
    expect(view.tallies[mark].outOnTurn).toBe(1);
    const seqs = view.gameLog.map((entry) => entry.seq ?? 0);
    expect(seqs).toEqual([...seqs].sort((x, y) => x - y));
  });
});
