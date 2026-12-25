import type { GameMeta } from '@parlor/game-types';
import { quixxMeta } from '@parlor/quixx/meta';
import { crazyEightsMeta } from '@parlor/crazy-eights/meta';
import { bootyDiceMeta } from '@parlor/booty-dice/meta';
import { liarsDiceMeta } from '@parlor/liars-dice/meta';
import { kingsCornerMeta } from '@parlor/kings-corner/meta';
import { presidentMeta } from '@parlor/president/meta';
import { ginRummyMeta } from '@parlor/gin-rummy/meta';
import { golfMeta } from '@parlor/golf/meta';
import { heartsMeta } from '@parlor/hearts/meta';
import { spadesMeta } from '@parlor/spades/meta';
import { euchreMeta } from '@parlor/euchre/meta';
import { councilLedgerMeta } from '@parlor/council-ledger/meta';
import { cipherPostMeta } from '@parlor/cipher-post/meta';
import { faultLineMeta } from '@parlor/fault-line/meta';
import { fleetRoyaleMeta } from '@parlor/fleet-royale/meta';
import { fleetSignalMeta } from '@parlor/fleet-signal/meta';
import { minefieldMeta } from '@parlor/minefield/meta';
import { battleshipMeta } from '@parlor/battleship/meta';
import { signalRelayMeta } from '@parlor/signal-relay/meta';
import { nightMarketMeta } from '@parlor/night-market/meta';
import { ridgeRunMeta } from '@parlor/ridge-run/meta';
import { boggleMeta } from '@parlor/boggle/meta';
import { coupMeta } from '@parlor/coup/meta';
import { theMindMeta } from '@parlor/the-mind/meta';
import { sushiGoMeta } from '@parlor/sushi-go/meta';
import { loveLetterMeta } from '@parlor/love-letter/meta';
import { skullMeta } from '@parlor/skull/meta';
import { yahtzeeMeta } from '@parlor/yahtzee/meta';
import { cantStopMeta } from '@parlor/cant-stop/meta';
import { harborDiceMeta } from '@parlor/harbor-dice/meta';
import { farkleMeta } from '@parlor/farkle/meta';
import { wordSplitMeta } from '@parlor/word-split/meta';
import { dotsAndBoxesMeta } from '@parlor/dots-and-boxes/meta';
import { ohHellMeta } from '@parlor/oh-hell/meta';

/**
 * A game's fixed shelf colour (DESIGN.md: Game shelf, Game boards). It is the
 * same block on the home shelf and in the lobby, and matches the game's pieces.
 */
export type ShelfColour = 'felt' | 'mustard' | 'clay' | 'ink' | 'linen';

export interface CatalogGame extends GameMeta {
  shelf: ShelfColour;
  /**
   * The description cut to one short line (about 35 characters) for phone
   * rows, where the full description would be clipped mid-sentence. Plain
   * words, and only what the description or the rules already say.
   */
  tagline: string;
}

/**
 * Every game in Parlor, in shelf order. The trick-taking four have no board
 * colour of their own (they play on felt with the default ink card back), so
 * theirs are chosen by suit and so that neighbouring shelf blocks differ in
 * both the one-column and two-column shelf.
 */
