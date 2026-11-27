const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  await p.goto('http://localhost:5173/', { waitUntil: 'networkidle' });
  await p.waitForTimeout(3000);
  console.log('URL:', p.url());
  const body = await p.evaluate(() => document.body.innerText.slice(0, 600));
  console.log('BODY:', body.replace(/\n/g, ' | '));
  await p.screenshot({ path: '_home.png' });
  await b.close();
})();
