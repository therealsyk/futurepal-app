// Seed 2 months of data + debt, then open DebtBoost simulator and screenshot.
import { chromium } from 'playwright';

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  p.on('pageerror', (e) => console.log('PAGEERR:', e.message));
  await p.goto('http://localhost:5174/?lang=pt#/contas', { waitUntil: 'networkidle' });
  await p.waitForTimeout(1200);

  // Create debt.
  await p.locator('button:text-is("Criar conta")').first().click();
  await p.waitForTimeout(600);
  await p.locator('[class*=sheet] button:text-is("Dívidas")').first().click();
  await p.waitForTimeout(500);
  await p.locator('input[placeholder="0"]').first().fill('12000');
  await p.locator('input[placeholder*="Empr"]').first().fill('Crédito Casa');
  await p.waitForTimeout(300);
  await p.locator('[class*=sheet] button:text-is("Criar conta")').first().click();
  await p.waitForTimeout(1200);

  // Add a monthly payment so "Abater" shows progress: click Abater, fill amount.
  const abater = await p.locator('button:has-text("Abater")').first();
  if (await abater.count()) {
    await abater.click();
    await p.waitForTimeout(700);
    await p.screenshot({ path: 'preview_abater_sheet.png' });
    const amt = await p.locator('input').first();
    await amt.fill('300');
    await p.waitForTimeout(400);
    // Save via any confirm button in the sheet.
    const save = await p.locator('[class*=sheet] button').filter({ hasText: /transferir|guardar|registar|abater/i }).first();
    if (await save.count()) { await save.click(); await p.waitForTimeout(1000); }
  }

  // Open the debt info page.
  const link = await p.locator('a:has-text("Crédito Casa"), button:has-text("Crédito Casa")').first();
  if (await link.count()) {
    await link.click();
    await p.waitForTimeout(1200);
    const more = await p.locator('button:has-text("Mais informações"), a:has-text("Mais informações")').first();
    if (await more.count()) {
      await more.click();
      await p.waitForTimeout(1200);
      const t = await p.evaluate(() => document.body.innerText.slice(0, 1800));
      console.log('INFO:', t.replace(/\n/g, ' | '));
      await p.screenshot({ path: 'preview_debt_info.png', fullPage: true });
    }
  }

  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
