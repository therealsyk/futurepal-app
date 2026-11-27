const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } });

  // Phase 1: Planning page - Month/Week buttons under the "A planear" header
  await p.goto('http://localhost:5173/#/planeamento', { waitUntil: 'networkidle' });
  await p.waitForTimeout(2500);
  const top = await p.$('.pl3-top');
  if (top) {
    const monthTxt = (await p.$eval('.pl3-month', (e) => e.textContent.trim())).replace(/\s+/g, ' ');
    console.log('PHASE1 header:', monthTxt);
    const order = [];
    for (const el of await p.$$('.pl3-topcol > *')) {
      order.push((el.tagName === 'BUTTON' ? 'btn:' : '') + el.textContent.trim().replace(/\s+/g, ' ').slice(0, 25));
    }
    console.log('PHASE1 order:', order);
  } else {
    console.log('PHASE1: no .pl3-top on this page');
    const h = await p.$eval('.mv-head h1', (e) => e.textContent.trim()).catch(() => 'no h1');
    console.log('PHASE1 page title:', h);
  }

  // Phase 2: calendar day click -> day detail route
  await p.goto('http://localhost:5173/#/calendario', { waitUntil: 'networkidle' });
  await p.waitForTimeout(2000);
  const cells = await p.$$('.mv-grid button, .cal-cell, [class*="cell"]');
  console.log('PHASE2 calendar cells found:', cells.length);
  if (cells.length) {
    await cells[Math.min(15, cells.length - 1)].click();
    await p.waitForTimeout(1200);
    console.log('PHASE2 url after click:', p.url());
  }

  // Phase 3: create account flow shows Emergency as a kind inside the savings flow
  await p.goto('http://localhost:5173/#/contas', { waitUntil: 'networkidle' });
  await p.waitForTimeout(2000);
  const newBtn = await p.$('.create-btn, [class*="new"], button');
  const kinds = await p.$$eval('.acc-kind button', (els) => els.map((e) => e.textContent.trim()));
  console.log('PHASE3 acc-kind buttons:', kinds.length ? kinds.join(' | ') : 'none visible yet');

  await p.screenshot({ path: 'D:\\Claude Apps\\Wallet\\app\\_phase_check.png' });
  await b.close();
})();
