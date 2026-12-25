import type { GameMeta, HouseRule } from '@parlor/game-types';
import type {} from './types.js';

export const gridSizeRule = {
  id: 'gridSize',
  label: 'Grid size',
  choices: [
    { value: '5', label: '5 × 5', description: '25 boxes. The usual game.' },
    { value: '4', label: '4 × 4', description: '16 boxes, for a quick one.' },
    { value: '7', label: '7 × 7', description: '49 boxes, with long chains to fight over.' },
  ],
} as const satisfies HouseRule;

export const dotsAndBoxesMeta: GameMeta & { id: 'dots-and-boxes' } = {
  id: 'dots-and-boxes',
  name: 'Dots and Boxes',
  description: 'Take turns joining dots. Close a box to claim it and go again. Most boxes wins.',
  minPlayers: 2,
  maxPlayers: 4,
  minutes: { min: 5, max: 15 },
  kind: 'paper',
  weight: 'light',
  format: 'individual',
  tags: ['classic', 'grid', 'squares', 'family'],
  displayModes: ['peer', 'jackbox'],
  supportsBots: true,
  houseRules: [gridSizeRule],
};
