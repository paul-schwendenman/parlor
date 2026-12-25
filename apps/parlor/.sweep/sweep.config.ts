import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: '.',
  testMatch: ['sweep.spec.ts', 'states.spec.ts'],
  workers: 3,
  timeout: 120_000,
  reporter: 'list',
  outputDir: '/private/tmp/claude-501/s/986028652469/scratchpad/sweep-results',
  use: { baseURL: 'http://localhost:3040' },
});
