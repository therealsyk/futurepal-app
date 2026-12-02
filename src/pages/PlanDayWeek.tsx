// Planeamento › Dia e Semana (separadores Dia | Semana | Mês) e o atalho da página inicial.
// Mesma organização do Mês: resumo no topo, 4 indicadores e caixas lado a lado (uma por baixo da outra no telemóvel).
//   Dia    → quanto posso gastar hoje (a única casa deste número), o que já gastei hoje, o que costumo gastar neste dia
//            da semana, "E se gastar…?" e como fica amanhã.
//   Semana → quanto posso gastar até domingo, o ritmo, onde está a ir o dinheiro vs uma semana normal,
//            as últimas semanas e o fecho de domingo. (A lista de pagamentos vive no Calendário: aqui só o total.)
import { isSavingsAcc } from '../core/accKind';
import { PC_MOBILE } from '../core/uiMode';
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { db } from '../db/app-db';
import type { Account, Category, Transaction } from '../db/database';
import { loadPlanInput } from '../core/planningData';
import { project, summarize, daysBetween, lastDayOf, addDaysISO, type PlanEvent } from '../core/planning';
import { monthFree } from '../core/monthFree';
import { formatMoney, parseMoneyToCents } from '../core/money';
import { moneyIn } from '../ui/formFields';
import { loadSettings } from '../core/settings';
import { CountMoney } from '../ui/CountMoney';
import { CatIcon, catLabel, Ic } from '../ui/fx';
import { openTxForm } from '../ui/TxForm';
import { L } from '../i18n/phrases';
import { fill } from '../ui/AccountPlan';
import { NotEnough } from './Planning';

export interface SpendInfo {
  perDay: number; spentToday: number; leftToday: number; free: number; days: number; until: string; byIncome: boolean;
  usualDay: number; base: number; fixed: number; reserves: number;
  budget: number; spentMonth: number; byBudget: boolean; // orçamento do mês para o dia a dia e o já gasto
  income: number; fixedMonth: number; debtsMonth: number; savedMonth: number; daysMonth: number;
}
const isVar = (t: Transaction) => t.deletedAt === null && t.type === 'expense' && !t.transferId && !t.id.startsWith('tr-') && !t.recurringId;
// contas fixas (renda, luz, internet, seguros, subscrições, créditos…): já saem do mês antes do valor por dia,
// por isso não entram nos hábitos do dia a dia, no ritmo nem em "onde está a ir o dinheiro" (mesmo registadas à mão)
const FIXED = new Set(['catRent', 'catBills', 'catElectricity', 'catWater', 'catInternet', 'catTelephone', 'catInsurance', 'catCarInsurance', 'catSubscriptions', 'catEducation', 'catLoan']);
const dailyOf = (cats: Category[]) => { const fixed = new Set(cats.filter((c) => FIXED.has(c.nameKey ?? '')).map((c) => c.id)); return (t: Transaction) => isVar(t) && !fixed.has(t.categoryId); };
const isExp = (t: Transaction) => t.deletedAt === null && t.type === 'expense' && !t.transferId && !t.id.startsWith('tr-');

export async function loadSpend(): Promise<SpendInfo | null> {
  const inp = await loadPlanInput(db);
  const today = inp.today, [y, m] = today.split('-').map(Number);
  const proj = project(inp, today, lastDayOf(y, m));
  const s = summarize(proj);
  const eom = lastDayOf(y, m - 1);
  const until = s.nextIncome && s.nextIncome <= lastDayOf(y, m) ? s.nextIncome : eom;
  const fut = proj.points.filter((p) => p.date > today && p.date < until);
  const minSched = Math.min(s.base, ...fut.map((p) => p.scheduled ?? s.base));
  const reserves = proj.reserves.minimum + proj.reserves.goals + (proj.groups?.oweCents ?? 0);
  const free = minSched - reserves;
  const days = Math.max(1, daysBetween(today, until) + (until === eom ? 1 : 0));
  const spentToday = inp.txs.filter((t) => isExp(t) && t.date === today).reduce((a, t) => a + t.amountCents, 0);
  const byCash = Math.floor(Math.max(0, free + spentToday) / days);
  // orçamento do mês para o dia a dia: rendimento − fixas − reserva anual − prestações − poupanças/metas (o "livre por mês")
  const mf = monthFree(inp, true), budget = Math.max(0, mf.left + mf.daily);
  const monthStart = today.slice(0, 8) + '01', daysLeftMonth = daysBetween(today, eom) + 1;
  const spentMonth = inp.txs.filter((t) => isVar(t) && t.date >= monthStart && t.date < today).reduce((a, t) => a + t.amountCents, 0);
  const byBudget = mf.enough ? Math.floor(Math.max(0, budget - spentMonth) / daysLeftMonth) : Infinity;
  const perDay = Math.min(byCash, byBudget); // o mais prudente: nunca mais do que o dinheiro real nem do que o orçamento do mês
  return { perDay, spentToday, leftToday: perDay - spentToday, free, days, until, byIncome: until !== eom, usualDay: proj.estimate.dailyCents, base: s.base, fixed: s.base - minSched, reserves, budget, spentMonth, byBudget: byBudget <= byCash,
    income: mf.income, fixedMonth: mf.fixed + mf.reserve, debtsMonth: mf.debts, savedMonth: Math.max(0, mf.income - mf.fixed - mf.reserve - mf.debts - budget), daysMonth: daysLeftMonth };
}

/** O que está reservado e não deve contar como "ainda tenho": dinheiro guardado para metas, a reserva mínima
 *  escolhida no Planeamento e o que deves nos grupos. É o mesmo critério do Planeamento. */
export async function reservedNow(): Promise<{ total: number; goals: number; other: number }> {
  const inp = await loadPlanInput(db);
  const r = project(inp, inp.today, inp.today);
  const other = r.reserves.minimum + (r.groups?.oweCents ?? 0);
  return { total: r.reserves.goals + other, goals: r.reserves.goals, other };
}
export function useReserved(on: boolean) {
  const [v, setV] = useState<{ total: number; goals: number; other: number } | null>(null);
  useEffect(() => {
    if (!on) { setV(null); return; }
    const go = () => { reservedNow().then(setV).catch(() => {}); };
    go(); window.addEventListener('wallet:tx-saved', go); return () => window.removeEventListener('wallet:tx-saved', go);
  }, [on]);
  return v;
}

