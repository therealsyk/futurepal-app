// LABORATÓRIO (só na preview): calendário com o passado (o que gastaste) e o futuro (o que vai entrar e sair + saldo previsto).
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { db } from '../db/app-db';
import { loadPlanInput } from '../core/planningData';
import { project, lastDayOf, type Projection, type PlanEvent } from '../core/planning';
import type { Transaction } from '../db/database';
import { formatMoney } from '../core/money';
import { loadSettings } from '../core/settings';
import { Ic } from '../ui/fx';
import { L } from '../i18n/phrases';

const T = L; // protótipo: textos só em português até ser aprovado
const KIND: Record<string, { emoji: string; label: string }> = {
  salary: { emoji: '💼', label: 'Salário' }, income: { emoji: '💶', label: 'Entrada' }, recurring: { emoji: '🔁', label: 'Pagamento recorrente' },
  oneoff: { emoji: '📌', label: 'Despesa marcada' }, instalment: { emoji: '🏦', label: 'Prestação' }, transfer: { emoji: '↔️', label: 'Transferência' },
};
const pad = (n: number) => String(n).padStart(2, '0');
const short = (c: number) => { const v = Math.abs(c) / 100; return (c < 0 ? '−' : '') + (v >= 1000 ? (v / 1000).toFixed(v >= 10000 ? 0 : 1).replace('.', ',') + 'k' : Math.round(v)); };

