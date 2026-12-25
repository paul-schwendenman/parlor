import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: '../e2e', workers: 3, reporter: 'line', timeout: 60_000,
  outputDir: '/private/tmp/claude-501/s/986028652469/scratchpad/e2e-results',
  use: { baseURL: 'http://localhost:3040' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