// ───────────────────────────────────────── peças partilhadas
const useMoney = () => { const st = loadSettings(); return { st, money: (c: number) => formatMoney(c, st.currency, st.language) }; };
const IC = {
  spent: 'M12 5v14M5 12l7 7 7-7', day: 'M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM12 7v5l3 2', free: 'M3 7a2 2 0 0 1 2-2h13v4M3 7v11a2 2 0 0 0 2 2h14a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1H5a2 2 0 0 1-2-2zM16 14.5h.01',
  cal: 'M5 5h14v15H5zM5 10h14M8 3v4M16 3v4', due: 'M7 7h12l-3-3M17 17H5l3 3', bulb: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z',
  chart: 'M4 19V9M10 19V5M16 19v-7M22 19H2', list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01', ok: 'M20 6 9 17l-5-5', warn: 'M12 8v5M12 16h.01M12 3l9 16H3z',
};
/** Indicador igual aos do Mês (pl3-metric). */
function Kpi({ i, icon, tone, title, value, money, ratio, chip, chipTone, sub, children, cls = '', info, pill }: { cls?: string; i: number; icon: string; tone: string; title: string; value?: number; money: (c: number) => string; ratio?: number; chip?: string; chipTone?: string; sub?: ReactNode; children?: ReactNode; info?: boolean; pill?: ReactNode }) {
  return (
    <section className={'mv-card pco-metric pl3-metric ' + tone + (cls ? ' ' + cls : '')} style={{ '--i': i } as CSSProperties}>
      <div className="pco-mhead"><span className="pco-mic"><Ic d={icon} size={18} /></span><h3>{title}</h3>{chip && <span className={'pco-delta pl3-delta pdw-chip ' + (chipTone ?? tone)}>{chip}</span>}{info && <span className="pl3-sinfo" tabIndex={0} aria-label={L('Estimativa a partir dos teus dados. Não é uma garantia.')}><Ic d="M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20zM12 16v-4M12 8h.01" size={15} /><span role="tooltip">{L('Estimativa a partir dos teus dados. Não é uma garantia.')}</span></span>}</div>
      {value !== undefined && <strong className="pco-value pl3-mval"><CountMoney cents={value} money={money} /></strong>}
      {children}
      {pill}
      {ratio !== undefined && <span className="pl3-mbar" aria-hidden="true"><i style={{ width: `${Math.max(0, Math.min(100, ratio * 100))}%` }} /></span>}
      {sub && <small className="pdw-ksub">{sub}</small>}
    </section>
  );
}
/** Linha de informação por baixo de um valor: ícone pequeno, texto suave e o número em destaque. */
function Info({ icon, children, muted }: { icon: string; children: ReactNode; muted?: ReactNode }) {
  return <span className="pdw-info"><Ic d={icon} size={13} /><span>{children}{muted && <small>{muted}</small>}</span></span>;
}
const HIST = 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2';
function Box({ icon, title, right, children, className = '', what }: { icon: string; title: string; right?: ReactNode; children: ReactNode; className?: string; what?: string }) {
  return <section className={'mv-card pl3-box pdw-box ' + className}><div className="pco-mhead"><span className="pco-mic"><Ic d={icon} size={18} /></span><h3>{title}</h3>{right}</div>{what && <p className="pdw-what">{what}</p>}{children}</section>;
}
/** "23 – 29 de novembro" ou "30 de novembro – 6 de dezembro" (datas por extenso, sem barras). */
export function weekRange(mon: Date, sun: Date, lang: string): string {
  if (mon.getMonth() === sun.getMonth()) return `${mon.getDate()} – ${sun.toLocaleDateString(lang, { day: 'numeric', month: 'long' })}`;
  return `${mon.toLocaleDateString(lang, { day: 'numeric', month: 'long' })} – ${sun.toLocaleDateString(lang, { day: 'numeric', month: 'long' })}`;
}
const pctTxt = (a: number, b: number) => (b > 0 ? Math.round(((a - b) / b) * 100) : null);
/** Sábado e domingo levam "ao"; os outros dias "à". */
const isAo = (iso: string) => [0, 6].includes(new Date(iso + 'T12:00:00').getDay());
const fillD = (s: string, d: string) => s.replace('{d}', d);
const wdName = (iso: string, lang: string, long = false) => new Date(iso + 'T12:00:00').toLocaleDateString(lang, { weekday: long ? 'long' : 'short' }).replace('.', '');

// ───────────────────────────────────────── DIA
const KIND: Record<string, { emoji: string; label: string }> = {
  salary: { emoji: '💼', label: 'Salário' }, income: { emoji: '💶', label: 'Entrada' }, recurring: { emoji: '🔁', label: 'Pagamento recorrente' },
  oneoff: { emoji: '📌', label: 'Despesa marcada' }, instalment: { emoji: '🏦', label: 'Prestação' }, transfer: { emoji: '↔️', label: 'Transferência' },
};
/** O cartão principal do Dia: anel com o que ainda podes gastar hoje e "Como calculamos?". */
export function SpendToday({ d }: { d: SpendInfo }) {
  const [open, setOpen] = useState(false);
  const { st, money } = useMoney();
  const when = new Date(d.until + 'T12:00:00').toLocaleDateString(st.language, { day: 'numeric', month: 'long' });
  const neg = d.free < 0, over = !neg && d.leftToday < 0;
  const ratio = d.perDay > 0 ? Math.max(0, Math.min(1, d.leftToday / d.perDay)) : 0;
  const tone = neg || over ? 'bad' : ratio < 0.35 ? 'warn' : 'good';
  const R = 52, C = 2 * Math.PI * R;
  return (
    <section className={'mv-card pdw-spend ' + tone}>
      <div className="pdw-spend-top">
        <div className="pdw-ring" aria-hidden="true">
          <svg viewBox="0 0 120 120"><circle cx="60" cy="60" r={R} className="bg" /><circle cx="60" cy="60" r={R} className="fg" style={{ strokeDasharray: C, strokeDashoffset: C * (1 - ratio) } as CSSProperties} /></svg>
          <span className="pdw-ring-emo">{neg ? '🧯' : over ? '✋' : ratio > 0.65 ? '😎' : ratio > 0.35 ? '🙂' : '🤏'}</span>
        </div>
        <div className="pdw-spend-main">
          <small>{neg ? L('Este mês já não há folga') : over ? L('Hoje já passaste o teu valor') : L('Hoje ainda podes gastar')}</small>
          <b className="pdw-big">{neg ? <CountMoney cents={d.free} money={money} /> : <CountMoney cents={Math.max(0, d.leftToday)} money={money} />}</b>
          <span className="pdw-spend-sub">{neg ? L('As contas fixas até ao salário já passam o que tens. Evita gastos que não sejam essenciais.')
            : over ? `${L('Gastaste')} ${money(d.spentToday)} ${L('de')} ${money(d.perDay)}. ${L('Amanhã o valor ajusta-se sozinho.')}`
            : null}</span>
          {!neg && !over && <span className="pdw-spend-chips pdw-wkchips"><span><Ic d={IC.day} size={13} /><b>{money(d.perDay)}</b> {L('por dia')}</span><span><Ic d={IC.spent} size={13} />{L('Já gastaste')} <b className={'pdw-heat ' + (d.perDay > 0 && d.spentToday >= d.perDay ? 'bad' : d.perDay > 0 && d.spentToday / d.perDay > 0.75 ? 'mid' : 'good')}>{money(d.spentToday)}</b> {L('de')} <b className="pdw-of">{money(d.perDay)}</b></span></span>}
        </div>
        <button type="button" className="pdw-how" onClick={() => setOpen(!open)} aria-expanded={open}>{L('Como calculamos?')}<Ic d="M6 9l6 6 6-6" size={15} /></button>
      </div>
      <div className={'pdw-how-body' + (open ? ' open' : '')}><div>
        {(d.byBudget ? [
          [L('Rendimento do mês'), d.income, 'in'], [L('Contas fixas e despesas anuais'), -d.fixedMonth, 'out'], [L('Prestações das dívidas'), -d.debtsMonth, 'out'],
          [L('Poupanças e metas'), -d.savedMonth, 'out'], [L('Já gastaste este mês'), -d.spentMonth, 'out'],
        ] : [[L('Tens agora nas contas'), d.base, 'in'], [L('Contas fixas e prestações até lá'), -d.fixed, 'out'], [L('Reservado para metas e grupos'), -d.reserves, 'out']])
          .filter(([, c], i) => i === 0 || Number(c) !== 0).map(([l, c, k], i) => <p key={String(l)} className={String(k)} style={{ '--i': i } as CSSProperties}><span>{String(l)}</span><b>{Number(c) >= 0 ? '+' : '−'}{money(Math.abs(Number(c)))}</b></p>)}
        <p className="sum" style={{ '--i': 5 } as CSSProperties}><span>{d.byBudget ? L('Livre até ao fim do mês') : `${L('Livre até')} ${when}`}</span><b>{money(d.byBudget ? Math.max(0, d.budget - d.spentMonth) : d.free)}</b></p>
        <p className="sum" style={{ '--i': 6 } as CSSProperties}><span>{L('A dividir por')} {d.byBudget ? d.daysMonth : d.days} {(d.byBudget ? d.daysMonth : d.days) === 1 ? L('dia') : L('dias')}</span><b>{money(d.perDay)}/{L('dia')}</b></p>
        <span className="pdw-how-note"><Ic d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5" size={13} />{L('Atualiza sozinho sempre que registas uma despesa. Se hoje gastares menos, amanhã podes gastar um pouco mais.')}</span>
      </div></div>
    </section>
  );
}

