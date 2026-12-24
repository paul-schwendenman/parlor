import { describe, it, expect } from 'vitest';
import { CrazyEightsEngine } from './CrazyEightsEngine.js';
import type { Card } from '../../types/game.js';

function createTestEngine(numPlayers = 2) {
  const players = Array.from({ length: numPlayers }, (_, i) => ({
    id: `player-${i}`,
    name: `Player ${i}`,
  }));
  return new CrazyEightsEngine(players, 'TEST');
}

describe('CrazyEightsEngine', () => {
  describe('initialization', () => {
    it('deals 7 cards to each player with 2 players', () => {
      const engine = createTestEngine(2);
      const view0 = engine.getPlayerView('player-0');
      const view1 = engine.getPlayerView('player-1');
      expect(view0.myHand).toHaveLength(7);
      expect(view1.myHand).toHaveLength(7);
    });

    it('deals 5 cards to each player with 5 players', () => {
      const engine = createTestEngine(5);
      for (let i = 0; i < 5; i++) {
        const view = engine.getPlayerView(`player-${i}`);
        expect(view.myHand).toHaveLength(5);
      }
    });

    it('starts with a non-8 card on discard', () => {
      const engine = createTestEngine(2);
      const view = engine.getPlayerView('player-0');
      expect(view.topDiscard).not.toBeNull();
      expect(view.topDiscard!.rank).not.toBe('8');
    });

    it('starts in playing phase', () => {
      const engine = createTestEngine(2);
      expect(engine.getPhase()).toBe('playing');
    });

    it('player 0 is active', () => {
      const engine = createTestEngine(2);
      expect(engine.getActivePlayerIndex()).toBe(0);
    });
  });

  describe('player views', () => {
    it('hides other players hands', () => {
      const engine = createTestEngine(2);
      const view0 = engine.getPlayerView('player-0');
      expect(view0.myHand).toHaveLength(7);
      expect(view0.players[1].cardCount).toBe(7);
    });

    it('active player has canDraw=true', () => {
      const engine = createTestEngine(2);
      const view0 = engine.getPlayerView('player-0');
      expect(view0.canDraw).toBe(true);
      const view1 = engine.getPlayerView('player-1');
      expect(view1.canDraw).toBe(false);
    });

    it('spectator view has no hand', () => {
      const engine = createTestEngine(2);
      const spectView = engine.getSpectatorView();
      expect(spectView.myHand).toHaveLength(0);
      expect(spectView.myIndex).toBe(-1);
      expect(spectView.isActivePlayer).toBe(false);
    });
  });

  describe('drawing', () => {
    const held: Card = { suit: 'clubs', rank: '2' };
    const drawn: Card = { suit: 'hearts', rank: '3' };

    function engineWithPlayableDraw() {
      const engine = createTestEngine();
      engine['players'][0].hand = [held];
      engine['discardPile'] = [{ suit: 'hearts', rank: '9' }];
      engine['drawPile'] = [drawn];
      return engine;
    }

    it('drawing adds the top card to the hand', () => {
      const engine = engineWithPlayableDraw();
      engine.drawCard('player-0');

      expect(engine.getPlayerView('player-0').myHand).toEqual([held, drawn]);
    });

    it('cannot draw twice in same turn', () => {
      const engine = engineWithPlayableDraw();
      engine.drawCard('player-0');

      expect(engine.getActivePlayerId()).toBe('player-0');
      expect(() => engine.drawCard('player-0')).toThrow('Already drew this turn');
      expect(engine.getPlayerView('player-0').myHand).toEqual([held, drawn]);
    });

    it('non-active player cannot draw', () => {
      const engine = createTestEngine(2);
      expect(() => engine.drawCard('player-1')).toThrow('Not your turn');
    });
  });

  describe('playing cards', () => {
    it('non-active player cannot play', () => {
      const engine = createTestEngine(2);
      const view = engine.getPlayerView('player-1');
      if (view.myHand.length > 0) {
        expect(() => engine.playCard('player-1', view.myHand[0])).toThrow('Not your turn');
      }
    });

    it('playing a valid card removes it from hand and adds it to the discard pile', () => {
      const engine = createTestEngine();
      const played: Card = { suit: 'hearts', rank: '3' };
      const held: Card = { suit: 'clubs', rank: '2' };
      engine['players'][0].hand = [played, held];
      engine['discardPile'] = [{ suit: 'hearts', rank: '9' }];

      engine.playCard('player-0', played);

      const view = engine.getPlayerView('player-0');
      expect(view.myHand).toEqual([held]);
      expect(view.topDiscard).toEqual(played);
    });
  });

  describe('8-wild flow', () => {
    it('playing an 8 transitions to choosing-suit phase', () => {
      const engine = createTestEngine();
      const eight: Card = { suit: 'clubs', rank: '8' };
      engine['players'][0].hand = [eight, { suit: 'diamonds', rank: '2' }];
      engine['discardPile'] = [{ suit: 'hearts', rank: '9' }];

      engine.playCard('player-0', eight);

      expect(engine.getPhase()).toBe('choosing-suit');
      expect(engine.getActivePlayerId()).toBe('player-0');
    });
  });

  describe('pass', () => {
    it('cannot pass without drawing first', () => {
      const engine = createTestEngine(2);
      expect(() => engine.pass('player-0')).toThrow('Must draw before passing');
    });
  });

  describe('disconnect handling', () => {
    it('auto-actions for disconnected active player', () => {
      const engine = createTestEngine(2);
      engine.handleDisconnect('player-0');
      // Should have advanced turn
      expect(engine.getActivePlayerIndex()).toBe(1);
    });
  });
});

