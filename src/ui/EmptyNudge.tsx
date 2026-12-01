// Estados vazios do Início: em vez de frases soltas, uma animação que mostra o que vai aparecer e convida a registar.
import type { CSSProperties } from 'react';
import { L } from '../i18n/phrases';
import { Ic } from './fx';
import { formatMoney } from '../core/money';
import { loadSettings } from '../core/settings';
import { openTxForm } from './TxForm';

/** "Últimos movimentos" sem nada: linhas de exemplo que entram e saem, e dois botões para registar. */
export function LatestEmpty() {
  const s = loadSettings(), m = (c: number) => formatMoney(c, s.currency, s.language);
  const rows: Array<[string, string, string, boolean]> = [['🍔', L('Almoço'), m(1250), false], ['💼', L('Salário'), m(120000), true], ['☕', L('Café'), m(140), false]];
  return (
    <div className="en-wrap">
      <div className="en-ghost" aria-hidden="true">{rows.map(([e, n, v, inc], i) => (
        <div key={n} className="en-row" style={{ '--i': i } as CSSProperties}><span className="en-emo">{e}</span><span className="en-name">{n}<i /></span><b className={inc ? 'fx-pos' : 'fx-neg'}>{inc ? '+' : '−'}{v}</b></div>))}
        <span className="en-coin c1">€</span><span className="en-coin c2">€</span><span className="en-coin c3">€</span>
      </div>
      <h4 className="en-title">{L('O teu primeiro movimento')}</h4>
      <div className="en-btns">
        <button type="button" className="en-btn exp" onClick={() => openTxForm({ type: 'expense' })}><span><Ic d="M12 5v14M5 12l7 7 7-7" size={16} /></span>{L('Registar despesa')}</button>
        <button type="button" className="en-btn inc" onClick={() => openTxForm({ type: 'income' })}><span><Ic d="M12 19V5M5 12l7-7 7 7" size={16} /></span>{L('Registar rendimento')}</button>
      </div>
    </div>
  );
}

/** "Despesas" / "Rendimentos" sem dados: um círculo que se desenha por categorias e um botão. */
export function ChartEmpty({ kind }: { kind: 'expense' | 'income' }) {
  const exp = kind === 'expense', arcs = [38, 27, 20, 15], cols = exp ? ['#7cc4ff', '#ffd666', '#ff8fb1', '#b69cff'] : ['#5ee0a0', '#7cc4ff', '#ffd666', '#b69cff'];
  const R = 38, C = 2 * Math.PI * R;
  let off = 0;
  return (
    <div className="en-wrap en-chart">
      <div className="en-donut" aria-hidden="true">
        <svg viewBox="0 0 100 100"><circle cx="50" cy="50" r={R} className="en-track" />
          {arcs.map((a, i) => { const len = (a / 100) * C - 4, o = off; off += (a / 100) * C; return <circle key={i} cx="50" cy="50" r={R} className="en-arc" stroke={cols[i]} strokeDasharray={`${len} ${C}`} strokeDashoffset={-o} style={{ '--i': i } as CSSProperties} />; })}
        </svg>
        <span className="en-plus"><Ic d="M12 5v14M5 12h14" size={26} /></span>
      </div>
      <div className="en-leg" aria-hidden="true">{cols.map((c, i) => <span key={c} style={{ '--i': i, '--c': c } as CSSProperties}><i /><u /></span>)}</div>
      <button type="button" className={'en-btn ' + (exp ? 'exp' : 'inc')} onClick={() => openTxForm({ type: kind })}><span><Ic d={exp ? 'M12 5v14M5 12l7 7 7-7' : 'M12 19V5M5 12l7-7 7 7'} size={16} /></span>{exp ? L('Registar a primeira despesa') : L('Registar o primeiro rendimento')}</button>
    </div>
  );
}