const QUICK = [1000, 2500, 5000, 10000, 20000];
function WhatIf({ d }: { d: SpendInfo }) {
  const [raw, setRaw] = useState('');
  const { money } = useMoney();
  const x = parseMoneyToCents(raw) ?? 0;
  const left = d.byBudget ? Math.max(0, d.budget - d.spentMonth) : d.free; // o que sobra do mês para o dia a dia
  const dow = (new Date().getDay() + 6) % 7, daysWeek = 7 - dow;
  const daysAfter = Math.max(1, (d.byBudget ? d.daysMonth : d.days) - 1);
  // o que fica em cada horizonte depois desta compra
  const rows = [
    { k: 'day', ic: '☀️', label: L('Hoje'), left: d.leftToday - x },
    { k: 'week', ic: '📅', label: L('Esta semana'), left: d.perDay * daysWeek - d.spentToday - x },
    { k: 'month', ic: '🗓️', label: L('Este mês'), left: left - d.spentToday - x },
  ];
  const afterPerDay = d.leftToday - x >= 0 ? d.perDay : Math.max(0, Math.floor((left - d.spentToday - x) / daysAfter));
  const fitsAll = rows.every((r) => r.left >= 0), fitsMonth = rows[2].left >= 0;
  const verdict = x <= 0 ? null : fitsAll ? 'ok' : fitsMonth ? 'warn' : 'bad';
  return (<>
    <p className="pdw-lead near">{L('Vais comprar alguma coisa? Escreve o valor e vê se cabe no teu dia, na tua semana e no teu mês.')}</p>
    <div className="pdw-dd-ask">
      <label className="pdw-dd-in"><input inputMode="decimal" placeholder="0" value={raw} onChange={(e) => setRaw(moneyIn(e.target.value))} aria-label={L('Valor que queres gastar')} /><em>€</em></label>
      <div className="pdw-dd-quick">{QUICK.map((c) => <button key={c} type="button" className={x === c ? 'on' : ''} onClick={() => setRaw(x === c ? '' : String(c / 100))}>{money(c)}</button>)}</div>
    </div>
    {x > 0 ? <div className={'pdw-wi ' + verdict} key={verdict + String(x)}>
      <p className="pdw-wi-h"><span>{verdict === 'ok' ? '👍' : verdict === 'warn' ? '😬' : '✋'}</span>{L('Se gastares')} <b>{money(x)}</b> {L('hoje')}:</p>
      <div className="pdw-wi-grid">{rows.map((r, i) => (
        <div key={r.k} className={'pdw-wi-cell ' + (r.left >= 0 ? 'fit' : 'no')} style={{ '--i': i } as CSSProperties}>
          <span className="top"><span>{r.ic}</span>{r.label}<i>{r.left >= 0 ? '✓' : '✗'}</i></span>
          <b>{r.left >= 0 ? money(r.left) : `−${money(-r.left)}`}</b>
          <small>{r.left >= 0 ? L('ainda ficas com') : L('falta')}</small>
        </div>))}</div>
      {!rows[0].left || rows[0].left < 0 ? <div className="pdw-wi-row"><span className="ic">📉</span><span className="t"><small>{L('Nos próximos')} {daysAfter} {daysAfter === 1 ? L('dia') : L('dias')}</small><b>{money(afterPerDay)}/{L('dia')}</b></span>
        <em className={afterPerDay < d.perDay ? 'down' : 'same'}>{afterPerDay < d.perDay ? `−${money(d.perDay - afterPerDay)}/${L('dia')}` : L('sem mudança')}</em></div> : null}
      <p className="pdw-wi-v">{verdict === 'ok' ? L('Cabe no teu dia: a semana e o mês não mudam.') : verdict === 'warn' ? L('Cabe no mês, mas tira aos próximos dias. Se puderes, espera uns dias.') : L('Não cabe no mês: ficavas sem orçamento até ao fim do mês. Tenta um valor mais baixo ou adia.')}</p>
    </div> : <div className="pdw-wi idle"><span>💡</span><p>{L('Hoje podes gastar')} <b>{money(Math.max(0, d.leftToday))}</b>. {L('Se gastares mais do que isso, a diferença sai dos próximos dias.')}</p></div>}
    <Link to="/planeamento?v=mes" className="pdw-simcta" onClick={() => { window.dispatchEvent(new CustomEvent('wallet:plan-sim', { detail: x })); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
      <span className="ic"><Ic d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4zM3 6h18M16 10a4 4 0 0 1-8 0" size={18} /></span>
      <span className="t"><b>{x > 0 ? L('Simular esta compra com mais detalhe') : L('Queres comprar algo maior?')}</b><small>{L('Prestações, data, categoria e conta: vê se cabe no teu orçamento e guarda para mais tarde.')}</small></span>
      <Ic d="M5 12h14M13 6l6 6-6 6" size={16} />
    </Link>
  </>);
}

/** Média do que se gasta num dia da semana (últimas 8 vezes), por categoria. */
function weekdayHabit(txs: Transaction[], day: string, daily: (t: Transaction) => boolean) {
  const dates = Array.from({ length: 8 }, (_, i) => addDaysISO(day, -7 * (i + 1)));
  const set = new Set(dates), byCat = new Map<string, number>();
  let total = 0;
  for (const t of txs) if (daily(t) && set.has(t.date)) { total += t.amountCents; byCat.set(t.categoryId, (byCat.get(t.categoryId) ?? 0) + t.amountCents); }
  return { avg: Math.round(total / 8), cats: [...byCat].map(([id, c]) => ({ id, cents: Math.round(c / 8) })).sort((a, b) => b.cents - a.cents).filter((c) => c.cents > 0).slice(0, 4) };
}

function DayView({ d, txs, cats, events }: { d: SpendInfo; txs: Transaction[]; cats: Category[]; events: PlanEvent[] }) {
  const { t } = useTranslation();
  const { st, money } = useMoney();
  const today = new Date().toLocaleDateString('sv-SE'), tomorrow = addDaysISO(today, 1);
  const cat = (id: string) => cats.find((c) => c.id === id);
  const todayTx = txs.filter((x) => isExp(x) && x.date === today).sort((a, b) => b.amountCents - a.amountCents);
  const dueToday = events.filter((e) => e.kind !== 'estimate' && e.date === today && e.cents < 0);
  const dueTomorrow = events.filter((e) => e.kind !== 'estimate' && e.date === tomorrow && e.cents < 0);
  const nextDue = events.filter((e) => e.kind !== 'estimate' && e.cents < 0 && e.date > tomorrow).sort((a, b) => a.date.localeCompare(b.date))[0];
  const daily = useMemo(() => dailyOf(cats), [cats]);
  const hab = useMemo(() => weekdayHabit(txs, today, daily), [txs, today, daily]);
  const habTom = useMemo(() => weekdayHabit(txs, tomorrow, daily), [txs, tomorrow, daily]);
  const spentDailyToday = txs.filter((x) => daily(x) && x.date === today).reduce((a, x) => a + x.amountCents, 0);
  const left = d.byBudget ? Math.max(0, d.budget - d.spentMonth) : d.free;
  const daysAfter = Math.max(1, (d.byBudget ? d.daysMonth : d.days) - 1);
  const tomorrowPerDay = Math.max(0, Math.floor((left - d.spentToday) / daysAfter));
  const yesterday = addDaysISO(today, -1), spentYest = txs.filter((x) => isExp(x) && x.date === yesterday).reduce((a, x) => a + x.amountCents, 0);
  const vsYest = pctTxt(d.spentToday, spentYest);
  const over = d.leftToday < 0, tone = d.free < 0 || over ? 'bad' : d.leftToday < d.perDay * 0.35 ? 'warn' : 'ok';
  const wd = wdName(today, st.language, true);
  return (<>
    <div className="pl3-row pl3-full"><SpendToday d={d} /></div>
    <div className="pl3-kpis">
      <Kpi i={0} icon={IC.spent} tone="exp" title={L('Já gastaste hoje')} value={d.spentToday} money={money} ratio={d.perDay > 0 ? d.spentToday / d.perDay : 0}
        chip={vsYest === null || vsYest === 0 ? undefined : `${vsYest > 0 ? '+' : ''}${vsYest}%`} chipTone={vsYest !== null && vsYest > 0 ? 'exp' : 'sav'}
        sub={<Info icon={HIST}>{spentYest ? <>{L('Ontem gastaste')} <b>{money(spentYest)}</b></> : L('Ontem não gastaste nada')}</Info>} />
      <Kpi i={1} icon={IC.day} tone="sav" title={L('Valor por dia')} value={d.perDay} money={money} ratio={d.usualDay > 0 ? Math.min(1, d.perDay / (d.usualDay * 2)) : 1}
        sub={<>{<Info icon={IC.cal}><b>{d.byBudget ? d.daysMonth : d.days}</b> {L('dias até ao fim do mês')}</Info>}{d.usualDay > 0 && <span className={'pdw-ktag ' + (d.perDay >= d.usualDay ? 'ok' : 'low')}>{d.perDay >= d.usualDay ? '✓ ' + L('Acima do teu ritmo') : '⚠ ' + L('Abaixo do teu ritmo')}</span>}</>} />
      <Kpi i={2} icon={IC.free} tone="inc" title={L('Livre até ao fim do mês')} value={left} money={money} ratio={d.budget > 0 ? left / d.budget : 0} sub={<Info icon={IC.free}>{L('de')} <b>{money(d.budget)}</b> {L('para o dia a dia este mês')}</Info>} />
      <Kpi i={3} icon={tone === 'ok' ? IC.ok : IC.warn} tone="" cls={'pl3-state ' + (tone === 'ok' ? 'ok' : tone === 'warn' ? 'meh' : 'tight')} title={L('Estado do dia')} money={money}
        info pill={<span className="pl3-statet2"><Ic d={tone === 'ok' ? 'M20 6 9 17l-5-5' : tone === 'warn' ? 'M5 12h14' : 'M12 5v14M5 12l7 7 7-7'} size={13} />{tone === 'ok' ? L('Estás dentro do teu valor de hoje.') : tone === 'warn' ? L('Já usaste quase todo o valor de hoje.') : over ? <>{L('Passaste')} <b>{money(-d.leftToday)}</b> {L('do valor de hoje.')}</> : L('As contas fixas já passam o que tens.')}</span>}>
        <strong className="pco-value pl3-statev"><span className="pl3-semo" aria-hidden="true">{tone === 'ok' ? '💪' : tone === 'warn' ? '🤏' : '✋'}</span>{tone === 'ok' ? L('Tudo bem') : tone === 'warn' ? L('Quase no limite') : L('Passaste')}</strong>
      </Kpi>
    </div>
    <div className="pl3-row pl3-row2 pdw-row">
      <Box icon={IC.list} title={L('Hoje')} right={<button type="button" className="pdw-add" onClick={() => openTxForm({ type: 'expense' })}><Ic d="M12 5v14M5 12h14" size={14} />{L('Registar')}</button>}>
        {todayTx.length === 0 && dueToday.length === 0 ? <p className="pdw-empty">☀️ {L('Ainda não registaste nada hoje.')}</p> : <ul className="pdw-list">
          {todayTx.slice(0, 6).map((x, i) => { const c = cat(x.categoryId); return <li key={x.id} style={{ '--i': i } as CSSProperties}><CatIcon cat={c ?? {}} size={30} /><span><b>{x.description || (c ? catLabel(t, c) : '')}</b><small>{c ? catLabel(t, c) : ''}{x.recurringId ? ' · ' + L('recorrente') : ''}</small></span><em className="out">−{money(x.amountCents)}</em></li>; })}
          {dueToday.map((e, i) => <li key={e.id} className="due" style={{ '--i': todayTx.length + i } as CSSProperties}><span className="pdw-dot">🔁</span><span><b>{e.label}</b><small>{L('Marcado para hoje')}</small></span><em className="out">−{money(-e.cents)}</em></li>)}
        </ul>}
      </Box>
      <Box icon="M12 3a9 9 0 1 0 9 9M12 7v5l3 2" title={L('E se gastar?')}><WhatIf d={d} /></Box>
    </div>
    <div className="pl3-row pl3-row2 pdw-row">
      <Box icon={IC.bulb} title={fillD(isAo(today) ? L('O que costumas gastar ao {d}') : L('O que costumas gastar à {d}'), wd)}>
        {hab.avg > 0 ? <>
          <div className="pdw-hab-top">
            <div><small>{L('Em média')}</small><b><CountMoney cents={hab.avg} money={money} /></b><span>{L('nas últimas 8 semanas')}</span></div>
            <div className={'pdw-hab-today ' + (spentDailyToday > hab.avg ? 'over' : 'ok')}><small>{L('Hoje vais em')}</small><b>{money(spentDailyToday)}</b>
              <span className="pdw-bar"><i style={{ width: `${Math.min(100, (spentDailyToday / hab.avg) * 100)}%` }} /></span></div>
          </div>
          <div className="pdw-hab-list">{hab.cats.map((c, i) => { const k = cat(c.id), share = Math.round((c.cents / hab.avg) * 100); return (
            <div key={c.id} className="pdw-hab-item" style={{ '--i': i, '--w': `${share}%` } as CSSProperties}>
              <CatIcon cat={k ?? {}} size={30} />
              <span className="n"><b>{k ? catLabel(t, k) : ''}</b><i /></span>
              <span className="v"><b>{money(c.cents)}</b><small>{share}%</small></span>
            </div>); })}</div>
          <p className={'pdw-foot pill ' + (hab.avg > d.perDay ? 'warn' : 'ok')} title={hab.avg > d.perDay ? L('Neste dia costumas gastar mais do que o teu valor por dia. Atenção às compras de hoje.') : L('O que costumas gastar neste dia cabe no teu valor por dia.')}>{hab.avg > d.perDay ? L('Acima do teu valor por dia') : L('Cabe no teu valor por dia')}</p>
          <span className="pdw-note2"><Ic d={'M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20zM12 16v-4M12 8h.01'} size={13} /><span><b>{L('Só despesas do dia a dia.')}</b> {L('Renda, contas e subscrições não entram, porque já saem do mês antes.')}</span></span>
        </> : <p className="pdw-empty">📊 {L('Com algumas semanas de registos, mostramos aqui o que costumas gastar neste dia.')}</p>}
      </Box>
      <Box icon={IC.cal} title={L('Amanhã')}>
        <div className="pdw-tom">
          <div><small>{L('Vais poder gastar')}</small><b><CountMoney cents={tomorrowPerDay} money={money} /></b>{tomorrowPerDay > d.perDay ? <span className="pdw-gain"><Ic d="M12 19V5M5 12l7-7 7 7" size={12} />+{money(tomorrowPerDay - d.perDay)} <em>{L('por teres gasto menos hoje')}</em></span> : <span>{L('Se não gastares mais hoje')}</span>}</div>
          {dueTomorrow.length > 0 ? <>
            <p className="pdw-tom-h">{L('Marcado para amanhã')}</p>
            <ul className="pdw-list">{dueTomorrow.map((e, n) => <li key={e.id} className="due" style={{ '--i': n } as CSSProperties}><span className="pdw-dot">{KIND[e.kind]?.emoji ?? '🔁'}</span><span><b>{e.label}</b><small>{L(KIND[e.kind]?.label ?? 'Pagamento recorrente')}</small></span><em className="out">−{money(-e.cents)}</em></li>)}</ul>
          </> : <p className="pdw-tom-none">{nextDue ? <>{L('Amanhã não há pagamentos. O próximo é')} <b>{nextDue.label}</b> {L('a')} {new Date(nextDue.date + 'T12:00:00').toLocaleDateString(st.language, { day: 'numeric', month: 'long' })} (<b>{money(-nextDue.cents)}</b>).</> : <>{L('Não há pagamentos marcados nos próximos dias.')}</>}</p>}
          <ul>
            {habTom.avg > 0 && <li className={'pdw-habt ' + (habTom.avg > tomorrowPerDay ? 'warn' : 'ok')} title={habTom.avg > tomorrowPerDay ? L('Mais do que vais poder gastar amanhã') : L('Cabe no que vais poder gastar amanhã')}>
              <span className="k"><small>{fillD(isAo(tomorrow) ? L('Ao {d} costumas gastar') : L('À {d} costumas gastar'), wdName(tomorrow, st.language, true))}</small></span>
              <b>{money(habTom.avg)}</b></li>}
          </ul>
        </div>
      </Box>
    </div>
  </>);
}

// ───────────────────────────────────────── SEMANA
/** Cartão principal da Semana (igual ao do Dia): anel, o que ainda podes gastar, os 7 dias (toca para ver cada um) e "Como calculamos?". */
function WeekCard({ spentBy, week, today, perDay, spentToday, leftWeek, budget, spentWeek, dueTotal }: { spentBy: Array<number | null>; week: string[]; today: string; perDay: number; spentToday: number; leftWeek: number; budget: number; spentWeek: number; dueTotal: number }) {
  const [open, setOpen] = useState(false), [pick, setPick] = useState(today);
  const { st, money } = useMoney();
  const ratio = budget > 0 ? Math.max(0, Math.min(1, leftWeek / budget)) : 0;
  const tone = leftWeek < 0 ? 'bad' : ratio < 0.25 ? 'warn' : 'good';
  const R = 52, C = 2 * Math.PI * R, daysLeft = week.filter((x) => x >= today).length;
  const pi = week.indexOf(pick), ps = spentBy[pi];
  return (
    <section className={'mv-card pdw-spend pdw-wkcard ' + tone}>
      <div className="pdw-spend-top">
        <div className="pdw-ring" aria-hidden="true">
          <svg viewBox="0 0 120 120"><circle cx="60" cy="60" r={R} className="bg" /><circle cx="60" cy="60" r={R} className="fg" style={{ strokeDasharray: C, strokeDashoffset: C * (1 - ratio) } as CSSProperties} /></svg>
          <span className="pdw-ring-emo">{tone === 'bad' ? '✋' : ratio > 0.6 ? '😎' : ratio > 0.25 ? '🙂' : '🤏'}</span>
        </div>
        <div className="pdw-spend-main">
          <small>{leftWeek < 0 ? L('Esta semana já passaste o valor') : L('Esta semana ainda podes gastar')}</small>
          <b className="pdw-big"><CountMoney cents={Math.abs(leftWeek)} money={money} /></b>
          <span className="pdw-spend-chips pdw-wkchips"><span><Ic d={IC.spent} size={13} />{L('Gastaste')} <b className={'pdw-heat ' + (budget > 0 && spentWeek >= budget ? 'bad' : budget > 0 && spentWeek / budget > 0.75 ? 'mid' : 'good')}>{money(spentWeek)}</b> {L('de')} <b className="pdw-of">{money(budget)}</b></span><span><Ic d={IC.cal} size={13} /><b>{daysLeft}</b> {daysLeft === 1 ? L('dia') : L('dias')} {L('até domingo')}</span></span>
        </div>
        <button type="button" className="pdw-how" onClick={() => setOpen(!open)} aria-expanded={open}>{L('Como calculamos?')}<Ic d="M6 9l6 6 6-6" size={15} /></button>
      </div>
      <div className="pdw-wkdays" role="tablist">{week.map((day, i) => { const c = spentBy[i], fut = c === null; return (
        <button key={day} type="button" role="tab" aria-selected={pick === day} className={'pdw-wkday' + (pick === day ? ' on' : '') + (day === today ? ' today' : '') + (fut ? ' fut' : c! > perDay ? ' over' : c! > 0 ? ' ok' : ' zero')} onClick={() => setPick(day)} style={{ '--i': i } as CSSProperties}>
          <small>{wdName(day, st.language).slice(0, 3)}</small><span className="dot">{fut ? '' : c! > perDay ? '!' : c! > 0 ? '✓' : '·'}</span>
        </button>); })}</div>
      {(() => { const fut = ps === null, over = !fut && ps! > perDay, r = fut ? 0 : Math.min(1, ps! / Math.max(1, perDay)); const name = pick === today ? L('Hoje') : wdName(pick, st.language, true); return (
        <div className={'pdw-wkpick ' + (fut ? 'fut' : over ? 'over' : 'ok')} key={pick}>
          <span className="emo">{fut ? '🗓️' : over ? '😬' : ps === 0 ? '🎉' : '👍'}</span>
          <div className="txt"><small>{name}{pick === today ? ` · ${wdName(pick, st.language, true)}` : ''}</small>
            <b>{fut ? `${L('Vais poder gastar cerca de')} ${money(perDay)}` : <>{L('Gastaste')} <em><CountMoney cents={ps!} money={money} /></em></>}</b>
            {!fut && <span className="pdw-bar"><i style={{ width: `${r * 100}%` }} /></span>}</div>
          <span className="tag">{fut ? L('Ainda não chegou') : over ? `+${money(ps! - perDay)} ${L('acima')}` : ps === 0 ? L('Nada gasto') : `${money(perDay - ps!)} ${L('abaixo do valor')}`}</span>
        </div>); })()}
      <div className={'pdw-how-body' + (open ? ' open' : '')}><div>
        <p className="in" style={{ '--i': 0 } as CSSProperties}><span>{L('Valor por dia')} × {daysLeft} {daysLeft === 1 ? L('dia') : L('dias')} ({L('hoje incluído')})</span><b>+{money(perDay * daysLeft)}</b></p>
        <p className="out" style={{ '--i': 1 } as CSSProperties}><span>{L('Já gastaste hoje')}</span><b>−{money(spentToday)}</b></p>
        <p className="sum" style={{ '--i': 2 } as CSSProperties}><span>{L('Ainda podes gastar até domingo')}</span><b>{money(leftWeek)}</b></p>
        <span className="pdw-how-note"><Ic d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5" size={13} />{dueTotal > 0 ? `${L('Os pagamentos marcados até domingo')} (${money(dueTotal)}) ${L('já estão descontados no valor por dia.')}` : L('O valor por dia já desconta as contas fixas, prestações, poupanças e metas do mês.')}</span>
      </div></div>
    </section>
  );
}

function WeekCardM({ spentBy, week, today, perDay, spentToday, leftWeek, budget, spentWeek, dueTotal }: { spentBy: Array<number | null>; week: string[]; today: string; perDay: number; spentToday: number; leftWeek: number; budget: number; spentWeek: number; dueTotal: number }) {
  const [open, setOpen] = useState(false), [pick, setPick] = useState(today);
  const { st, money } = useMoney();
  const used = budget > 0 ? Math.min(1, spentWeek / budget) : 0;
  const tone = leftWeek < 0 ? 'tight' : used > 0.8 ? 'meh' : 'ok';
  const daysLeft = week.filter((x) => x >= today).length, perLeft = Math.max(0, Math.floor(leftWeek / Math.max(1, daysLeft)));
  const pi = week.indexOf(pick), ps = spentBy[pi], fut = ps === null, over = !fut && ps! > perDay;
  return (
    <section className={'mv-card pl3-hero pdw-whero ' + tone}>
      <div className="pl3-hhead"><span className="pl3-hic"><Ic d={tone === 'ok' ? 'M20 6 9 17l-5-5' : 'M12 8v5M12 16h.01M12 3l9 16H3z'} size={16} /></span>
        <b>{tone === 'ok' ? L('Bom ritmo esta semana') : tone === 'meh' ? L('Quase no limite da semana') : L('Passaste o valor da semana')}</b>
        <span className="pdw-wemo" aria-hidden="true">{tone === 'ok' ? '😎' : tone === 'meh' ? '🤏' : '✋'}</span></div>
      <div className="pl3-hbig"><small>{leftWeek < 0 ? L('Passaste') : L('Ainda podes gastar')}</small><strong className={leftWeek < 0 ? 'fx-neg' : ''}><CountMoney cents={Math.abs(leftWeek)} money={money} /></strong></div>
      <span className={'pl3-hbar pdw-wbar ' + tone} aria-hidden="true"><i style={{ width: `${used * 100}%` }} /></span>
      <div className="pdw-wstats">
        <span style={{ '--i': 0 } as CSSProperties}><small>{L('Gastaste')}</small><b>{money(spentWeek)}</b><em>{L('de')} {money(budget)}</em></span>
        <span style={{ '--i': 1 } as CSSProperties}><small>{L('Por dia')}</small><b className="inc">{money(perLeft)}</b><em>{L('até domingo')}</em></span>
        <span style={{ '--i': 2 } as CSSProperties}><small>{L('Faltam')}</small><b>{daysLeft} {daysLeft === 1 ? L('dia') : L('dias')}</b><em>{L('hoje incluído')}</em></span>
      </div>
      <div className="pdw-wdays" role="tablist" aria-label={L('Dias da semana')}>{week.map((day, i) => { const c = spentBy[i], f = c === null; return (
        <button key={day} type="button" role="tab" aria-selected={pick === day} className={(pick === day ? 'on' : '') + (day === today ? ' today' : '') + (f ? ' fut' : c! > perDay ? ' over' : c! > 0 ? ' ok' : ' zero')} onClick={() => setPick(day)} style={{ '--i': i } as CSSProperties}>
          <small>{wdName(day, st.language).slice(0, 3)}</small><i>{f ? '' : c! > perDay ? '!' : c! > 0 ? '✓' : '·'}</i></button>); })}</div>
      <p className={'pdw-wpick ' + (fut ? 'fut' : over ? 'over' : 'ok')} key={pick}>
        <span>{fut ? '🗓️' : over ? '😬' : ps === 0 ? '🎉' : '👍'}</span>
        <span><b>{pick === today ? L('Hoje') : wdName(pick, st.language, true)}</b>{' · '}{fut ? `${L('vais poder gastar cerca de')} ${money(perDay)}` : ps === 0 ? L('nada gasto') : over ? `${L('gastaste')} ${money(ps!)} (+${money(ps! - perDay)})` : `${L('gastaste')} ${money(ps!)}`}</span>
      </p>
      <button type="button" className="pdw-how pdw-whow" onClick={() => setOpen(!open)} aria-expanded={open}>{L('Como calculamos?')}<Ic d="M6 9l6 6 6-6" size={15} /></button>
      <div className={'pdw-how-body' + (open ? ' open' : '')}><div>
        <p className="in" style={{ '--i': 0 } as CSSProperties}><span>{L('Valor por dia')} × {daysLeft} {daysLeft === 1 ? L('dia') : L('dias')}</span><b>+{money(perDay * daysLeft)}</b></p>
        <p className="out" style={{ '--i': 1 } as CSSProperties}><span>{L('Já gastaste hoje')}</span><b>−{money(spentToday)}</b></p>
        <p className="sum" style={{ '--i': 2 } as CSSProperties}><span>{L('Ainda podes gastar até domingo')}</span><b>{money(leftWeek)}</b></p>
        <span className="pdw-how-note"><Ic d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5" size={13} />{dueTotal > 0 ? `${L('Os pagamentos marcados até domingo')} (${money(dueTotal)}) ${L('já estão descontados no valor por dia.')}` : L('O valor por dia já desconta as contas fixas, prestações, poupanças e metas do mês.')}</span>
      </div></div>
    </section>
  );
}

function WeekView({ d, txs, cats, events, accs }: { d: SpendInfo; txs: Transaction[]; cats: Category[]; events: PlanEvent[]; accs: Account[] }) {
  const { t } = useTranslation();
  const [mTab, setMTab] = useState<'r' | 'c' | 'f'>('r'); // telemóvel: separadores
  const { st, money } = useMoney();
  const today = new Date().toLocaleDateString('sv-SE'), dow = (new Date().getDay() + 6) % 7; // 0 = segunda
  const mon = addDaysISO(today, -dow), sun = addDaysISO(mon, 6);
  const week = Array.from({ length: 7 }, (_, i) => addDaysISO(mon, i));
  const daily = useMemo(() => dailyOf(cats), [cats]);
  const sumRange = (a: string, b: string, pred = daily) => txs.filter((x) => pred(x) && x.date >= a && x.date <= b).reduce((s, x) => s + x.amountCents, 0);
  const spentBy = week.map((day) => (day > today ? null : sumRange(day, day)));
  const spentWeek = spentBy.reduce<number>((a, c) => a + (c ?? 0), 0);
  const leftWeek = d.perDay * (7 - dow) - d.spentToday, budget = spentWeek + Math.max(0, leftWeek), ratio = budget > 0 ? Math.min(1, spentWeek / budget) : 0;
  const perDayLeft = Math.max(0, Math.floor(leftWeek / Math.max(1, 7 - dow)));
  const lastSame = sumRange(addDaysISO(mon, -7), addDaysISO(today, -7));
  const vsLast = pctTxt(spentWeek, lastSame);
  const due = events.filter((e) => e.kind !== 'estimate' && e.cents < 0 && e.date > today && e.date <= sun);
  const dueTotal = 0 - due.reduce((a, e) => a + e.cents, 0);
  // últimas 6 semanas completas + a atual
  const weeks = Array.from({ length: 6 }, (_, i) => { const a = addDaysISO(mon, -7 * (6 - i)); return { a, cents: sumRange(a, addDaysISO(a, 6)) }; });
  const avgWeek = Math.round(weeks.reduce((a, w) => a + w.cents, 0) / Math.max(1, weeks.filter((w) => w.cents > 0).length || 1));
  const projected = spentWeek + Math.max(0, Math.min(leftWeek, Math.round((avgWeek / 7) * (6 - dow))));
  const maxW = Math.max(avgWeek, projected, ...weeks.map((w) => w.cents), 1);
  // onde está a ir o dinheiro: esta semana vs uma semana normal (média das 4 anteriores), por categoria
  const byCat = (a: string, b: string) => { const m = new Map<string, number>(); for (const x of txs) if (daily(x) && x.date >= a && x.date <= b) m.set(x.categoryId, (m.get(x.categoryId) ?? 0) + x.amountCents); return m; };
  const nowCat = byCat(mon, today), prevCat = byCat(addDaysISO(mon, -28), addDaysISO(mon, -1));
  const catRows = [...nowCat].map(([id, c]) => ({ id, c, usual: Math.round((prevCat.get(id) ?? 0) / 4) })).sort((a, b) => b.c - a.c).slice(0, 5);
  const maxCat = Math.max(1, ...catRows.map((r) => Math.max(r.c, r.usual)));
  const cat = (id: string) => cats.find((c) => c.id === id);
  const maxBar = Math.max(d.perDay, ...spentBy.map((c) => c ?? 0), 1);
  const tone = leftWeek < 0 ? 'bad' : ratio > 0.8 ? 'warn' : 'good';
  const saveTo = accs.find((a) => isSavingsAcc(a) && a.deletedAt === null);
  const leftover = Math.max(0, budget - projected);

  // ── telemóvel: o cartão da semana e o resto num só cartão com separadores (menos informação, mais fácil de ler)
  if (!PC_MOBILE) {
    const overN = spentBy.filter((c) => c !== null && c > d.perDay).length;
    const MT: Array<['r' | 'c' | 'f', string, string]> = [['r', L('O teu ritmo'), IC.chart], ['c', L('Onde vai'), IC.list], ['f', L('Domingo'), 'M19 7h-1V5a3 3 0 0 0-6 0v2H5v13h14zM14 5a1 1 0 0 1 2 0v2h-2z']];
    const mi = MT.findIndex((x) => x[0] === mTab);
    return (<>
      <WeekCardM spentBy={spentBy} week={week} today={today} perDay={d.perDay} spentToday={d.spentToday} leftWeek={leftWeek} budget={budget} spentWeek={spentWeek} dueTotal={dueTotal} />
      {dueTotal > 0 && <Link to="/calendario" className="pdw-mdue"><span className="ic"><Ic d={IC.due} size={15} /></span><span><b>{money(dueTotal)}</b> {L('saem até domingo')}<small>{due.length} {due.length === 1 ? L('pagamento marcado') : L('pagamentos marcados')} · {L('já contado no valor da semana')}</small></span><Ic d="M9 6l6 6-6 6" size={15} /></Link>}
      <section className="mv-card pl3-box pl3-tabcard pdw-mtabs">
        <div className={'pl3-tabs t' + mi} style={{ '--n': MT.length } as CSSProperties} role="tablist">
          <span className="pl3-tabpill" aria-hidden="true" />
          {MT.map(([k, l, ic]) => <button key={k} type="button" role="tab" aria-selected={mTab === k} className={mTab === k ? 'on' : ''} onClick={() => setMTab(k)}><Ic d={ic} size={15} />{l}</button>)}
        </div>
        <div key={mTab} className="pl3-tabpane">
          {mTab === 'r' && <>
            <div className="pdw-dd-week">
              {week.map((day, i) => { const c = spentBy[i]; return <div key={day} title={`${day === today ? L('hoje') : wdName(day, st.language)}: ${c === null ? '—' : money(c)}`} tabIndex={0} className={'pdw-dd-bar' + (c !== null && c > d.perDay ? ' over' : '') + (day === today ? ' today' : '') + (c === null ? ' future' : '')} style={{ '--h': `${c === null ? 0 : Math.max(4, (c / maxBar) * 100)}%`, '--i': i } as CSSProperties}>
                <span className="v">{c ? money(c).replace(/,\d\d/, '') : ''}</span><i /><small>{day === today ? L('hoje') : wdName(day, st.language).slice(0, 3)}</small></div>; })}
              <span className="pdw-dd-line" style={{ bottom: `calc(22px + ${(d.perDay / maxBar) * 100}% * 0.78)` } as CSSProperties}><em>{money(d.perDay)}/{L('dia')}</em></span>
            </div>
            <p className={'pdw-foot pill ' + (overN ? 'warn' : 'ok')}>{overN ? `${overN} ${overN === 1 ? L('dia acima do valor por dia') : L('dias acima do valor por dia')}` : L('Nenhum dia acima do valor por dia')}</p>
            {vsLast !== null && vsLast !== 0 && <p className={'pdw-foot pill ' + (vsLast > 0 ? 'warn' : 'ok')}>{vsLast > 0 ? `+${vsLast}%` : `${vsLast}%`} {L('do que na semana passada')}</p>}
          </>}
          {mTab === 'c' && (catRows.length === 0 ? <p className="pdw-empty">🌱 {L('Ainda não gastaste nada esta semana.')}</p> : <div className="pdw-cats">{catRows.slice(0, 4).map((r, i) => { const k = cat(r.id), diff = r.usual ? r.c - r.usual : 0; return (
            <div key={r.id} style={{ '--i': i } as CSSProperties}>
              <CatIcon cat={k ?? {}} size={30} />
              <div className="pdw-cbars"><span className="pdw-cname"><b>{k ? catLabel(t, k) : ''}</b><em className={diff > 0 ? 'up' : 'down'}>{r.usual ? (diff > 0 ? `+${money(diff)} ${L('do que o normal')}` : `−${money(-diff)} ${L('do que o normal')}`) : L('nova esta semana')}</em></span>
                <span className="pdw-cbar now"><i style={{ width: `${(r.c / maxCat) * 100}%` }} /></span></div>
              <b className="pdw-cval">{money(r.c)}</b>
            </div>); })}</div>)}
          {mTab === 'f' && <div className="pdw-close">
            <div className="pdw-close-in">
              <span className="pdw-close-emo">🐷</span>
              <div><small>{L('Se continuares assim, no domingo sobram')}</small><b><CountMoney cents={leftover} money={money} /></b>
                {leftover <= 0 && <p>{L('Esta semana não deve sobrar nada. Não faz mal: a próxima começa do zero.')}</p>}</div>
            </div>
            {leftover > 0 && <div className="pdw-close-acts">
              {saveTo ? <button type="button" className="pl3-cta" onClick={() => openTxForm({ type: 'expense', toAccount: saveTo.id, amountCents: Math.floor(leftover / 2 / 100) * 100, description: L('Poupança da semana') })}><Ic d="M12 5v14M5 12h14" size={15} /><span>{fill(L('Pôr {m} em {a}'), { m: money(Math.floor(leftover / 2 / 100) * 100), a: saveTo.name })}</span></button>
                : <Link className="pl3-cta" to="/metas"><Ic d="M12 5v14M5 12h14" size={15} /><span>{L('Criar uma meta para isto')}</span></Link>}
              {saveTo && <small>{L('Sugerimos metade, para ficares com folga até domingo.')}</small>}
            </div>}
          </div>}
        </div>
      </section>
    </>);
  }

  return (<>
    <div className="pl3-row pl3-full"><WeekCard spentBy={spentBy} week={week} today={today} perDay={d.perDay} spentToday={d.spentToday} leftWeek={leftWeek} budget={budget} spentWeek={spentWeek} dueTotal={dueTotal} /></div>
    <div className="pl3-kpis">
      <Kpi i={0} icon={IC.spent} tone="exp" title={L('Já gastaste esta semana')} value={spentWeek} money={money} ratio={ratio}
        chip={vsLast === null || vsLast === 0 ? undefined : `${vsLast > 0 ? '+' : ''}${vsLast}%`} chipTone={vsLast !== null && vsLast > 0 ? 'exp' : 'sav'}
        sub={<Info icon={HIST}>{lastSame ? <>{L('Semana passada, até')} {wdName(today, st.language, true)}: <b>{money(lastSame)}</b></> : L('Na semana passada não gastaste nada até hoje')}</Info>} />
      <Kpi i={1} icon={IC.day} tone="sav" title={L('Por dia até domingo')} value={perDayLeft} money={money} ratio={d.perDay > 0 ? Math.min(1, perDayLeft / d.perDay) : 0} sub={<Info icon={IC.cal}><b>{7 - dow} {7 - dow === 1 ? L('dia') : L('dias')}</b> {L('até domingo')}<small>{L('hoje incluído')}</small></Info>} />
      <Kpi i={2} icon={IC.due} tone="inc" title={L('Até domingo saem')} value={dueTotal} money={money} sub={<><Info icon={IC.due} muted={due.length ? L('já contado no valor da semana') : undefined}>{due.length ? <><b>{due.length} {due.length === 1 ? L('pagamento marcado') : L('pagamentos marcados')}</b></> : L('Nenhum pagamento marcado')}</Info>
        <Link to="/calendario" className="pdw-link">{L('Ver no calendário')}<Ic d="M5 12h14M13 6l6 6-6 6" size={14} /></Link></>} />
      <Kpi i={3} icon={tone === 'good' ? IC.ok : IC.warn} tone="" cls={'pl3-state ' + (tone === 'good' ? 'ok' : tone === 'warn' ? 'meh' : 'tight')} title={L('Estado da semana')} money={money}
        info pill={<span className="pl3-statet2"><Ic d={tone === 'good' ? 'M20 6 9 17l-5-5' : tone === 'warn' ? 'M5 12h14' : 'M12 5v14M5 12l7 7 7-7'} size={13} />{tone === 'good' ? L('Vais a um bom ritmo.') : tone === 'warn' ? L('Já usaste mais de 80% do valor da semana.') : L('Passaste o valor da semana. A próxima começa do zero.')}</span>}>
        <strong className="pco-value pl3-statev"><span className="pl3-semo" aria-hidden="true">{tone === 'good' ? '💪' : tone === 'warn' ? '🤏' : '✋'}</span>{tone === 'good' ? L('Bom ritmo') : tone === 'warn' ? L('Quase no limite') : L('Passaste')}</strong>
      </Kpi>
    </div>
    <div className="pl3-row pl3-row2 pdw-row">
      <Box icon={IC.chart} title={L('O teu ritmo')} what={L('Quanto gastaste em cada semana. A linha é a tua média e a barra clara mostra onde vais acabar esta semana.')}>
        <div className="pdw-dd-week">
          {week.map((day, i) => { const c = spentBy[i]; return <div key={day} className={'pdw-dd-bar' + (c !== null && c > d.perDay ? ' over' : '') + (day === today ? ' today' : '') + (c === null ? ' future' : '')} style={{ '--h': `${c === null ? 0 : Math.max(4, (c / maxBar) * 100)}%`, '--i': i } as CSSProperties}>
            <span className="v">{c ? money(c).replace(/,00/, '') : ''}</span><i /><small>{day === today ? L('hoje') : wdName(day, st.language)}</small></div>; })}
          <span className="pdw-dd-line" style={{ bottom: `calc(22px + ${(d.perDay / maxBar) * 100}% * 0.78)` } as CSSProperties}><em>{money(d.perDay)}/{L('dia')}</em></span>
        </div>
        {(() => { const n = spentBy.filter((c) => c !== null && c > d.perDay).length; return <p className={'pdw-foot pill ' + (n ? 'warn' : 'ok')}>{n ? `${n} ${n === 1 ? L('dia acima do valor por dia') : L('dias acima do valor por dia')}` : L('Nenhum dia acima do valor por dia')}</p>; })()}
      </Box>
      <Box icon={IC.list} title={L('Onde está a ir o dinheiro')} right={<small className="pdw-legend"><i className="now" />{L('esta semana')} <i className="usual" />{L('semana normal')}</small>}>
        {catRows.length === 0 ? <p className="pdw-empty">🌱 {L('Ainda não gastaste nada esta semana.')}</p> : <div className="pdw-cats">{catRows.map((r, i) => { const k = cat(r.id), diff = r.usual ? r.c - r.usual : 0; return (
          <div key={r.id} style={{ '--i': i } as CSSProperties}>
            <CatIcon cat={k ?? {}} size={30} />
            <div className="pdw-cbars"><span className="pdw-cname"><b>{k ? catLabel(t, k) : ''}</b><em className={diff > 0 ? 'up' : 'down'} title={r.usual ? `${L('Esta semana')}: ${money(r.c)} · ${L('Numa semana normal')}: ${money(r.usual)}` : undefined}>{r.usual ? (diff > 0 ? `+${money(diff)} ${L('do que o normal')}` : `−${money(-diff)} ${L('do que o normal')}`) : L('nova esta semana')}</em></span>
              <span className="pdw-cbar now"><i style={{ width: `${(r.c / maxCat) * 100}%` }} /></span><span className="pdw-cbar usual"><i style={{ width: `${(r.usual / maxCat) * 100}%` }} /></span></div>
            <b className="pdw-cval">{money(r.c)}</b>
          </div>); })}</div>}
      </Box>
    </div>
    <div className="pl3-row pl3-row2 pdw-row">
      <Box icon={IC.chart} title={L('Últimas semanas')} what={L('Quanto gastaste em cada semana. A linha é a tua média e a barra clara mostra onde vais acabar esta semana.')}>
        <p className="pdw-avgleg"><i aria-hidden="true" />{L('média')} <b>{money(avgWeek).replace(/,\d\d/, '')}</b></p>
        <div className="pdw-weeks">
          {weeks.map((w, i) => <div key={w.a} title={`${new Date(w.a + 'T12:00:00').toLocaleDateString(st.language, { day: 'numeric', month: 'short' })}: ${money(w.cents)}`} tabIndex={0} style={{ '--h': `${(w.cents / maxW) * 100}%`, '--i': i } as CSSProperties}><span className="v">{w.cents ? money(w.cents).replace(/,\d\d/, '') : ''}</span><i /><small>{new Date(w.a + 'T12:00:00').toLocaleDateString(st.language, { day: 'numeric', month: 'short' })}</small></div>)}
          <div className="cur" style={{ '--h': `${(spentWeek / maxW) * 100}%`, '--p': `${(projected / maxW) * 100}%`, '--i': 6 } as CSSProperties}><span className="v">{money(spentWeek).replace(/,\d\d/, '')}</span><i /><b className="proj" /><small>{L('esta')}</small></div>
          <span className="pdw-dd-line avg" style={{ bottom: `calc(22px + ${(avgWeek / maxW) * 100}% * 0.78)` } as CSSProperties} />
        </div>
        <p className={'pdw-foot pill ' + (projected <= avgWeek ? 'ok' : 'warn')} title={`${L('A este ritmo, acabas a semana em')} ${money(projected)}, ${projected <= avgWeek ? L('abaixo da tua média.') : L('acima da tua média.')}`}>{L('A este ritmo')}: <b>{money(projected)}</b> · {projected <= avgWeek ? L('abaixo da média') : L('acima da média')}</p>
      </Box>
      <Box icon="M19 7h-1V5a3 3 0 0 0-6 0v2H5v13h14zM14 5a1 1 0 0 1 2 0v2h-2z" title={L('Fecho de domingo')} className="pdw-close">
        <div className="pdw-close-in">
          <span className="pdw-close-emo">🐷</span>
          <div><small>{L('Se continuares assim, no domingo sobram')}</small><b><CountMoney cents={leftover} money={money} /></b>
            {leftover <= 0 && <p>{L('Esta semana não deve sobrar nada. Não faz mal: a próxima começa do zero.')}</p>}</div>
        </div>
        {leftover > 0 && <div className="pdw-close-acts">
          <div className="pdw-sugg"><span className="ic"><Ic d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z" size={16} /></span><span><b>{L('Sugestão')}</b>{L('Põe já de lado uma parte: o que não está à vista não se gasta.')}</span></div>
          {saveTo ? <button type="button" className="pl3-cta" onClick={() => openTxForm({ type: 'expense', toAccount: saveTo.id, amountCents: Math.floor(leftover / 2 / 100) * 100, description: L('Poupança da semana') })}><Ic d="M12 5v14M5 12h14" size={15} /><span>{fill(L('Pôr {m} em {a}'), { m: money(Math.floor(leftover / 2 / 100) * 100), a: saveTo.name })}</span></button>
            : <Link className="pl3-cta" to="/metas"><Ic d="M12 5v14M5 12h14" size={15} /><span>{L('Criar uma meta para isto')}</span></Link>}
          {saveTo && <small>{L('Sugerimos metade, para ficares com folga até domingo.')}</small>}
        </div>}
      </Box>
    </div>
  </>);
}

// ───────────────────────────────────────── entrada
export function PlanDayWeek({ view }: { view: 'day' | 'week' }) {
  const [d, setD] = useState<SpendInfo | null>(null), [txs, setTxs] = useState<Transaction[]>([]), [events, setEvents] = useState<PlanEvent[]>([]), [cats, setCats] = useState<Category[]>([]), [accs, setAccs] = useState<Account[]>([]), [steps, setSteps] = useState({ income: false, spend: false, recurring: false, goal: false });
  useEffect(() => {
    const go = () => {
      loadSpend().then(setD).catch(() => {});
      loadPlanInput(db).then((inp) => { setTxs(inp.txs.filter((x) => x.deletedAt === null)); setAccs(inp.accounts); setSteps({ income: false, spend: inp.txs.some((x) => x.deletedAt === null && x.type === 'expense'), recurring: inp.recurrings.some((x) => x.type === 'expense'), goal: inp.goals.length > 0 }); setEvents(project(inp, inp.today, addDaysISO(inp.today, 8)).events); }).catch(() => {});
      db.categories.toArray().then((c) => setCats(c.filter((x) => x.deletedAt === null))).catch(() => {});
    };
    go(); window.addEventListener('wallet:tx-saved', go); return () => window.removeEventListener('wallet:tx-saved', go);
  }, []);
  if (!d) return <div className="pdw-skel mv-card" />;
  const enough = d.income > 0 && (d.fixedMonth > 0 || d.usualDay > 0);
  if (view === 'week' && !enough) return <div className="pdw-view" key={view}><NotEnough steps={{ ...steps, income: d.income > 0 }} /></div>;
  return <div className="pdw-view" key={view}>{view === 'day' ? <DayView d={d} txs={txs} cats={cats} events={events} /> : <WeekView d={d} txs={txs} cats={cats} events={events} accs={accs} />}</div>;
}

/** Atalho na página inicial (PC: caixa "Ainda tenho"; telemóvel: cartão "Ainda tens para gastar"): leva ao Planeamento › Dia,
 *  onde está explicado quanto se pode gastar por dia e porquê. Não repete o valor da caixa. */
export function TodayChip({ compact, mini }: { compact?: boolean; mini?: boolean } = {}) {
  if (mini) return <DayMini />;
  return <Link to="/planeamento?v=semana" onClick={(e) => e.stopPropagation()} className={'pdw-short' + (compact ? ' pco-today' : '')}><span>🧭</span><span className="t"><b>{L('Quanto posso gastar por dia?')}</b><small>{L('Vê no planeamento do dia como chegamos a este valor')}</small></span><Ic d="M9 6l6 6-6 6" size={16} /></Link>;
}

/** Pastilha pequena dentro de "Ainda tenho": convida a ver quanto se pode gastar por dia (leva ao Planeamento › Dia). */
function DayMini() {
  return <Link to="/planeamento?v=semana" onClick={(e) => e.stopPropagation()} className="pco-daymini" title={L('Quanto posso gastar por dia?')}>
    <span className="ic">🧭</span><span className="tx"><small>{L('Toca para ver')}</small><b>{L('quanto gastar por dia')}</b></span><Ic d="M5 12h14M13 6l6 6-6 6" size={12} />
  </Link>;
}