export const catalog: readonly CatalogGame[] = [
  { ...quixxMeta, shelf: 'felt', tagline: 'Roll dice and cross off numbers' },
  { ...crazyEightsMeta, shelf: 'mustard', tagline: 'Match suit or rank. Eights are wild.' },
  { ...bootyDiceMeta, shelf: 'clay', tagline: 'Pirate dice of treasure and attacks' },
  { ...liarsDiceMeta, shelf: 'ink', tagline: 'Bid on hidden dice and call out liars' },
  { ...kingsCornerMeta, shelf: 'linen', tagline: 'Stack cards down, red on black' },
  { ...heartsMeta, shelf: 'clay', tagline: 'Pass cards and dodge penalty points' },
  { ...spadesMeta, shelf: 'ink', tagline: 'Team up and win the tricks you bid' },
  { ...euchreMeta, shelf: 'felt', tagline: 'Team up, call trump, take 3 tricks' },
  { ...ohHellMeta, shelf: 'mustard', tagline: 'Bid your tricks, then hit it exactly' },
  { ...farkleMeta, shelf: 'linen', tagline: 'Bank your dice points or roll again' },
  { ...ginRummyMeta, shelf: 'clay', tagline: 'Meld sets and runs, then knock' },
  { ...presidentMeta, shelf: 'ink', tagline: 'Beat the last play, finish first' },
  { ...golfMeta, shelf: 'felt', tagline: 'Swap cards to lower your score' },
  { ...harborDiceMeta, shelf: 'mustard', tagline: 'Hold, reroll, and fill your scorecard' },
  { ...ridgeRunMeta, shelf: 'clay', tagline: 'Climb another step or make camp' },
  { ...nightMarketMeta, shelf: 'linen', tagline: 'Draft goods to sell or display' },
  { ...signalRelayMeta, shelf: 'felt', tagline: 'Route signals together before time runs out' },
  { ...faultLineMeta, shelf: 'mustard', tagline: 'Hide a cache and bluff the table' },
  { ...fleetRoyaleMeta, shelf: 'ink', tagline: 'Outlast rival fleets in one shared ocean' },
  { ...fleetSignalMeta, shelf: 'felt', tagline: 'Track hidden ships with sonar' },
  { ...minefieldMeta, shelf: 'clay', tagline: 'Clear the field together or race for points' },
  { ...battleshipMeta, shelf: 'ink', tagline: 'Hide your fleet and sink theirs' },
  { ...cipherPostMeta, shelf: 'clay', tagline: 'Pass a seal, then guess what they kept' },
  { ...councilLedgerMeta, shelf: 'linen', tagline: 'Claim a permit or call a bluff' },
  { ...wordSplitMeta, shelf: 'ink', tagline: 'Find words only you thought of' },
  { ...yahtzeeMeta, shelf: 'mustard', tagline: 'Roll five dice, fill the scorecard' },
  { ...cantStopMeta, shelf: 'clay', tagline: 'Push your luck up eleven columns' },
  { ...skullMeta, shelf: 'linen', tagline: 'Bluff, bid, and dodge the skull' },
  { ...loveLetterMeta, shelf: 'felt', tagline: 'Hold one card. Be the last one in.' },
  { ...coupMeta, shelf: 'ink', tagline: 'Claim characters and call out bluffs' },
  { ...sushiGoMeta, shelf: 'mustard', tagline: 'Pick a sushi, pass the rest' },
  { ...theMindMeta, shelf: 'clay', tagline: 'Play low to high, without a word' },
  { ...boggleMeta, shelf: 'linen', tagline: 'Find words before the timer ends' },
  { ...dotsAndBoxesMeta, shelf: 'ink', tagline: 'Join the dots and claim the boxes' },
];

export function findGame(id: string | null | undefined): CatalogGame | undefined {
  return id ? catalog.find((game) => game.id === id) : undefined;
}

/** "4" for a fixed count, "2–5" for a range. */
export function playerRange(game: Pick<GameMeta, 'minPlayers' | 'maxPlayers'>): string {
  return game.minPlayers === game.maxPlayers
    ? `${game.minPlayers}`
    : `${game.minPlayers}–${game.maxPlayers}`;
}

/** "4 players" for a fixed count, "2–5 players" for a range. */
export function playerCount(game: Pick<GameMeta, 'minPlayers' | 'maxPlayers'>): string {
  return `${playerRange(game)} players`;
}

/** "Needs 1 more player", "Needs 2 more players". */
export function playersNeeded(count: number): string {
  return `Needs ${count} more ${count === 1 ? 'player' : 'players'}`;
}

/** "15–20", with a real en dash; "10" when the range is a single value. */
export function minutesRange(game: Pick<GameMeta, 'minutes'>): string {
  const { min, max } = game.minutes;
  return min === max ? `${min}` : `${min}–${max}`;
}
