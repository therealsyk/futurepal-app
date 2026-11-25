// Dump the create-account sheet DOM to find exact input attributes.
import { chromium } from 'playwright';

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  await p.goto('http://localhost:5174/?lang=pt#/contas', { waitUntil: 'networkidle' });
  await p.waitForTimeout(1200);
  await p.locator('button:text-is("Criar conta")').first().click();
  await p.waitForTimeout(700);
  await p.locator('[class*=sheet] button:text-is("Dívidas")').first().click();
  await p.waitForTimeout(600);
  const dump = await p.evaluate(() => {
    const sheet = document.querySelector('[class*=sheet], [class*=modal]') || document;
    return [...sheet.querySelectorAll('input,select,label,button')].map((el) => ({
      tag: el.tagName,
      type: el.type || '',
      ph: el.placeholder || '',
      val: el.value || '',
      text: (el.textContent || '').trim().slice(0, 30),
    }));
  });
  console.log(JSON.stringify(dump, null, 1));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
