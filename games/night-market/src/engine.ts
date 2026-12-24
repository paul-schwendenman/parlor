import { GameRuleError, hasExactKeys, isIntInRange, validSeatSnapshot } from '@parlor/multiplayer';
import { fisherYatesShuffle, secureRandomInt, type RandomInt } from '@parlor/multiplayer/random';
import { displayScore, goodKinds, goods, handSize, picksPerSeason, seasons, type Pick, type Tile } from './rules.js';
import type { MarketAction, MarketPlayer, MarketView } from './types.js';

interface Seat extends Omit<MarketPlayer, 'locked'> {
  hand: Tile[];
  selection: Pick | null;
}

export class NightMarketEngine {
  private readonly players: Seat[];
  private season = 1;
  private pickNumber = 1;
  private phase: MarketView['phase'] = 'draft';
  private revealed: MarketView['revealed'] = [];

  constructor(players: { id: string; name: string; bot: boolean }[], private readonly random: RandomInt = secureRandomInt) {
    this.players = players.map((player) => ({
      ...player, connected: true, coins: 0, stall: [], seasonScores: [], total: 0, hand: [], selection: null,
    }));
    this.deal();
  }

  pendingAt: number | null = null;

  get currentPhase() { return this.phase; }
  get activePlayerId() { return this.automatedSeat()?.id; }

  hasConnectedHuman() {
    return this.players.some(({ bot, connected }) => !bot && connected);
  }

  snapshot() {
    return structuredClone({
      seats: this.players, season: this.season, pickNumber: this.pickNumber,
      phase: this.phase, revealed: this.revealed, pendingAt: this.pendingAt,
    });
  }

  static restore(data: unknown): NightMarketEngine {
    const state = data as ReturnType<NightMarketEngine['snapshot']>;
    if (!validSeatSnapshot(state, 5) || !isIntInRange(state.season, 1, seasons) ||
        !isIntInRange(state.pickNumber, 1, picksPerSeason) ||
        !['draft', 'reveal', 'season-end', 'game-over'].includes(state.phase)) {
      throw new Error('Invalid Night Market snapshot');
    }
    const { phase, pickNumber, season, seats, revealed } = state;
    const scored = phase === 'season-end' || phase === 'game-over';
    const played = phase === 'draft' ? pickNumber - 1 : pickNumber;
    const validTile = (tile: Tile) => tile && isIntInRange(tile.id, 0, goodKinds.length * 7 - 1) &&
      tile.good === goodKinds[Math.floor(tile.id / 7)];
    const validUse = (use: string) => use === 'sell' || use === 'display';
    if ((scored && pickNumber !== picksPerSeason) || (phase === 'game-over' && season !== seasons) ||
        !Array.isArray(revealed) || revealed.length !== (phase === 'reveal' ? seats.length : 0) ||
        !revealed.every((entry, i) => entry && entry.playerId === seats[i].id && validTile(entry.tile) && validUse(entry.use)) ||
        seats.every((seat) => seat.selection) ||
        !seats.every(({ hand, stall, coins, seasonScores, total, selection }, i) =>
          Array.isArray(hand) && hand.length === (scored ? 0 : handSize - played) && hand.every(validTile) &&
          Array.isArray(stall) && stall.length <= played && stall.every(validTile) &&
          isIntInRange(coins, 0, 3 * (played - stall.length)) &&
          Array.isArray(seasonScores) && seasonScores.length === season - (scored ? 0 : 1) &&
          seasonScores.every(Number.isSafeInteger) && total === seasonScores.reduce((sum, points) => sum + points, 0) &&
          (selection === null || (phase === 'draft' && selection && validUse(selection.use) &&
            hand.some((tile) => tile.id === selection.tileId))) &&
          (revealed[i]?.use !== 'display' || stall.at(-1)?.id === revealed[i].tile.id))) {
      throw new Error('Invalid Night Market snapshot draft');
    }
    const tiles = [...seats.flatMap((seat) => [...seat.hand, ...seat.stall]),
      ...revealed.filter(({ use }) => use === 'sell').map(({ tile }) => tile)];
    if (new Set(tiles.map(({ id }) => id)).size !== tiles.length) throw new Error('Duplicate Night Market snapshot tiles');
    const engine = new NightMarketEngine(seats);
    if (!hasExactKeys(state, Object.keys(engine.snapshot()))) throw new Error('Invalid Night Market snapshot fields');
    const { seats: players, ...rest } = structuredClone(state);
    return Object.assign(engine, rest, { players });
  }

