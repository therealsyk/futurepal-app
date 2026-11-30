// Janelas sem scroll: se o conteúdo não couber no ecrã, fica um pouco mais pequeno até caber.
// Nas janelas por passos: primeiro encolhe só até 90%; se não chegar, esconde os textos de ajuda; só depois encolhe mais (até 78%; no telemóvel até 60%).
import { useLayoutEffect, type RefObject } from 'react';

const minScale = (sheet?: Element | null) => (window.innerWidth <= 768 || sheet?.querySelector('.lim-sg, .lim-hero') ? 0.66 : 0.78); // no telemóvel encolhe mais, mas nunca com scroll
const STEPS = '.efw, .eff, .svw, .acw, .gw, .lmw, .wzx';

// Telemóvel: nada de "…" nem frases partidas em 2 linhas. Títulos, rótulos, botões e valores ficam numa só linha e a letra desce (até 10.5px) até caber;
// só se nem assim couber é que a frase parte (nunca fica cortada).
const ONE_LINE = '.dpl-t b, .dpl-t small, .gl-name b, .lim-t b, .lim-mini b, .efw-card b, .hw-card b, .acc-lbl, .tx-row > span:first-child, .tx-addbtn, .lim-nums small, .lim-nums b, .lim-chip, .eff-grid small, .eff-grid b, .imx-stat b, .imx-stat small, .gx-tile b, .gx-tile small, .imx-seg button, .nsv-card h2, .fx-selectbtn span, .acc-seg button, .tx-seg button, .fx-seg button, .dpl-seg button';
function fitText(root: HTMLElement) {
  if (window.innerWidth > 768) return;
  const nodes = new Set<HTMLElement>(root.querySelectorAll<HTMLElement>(ONE_LINE));
  root.querySelectorAll<HTMLElement>('*').forEach((e) => { if (e.children.length <= 3 && e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0) { const c = getComputedStyle(e); if (c.overflowX === 'hidden' && c.whiteSpace === 'nowrap') nodes.add(e); } });
  nodes.forEach((e) => {
    e.style.fontSize = ''; e.classList.remove('fit1', 'fit1-wrap');
    if (!e.textContent?.trim() || e.querySelector('input, select')) return;
    e.classList.add('fit1');
    let fs = parseFloat(getComputedStyle(e).fontSize);
    while (e.scrollWidth > e.clientWidth + 1 && fs > 10.5) { fs -= 0.5; e.style.fontSize = fs + 'px'; }
    if (e.scrollWidth > e.clientWidth + 1) { e.classList.remove('fit1'); e.classList.add('fit1-wrap'); } // última hipótese: parte em linhas, sem cortar
  });
}

export function useFitSheet(body: RefObject<HTMLElement | null>, on = true): void {
  useLayoutEffect(() => {
    const el = body.current, sheet = el?.parentElement;
    if (!on || !el || !sheet) return;
    let mo: MutationObserver | null = null;
    const obs = () => mo?.observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    const fit = () => {
      mo?.disconnect(); // as classes que o próprio ajuste muda não o voltam a disparar
      try { fitAll(); } finally { obs(); }
    };
    const fitAll = () => {
      el.style.zoom = ''; el.classList.remove('fit-tight');
      fitText(el);
      const cs = getComputedStyle(sheet), max = parseFloat(cs.maxHeight);
      const others = [...sheet.children].reduce((h, c) => (c === el || getComputedStyle(c).position === 'absolute' ? h : h + (c as HTMLElement).offsetHeight + parseFloat(getComputedStyle(c).marginTop) + parseFloat(getComputedStyle(c).marginBottom)), 0);
      const room = (Number.isFinite(max) ? max : window.innerHeight - 20) - others - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - 4;
      const shrink = (lo: number) => {
        if (el.scrollHeight <= room + 1) { el.style.zoom = ''; return true; }
        let k = Math.max(lo, room / el.scrollHeight);
        el.style.zoom = String(k);
        // com o zoom o texto volta a partir-se: mais um acerto, se ainda sobrar
        if (k > lo && el.scrollHeight * k > room + 1) { k = Math.max(lo, k * (room / (el.scrollHeight * k))); el.style.zoom = String(k); }
        return el.scrollHeight * k <= room + 1;
      };
      const MIN = minScale(sheet);
      if (!el.querySelector(STEPS)) { shrink(MIN); return; }
      if (shrink(0.9)) return;
      el.style.zoom = ''; el.classList.add('fit-tight'); // esconde os textos de ajuda (fica o essencial)
      if (shrink(0.9)) return;
      shrink(MIN);
    };
    fit();
    mo = new MutationObserver(() => fit());
    obs();
    const t1 = setTimeout(fit, 120), t2 = setTimeout(fit, 420); // depois das animações de entrada e de abrir cartões
    window.addEventListener('resize', fit);
    return () => { mo?.disconnect(); clearTimeout(t1); clearTimeout(t2); window.removeEventListener('resize', fit); };
  }, [body, on]);
}
