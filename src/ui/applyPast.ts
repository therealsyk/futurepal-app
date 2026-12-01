// Pergunta, depois de criar uma regra de categoria automática, o que fazer aos movimentos JÁ registados com esse nome:
// mudar também os antigos ou só os novos a partir de agora. Janela com o aspeto da app (animada e com duas escolhas claras).
import { L } from '../i18n/phrases';

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
const fill = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k: string) => v[k] ?? '');

/** true = aplicar também aos movimentos antigos; false = só daqui para a frente. */
export function askApplyChoice(opts: { count: number; words: string[]; category: string }): Promise<boolean> {
  return new Promise((resolve) => {
    const back = document.createElement('div');
    back.className = 'spi-back cf-back ap-back';
    const w = opts.words.filter(Boolean).join(', ');
    const txt = esc(fill(L('Os próximos movimentos com "{w}" vão para {c}.'), { w: '\u0001' + w + '\u0002', c: opts.category })).replace('\u0001', '<b class="ap-hl">').replace('\u0002', '</b>');
    back.innerHTML = `<section class="spi-card ap-card" role="alertdialog" aria-modal="true" aria-label="${esc(L('Aplicar também aos movimentos antigos?'))}">
      <span class="ap-ic" aria-hidden="true"><i></i><i></i><b>🪄</b></span>
      <h3>${esc(L('Regra criada!'))}</h3>
      <p class="ap-txt">${txt}</p>
      <div class="ap-count"><b class="ap-n">0</b><span>${esc(opts.count === 1 ? L('movimento antigo com este nome está noutra categoria') : L('movimentos antigos com este nome estão noutra categoria'))}</span></div>
      <button type="button" class="ap-opt main"><span class="ap-oi" aria-hidden="true">⏪</span><span class="ap-ot"><b>${esc(L('Mudar também os antigos'))}</b><small>${esc(fill(L('Passam todos para {c}'), { c: opts.category }))}</small></span><span class="ap-go" aria-hidden="true">→</span></button>
      <button type="button" class="ap-opt"><span class="ap-oi" aria-hidden="true">⏩</span><span class="ap-ot"><b>${esc(L('Só daqui para a frente'))}</b><small>${esc(L('Os antigos ficam como estão'))}</small></span><span class="ap-go" aria-hidden="true">→</span></button>
    </section>`;
    const [yes, no] = Array.from(back.querySelectorAll<HTMLButtonElement>('.ap-opt'));
    const nEl = back.querySelector('.ap-n') as HTMLElement;
    const t0 = performance.now();
    const tick = (t: number) => { const k = Math.min(1, (t - t0) / 800); nEl.textContent = String(Math.round(opts.count * (1 - Math.pow(1 - k, 3)))); if (k < 1 && back.isConnected) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') done(false); };
    const done = (v: boolean) => { document.removeEventListener('keydown', onKey); back.classList.add('out'); setTimeout(() => back.remove(), 260); resolve(v); };
    yes.onclick = () => done(true); no.onclick = () => done(false);
    back.onmousedown = (e) => { if (e.target === back) done(false); };
    document.addEventListener('keydown', onKey);
    document.body.appendChild(back);
    yes.focus();
  });
}
