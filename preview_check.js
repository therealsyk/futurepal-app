const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  await p.goto('http://localhost:5173/', { waitUntil: 'networkidle' });
  await p.waitForTimeout(2000);
  const info = await p.evaluate(async () => {
    return new Promise((resolve) => {
      const req = indexedDB.open('wallet');
      req.addEventListener('success', async () => {
        const db = req.result;
        const out = {};
        for (const s of ['accounts', 'transactions', 'transfers', 'goals']) {
          try {
            const tx = db.transaction(s, 'readonly');
            const store = tx.objectStore(s);
            const rq = store.getAll();
            await new Promise((r) => {
              rq.addEventListener('success', () => r());
              rq.addEventListener('error', () => r());
            });
            out[s] = { count: rq.result.length, sample: rq.result.slice(0, 4) };
          } catch (e) { out[s] = { err: String(e) }; }
        }
        db.close();
        resolve(out);
      });
      req.addEventListener('error', (e) => resolve({ err: String(e && e.message || e) }));
    });
  });
  console.log(JSON.stringify(info, null, 2).slice(0, 4000));
  await b.close();
})();
