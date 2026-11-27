
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  await p.goto('http://localhost:4173/#/planeamento', { waitUntil: 'networkidle' });
  await p.waitForTimeout(2500);
  const top = await p.$('.pl3-top');
  if (top) {
    const html = await top.evaluate(el => el.outerHTML.slice(0, 800));
    console.log('TOP:', html);
  } else console.log('no .pl3-top found');
  const order = await p.evaluate(() => {
    const col = document.querySelector('.pl3-topcol');
    if (!col) return 'no pl3-topcol';
    const kids = [...col.children].map(c => c.className || c.tagName);
    return kids.join(' | ');
  });
  console.log('ORDER:', order);
  await p.screenshot({ path: 'C:\\Users\\rafael\\AppData\\Local\\Temp\\pl1.png' });
  await b.close();
})();
