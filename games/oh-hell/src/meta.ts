import type { GameMeta, HouseRule } from '@parlor/game-types';
import type {} from './types.js';

export const ohHellScoringRule = {
  id: 'scoring',
  label: 'Scoring',
  choices: [
    { value: 'exact-plus-tricks', label: 'Exact bid + tricks', description: 'An exact bid earns 10 points plus tricks taken. A missed bid scores zero.' },
    { value: 'tricks-plus-bonus', label: 'Every trick + exact bid bonus', description: 'Each trick earns 1 point. An exact bid earns 10 bonus points.' },
    { value: 'exact-with-penalty', label: 'Exact bid +1, miss penalty', description: 'An exact bid earns 1 point plus tricks taken. A missed bid loses 1 point per trick over or under. Total bids may match the hand size.' },
    { value: 'exact-only', label: 'Exact bid only', description: 'An exact bid earns 10 points. A missed bid scores zero.' },
  ],
} as const satisfies HouseRule;

export type OhHellScoring = (typeof ohHellScoringRule.choices)[number]['value'];

export const ohHellMeta: GameMeta & { id: 'oh-hell' } = {
  id: 'oh-hell',
  name: 'Oh Hell',
  description: 'Predict how many tricks you’ll take, then hit your bid exactly as the hands grow and shrink.',
  minPlayers: 3,
  maxPlayers: 6,
  minutes: { min: 15, max: 30 },
  kind: 'cards',
  weight: 'medium',
  format: 'individual',
  tags: ['trick-taking', 'bidding'],
  displayModes: ['peer', 'jackbox'],
  supportsBots: true,
  houseRules: [ohHellScoringRule],
};

/** Cards dealt each hand: one up to five and back down. */
export const OH_HELL_HAND_SIZES: readonly number[] = [1, 2, 3, 4, 5, 4, 3, 2, 1];
