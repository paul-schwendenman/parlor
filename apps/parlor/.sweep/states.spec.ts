import { test, type Page } from '@playwright/test';
import fs from 'node:fs';

// GAME="Yahtzee" OUT=dir npx playwright test -c .sweep/sweep.config.ts states.spec.ts
const name = process.env.GAME ?? 'Yahtzee';
const OUT = process.env.OUT ?? '/private/tmp/claude-501/s/986028652469/scratchpad/states';
fs.mkdirSync(OUT, { recursive: true });
const sizes = [
  { tag: 'phone', w: 390, h: 844, scale: 1 }, { tag: 'short', w: 390, h: 700, scale: 1 },
  { tag: 'text150', w: 390, h: 844, scale: 1.5 }, { tag: 'side', w: 844, h: 390, scale: 1 },
  { tag: 'desktop', w: 1440, h: 900, scale: 1 },
];

async function shoot(page: Page, state: string) {
  for (const s of sizes) {
    await page.setViewportSize({ width: s.w, height: s.h });
    await page.evaluate((scale) => { document.documentElement.style.fontSize = scale === 1 ? '' : `${scale * 100}%`; }, s.scale);
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}/${state}--${s.tag}.png`, animations: 'disabled' });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
}

test('states', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/games');
  const card = page.getByRole('article').filter({ has: page.getByRole('heading', { name, exact: true }) });
  await card.getByRole('button', { name: /^Play / }).click();
  await page.getByPlaceholder('Enter your name').fill('Alex');
  await page.getByRole('button', { name: 'Create Room' }).click();
  await page.getByRole('button', { name: /^Add bot to seat/ }).first().click();
  await page.getByRole('button', { name: 'Start Game' }).click();
  await page.waitForURL(/\/game\/[A-Z2-9]{4}$/);
  const roll = page.getByRole('button', { name: /^(Roll|Roll dice)$/ });
  await roll.waitFor({ timeout: 30_000 });
  await shoot(page, 'before-roll');
  await roll.click();
  await page.waitForTimeout(1200);
  await page.getByRole('button', { name: /^Die 1 showing/ }).click().catch(() => {});
  await page.waitForTimeout(400);
  await shoot(page, 'rolled');
  const box = page.locator('button.box:not(:disabled)').first();
  await box.click();
  await page.waitForTimeout(300);
  await shoot(page, 'picked');
  await page.locator('.bar .btn.shout').click();
  await page.waitForTimeout(500);
  await shoot(page, 'scored');
  await page.waitForTimeout(2500);
  await shoot(page, 'bot');
});
