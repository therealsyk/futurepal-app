// LABORATÓRIO (só na preview): "Quanto posso gastar hoje?"
// Usa a projeção do Planeamento: saldo de hoje → contas fixas e prestações até ao próximo salário → reservas das metas.
// O que sobra, a dividir pelos dias até ao salário, é quanto se pode gastar por dia sem estragar o mês.
import { useEffect, useState, type CSSProperties } from 'react';
import { db } from '../db/app-db';
import { loadPlanInput } from '../core/planningData';
import { project, summarize, daysBetween, lastDayOf } from '../core/planning';
import { monthFree } from '../core/monthFree';
import { formatMoney } from '../core/money';
import { loadSettings } from '../core/settings';
import { CountMoney } from '../ui/CountMoney';
import { Ic } from '../ui/fx';
import { L } from '../i18n/phrases';

const T = L; // protótipo: textos só em português até ser aprovado

export interface SpendInfo {
  perDay: number; spentToday: number; leftToday: number; free: number; days: number; until: string; byIncome: boolean;
  usualDay: number; base: number; fixed: number; reserves: number;
  budget: number; spentMonth: number; byBudget: boolean;
  income: number; fixedMonth: number; debtsMonth: number; savedMonth: number; daysMonth: number; // orçamento do mês para o dia a dia e o já gasto
}

export async function loadSpend(): Promise<SpendInfo | null> {
  const inp = await loadPlanInput(db);
  const today = inp.today, [y, m] = today.split('-').map(Number);
  const proj = project(inp, today, lastDayOf(y, m)); // até ao fim do mês seguinte
  const s = summarize(proj);
  const eom = lastDayOf(y, m - 1);
  const until = s.nextIncome && s.nextIncome <= lastDayOf(y, m) ? s.nextIncome : eom;
  const fut = proj.points.filter((p) => p.date > today && p.date < until);
  const minSched = Math.min(s.base, ...fut.map((p) => p.scheduled ?? s.base));
  const reserves = proj.reserves.minimum + proj.reserves.goals + (proj.groups?.oweCents ?? 0);
  const free = minSched - reserves;
  const days = Math.max(1, daysBetween(today, until) + (until === eom ? 1 : 0));
  const spentToday = inp.txs.filter((t) => t.deletedAt === null && t.date === today && t.type === 'expense' && !t.transferId && !t.id.startsWith('tr-')).reduce((a, t) => a + t.amountCents, 0);
  const byCash = Math.floor(Math.max(0, free + spentToday) / days); // o que já gastaste hoje entra no dia de hoje
  // Orçamento do mês para o dia a dia: rendimento − fixas − reserva anual − prestações − poupanças/metas (o "livre por mês")
  const mf = monthFree(inp, true), budget = Math.max(0, mf.left + mf.daily);
  const monthStart = today.slice(0, 8) + '01', daysLeftMonth = daysBetween(today, eom) + 1;
  const spentMonth = inp.txs.filter((t) => t.deletedAt === null && t.type === 'expense' && t.date >= monthStart && t.date < today && !t.transferId && !t.id.startsWith('tr-') && !t.recurringId).reduce((a, t) => a + t.amountCents, 0);
  const byBudget = mf.enough ? Math.floor(Math.max(0, budget - spentMonth) / daysLeftMonth) : Infinity;
  const perDay = Math.min(byCash, byBudget); // o mais prudente: nunca mais do que o dinheiro real nem do que o orçamento do mês
  return { perDay, spentToday, leftToday: perDay - spentToday, free, days, until, byIncome: until !== eom, usualDay: proj.estimate.dailyCents, base: s.base, fixed: s.base - minSched, reserves, budget, spentMonth, byBudget: byBudget <= byCash,
    income: mf.income, fixedMonth: mf.fixed + mf.reserve, debtsMonth: mf.debts, savedMonth: Math.max(0, mf.income - mf.fixed - mf.reserve - mf.debts - budget), daysMonth: daysLeftMonth };
}

