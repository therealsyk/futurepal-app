// Estados vazios do Início e do Calendário: em vez de frases soltas, uma animação que mostra o que vai aparecer.
import type { CSSProperties } from 'react';
import { L } from '../i18n/phrases';
import { Ic } from './fx';
import { EmptyScene } from './EmptyScene';
import { EI } from './emptyIcons';
import { formatMoney } from '../core/money';
import { loadSettings } from '../core/settings';
import { openTxForm } from './TxForm';

/** "Últimos movimentos" sem nada: movimentos de exemplo (só aparecem linhas inteiras) e os dois botões sempre no fundo. */
export function LatestEmpty() {
  const s = loadSettings(), m = (c: number) => formatMoney(c, s.currency, s.language);
  const rows: Array<[string, string, string, boolean]> = [['🍔', L('Almoço'), m(1250), false], ['💼', L('Salário'), m(120000), true], ['☕', L('Café'), m(140), false], ['🛒', L('Supermercado'), m(5380), false], ['🚌', L('Transportes'), m(3500), false], ['🎬', L('Cinema'), m(1200), false]];
  return (
    <div className="en-wrap en-latest">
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

/** "Despesas" / "Rendimentos" por categoria sem dados (sem botão: registar fica nos Últimos movimentos). */
export function ChartEmpty({ kind }: { kind: 'expense' | 'income' }) {
  const exp = kind === 'expense';
  return (
    <div className="en-wrap">
      <EmptyScene icon={EI.pie} around={exp ? [EI.food, EI.car, EI.home] : [EI.briefcase, EI.gift, EI.coins]} color={exp ? 'var(--red, #ff6b6b)' : 'var(--pos, #5ee0a0)'}
        title={exp ? L('Para onde vai o dinheiro?') : L('De onde vem o dinheiro?')} text={exp ? L('As despesas aparecem aqui divididas por categoria.') : L('Os rendimentos aparecem aqui divididos por categoria.')} />
    </div>
  );
}

/** Calendário sem gastos: no lugar das caixas de totais. */
export function CalEmpty({ year }: { year?: boolean }) {
  return (
    <div className="ce-wrap">
      <EmptyScene icon={EI.cal} around={[EI.cart, EI.cup, EI.sun]} title={year ? L('Ainda sem gastos neste ano') : L('Ainda sem gastos neste mês')} text={L('Cada despesa acende o dia em que aconteceu.')} action={{ label: L('Registar despesa'), onClick: () => openTxForm({ type: 'expense' }) }} />
    </div>
  );
}
