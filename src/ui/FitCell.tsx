// Célula de um widget do Resumo: se o conteúdo não couber (ficaria cortado ou em cima de outra coisa), é desenhado
// numa área virtual maior e reduzido para caber. As listas compridas continuam a deslizar.
import { useLayoutEffect, useRef, type ReactNode } from 'react';

const STEPS = [1, 0.92, 0.85, 0.78, 0.72, 0.66, 0.6, 0.54];

const topOf = (e: HTMLElement) => { let y = 0; for (let n: HTMLElement | null = e; n; n = n.offsetParent as HTMLElement | null) y += n.offsetTop; return y; };

const invisible = (el: HTMLElement, root: HTMLElement) => {
  for (let n: HTMLElement | null = el; n && n !== root; n = n.parentElement) {
    const s = getComputedStyle(n);
    if (s.visibility === 'hidden' || n.hasAttribute('inert') || (s.opacity === '0' && s.animationName === 'none')) return true;
  }
  return false;
};

/** 'ok' cabe tudo · 'scroll' há uma lista que desliza com mais conteúdo · 'cut' algo fica cortado ou sobreposto */
function check(root: HTMLElement): 'ok' | 'scroll' | 'cut' {
  let result: 'ok' | 'scroll' = 'ok';
  const limit = topOf(root) + root.offsetHeight;
  const all = root.querySelectorAll<HTMLElement>('h1,h2,h3,h4,p,b,strong,small,em,span,a,button,li');
  for (const el of all) {
    if (!el.offsetHeight || el.closest('[aria-hidden="true"], svg')) continue;
    if (!el.textContent?.trim() && el.tagName !== 'BUTTON') continue;
    if (getComputedStyle(el).position === 'absolute' || invisible(el, root)) continue; // dicas, decorações e textos que ainda não se veem
    const bottom = topOf(el) + el.offsetHeight;
    let scrolled = false;
    for (let p = el.parentElement; p && p !== root.parentElement; p = p.parentElement) {
      if (!p.offsetHeight || !(p instanceof HTMLElement)) continue;
      const over = bottom - (topOf(p) + p.offsetHeight);
      const o = getComputedStyle(p).overflowY;
      if (o === 'auto' || o === 'scroll') { if (over > 3) { result = 'scroll'; scrolled = true; } break; }
      if (over > 3) return 'cut';
    }
    if (!scrolled && bottom - limit > 3) return 'cut';
  }
  return result;
}

export function FitCell({ children }: { children: ReactNode }) {
  const cell = useRef<HTMLDivElement>(null), fit = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const outer = cell.current!, inner = fit.current!;
    let frame = 0;
    const set = (k: number) => {
      inner.style.width = k === 1 ? '' : `${100 / k}%`;
      inner.style.height = k === 1 ? '' : `${100 / k}%`;
      inner.style.transform = k === 1 ? '' : `scale(${k})`;
    };
    const run = () => {
      frame = 0;
      let chosen = 0, last: 'ok' | 'scroll' | 'cut' = 'ok';
      for (const k of STEPS) { set(k); last = check(inner); if (last === 'ok') { chosen = k; break; } }
      // lista comprida: fica no tamanho normal e desliza; conteúdo fixo: o mais pequeno
      if (!chosen) { set(1); if (check(inner) === 'cut') set(last === 'cut' ? STEPS[STEPS.length - 1] : STEPS.find((k) => { set(k); return check(inner) !== 'cut'; }) ?? 1); }
    };
    const ask = () => { if (!frame) frame = requestAnimationFrame(run); };
    // mudanças no conteúdo (números a contar, gráficos): espera que assentem e só volta a medir se algo deixou de caber
    let wait = 0, redo: number[] = [];
    const changed = () => {
      clearTimeout(wait);
      wait = window.setTimeout(() => {
        const now = Date.now(); redo = redo.filter((t) => now - t < 8000);
        if (redo.length < 3 && check(inner) === 'cut') { redo.push(now); ask(); }
      }, 350);
    };
    const ro = new ResizeObserver(ask);
    ro.observe(outer);
    const mo = new MutationObserver(changed);
    mo.observe(inner, { childList: true, subtree: true, characterData: true });
    run();
    const timers = [250, 900, 2000].map((ms) => window.setTimeout(ask, ms));
    document.fonts?.ready.then(ask).catch(() => {});
    return () => { ro.disconnect(); mo.disconnect(); cancelAnimationFrame(frame); clearTimeout(wait); timers.forEach(clearTimeout); };
  }, []);
  return <div className="pco-cell" ref={cell}><div className="pco-fit" ref={fit}>{children}</div></div>;
}
