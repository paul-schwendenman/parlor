import type { GameMeta } from '@parlor/game-types';
import type {} from './types.js';

export const fleetRoyaleMeta: GameMeta & { id: 'fleet-royale' } = {
  id: 'fleet-royale',
  name: 'Fleet Royale',
  description: 'Hide three ships in one shared ocean and outlast the other captains.',
  minPlayers: 2,
  maxPlayers: 6,
  minutes: { min: 15, max: 40 },
  kind: 'board',
  weight: 'light',
  format: 'individual',
  tags: ['deduction', 'naval', 'sonar'],
  displayModes: ['peer'],
  supportsBots: true,
};
