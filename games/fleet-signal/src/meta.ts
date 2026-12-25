import type { GameMeta } from '@parlor/game-types';
import type {} from './types.js';

export const fleetSignalMeta: GameMeta & { id: 'fleet-signal' } = {
  id: 'fleet-signal',
  name: 'Fleet Signal',
  description: 'Use sonar echoes from missed shots to find the rival fleet.',
  minPlayers: 2,
  maxPlayers: 6,
  minutes: { min: 5, max: 25 },
  kind: 'board',
  weight: 'light',
  format: 'individual',
  tags: ['deduction', 'naval', 'sonar'],
  displayModes: ['peer'],
  supportsBots: true,
};
