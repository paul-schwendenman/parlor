import { expect, it } from 'vitest';
import { HeartsEngine } from '../../../../../games/hearts/src/engine.js';
import { SpadesEngine } from '../../../../../games/spades/src/engine.js';
import { EuchreEngine } from '../../../../../games/euchre/src/engine.js';

// The shared screen's score pad and move log read these from the public view.
const players = ['A', 'B', 'C', 'D'].map((id) => ({ id, name: id, bot: false }));
const seeded = (max: number) => max - 1;

it('records a Hearts hand and its public moments', () => {
  const engine = new HeartsEngine(players, seeded);
  for (const { id } of players) engine.passCards(id, engine.view(id).myHand.slice(0, 3));
  while (engine.currentPhase === 'playing' || engine.currentPhase === 'trick-won') {
    if (engine.currentPhase === 'trick-won') { engine.advanceReveal(); continue; }
    const id = engine.view().activePlayerId!;
    engine.playCard(id, engine.view(id).playableCards[0]);
  }
  const view = engine.view();
  expect(view.hands).toHaveLength(1);
  expect(view.hands[0]).toMatchObject({ round: 1, passDirection: 'left' });
  const points = view.hands[0].results.map((result) => result.points);
  expect(points.reduce((sum, value) => sum + value, 0)).toBe(view.hands[0].moonShooterId ? 78 : 26);
  expect(view.log.length).toBeLessThanOrEqual(16);
  expect(view.log.at(-1)).toMatchObject({ kind: 'hand', round: 1 });
  expect(view.log.some((event) => event.kind === 'broken')).toBe(true);
  expect(view.log.filter((event) => event.kind === 'points').every((event) => event.kind === 'points' && (event.hearts > 0 || event.queen))).toBe(true);
});

it('records a Spades hand with team contracts, nils and bids', () => {
  const engine = new SpadesEngine(players, seeded);
  const bids = [3, 0, 4, 2];
  for (let turn = 0; turn < 4; turn++) {
    const id = engine.view().activePlayerId!;
    engine.bid(id, bids[turn]);
  }
  while (engine.currentPhase === 'playing' || engine.currentPhase === 'trick-won') {
    if (engine.currentPhase === 'trick-won') { engine.advanceReveal(); continue; }
    const id = engine.view().activePlayerId!;
    engine.playCard(id, engine.view(id).playableCards[0]);
  }
  const view = engine.view();
  expect(view.hands).toHaveLength(1);
  expect(view.hands[0].nils).toHaveLength(1);
  for (const team of view.hands[0].teams) {
    expect(team.score.total).toBe(view.teams[team.team].score);
    expect(team.made).toBe(team.tricks >= team.bid);
  }
  expect(view.log.filter((event) => event.kind === 'bid').map((event) => event.kind === 'bid' && event.amount)).toEqual(bids);
  expect(view.log[0]).toMatchObject({ kind: 'deal', round: 1 });
  expect(view.log.at(-1)).toMatchObject({ kind: 'hand', round: 1 });
});

it('records a Euchre hand with its maker, trump and outcome', () => {
  const engine = new EuchreEngine(players, seeded);
  const maker = engine.view().activePlayerId!;
  engine.orderUp(maker, false);
  const dealer = engine.view().activePlayerId!;
  engine.discard(dealer, engine.view(dealer).myHand[0]);
  while (engine.currentPhase === 'playing' || engine.currentPhase === 'trick-won') {
    if (engine.currentPhase === 'trick-won') { engine.advanceReveal(); continue; }
    const id = engine.view().activePlayerId!;
    engine.playCard(id, engine.view(id).playableCards[0]);
  }
  const view = engine.view();
  expect(view.hands).toHaveLength(1);
  expect(view.hands[0]).toMatchObject({ round: 1, makerId: maker, lonerId: null });
  expect(view.hands[0].tricks[0] + view.hands[0].tricks[1]).toBe(5);
  expect(view.log.map((event) => event.kind)).toEqual(['deal', 'order-up', 'trick', 'trick', 'trick', 'trick', 'trick', 'hand']);
  engine.advanceReveal();
  expect(engine.view().log.at(-1)).toMatchObject({ kind: 'deal', round: 2 });
});
