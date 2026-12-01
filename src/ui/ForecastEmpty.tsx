// Previsão da meta sem dados suficientes: em vez de uma frase, uma linha que se desenha até à bandeira e os passos para a previsão aparecer.
import { useState, type CSSProperties } from 'react';
import { L } from '../i18n/phrases';
import { Ic } from './fx';

export function ForecastEmpty({ has, onAdd }: { has: boolean; onAdd: () => void }) {
  const [hover, setHover] = useState(-1);
  const steps: Array<{ ok: boolean; ic: string; t: string; d: string; act?: () => void }> = [
    { ok: has, ic: 'M12 5v14M5 12h14', t: L('Junta dinheiro à meta'), d: L('Toca em Adicionar e põe o primeiro valor.'), act: has ? undefined : onAdd },
    { ok: false, ic: 'M5 5h14v15H5zM5 10h14M8 3v4M16 3v4', t: L('Continua durante 1 ou 2 meses'), d: L('A app aprende o teu ritmo com cada depósito.') },
    { ok: false, ic: 'M3 17l6-6 4 4 8-8M14 7h7v7', t: L('A previsão aparece aqui'), d: L('Vês quando chegas lá e se estás a tempo.') },
  ];
  const cur = steps.findIndex((s) => !s.ok);
  return (
    <div className="fce">
      <div className="fce-art" aria-hidden="true">
        <svg viewBox="0 0 220 70"><path className="fce-path" d="M8 58 C 50 58, 60 22, 110 30 S 170 12, 206 14" /><circle className="fce-dot" cx="8" cy="58" r="5" /><path className="fce-flag" d="M206 6v22M206 7l14 5-14 5" /></svg>
        <span className="fce-q">?</span>
      </div>
      <p className="fce-h">{L('Ainda falta um pouco para prever')}</p>
      <ol className="fce-steps">{steps.map((s, i) => (
        <li key={s.t} style={{ '--i': i } as CSSProperties}>
          <button type="button" className={'fce-step ' + (s.ok ? 'ok' : i === cur ? 'now' : '') + (hover === i ? ' hv' : '')} onClick={s.act} disabled={!s.act} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(-1)}>
            <span className="fce-n">{s.ok ? <Ic d="M20 6 9 17l-5-5" size={15} /> : <Ic d={s.ic} size={15} />}</span>
            <span className="fce-tx"><b>{s.t}</b><small>{s.ok ? L('Feito ✓') : s.d}</small></span>
            {s.act && <span className="fce-go"><Ic d="M5 12h14M13 6l6 6-6 6" size={15} /></span>}
          </button>
        </li>))}</ol>
    </div>
  );
}