// The private piles below are set up through typed bracket access (`engine['drawPile']`), for test setup only.

describe('CrazyEightsEngine absent seats and the draw pile (plan 3.9)', () => {
  it('an active player who disconnects in grace is passed without drawing', () => {
    const engine = createTestEngine(2);
    const hand = engine.getPlayerView('player-0').myHand;
    const drawPile = engine.getPlayerView('player-0').drawPileCount;
    engine.handleDisconnect('player-0');
    expect(engine.getActivePlayerId()).toBe('player-1');
    expect(engine.getPlayerView('player-0').myHand).toEqual(hand);
    expect(engine.getPlayerView('player-1').drawPileCount).toBe(drawPile);
  });

  it('reshuffles the discard pile (all but the top card) into an empty draw pile', () => {
    const engine = createTestEngine(2);
    const top: Card = { suit: 'hearts', rank: '9' };
    engine['discardPile'] = [{ suit: 'clubs', rank: '2' }, { suit: 'spades', rank: '3' }, { suit: 'diamonds', rank: '4' }, top];
    engine['drawPile'] = [];
    engine.drawCard('player-0');
    expect(engine.getPlayerView('player-1').topDiscard).toEqual(top);
    // Three cards went back into the pile, and one of them was drawn.
    expect(engine.getPlayerView('player-1').drawPileCount).toBe(2);
    expect(engine.getPlayerView('player-0').myHand).toHaveLength(8);
  });

  it('with both piles exhausted, a player who cannot play has their turn passed instead of stalling', () => {
    const engine = createTestEngine(2);
    engine['drawPile'] = [];
    engine['discardPile'] = [{ suit: 'hearts', rank: '9' }];
    engine['declaredSuit'] = null;
    engine['players'][0].hand = [{ suit: 'clubs', rank: '2' }];
    engine['players'][1].hand = [{ suit: 'hearts', rank: '3' }];

    engine.drawCard('player-0');
    expect(engine.isGameOver()).toBe(false);
    expect(engine.getActivePlayerId()).toBe('player-1');
    engine.playCard('player-1', { suit: 'hearts', rank: '3' });
    expect(engine.isGameOver()).toBe(true);
  });

  it('with both piles exhausted and nobody able to play, it is still a stalemate', () => {
    const engine = createTestEngine(2);
    engine['drawPile'] = [];
    engine['discardPile'] = [{ suit: 'hearts', rank: '9' }];
    engine['declaredSuit'] = null;
    engine['players'][0].hand = [{ suit: 'clubs', rank: '2' }, { suit: 'clubs', rank: '4' }];
    engine['players'][1].hand = [{ suit: 'spades', rank: '3' }];

    engine.drawCard('player-0');
    expect(engine.isGameOver()).toBe(true);
    expect(engine.getPlayerView('player-0').winner).toEqual({ id: 'player-1', name: 'Player 1' });
  });
});

describe('table log for the shared screen', () => {
  it('records plays with the called suit, draws, and passes, and tallies each seat', () => {
    const engine = createTestEngine(2);
    engine['discardPile'] = [{ suit: 'spades', rank: '5' }];
    engine['players'][0].hand = [{ suit: 'spades', rank: '8' }, { suit: 'clubs', rank: '2' }];
    engine['players'][1].hand = [{ suit: 'diamonds', rank: '9' }, { suit: 'clubs', rank: '3' }];
    engine['drawPile'] = [{ suit: 'clubs', rank: 'K' }, { suit: 'diamonds', rank: '4' }];

    engine.playCard('player-0', { suit: 'spades', rank: '8' });
    engine.chooseSuit('player-0', 'hearts');
    engine.drawCard('player-1'); // the 4 of diamonds: not hearts, so the turn passes
    engine.drawCard('player-0'); // the king of clubs: no hearts either

    const view = engine.getSpectatorView();
    expect(view.log.map(({ seq: _seq, ...event }) => event)).toEqual([
      { kind: 'play', playerId: 'player-0', card: { suit: 'spades', rank: '8' }, called: 'hearts' },
      { kind: 'draw', playerId: 'player-1', passed: true },
      { kind: 'draw', playerId: 'player-0', passed: true },
    ]);
    expect(view.players.map(({ played, eights, drawn }) => ({ played, eights, drawn }))).toEqual([
      { played: 1, eights: 1, drawn: 1 },
      { played: 0, eights: 0, drawn: 1 },
    ]);
  });

  it('turns a draw into a pass when the player keeps a playable card', () => {
    const engine = createTestEngine(2);
    engine['discardPile'] = [{ suit: 'spades', rank: '5' }];
    engine['players'][0].hand = [{ suit: 'clubs', rank: '2' }];
    engine['drawPile'] = [{ suit: 'spades', rank: '9' }];
    engine.drawCard('player-0');
    expect(engine.getSpectatorView().log.at(-1)).toMatchObject({ kind: 'draw', passed: false });
    engine.pass('player-0');
    const log = engine.getSpectatorView().log;
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ kind: 'draw', playerId: 'player-0', passed: true });
  });

  it('keeps only the latest 16 events', () => {
    const engine = createTestEngine(2);
    for (let i = 0; i < 20; i++) engine['record']({ kind: 'away', playerId: 'player-0' });
    const log = engine.getSpectatorView().log;
    expect(log).toHaveLength(16);
    expect(log.at(-1)?.seq).toBe(20);
  });
});