export function SpendToday({ compact }: { compact?: boolean; compactHow?: boolean }) {
  const [d, setD] = useState<SpendInfo | null>(null), [open, setOpen] = useState(false);
  useEffect(() => {
    const go = () => { loadSpend().then(setD).catch(() => {}); };
    go(); window.addEventListener('wallet:tx-saved', go); window.addEventListener('wallet:db-changed', go);
    return () => { window.removeEventListener('wallet:tx-saved', go); window.removeEventListener('wallet:db-changed', go); };
  }, []);
  if (!d) return <section className="lab-card lab-spend skel" />;
  const st = loadSettings(), money = (c: number) => formatMoney(c, st.currency, st.language);
  const when = new Date(d.until + 'T12:00:00').toLocaleDateString(st.language, { day: 'numeric', month: 'long' });
  const neg = d.free < 0, over = !neg && d.leftToday < 0;
  const ratio = d.perDay > 0 ? Math.max(0, Math.min(1, d.leftToday / d.perDay)) : 0;
  const tone = neg || over ? 'bad' : ratio < 0.35 ? 'warn' : 'good';
  const R = 52, C = 2 * Math.PI * R;
  const pace = d.usualDay > 0 && d.perDay > 0 ? d.perDay / d.usualDay : null;
  return (
    <section className={'lab-card lab-spend ' + tone + (compact ? ' compact' : '')}>
      <div className="lab-spend-top">
        <div className="lab-ring" aria-hidden="true">
          <svg viewBox="0 0 120 120"><circle cx="60" cy="60" r={R} className="bg" /><circle cx="60" cy="60" r={R} className="fg" style={{ strokeDasharray: C, strokeDashoffset: C * (1 - ratio) } as CSSProperties} /></svg>
          <span className="lab-ring-emo">{neg ? '🧯' : over ? '✋' : ratio > 0.65 ? '😎' : ratio > 0.35 ? '🙂' : '🤏'}</span>
        </div>
        <div className="lab-spend-main">
          <small>{neg ? T('Este mês já não há folga') : over ? T('Hoje já passaste o teu valor') : T('Hoje ainda podes gastar')}</small>
          <b className="lab-big">{neg ? <CountMoney cents={d.free} money={money} /> : <CountMoney cents={Math.max(0, d.leftToday)} money={money} />}</b>
          <span className="lab-spend-sub">{neg
            ? T('As contas fixas até ao salário já passam o que tens. Evita gastos que não sejam essenciais.')
            : over ? `${T('Gastaste')} ${money(d.spentToday)} ${T('de')} ${money(d.perDay)}. ${T('Amanhã o valor ajusta-se sozinho.')}`
            : `${T('de')} ${money(d.perDay)} ${T('por dia')} · ${T('já gastaste')} ${money(d.spentToday)}`}</span>
        </div>
      </div>
      {!neg && <div className="lab-spend-chips">
        <span><Ic d="M5 5h14v15H5zM5 10h14M8 3v4M16 3v4" size={13} />{d.byBudget ? `${T('Ainda tens no orçamento do mês')}` : d.byIncome ? `${T('Até ao salário')} (${when})` : `${T('Até')} ${when}`}: <b>{money(d.byBudget ? Math.max(0, d.budget - d.spentMonth) : d.free)}</b></span>
        <span><Ic d="M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM12 7v5l3 2" size={13} />{d.days} {d.days === 1 ? T('dia') : T('dias')}</span>
        {pace !== null && <span className={pace >= 1 ? 'ok' : 'low'}>{pace >= 1 ? '✓ ' + T('Acima do teu ritmo normal') : '⚠ ' + T('Abaixo do teu ritmo normal')}</span>}
      </div>}
      {!compact && <>
        <button type="button" className="lab-how" onClick={() => setOpen(!open)} aria-expanded={open}>{T('Como calculamos?')}<Ic d="M6 9l6 6 6-6" size={15} /></button>
        <div className={'lab-how-body' + (open ? ' open' : '')}><div>
          {(d.byBudget ? [
            [T('Rendimento do mês'), d.income, 'in'],
            [T('Contas fixas e despesas anuais'), -d.fixedMonth, 'out'],
            [T('Prestações das dívidas'), -d.debtsMonth, 'out'],
            [T('Poupanças e metas'), -d.savedMonth, 'out'],
            [T('Já gastaste este mês'), -d.spentMonth, 'out'],
          ] : [
            [T('Tens agora nas contas'), d.base, 'in'],
            [T('Contas fixas e prestações até lá'), -d.fixed, 'out'],
            [T('Reservado para metas e grupos'), -d.reserves, 'out'],
          ]).filter(([, c], i) => i === 0 || Number(c) !== 0).map(([l, c, k], i) => <p key={String(l)} className={String(k)} style={{ '--i': i } as CSSProperties}><span>{String(l)}</span><b>{Number(c) >= 0 ? '+' : '−'}{money(Math.abs(Number(c)))}</b></p>)}
          <p className="sum" style={{ '--i': 5 } as CSSProperties}><span>{d.byBudget ? T('Livre até ao fim do mês') : `${T('Livre até')} ${when}`}</span><b>{money(d.byBudget ? Math.max(0, d.budget - d.spentMonth) : d.free)}</b></p>
          <p className="sum" style={{ '--i': 6 } as CSSProperties}><span>{T('A dividir por')} {d.byBudget ? d.daysMonth : d.days} {(d.byBudget ? d.daysMonth : d.days) === 1 ? T('dia') : T('dias')}</span><b>{money(d.perDay)}/{T('dia')}</b></p>
          <span className="lab-how-note"><Ic d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5" size={13} />{T('Atualiza sozinho sempre que registas uma despesa. Se hoje gastares menos, amanhã podes gastar um pouco mais.')}</span>
        </div></div>
      </>}
    </section>
  );
}
