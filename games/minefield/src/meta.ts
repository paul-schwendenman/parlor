import type { GameMeta } from '@parlor/game-types';
import type {} from './types.js';

export const minefieldMeta: GameMeta & { id: 'minefield' } = {
  id: 'minefield',
  name: 'Minefield',
  description: 'Read the clues and clear a field together or compete for points.',
  minPlayers: 1,
  maxPlayers: 6,
  minutes: { min: 5, max: 25 },
  kind: 'board',
  weight: 'light',
  format: 'coop',
  tags: ['deduction', 'minesweeper', 'puzzle'],
  displayModes: ['peer'],
  supportsBots: true,
};