  get revealing() { return this.phase === 'reveal' || this.phase === 'season-end'; }
  get seasonEnd() { return this.phase === 'season-end'; }
  get gameOver() { return this.phase === 'game-over'; }

  setConnected(id: string, connected: boolean) {
    const seat = this.players.find((player) => player.id === id);
    if (seat) seat.connected = connected;
  }

  private deal() {
    const tiles = goodKinds.flatMap((good, kind) => Array.from({ length: 7 }, (_, index) => ({ id: kind * 7 + index, good })));
    const deck = fisherYatesShuffle(tiles, this.random);
    for (const seat of this.players) {
      seat.hand = deck.splice(0, handSize);
      seat.coins = 0;
      seat.stall = [];
      seat.selection = null;
    }
  }

  act(id: string, action: MarketAction) {
    const seat = this.players.find((player) => player.id === id);
    if (!seat || this.phase !== 'draft' || action.season !== this.season || action.pickNumber !== this.pickNumber || seat.selection || !seat.hand.some(({ id }) => id === action.tileId) ||
      (action.use !== 'sell' && action.use !== 'display')) throw new GameRuleError('Choose one good from your current hand.');
    seat.selection = { tileId: action.tileId, use: action.use };
    if (this.players.every((player) => player.selection)) this.reveal();
  }

  private reveal() {
    this.phase = 'reveal';
    this.revealed = this.players.map((seat) => {
      const { tileId, use } = seat.selection!;
      const index = seat.hand.findIndex(({ id }) => id === tileId);
      const [tile] = seat.hand.splice(index, 1);
      if (use === 'sell') seat.coins += goods[tile.good].sale;
      else seat.stall.push(tile);
      seat.selection = null;
      return { playerId: seat.id, tile, use };
    });
  }

  advanceReveal() {
    if (this.phase === 'reveal') {
      this.revealed = [];
      if (this.pickNumber === picksPerSeason) {
        for (const seat of this.players) {
          const points = seat.coins + displayScore(seat.stall);
          seat.seasonScores.push(points);
          seat.total += points;
          seat.hand = [];
        }
        this.phase = 'season-end';
      } else {
        const hands = this.players.map(({ hand }) => hand);
        const delta = this.season % 2 ? -1 : 1;
        this.players.forEach((seat, index) => seat.hand = hands[(index + delta + hands.length) % hands.length]);
        this.pickNumber++;
        this.phase = 'draft';
      }
    } else if (this.phase === 'season-end') {
      if (this.season === seasons) this.phase = 'game-over';
      else {
        this.season++;
        this.pickNumber = 1;
        this.deal();
        this.phase = 'draft';
      }
    }
  }

  private automatedSeat() {
    if (this.phase !== 'draft' ||
      (!this.players.every((seat) => seat.bot) && !this.players.some((seat) => seat.connected && !seat.bot))) return;
    return this.players.find((player) => (player.bot || !player.connected) && !player.selection);
  }

  automaticMove() {
    const seat = this.automatedSeat();
    if (!seat) return;
    const prior = displayScore(seat.stall);
    const [best] = seat.hand.flatMap((tile) => {
      const display = displayScore([...seat.stall, tile]) - prior;
      const future = this.pickNumber < picksPerSeason ? (tile.good === 'spice' ? 1 : 1.5) : 0;
      return [
        { tileId: tile.id, use: 'sell' as const, value: goods[tile.good].sale },
        { tileId: tile.id, use: 'display' as const, value: display + future },
      ];
    }).sort((a, b) => b.value - a.value);
    return () => {
      const action: MarketAction = { type: 'pick', season: this.season, pickNumber: this.pickNumber, tileId: best.tileId, use: best.use };
      this.act(seat.id, action);
      return action;
    };
  }

  view(id?: string): MarketView {
    const me = this.players.find((player) => player.id === id);
    const best = Math.max(...this.players.map(({ total }) => total));
    return {
      phase: this.phase, season: this.season, pickNumber: this.pickNumber,
      hand: this.phase === 'draft' ? me?.hand.map((tile) => ({ ...tile })) ?? [] : [],
      selection: me?.selection ? { ...me.selection } : null,
      players: this.players.map(({ id, name, bot, connected, coins, stall, selection, seasonScores, total }) => ({
        id, name, bot, connected, coins, stall: stall.map((tile) => ({ ...tile })), locked: !!selection, seasonScores: [...seasonScores], total,
      })),
      revealed: this.revealed.map((entry) => ({ ...entry, tile: { ...entry.tile } })),
      winnerIds: this.gameOver ? this.players.filter(({ total }) => total === best).map(({ id }) => id) : [],
    };
  }
}
