import { chromium } from 'playwright';

const SHOTS = 'E:/Claude Apps/LocalAI/dist/Ocula/workspace/shots';

function seedInPage(page) {
  return page.evaluate(() => {
    const put = (store, payload) => new Promise((resolve, reject) => {
      const req = indexedDB.open('wallet');
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.hasStoreName(store)) db.createObjectStore(store, { keyPath: 'id' });
      };
      req.onsuccess = () => {
        const db = req.result;
        if (!db.hasStoreName(store)) { resolve(false); return; }
        const tx = db.transaction(store, 'readwrite');
        tx.objectStore(store).put(payload);
        tx.on('close', () => resolve(true));
      };
      req.onerror = () => reject(req.error);
    });
    const now = new Date();
    return Promise.all([
      put('accounts', { id: 'sim-debt', name: 'Cartao de credito', type: 'debt', owedCents: 800000, monthlyCents: 40000, apr: 12 }),
      put('transactions', { id: 'sim-inc', accountId: 'main', type: 'income', amountCents: 250000, date: now.toISOString(), categoryId: 'salary' }),
      put('transactions', { id: 'sim-exp1', accountId: 'main', type: 'expense', amountCents: 120000, date: new Date(now.getTime() - 30 * 864e5).toISOString(), categoryId: 'casa' }),
      put('transactions', { id: 'sim-exp2', accountId: 'main', type: 'expense', amountCents: 90000, date: now.toISOString(), categoryId: 'alimentacao' }),
    ]);
  });
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);

  await seedInPage(page);

  await page.goto('http://localhost:5173/#/contas/sim-debt', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);

  const more = await page.$('.db-more');
  if (more) { await more.click(); await page.waitForTimeout(1500); }

  await page.screenshot({ path: SHOTS + '/simulator_top.png', fullPage: true });
  const txt = await page.evaluate(() => document.body.innerText);
  console.log('AFTER MORE INFO (first 900):', txt.slice(0, 900));

  const slider = await page.$('.dp-ctl input[type=range]');
  if (slider) {
    await slider.evaluate((el) => { el.value = String(Math.floor(Number(el.max) / 2)); });
    await page.waitForTimeout(800);
    await page.screenshot({ path: SHOTS + '/simulator_slider.png', fullPage: true });
    const txt2 = await page.evaluate(() => document.body.innerText);
    console.log('AFTER SLIDER (first 900):', txt2.slice(0, 900));
  } else {
    console.log('NO SLIDER FOUND');
  }

  await browser.close();
})().catch((e) => { console.error('ERROR:', e.message); process.exit(1); });