export function FutureCalendar() {
  const [proj, setProj] = useState<Projection | null>(null), [txs, setTxs] = useState<Transaction[]>([]);
  const [off, setOff] = useState(0), [sel, setSel] = useState<string | null>(null);
  useEffect(() => {
    const go = () => { loadPlanInput(db).then((inp) => { const [y, m] = inp.today.split('-').map(Number); setProj(project(inp, inp.today, lastDayOf(y, m + 1))); setTxs(inp.txs.filter((t) => t.deletedAt === null)); }).catch(() => {}); };
    go(); window.addEventListener('wallet:tx-saved', go); return () => window.removeEventListener('wallet:tx-saved', go);
  }, []);
  const st = loadSettings(), money = (c: number) => formatMoney(c, st.currency, st.language);
  const today = proj?.today ?? new Date().toLocaleDateString('sv-SE');
  const [ty, tm] = today.split('-').map(Number);
  const base = new Date(ty, tm - 1 + off, 1), y = base.getFullYear(), m = base.getMonth();
  const days = new Date(y, m + 1, 0).getDate(), lead = (new Date(y, m, 1).getDay() + 6) % 7; // semana começa à segunda
  const byDay = useMemo(() => new Map((proj?.points ?? []).map((p) => [p.date, p])), [proj]);
  const spentOn = useMemo(() => { const mp = new Map<string, number>(); for (const t of txs) if (t.type === 'expense' && !t.transferId && !t.id.startsWith('tr-')) mp.set(t.date, (mp.get(t.date) ?? 0) + t.amountCents); return mp; }, [txs]);
  const evs = (d: string): PlanEvent[] => (byDay.get(d)?.events ?? []).filter((e) => e.kind !== 'estimate');
  const monthKey = `${y}-${pad(m + 1)}`;
  const future = (proj?.events ?? []).filter((e) => e.kind !== 'estimate' && e.date.startsWith(monthKey) && e.date > today);
  const outs = future.filter((e) => e.cents < 0), ins = future.filter((e) => e.cents > 0);
  const lowest = (proj?.points ?? []).filter((p) => p.date.startsWith(monthKey) && p.date > today).reduce<{ d: string; c: number } | null>((a, p) => (p.scheduled !== null && (!a || p.scheduled < a.c) ? { d: p.date, c: p.scheduled } : a), null);
  const fmtDay = (d: string, o: Intl.DateTimeFormatOptions) => new Date(d + 'T12:00:00').toLocaleDateString(st.language, o);
  const s = sel ?? today, sp = byDay.get(s), sEv = evs(s), past = s < today;

  return (
    <section className="lab-card lab-cal">
      <header className="lab-cal-head">
        <button type="button" className="lab-cal-nav" disabled={off <= 0} onClick={() => { setOff(off - 1); setSel(null); }} aria-label={T('Mês anterior')}><Ic d="M15 6l-6 6 6 6" size={16} /></button>
        <b key={monthKey} className="lab-cal-month">{base.toLocaleDateString(st.language, { month: 'long', year: 'numeric' })}</b>
        <button type="button" className="lab-cal-nav" disabled={off >= 1} onClick={() => { setOff(off + 1); setSel(null); }} aria-label={T('Mês seguinte')}><Ic d="M9 6l6 6-6 6" size={16} /></button>
      </header>
      <div className="lab-cal-sum">
        <span className="out"><small>{T('Ainda vai sair')}</small><b>{money(-outs.reduce((a, e) => a + e.cents, 0))}</b><em>{outs.length} {outs.length === 1 ? T('pagamento') : T('pagamentos')}</em></span>
        <span className="in"><small>{T('Ainda vai entrar')}</small><b>{money(ins.reduce((a, e) => a + e.cents, 0))}</b><em>{ins[0] ? `${T('Próxima a')} ${fmtDay(ins[0].date, { day: 'numeric', month: 'long' })}` : T('Nada previsto')}</em></span>
        {lowest && <span className={'low' + (lowest.c < 0 ? ' neg' : '')}><small>{T('Saldo mais baixo')}</small><b>{money(lowest.c)}</b><em>{fmtDay(lowest.d, { day: 'numeric', month: 'long' })}</em></span>}
      </div>
      <div className="lab-cal-week">{['S', 'T', 'Q', 'Q', 'S', 'S', 'D'].map((w, i) => <span key={i}>{w}</span>)}</div>
      <div className="lab-cal-grid" key={monthKey}>
        {Array.from({ length: lead }, (_, i) => <span key={'e' + i} />)}
        {Array.from({ length: days }, (_, i) => {
          const d = `${monthKey}-${pad(i + 1)}`, isPast = d < today, p = byDay.get(d), e = evs(d);
          const out = e.filter((x) => x.cents < 0).reduce((a, x) => a + x.cents, 0), inn = e.filter((x) => x.cents > 0).reduce((a, x) => a + x.cents, 0);
          const bal = p?.scheduled ?? null, warn = !isPast && bal !== null && bal < 0;
          return (
            <button key={d} type="button" style={{ '--i': i } as CSSProperties} className={'lab-day' + (d === today ? ' today' : '') + (isPast ? ' past' : '') + (warn ? ' neg' : '') + (s === d ? ' on' : '')} onClick={() => setSel(d)}>
              <span className="n">{i + 1}</span>
              {isPast ? (spentOn.get(d) ? <span className="spent">{short(-(spentOn.get(d) ?? 0))}</span> : null) : <span className="dots">{inn > 0 && <i className="in" />}{out < 0 && <i className="out" />}</span>}
              {!isPast && bal !== null && (inn || out) ? <span className="bal">{short(bal)}</span> : null}
            </button>
          );
        })}
      </div>
      <div className="lab-cal-legend"><span><i className="in" />{T('Entra dinheiro')}</span><span><i className="out" />{T('Sai dinheiro')}</span><span><i className="neg" />{T('Saldo negativo')}</span></div>

      <div className="lab-cal-detail" key={s}>
        <div className="lab-cal-dhead"><b>{s === today ? T('Hoje') : fmtDay(s, { weekday: 'long', day: 'numeric', month: 'long' })}</b>
          {!past && sp?.scheduled != null && <span className={sp.scheduled < 0 ? 'neg' : ''}>{T('Saldo previsto')}: <b>{money(sp.scheduled)}</b></span>}</div>
        {past ? <p className="lab-cal-empty">{spentOn.get(s) ? `${T('Neste dia gastaste')} ${money(spentOn.get(s)!)}.` : T('Neste dia não registaste despesas.')}</p>
          : sEv.length ? <ul>{sEv.map((e, i) => <li key={e.id} style={{ '--i': i } as CSSProperties}><span className="emo">{KIND[e.kind]?.emoji ?? '•'}</span><span className="txt"><b>{e.label || T(KIND[e.kind]?.label ?? '')}</b><small>{T(KIND[e.kind]?.label ?? '')}{e.overdue ? ' · ' + T('em atraso') : ''}</small></span><b className={e.cents < 0 ? 'out' : 'in'}>{e.cents < 0 ? '−' : '+'}{money(Math.abs(e.cents))}</b></li>)}</ul>
          : <p className="lab-cal-empty">{T('Nada marcado para este dia. 🌤️')}</p>}
      </div>
    </section>
  );
}
