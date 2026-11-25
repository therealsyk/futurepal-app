const playwright = require('playwright');
(async () => {
  const browser = await playwright.chromium.launch({ timeout: 30000 });
  const page = await browser.newPage({ timeout: 30000 });
  try {
    await page.goto('http://localhost:5174/', { timeout: 20000, waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1200);
    await page.evaluate(() => localStorage.setItem('wallet-setup', 'done'));
    const seeded = await page.evaluate(async () => {
      try {
        const db = await new Promise((res, rej) => {
          const r = indexedDB.open('wallet');
          r.onsuccess = () => res(r.result);
          r.onerror = () => rej(r.error);
        });
        const get = (store) => new Promise((res) => {
          try {
            const tx = db.transaction(store, 'readonly');
            tx.objectStore(store).getAll().onsuccess = (e) => res(e.target.result);
          } catch (e) { res([]); }
        });
        const put = (store, obj) => new Promise((res) => {
          try {
            const tx = db.transaction(store, 'readwrite');
            tx.objectStore(store).put(obj);
            tx.oncomplete = () => res();
            tx.onabort = () => res();
          } catch (e) { res(); }
        });
        const accounts = await get('accounts');
        let debt = accounts.find(a => a.type === 'debt');
        if (!debt) {
          debt = { id: 'sim-debt', name: 'Crédito do carro', type: 'debt', owedCents: 1200000, monthlyCents: 40000 };
          await put('accounts', debt);
        }
        const main = accounts.find(a => a.type === 'spending') || { id: 'sim-main', name: 'Main account', type: 'spending' };
        if (!accounts.find(a => a.id === main.id)) await put('accounts', main);
        const now = Date.now();
        for (let m = 1; m <= 3; m++) {
          const date = new Date(now - m * 30 * 24 * 3600 * 1000).toISOString().slice(0, 10);
          await put('transactions', { id: 'sim-inc-' + m, accountId: main.id, type: 'income', amountCents: 250000, date, note: 'Salário' });
          await put('transactions', { id: 'sim-exp-' + m, accountId: main.id, type: 'expense', amountCents: 120000, date, note: 'Compras do mês', categoryId: 'food' });
          await put('transactions', { id: 'sim-rnd-' + m, accountId: main.id, type: 'expense', amountCents: 60000, date, note: 'Renda', categoryId: 'home' });
          await put('transfers', { id: 'sim-t' + m, fromAccountId: main.id, toAccountId: debt.id, amountCents: 30000, date, kind: 'expense' });
        }
        return debt.id;
      } catch (e) { return 'seed-error: ' + e.message; }
    });
    console.log('seeded:', seeded);
    await page.goto('http://localhost:5174/#/contas/' + seeded, { timeout: 20000, waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(3000);
    const text = await page.evaluate(() => document.body.innerText.slice(0, 1500));
    console.log('PAGE TEXT:\n' + text);
    await page.screenshot({ path: 'E:\\Claude Apps\\LocalAI\\dist\\Ocula\\workspace\\shots\\sim_top_plans.png' });
    const plus = await page.$('.dp-step button:last-child');
    if (plus) { await plus.click(); await page.waitForTimeout(1500); }
    await page.screenshot({ path: 'E:\\Claude Apps\\LocalAI\\dist\\Ocula\\workspace\\shots\\sim_top_plans_after.png' });
    const text2 = await page.evaluate(() => document.body.innerText.slice(0, 1500));
    console.log('AFTER +:\n' + text2);
  } catch (e) {
    console.error('ERRO:', e.message);
  } finally {
    await browser.close().catch(() => {});
  }
  process.exit(0);
})();
