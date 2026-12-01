// "Continuar sem conta?": janela animada com o que se ganha em criar conta e o que se arrisca em não criar.
import { L } from '../i18n/phrases';

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));

/** 'signup' = quer criar conta; 'continue' = continua sem conta; 'cancel' = fechou. */
export function askNoAccount(): Promise<'signup' | 'continue' | 'cancel'> {
  return new Promise((resolve) => {
    const back = document.createElement('div');
    back.className = 'spi-back cf-back ap-back na-back';
    const row = (ic: string, ok: boolean, t: string, i: number) => `<li class="${ok ? 'ok' : 'warn'}" style="--i:${i}"><span aria-hidden="true">${ic}</span>${esc(t)}</li>`;
    back.innerHTML = `<section class="spi-card ap-card na-card" role="alertdialog" aria-modal="true" aria-label="${esc(L('Continuar sem conta?'))}">
      <span class="na-art" aria-hidden="true"><i></i><i></i><b>☁️</b><em>!</em></span>
      <h3>${esc(L('Continuar sem conta?'))}</h3>
      <p class="ap-txt">${esc(L('Podes usar a app à vontade. Mas sem conta, os teus dados ficam só neste aparelho.'))}</p>
      <ul class="na-list">
        ${row('✓', true, L('Tudo continua a funcionar'), 0)}
        ${row('!', false, L('Se perderes ou trocares de telemóvel, perdes os dados'), 1)}
        ${row('+', true, L('Com conta: backup e todos os aparelhos'), 2)}
      </ul>
      <button type="button" class="ap-opt main na-yes"><span class="ap-oi" aria-hidden="true">🚀</span><span class="ap-ot"><b>${esc(L('Criar conta grátis'))}</b><small>${esc(L('Demora menos de um minuto'))}</small></span><span class="ap-go" aria-hidden="true">→</span></button>
      <button type="button" class="na-no">${esc(L('Continuar sem conta'))}</button>
    </section>`;
    const yes = back.querySelector('.na-yes') as HTMLButtonElement, no = back.querySelector('.na-no') as HTMLButtonElement;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') done('cancel'); };
    const done = (v: 'signup' | 'continue' | 'cancel') => { document.removeEventListener('keydown', onKey); back.classList.add('out'); setTimeout(() => back.remove(), 260); resolve(v); };
    yes.onclick = () => done('signup'); no.onclick = () => done('continue');
    back.onmousedown = (e) => { if (e.target === back) done('cancel'); };
    document.addEventListener('keydown', onKey);
    document.body.appendChild(back);
    yes.focus();
  });
}
