// Percorre as rotas da app (modo preview com dados de exemplo) em tamanhos de telemóvel e vê o que sai do ecrã ou dá erro.
const { chromium } = require('playwright'); const fs = require('fs');
const base = 'http://localhost:5200';
const routes = [...new Set([...fs.readFileSync('src/App.tsx', 'utf8').matchAll(/path="(\/[a-z0-9\-]*)"/g)].map((m) => m[1]))].filter((r) => !/admin|lab/.test(r));
const sizes = [[320, 640], [360, 780], [412, 915]];
(async () => {
  const b = await chromium.launch(); let total = 0;
  for (const [vw, vh] of sizes) {
    const ctx = await b.newContext({ viewport: { width: vw, height: vh }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    for (const r of routes) {
      const p = await ctx.newPage(); const errs = [];
      p.on('pageerror', (e) => errs.push('JS: ' + String(e).slice(0, 120))); p.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource|net::/.test(m.text())) errs.push('console: ' + m.text().slice(0, 120)); });
      try { await p.goto(base + r + (r === '/' ? '' : ''), { waitUntil: 'load' }); await p.waitForTimeout(1300); } catch (e) { errs.push('goto: ' + e.message.slice(0, 80)); }
      const issues = await p.evaluate(() => {
        const vw = document.documentElement.clientWidth, out = [], seen = new Set();
        const root = document.scrollingElement; if (root.scrollWidth > vw + 1) out.push('scroll horizontal da página (' + root.scrollWidth + '>' + vw + ')');
        for (const el of document.querySelectorAll('body *')) {
          const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0 || cs.position === 'fixed' && el.getBoundingClientRect().left < -200) continue;
          const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) continue;
          let clipped = false; for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) { const o = getComputedStyle(a); if (/(auto|scroll|hidden|clip)/.test(o.overflowX)) { const ar = a.getBoundingClientRect(); if (ar.right <= vw + 1 && ar.left >= -1) { clipped = true; break; } } if (getComputedStyle(a).transform !== 'none' && a.getBoundingClientRect().left < -50) { clipped = true; break; } }
          const tn = el.tagName; if (/^(svg|path|g|circle|line|rect|ellipse|use|text|polyline|polygon|defs|clippath|lineargradient|stop)$/i.test(tn) || el.closest('svg')) continue;
          const name = tn.toLowerCase() + '.' + String(el.className).split(' ').slice(0, 2).join('.');
          if (!clipped && (r.right > vw + 1.5 || r.left < -1.5)) { const k = 'out' + name; if (!seen.has(k)) { seen.add(k); out.push('fora do ecrã: ' + name + ' [' + Math.round(r.left) + '..' + Math.round(r.right) + '] "' + (el.textContent || '').trim().slice(0, 25) + '"'); } }
          else if (/^(BUTTON|A|H1|H2|H3|H4|SPAN|P|B|LABEL|SMALL|INPUT)$/.test(tn) && el.children.length === 0 && el.scrollWidth > el.clientWidth + 2 && !/ellipsis/.test(cs.textOverflow) && cs.overflowX !== 'visible' && cs.overflowX !== 'auto' && cs.overflowX !== 'scroll') { const k = 'cut' + name; if (!seen.has(k)) { seen.add(k); out.push('texto cortado: ' + name + ' "' + (el.textContent || '').trim().slice(0, 30) + '"'); } }
        }
        return out.slice(0, 8);
      });
      const all = [...errs, ...issues];
      if (all.length) { total += all.length; console.log('[' + vw + '] ' + r + '\n   ' + all.join('\n   ')); }
      await p.close();
    }
    await ctx.close();
  }
  await b.close(); console.log('\nRotas: ' + routes.length + ' | problemas: ' + total);
})();
