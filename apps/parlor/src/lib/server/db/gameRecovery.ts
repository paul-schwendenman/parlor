import { LiarsDiceEngine, liarsDiceDefinition } from '@parlor/liars-dice/server-definition';
import { BootyDiceEngine, bootyDiceDefinition } from '@parlor/booty-dice/server-definition';
import { QuixxEngine, quixxDefinition } from '@parlor/quixx/server-definition';
import { KingsCornerEngine, kingsCornerDefinition } from '@parlor/kings-corner/server-definition';
import { CrazyEightsEngine, crazyEightsDefinition } from '@parlor/crazy-eights/server-definition';
import { CoupEngine, coupDefinition } from '@parlor/coup/server-definition';
import { SignalRelayEngine, signalRelayDefinition } from '@parlor/signal-relay/server-definition';
import { CouncilLedgerEngine, councilLedgerDefinition } from '@parlor/council-ledger/server-definition';
import { TheMindEngine, theMindDefinition } from '@parlor/the-mind/server-definition';
import { PresidentEngine, presidentDefinition } from '@parlor/president/server-definition';
import { FaultLineEngine, faultLineDefinition } from '@parlor/fault-line/server-definition';
import { FleetRoyaleEngine, fleetRoyaleDefinition } from '@parlor/fleet-royale/server-definition';
import { FleetSignalEngine, fleetSignalDefinition } from '@parlor/fleet-signal/server-definition';
import { MinefieldEngine, minefieldDefinition } from '@parlor/minefield/server-definition';
import { BattleshipEngine, battleshipDefinition } from '@parlor/battleship/server-definition';
import { CipherPostEngine, cipherPostDefinition } from '@parlor/cipher-post/server-definition';
import { NightMarketEngine, nightMarketDefinition } from '@parlor/night-market/server-definition';
import { SushiGoEngine, sushiGoDefinition } from '@parlor/sushi-go/server-definition';
import { LoveLetterEngine, loveLetterDefinition } from '@parlor/love-letter/server-definition';
import { SkullEngine, skullDefinition } from '@parlor/skull/server-definition';
import { GolfEngine, golfDefinition } from '@parlor/golf/server-definition';
import { GinEngine, ginRummyDefinition } from '@parlor/gin-rummy/server-definition';
import { HarborDiceEngine, harborDiceDefinition } from '@parlor/harbor-dice/server-definition';
import { RidgeRunEngine, ridgeRunDefinition } from '@parlor/ridge-run/server-definition';
import { DotsAndBoxesEngine, dotsAndBoxesDefinition } from '@parlor/dots-and-boxes/server-definition';
import { CantStopEngine, cantStopDefinition } from '@parlor/cant-stop/server-definition';
import { YahtzeeEngine, yahtzeeDefinition } from '@parlor/yahtzee/server-definition';
import { FarkleEngine, farkleDefinition } from '@parlor/farkle/server-definition';
import { HeartsEngine, heartsDefinition } from '@parlor/hearts/server-definition';
import { SpadesEngine, spadesDefinition } from '@parlor/spades/server-definition';
import { EuchreEngine, euchreDefinition } from '@parlor/euchre/server-definition';
import { OhHellEngine, ohHellDefinition } from '@parlor/oh-hell/server-definition';
import { BoggleEngine, boggleDefinition } from '@parlor/boggle/server-definition';
import { WordSplitEngine, wordSplitDefinition } from '@parlor/word-split/server-definition';
import type { RoomManager, TypedServerGameDefinition } from '@parlor/multiplayer';

interface RecoverableState {
  readonly currentPhase: string;
  snapshot(): { seats: { id: string; bot: boolean }[] };
  setConnected(id: string, connected: boolean, reason?: 'restore'): void;
}

function recovery<State extends RecoverableState, Action, View>(
  engine: { new (...args: never[]): State; restore(data: unknown): State },
  definition: TypedServerGameDefinition<State, Action, View>,
) {
  return {
    meta: definition.meta,
    callbacks: definition.createLobbyCallbacks,
    capture(state: unknown): RecoverableState {
      if (!(state instanceof engine)) throw new Error(`Unexpected ${definition.meta.id} engine`);
      return state;
    },
    decode(data: unknown) {
      const state = engine.restore(data);
      return {
        engine: state,
        install: (rooms: RoomManager, code: string) => definition.restoreState(rooms, code, state),
      };
    },
  };
}

const games = {
  'liars-dice': recovery(LiarsDiceEngine, liarsDiceDefinition),
  'booty-dice': recovery(BootyDiceEngine, bootyDiceDefinition),
  'quixx': recovery(QuixxEngine, quixxDefinition),
  'kings-corner': recovery(KingsCornerEngine, kingsCornerDefinition),
  'crazy-eights': recovery(CrazyEightsEngine, crazyEightsDefinition),
  coup: recovery(CoupEngine, coupDefinition),
  'signal-relay': recovery(SignalRelayEngine, signalRelayDefinition),
  'council-ledger': recovery(CouncilLedgerEngine, councilLedgerDefinition),
  'the-mind': recovery(TheMindEngine, theMindDefinition),
  'president': recovery(PresidentEngine, presidentDefinition),
  'fault-line': recovery(FaultLineEngine, faultLineDefinition),
  'fleet-royale': recovery(FleetRoyaleEngine, fleetRoyaleDefinition),
  'fleet-signal': recovery(FleetSignalEngine, fleetSignalDefinition),
  'minefield': recovery(MinefieldEngine, minefieldDefinition),
  battleship: recovery(BattleshipEngine, battleshipDefinition),
  'cipher-post': recovery(CipherPostEngine, cipherPostDefinition),
  'night-market': recovery(NightMarketEngine, nightMarketDefinition),
  'sushi-go': recovery(SushiGoEngine, sushiGoDefinition),
  'love-letter': recovery(LoveLetterEngine, loveLetterDefinition),
  skull: recovery(SkullEngine, skullDefinition),
  golf: recovery(GolfEngine, golfDefinition),
  'gin-rummy': recovery(GinEngine, ginRummyDefinition),
  'harbor-dice': recovery(HarborDiceEngine, harborDiceDefinition),
  'ridge-run': recovery(RidgeRunEngine, ridgeRunDefinition),
  'dots-and-boxes': recovery(DotsAndBoxesEngine, dotsAndBoxesDefinition),
  'cant-stop': recovery(CantStopEngine, cantStopDefinition),
  yahtzee: recovery(YahtzeeEngine, yahtzeeDefinition),
  farkle: recovery(FarkleEngine, farkleDefinition),
  hearts: recovery(HeartsEngine, heartsDefinition),
  spades: recovery(SpadesEngine, spadesDefinition),
  euchre: recovery(EuchreEngine, euchreDefinition),
  'oh-hell': recovery(OhHellEngine, ohHellDefinition),
  boggle: recovery(BoggleEngine, boggleDefinition),
  'word-split': recovery(WordSplitEngine, wordSplitDefinition),
};

export function gameRecovery(gameId: unknown) {
  if (typeof gameId !== 'string' || !Object.hasOwn(games, gameId)) return undefined;
  return games[gameId as keyof typeof games];
}
