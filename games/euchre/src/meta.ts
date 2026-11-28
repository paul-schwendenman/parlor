import type { GameMeta, HouseRule } from '@parlor/game-types';
import type {} from './types.js';

export const stickTheDealerRule = {
  id: 'stickTheDealer',
  label: 'Stick the dealer',
  choices: [
    { value: 'on', label: 'On', description: 'The dealer must name trump if everyone else passes in the second round.' },
    { value: 'off', label: 'Off', description: 'If everyone passes twice, the deal moves clockwise and the next dealer deals a fresh hand.' },
  ],
} as const satisfies HouseRule;

export const euchreMeta: GameMeta & { id: 'euchre' } = {
  id: 'euchre',
  name: 'Euchre',
  description: 'Call trump with a partner, play the bowers, and take three tricks to make your hand.',
  minPlayers: 4,
  maxPlayers: 4,
  minutes: { min: 20, max: 35 },
  kind: 'cards',
  weight: 'medium',
  format: 'teams',
  tags: ['trick-taking', 'trump', 'partners', 'classic'],
  displayModes: ['peer', 'jackbox'],
  supportsBots: true,
  houseRules: [stickTheDealerRule],
};
