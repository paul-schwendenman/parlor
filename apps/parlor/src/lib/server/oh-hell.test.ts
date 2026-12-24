import { expect, it } from 'vitest';
import { OhHellEngine } from '../../../../../games/oh-hell/src/engine.js';

const players = Array.from({ length: 6 }, (_, index) => ({
  id: String(index), name: `Player ${index}`, bot: false,
}));

it('enforces turn order and the dealer hook without revealing hands or legal bids', () => {
  const engine = new OhHellEngine(players.slice(0, 3), (max) => max - 1);
  expect(engine.view().myHand).toEqual([]);
  expect(engine.view('0').legalBids).toEqual([]);
  expect(engine.view('1').myHand).toEqual([{ rank: '2', suit: 'hearts' }]);
  expect(() => engine.act('0', { type: 'bid', tricks: 0 })).toThrow();
  engine.act('1', { type: 'bid', tricks: 0 });
  engine.act('2', { type: 'bid', tricks: 0 });
  expect(engine.view('0').legalBids).toEqual([0]);
  expect(() => engine.act('0', { type: 'bid', tricks: 1 })).toThrow();
  engine.act('0', { type: 'bid', tricks: 0 });
  expect(engine.view().activePlayerId).toBe('1');
  for (const id of ['1', '2', '0']) {
    engine.act(id, { type: 'play-card', card: engine.view(id).myHand[0] });
  }
  expect(engine.view().trickWinnerId).toBe('0');
  engine.advanceReveal();
  expect(engine.view().players.map((player) => player.roundPoints)).toEqual([0, 10, 10]);
});

it('allows the dealer to match the hand size and deducts points on both sides of a missed bid', () => {
  const engine = new OhHellEngine(players.slice(0, 3), (max) => max - 1, 'exact-with-penalty');
  engine.act('1', { type: 'bid', tricks: 1 });
  engine.act('2', { type: 'bid', tricks: 0 });
  expect(engine.view('0').legalBids).toEqual([0, 1]);
  engine.act('0', { type: 'bid', tricks: 0 });
  for (const id of ['1', '2', '0']) {
    engine.act(id, { type: 'play-card', card: engine.view(id).myHand[0] });
  }
  expect(engine.view().trickWinnerId).toBe('0');
  engine.advanceReveal();
  expect(engine.view().players.map((player) => [player.roundPoints, player.score]))
    .toEqual([[-1, -1], [-1, -1], [1, 1]]);
});

it.each([
  [3, 'exact-plus-tricks'],
  [6, 'exact-plus-tricks'],
  [4, 'exact-with-penalty'],
  [4, 'exact-only'],
  [4, 'tricks-plus-bonus'],
] as const)('plays all nine hands with %i bots and %s scoring', (count, scoring) => {
  const engine = new OhHellEngine(players.slice(0, count).map((player) => ({ ...player, bot: true })),
    (max) => max - 1, scoring);
  const sizes: number[] = [];

  for (let step = 0; step < 250 && engine.currentPhase !== 'game-over'; step++) {
    const view = engine.view();
    const move = engine.automaticAction();
    if (move) {
      engine.act(move.id, move.action);
    } else {
      if (view.phase === 'round-scoring') {
        sizes.push(view.handSize);
        expect(view.players.reduce((total, player) => total + player.tricks, 0)).toBe(view.handSize);
        if (scoring !== 'exact-with-penalty') {
          expect(view.players.reduce((total, player) => total + (player.bid ?? 0), 0)).not.toBe(view.handSize);
        }
        for (const player of view.players) {
          const exact = player.bid === player.tricks;
          const expected = {
            'exact-plus-tricks': exact ? 10 + player.tricks : 0,
            'exact-with-penalty': exact ? 1 + player.tricks : -Math.abs((player.bid ?? 0) - player.tricks),
            'exact-only': exact ? 10 : 0,
            'tricks-plus-bonus': player.tricks + (exact ? 10 : 0),
          };
          expect(player.roundPoints).toBe(expected[scoring]);
        }
      }
      engine.advanceReveal();
    }
  }

  const view = engine.view();
  expect(sizes).toEqual([1, 2, 3, 4, 5, 4, 3, 2, 1]);
  expect(view.phase).toBe('game-over');
  const best = Math.max(...view.players.map((player) => player.score));
  expect(view.winnerIds).toEqual(view.players.filter((player) => player.score === best).map((player) => player.id));
});

it('records each finished hand and the table moves for the shared screen', () => {
  const engine = new OhHellEngine(players.slice(0, 3), (max) => max - 1);
  expect(engine.view().log.map((event) => event.kind)).toEqual(['deal']);
  engine.act('1', { type: 'bid', tricks: 0 });
  engine.act('2', { type: 'bid', tricks: 0 });
  engine.act('0', { type: 'bid', tricks: 0 });
  for (const id of ['1', '2', '0']) {
    engine.act(id, { type: 'play-card', card: engine.view(id).myHand[0] });
  }
  engine.advanceReveal();
  const view = engine.view();
  expect(view.hands).toEqual([{
    round: 1, handSize: 1, trump: view.trumpCard.suit,
    results: [
      { playerId: '0', bid: 0, tricks: 1, points: 0 },
      { playerId: '1', bid: 0, tricks: 0, points: 10 },
      { playerId: '2', bid: 0, tricks: 0, points: 10 },
    ],
  }]);
  expect(view.log.map((event) => event.kind)).toEqual(['deal', 'bid', 'bid', 'bid', 'trick', 'hand']);
  expect(view.log.at(-1)).toMatchObject({ kind: 'hand', round: 1, made: ['1', '2'] });
  engine.advanceReveal();
  expect(engine.view().log.at(-1)).toMatchObject({ kind: 'deal', round: 2, handSize: 2, dealerId: '1' });
});
