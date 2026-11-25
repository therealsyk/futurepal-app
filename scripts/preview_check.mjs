// Seed 2 months data, create debt, open simulator and screenshot redesigned UI.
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

  // Add income via Salários page (demo already seeds salaries for 2 months).
  // The demo seed actually adds two months. So suggestions should appear once we set a monthly payment.
  const link = await p.locator('a:has-text("Crédito Casa"), button:has-text("Crédito Casa")').first();
  if (!(await link.count())) { console.log('no account'); await b.close(); return; }
  await link.click();
  await p.waitForTimeout(1200);

  const more = await p.locator('button:has-text("Mais informações"), a:has-text("Mais informações")').first();
  if (await more.count()) {
    await more.click();
    await p.waitForTimeout(1500);
    const t = await p.evaluate(() => document.body.innerText.slice(0, 2000));
    console.log('INFO:', t.replace(/\n/g, ' | '));
    await p.screenshot({ path: 'preview_debt_info.png', fullPage: true });

    // Move the slider up via the + button to trigger plan comparison.
    const plus = await p.locator('button:text-is("+")').first();
    if (await plus.count()) {
      for (let i = 0; i < 4; i++) { await plus.click(); await p.waitForTimeout(300); }
      await p.waitForTimeout(800);
      const t2 = await p.evaluate(() => document.body.innerText.slice(0, 2000));
      console.log('AFTER PLUS:', t2.replace(/\n/g, ' | '));
      await p.screenshot({ path: 'preview_simulator_plans.png', fullPage: true });
    }
  }

  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
