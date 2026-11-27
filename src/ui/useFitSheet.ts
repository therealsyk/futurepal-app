// Janelas sem scroll: se o conteúdo não couber no ecrã, fica um pouco mais pequeno até caber.
// Nas janelas por passos: primeiro encolhe só até 90%; se não chegar, esconde os textos de ajuda; só depois encolhe mais (até 78%).
import { useLayoutEffect, type RefObject } from 'react';

const MIN = 0.78;
const STEPS = '.efw, .eff, .svw, .acw, .gw, .lmw, .wzx';

export function useFitSheet(body: RefObject<HTMLElement | null>, on = true): void {
  useLayoutEffect(() => {
    const el = body.current, sheet = el?.parentElement;
    if (!on || !el || !sheet) return;
    const fit = () => {
      el.style.zoom = ''; el.classList.remove('fit-tight');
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
      if (!el.querySelector(STEPS)) { shrink(MIN); return; }
      if (shrink(0.9)) return;
      el.style.zoom = ''; el.classList.add('fit-tight'); // esconde os textos de ajuda (fica o essencial)
      if (shrink(0.9)) return;
      shrink(MIN);
    };
    fit();
    const mo = new MutationObserver(fit);
    mo.observe(el, { childList: true, subtree: true });
    window.addEventListener('resize', fit);
    return () => { mo.disconnect(); window.removeEventListener('resize', fit); };
  }, [body, on]);
}
