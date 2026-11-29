import { HeartsEngine, heartsDefinition } from '@parlor/hearts/server-definition';
import { SpadesEngine, spadesDefinition } from '@parlor/spades/server-definition';
import { EuchreEngine, euchreDefinition } from '@parlor/euchre/server-definition';
import type { RoomManager, TypedServerGameDefinition } from '@parlor/multiplayer';

interface RecoverableState {
  readonly currentPhase: string;
  snapshot(): { seats: { id: string; bot: boolean }[] };
  setConnected(id: string, connected: boolean): void;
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
  hearts: recovery(HeartsEngine, heartsDefinition),
  spades: recovery(SpadesEngine, spadesDefinition),
  euchre: recovery(EuchreEngine, euchreDefinition),
};

export function gameRecovery(gameId: unknown) {
  if (typeof gameId !== 'string' || !Object.hasOwn(games, gameId)) return undefined;
  return games[gameId as keyof typeof games];
}
