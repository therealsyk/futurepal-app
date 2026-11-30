import { useEffect, type RefObject } from 'react';

const MIN = 10.5, STEP = 0.5;

/** Reduz o font-size em passos de .5px até caber numa linha (mín. 10.5px). Só no APK (<=768px). */
export function fitLine(el: HTMLElement): void {
  el.style.removeProperty('font-size');
  if (typeof window === 'undefined' || window.innerWidth > 768) return;
  let size = parseFloat(getComputedStyle(el).fontSize) || 14;
  while (el.scrollWidth > el.clientWidth + 0.5 && size > MIN) {
    size -= STEP;
    el.style.setProperty('font-size', size + 'px', 'important');
  }
}

const SEL = '.gl-total .gt-chips > * > small, .gl-total .gt-chips > * > b, .gl-page .gx-tile small, .gl-page .gx-tile b, .gl-amts > span:not(.gl-amt-sep) > small, .gl-amts > span:not(.gl-amt-sep) > b';

/** Aplica fitLine a um contentor (e reaplica ao mudar tamanho/conteúdo). */
export function useFitLine(ref: RefObject<HTMLElement | null>, selector: string = SEL): void {
  useEffect(() => {
    const root = ref.current ?? document.body;
    return observeFit(root, selector);
  }, [ref, selector]);
}

/** Observa um contentor e mantém as linhas ajustadas; devolve a função de limpeza. */
export function observeFit(root: HTMLElement, selector: string = SEL): () => void {
  let raf = 0;
  const run = () => { raf = 0; root.querySelectorAll<HTMLElement>(selector).forEach(fitLine); };
  const queue = () => { if (!raf) raf = requestAnimationFrame(run); };
  const mo = new MutationObserver(queue);
  mo.observe(root, { childList: true, subtree: true, characterData: true });
  window.addEventListener('resize', queue);
  queue();
  return () => { mo.disconnect(); window.removeEventListener('resize', queue); if (raf) cancelAnimationFrame(raf); };
}
