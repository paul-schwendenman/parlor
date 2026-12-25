import { test, type Page } from '@playwright/test';
import fs from 'node:fs';

const OUT = '/private/tmp/claude-501/s/986028652469/scratchpad/sweep';
fs.mkdirSync(OUT, { recursive: true });

const games: [string, string, number][] = [
  ['boggle','Boggle',2],['booty-dice','Booty Dice',2],['cant-stop',"Can't Stop",2],['cipher-post','Cipher Post',2],
  ['council-ledger','Council Ledger',2],['coup','Coup',2],['crazy-eights','Crazy Eights',2],['euchre','Euchre',4],
  ['farkle','Farkle',2],['fault-line','Fault Line',3],['gin-rummy','Gin Rummy',2],['golf','Golf',2],
  ['harbor-dice','Harbor Dice',2],['hearts','Hearts',4],['kings-corner','Kings Corner',2],['liars-dice',"Liar's Dice",2],
  ['love-letter','Love Letter',2],['night-market','Night Market',2],['oh-hell','Oh Hell',3],['president','President',4],
  ['quixx','Quixx',2],['ridge-run','Ridge Run',2],['signal-relay','Signal Relay',2],['skull','Skull',3],
  ['spades','Spades',4],['sushi-go','Sushi Go',3],['the-mind','The Mind',2],['word-split','Word Split',2],['yahtzee','Yahtzee',2],
];

const sizes = [
  { tag: 'phone', w: 390, h: 844, scale: 1 },
  { tag: 'small', w: 360, h: 640, scale: 1 },
  { tag: 'phone-150text', w: 390, h: 844, scale: 1.5 },
  { tag: 'desktop', w: 1440, h: 900, scale: 1 },
];

async function measure(page: Page) {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const docOverflow = document.documentElement.scrollWidth - vw;
    const offenders: string[] = [];
    for (const el of Array.from(document.querySelectorAll('body *'))) {
      const r = (el as HTMLElement).getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.right > vw + 1 || r.left < -1) {
        // skip if an ancestor clips horizontally
        let p = el.parentElement, clipped = false;
        while (p && p !== document.body) {
          const s = getComputedStyle(p);
          if (s.overflowX !== 'visible') { clipped = true; break; }
          p = p.parentElement;
        }
        if (!clipped) offenders.push(`${el.tagName.toLowerCase()}.${String((el as HTMLElement).className).split(' ').slice(0,2).join('.')} [${Math.round(r.left)}..${Math.round(r.right)}] "${(el.textContent||'').trim().slice(0,30)}"`);
      }
    }
    // text clipped inside its own box
    const clippedText: string[] = [];
    for (const el of Array.from(document.querySelectorAll('button, h1, h2, h3, p, span, li, label'))) {
      const h = el as HTMLElement;
      const s = getComputedStyle(h);
      if (h.offsetWidth > 0 && (s.overflow === 'hidden' || s.textOverflow === 'ellipsis' || s.overflowX === 'hidden') && h.scrollWidth > h.clientWidth + 2 && (h.textContent||'').trim())
        clippedText.push(`${h.tagName.toLowerCase()} "${(h.textContent||'').trim().slice(0,40)}"`);
    }
    // small tap targets
    const small: string[] = [];
    for (const b of Array.from(document.querySelectorAll('button:not([disabled]), a[href], [role=button]'))) {
      const r = (b as HTMLElement).getBoundingClientRect();
      if (r.width > 0 && (r.width < 32 || r.height < 32)) small.push(`${b.tagName.toLowerCase()} "${(b.getAttribute('aria-label')||b.textContent||'').trim().slice(0,30)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    const scrollH = document.documentElement.scrollHeight;
    return { docOverflow, offenders: offenders.slice(0, 8), clippedText: clippedText.slice(0, 8), small: small.slice(0, 10), scrollH, vh: window.innerHeight };
  });
}

for (const [id, name, min] of games) {
  test(id, async ({ page, browser }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/games');
    const card = page.getByRole('article').filter({ has: page.getByRole('heading', { name, exact: true }) });
    await card.getByRole('button', { name: /^Play / }).click();
    await page.getByPlaceholder('Enter your name').fill('Alex');
    await page.getByRole('button', { name: 'Create Room' }).click();
    await page.waitForURL(/\/room\/|\/game\/|\/lobby/).catch(() => {});
    await page.waitForTimeout(800);
    let seated = 1;
    while (seated < min) {
      const seatBtn = page.getByRole('button', { name: /^Add bot to seat/ }).first();
      const addBot = page.getByRole('button', { name: 'Add bot', exact: true });
      if (await addBot.isVisible()) { await addBot.click(); seated++; }
      else if (await seatBtn.isVisible()) {
        await seatBtn.click();
        await page.waitForTimeout(300);
        if (!(await addBot.isVisible())) seated++;
        continue;
      } else {
        const code = new URL(page.url()).pathname.split('/').at(-1);
        const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
        const guest = await ctx.newPage();
        await guest.goto('/?join=' + code);
        await guest.getByLabel('Your name').fill('Blair' + seated);
        await guest.getByRole('button', { name: 'Join', exact: true }).click();
        await guest.getByRole('button', { name: 'Ready', exact: true }).click();
        seated++;
      }
      await page.waitForTimeout(300);
    }
    await page.getByRole('button', { name: 'Start Game' }).click();
    await page.waitForURL(/\/game\/[A-Z2-9]{4}$/);
    await page.waitForTimeout(7000);
    const report: Record<string, unknown> = { id, errors };
    for (const s of sizes) {
      await page.setViewportSize({ width: s.w, height: s.h });
      await page.evaluate((scale) => { document.documentElement.style.fontSize = scale === 1 ? '' : `${scale * 100}%`; }, s.scale);
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${OUT}/${id}--${s.tag}.png`, fullPage: true, animations: 'disabled' });
      report[s.tag] = await measure(page);
    }
    fs.writeFileSync(`${OUT}/${id}.json`, JSON.stringify(report, null, 2));
  });
}
