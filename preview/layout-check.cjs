// Testa os estados vazios em vários tamanhos de widget e de ecrã de telemóvel: vê o que sai do cartão, do ecrã ou fica cortado.
const { chromium } = require('playwright');
const base = 'http://localhost:5199/preview/preview-empty.html';
const cases = [
  ['pc 200x150', 'w=200&h=150', 1280], ['pc 260x190', 'w=260&h=190', 1280], ['pc 330x300', 'w=330&h=300', 1280], ['pc 480x420', 'w=480&h=420', 1280], ['pc 700x260', 'w=700&h=260', 1280],
  ['apk 288 (320)', 'w=288&m=1', 320], ['apk 328 (360)', 'w=328&m=1', 360], ['apk 380 (412)', 'w=380&m=1', 412],
];
(async () => {
  const b = await chromium.launch(); let bad = 0;
  for (const [name, qs, vw] of cases) {
    const p = await b.newPage({ viewport: { width: vw, height: 900 }, deviceScaleFactor: 1 });
    const errs = []; p.on('pageerror', (e) => errs.push(String(e)));
    await p.goto(base + '?' + qs); await p.waitForSelector('.mv-card'); await p.waitForTimeout(1200);
    const res = await p.evaluate(() => {
      const out = [], vw = document.documentElement.clientWidth;
      for (const card of document.querySelectorAll('.mv-card')) {
        const title = card.closest('div[style*="width"]')?.firstElementChild?.textContent || '?';
        const cr = card.getBoundingClientRect(), cs = getComputedStyle(card), pl = parseFloat(cs.paddingLeft), pr = parseFloat(cs.paddingRight);
        const issues = [];
        if (card.scrollHeight > card.clientHeight + 1 && cs.overflowY !== 'visible') issues.push('conteúdo cortado/rola (' + card.scrollHeight + '>' + card.clientHeight + ')');
        if (card.scrollWidth > card.clientWidth + 1) issues.push('largura excede (' + card.scrollWidth + '>' + card.clientWidth + ')');
        for (const el of card.querySelectorAll('.esc *, .en-wrap *, .mte *, .fce *')) {
          if (el.closest('svg') && el.tagName !== 'svg') continue;
          const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
          const cl = getComputedStyle(el); if (cl.display === 'none' || cl.visibility === 'hidden' || cl.opacity === '0') continue;
          if (el.closest('.en-ghost') && el.closest('.en-row') && getComputedStyle(el.closest('.en-ghost')).overflow === 'hidden') { /* linhas fora da vista são intencionais */ const g = el.closest('.en-ghost').getBoundingClientRect(); if (r.bottom > g.bottom + 1 || r.top < g.top - 1 || r.right > g.right + 1) continue; }
          if (r.left < cr.left - 1 || r.right > cr.right + 1 || r.top < cr.top - 1 || r.bottom > cr.bottom + 1) issues.push('fora do cartão: ' + el.tagName + '.' + String(el.className.baseVal ?? el.className).slice(0, 30) + ' r=' + [r.left, r.top, r.right, r.bottom].map(Math.round) + ' card=' + [cr.left, cr.top, cr.right, cr.bottom].map(Math.round));
          if (r.right > vw + 1 || r.left < -1) issues.push('fora do ecrã: ' + el.tagName + '.' + String(el.className.baseVal ?? el.className).slice(0, 30));
          if (/^(H4|P|SPAN|BUTTON|SMALL|B)$/.test(el.tagName) && el.scrollWidth > el.clientWidth + 2 && cl.textOverflow !== 'ellipsis') issues.push('texto cortado: ' + (el.textContent || '').slice(0, 30));
        }
        if (issues.length) out.push(title + ' → ' + [...new Set(issues)].slice(0, 4).join(' | '));
      }
      if (document.documentElement.scrollWidth > vw + 1) out.push('PÁGINA com scroll horizontal');
      return out;
    });
    console.log('\n== ' + name + ': ' + (res.length ? res.length + ' problema(s)' : 'OK') + (errs.length ? ' ERROS JS: ' + errs.join(';') : ''));
    res.forEach((r) => console.log('  - ' + r)); bad += res.length; await p.close();
  }
  await b.close(); console.log('\nTotal problemas: ' + bad);
})();
