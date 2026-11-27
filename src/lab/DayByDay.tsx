// LABORATÓRIO (só na preview): Planeamento com três vistas — Dia | Semana | Mês.
//   Dia    → "Quanto posso gastar hoje" (a casa deste número) + "E se gastar…?"
//   Semana → orçamento da semana, o que sai até domingo (só o total; a lista vive no Calendário), ritmo dos 7 dias e fecho de domingo
//   Mês    → o Planeamento que já existe (não muda)
import { useEffect, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { db } from '../db/app-db';
import type { Transaction } from '../db/database';
import { loadPlanInput } from '../core/planningData';
import { project, addDaysISO, type PlanEvent } from '../core/planning';
import { SpendToday, loadSpend, type SpendInfo } from './SpendToday';
import { formatMoney, parseMoneyToCents } from '../core/money';
import { moneyIn } from '../ui/formFields';
import { loadSettings } from '../core/settings';
import { CountMoney } from '../ui/CountMoney';
import { Ic } from '../ui/fx';
import { L } from '../i18n/phrases';

const T = L; // protótipo: textos só em português até ser aprovado
const QUICK = [1000, 2500, 5000, 10000, 20000];
const variable = (t: Transaction) => t.deletedAt === null && t.type === 'expense' && !t.transferId && !t.id.startsWith('tr-') && !t.recurringId;

/** "E se gastar…?": o efeito de um gasto hoje no valor por dia dos dias seguintes. */
function WhatIf({ d }: { d: SpendInfo }) {
  const [raw, setRaw] = useState('');
  const st = loadSettings(), money = (c: number) => formatMoney(c, st.currency, st.language);
  const x = parseMoneyToCents(raw) ?? 0;
  const left = d.byBudget ? Math.max(0, d.budget - d.spentMonth) : d.free;
  const daysAfter = Math.max(1, (d.byBudget ? d.daysMonth : d.days) - 1);
  const afterPerDay = Math.floor((left - d.spentToday - x) / daysAfter);
  const verdict = x <= 0 ? null : afterPerDay < 0 ? 'bad' : afterPerDay < d.perDay * 0.7 ? 'warn' : 'ok';
  return (<>
    <h3 className="lab-dd-h"><span>🤔</span>{T('E se gastar…?')}</h3>
    <div className="lab-dd-ask">
      <label className="lab-dd-in"><input inputMode="decimal" placeholder="0" value={raw} onChange={(e) => setRaw(moneyIn(e.target.value))} aria-label={T('Valor que queres gastar')} /><em>€</em></label>
      <div className="lab-dd-quick">{QUICK.map((c) => <button key={c} type="button" className={x === c ? 'on' : ''} onClick={() => setRaw(String(c / 100))}>{money(c)}</button>)}</div>
    </div>
    <div className={'lab-dd-res' + (verdict ? ' ' + verdict : '')} key={verdict ?? 'none'}>
      <div><small>{T('Por dia, agora')}</small><b>{money(Math.max(0, d.perDay))}<i>/{T('dia')}</i></b></div>
      <span className="lab-dd-arrow"><Ic d="M5 12h14M13 6l6 6-6 6" size={18} /></span>
      <div><small>{x > 0 ? T('Depois, por dia') : T('Escreve um valor')}</small><b>{x > 0 ? <CountMoney cents={Math.max(0, afterPerDay)} money={money} /> : '—'}<i>{x > 0 ? `/${T('dia')}` : ''}</i></b></div>
      {verdict && <p><span>{verdict === 'ok' ? '👍' : verdict === 'warn' ? '😬' : '✋'}</span>{verdict === 'ok' ? T('Cabe à vontade no teu mês.') : verdict === 'warn' ? `${T('Cabe, mas os próximos')} ${daysAfter} ${T('dias ficam mais apertados.')}` : T('Não cabe: ficavas sem orçamento até ao fim do mês. Tenta um valor mais baixo ou adia.')}</p>}
    </div>
  </>);
}

/** Semana (segunda a domingo): quanto podes gastar, o que sai, o ritmo e o fecho. */
function Week({ d, txs, events }: { d: SpendInfo; txs: Transaction[]; events: PlanEvent[] }) {
  const [saved, setSaved] = useState(false);
  const st = loadSettings(), money = (c: number) => formatMoney(c, st.currency, st.language);
  const today = new Date().toLocaleDateString('sv-SE'), dow = (new Date().getDay() + 6) % 7; // 0 = segunda
  const mon = addDaysISO(today, -dow), sun = addDaysISO(mon, 6);
  const week = Array.from({ length: 7 }, (_, i) => addDaysISO(mon, i));
  const spentBy = week.map((day) => (day > today ? null : txs.filter((t) => variable(t) && t.date === day).reduce((a, t) => a + t.amountCents, 0)));
  const spentWeek = spentBy.reduce<number>((a, c) => a + (c ?? 0), 0);
  // o que falta da semana: o valor por dia nos dias que faltam até domingo (hoje incluído, menos o que já gastaste hoje).
  // Assim nunca passa o que sobra do mês (é o mesmo valor por dia do "Dia").
  const leftWeek = d.perDay * (7 - dow) - d.spentToday, budget = spentWeek + Math.max(0, leftWeek), ratio = budget > 0 ? Math.min(1, spentWeek / budget) : 0;
  const due = events.filter((e) => e.kind !== 'estimate' && e.cents < 0 && e.date > today && e.date <= sun);
  const dueTotal = -due.reduce((a, e) => a + e.cents, 0);
  const maxBar = Math.max(d.perDay, ...spentBy.map((c) => c ?? 0), 1);
  const tone = leftWeek < 0 ? 'bad' : ratio > 0.8 ? 'warn' : 'good';
  const wd = (s: string) => new Date(s + 'T12:00:00').toLocaleDateString(st.language, { weekday: 'short' }).replace('.', '');
  const range = `${new Date(mon + 'T12:00:00').toLocaleDateString(st.language, { day: 'numeric', month: 'short' })} – ${new Date(sun + 'T12:00:00').toLocaleDateString(st.language, { day: 'numeric', month: 'short' })}`;
  return (<>
    <div className={'lab-wk ' + tone}>
      <div className="lab-wk-top"><div><small>{T('Esta semana podes gastar')} · {range}</small><b><CountMoney cents={Math.max(0, leftWeek)} money={money} /></b><span>{leftWeek < 0 ? `${T('Passaste')} ${money(-leftWeek)} ${T('do valor da semana')}` : `${T('Gastaste')} ${money(spentWeek)} ${T('de')} ${money(budget)}`}</span></div>
        <span className="lab-wk-emo">{tone === 'good' ? '😎' : tone === 'warn' ? '🤏' : '✋'}</span></div>
      <div className="lab-bar lab-wk-bar"><i style={{ width: `${ratio * 100}%` }} /></div>
    </div>
    <div className="lab-wk-due">
      <span className="lab-wk-due-ic">🔁</span>
      <div><b>{due.length ? `${T('Até domingo saem')} ${money(dueTotal)}` : T('Até domingo não sai nenhum pagamento')}</b><small>{due.length ? `${due.length} ${due.length === 1 ? T('pagamento marcado') : T('pagamentos marcados')} · ${T('já contados no valor da semana')}` : T('Só contam as tuas despesas do dia a dia.')}</small></div>
      <Link to="/calendario" className="lab-wk-link">{T('Ver no calendário')}<Ic d="M5 12h14M13 6l6 6-6 6" size={14} /></Link>
    </div>
    <h3 className="lab-dd-h"><span>📈</span>{T('O teu ritmo')}</h3>
    <div className="lab-dd-week">
      {week.map((day, i) => { const c = spentBy[i]; return <div key={day} className={'lab-dd-bar' + (c !== null && c > d.perDay ? ' over' : '') + (day === today ? ' today' : '') + (c === null ? ' future' : '')} style={{ '--h': `${c === null ? 0 : Math.max(4, (c / maxBar) * 100)}%`, '--i': i } as CSSProperties}>
        <span className="v">{c ? money(c).replace(/,00/, '') : ''}</span><i /><small>{day === today ? T('hoje') : wd(day)}</small></div>; })}
      <span className="lab-dd-line" style={{ bottom: `calc(22px + ${(d.perDay / maxBar) * 100}% * 0.78)` } as CSSProperties}><em>{money(d.perDay)}/{T('dia')}</em></span>
    </div>
    <div className={'lab-wk-close' + (saved ? ' done' : '')}>
      <span>🐷</span><div><b>{T('Fecho de domingo')}</b><small>{leftWeek > 0 ? `${T('Se continuares assim, sobram')} ${money(leftWeek)} ${T('esta semana. No domingo perguntamos se os queres pôr na poupança.')}` : T('Esta semana não deve sobrar nada. Não faz mal: a próxima começa do zero.')}</small></div>
      {leftWeek > 0 && <button type="button" onClick={() => setSaved(true)}>{saved ? '✓ ' + T('Exemplo') : T('Ver como fica')}</button>}
    </div>
  </>);
}

export function DayByDay() {
  const [tab, setTab] = useState<'day' | 'week' | 'month'>('day');
  const [d, setD] = useState<SpendInfo | null>(null), [txs, setTxs] = useState<Transaction[]>([]), [events, setEvents] = useState<PlanEvent[]>([]);
  useEffect(() => {
    loadSpend().then(setD).catch(() => {});
    loadPlanInput(db).then((inp) => { setTxs(inp.txs); setEvents(project(inp, inp.today, addDaysISO(inp.today, 8)).events); }).catch(() => {});
  }, []);
  const tabs = [['day', T('Dia')], ['week', T('Semana')], ['month', T('Mês')]] as const;
  return (
    <section className="lab-card lab-dd">
      <div className="sh-seg lab-pl-seg" role="tablist" style={{ '--n': 3, '--i': tabs.findIndex(([k]) => k === tab) } as CSSProperties}>
        {tabs.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      <div className="lab-pl-body" key={tab}>
        {tab === 'day' && <><SpendToday compactHow />{d && <WhatIf d={d} />}</>}
        {tab === 'week' && (d ? <Week d={d} txs={txs} events={events} /> : <div className="lab-card skel" />)}
        {tab === 'month' && <div className="lab-pl-month"><span>🗓️</span><b>{T('O Planeamento do próximo mês que já tens')}</b><small>{T('Fica exatamente como está: para onde vai o dinheiro, o que pesa mais e o que podes fazer.')}</small><Link to="/planeamento" className="lab-wk-link">{T('Abrir o Planeamento atual')}<Ic d="M5 12h14M13 6l6 6-6 6" size={14} /></Link></div>}
      </div>
    </section>
  );
}

/** Atalho opcional na página inicial: só uma linha que abre o Planeamento no "Dia" (não repete o cartão). */
export function HomeShortcut() {
  const [d, setD] = useState<SpendInfo | null>(null);
  useEffect(() => { loadSpend().then(setD).catch(() => {}); }, []);
  if (!d) return null;
  const st = loadSettings(), money = (c: number) => formatMoney(c, st.currency, st.language);
  return <Link to="/planeamento" className={'lab-short' + (d.leftToday < 0 ? ' bad' : '')}><span>{d.leftToday < 0 ? '✋' : '💸'}</span><span className="t">{d.leftToday < 0 ? T('Hoje já passaste o teu valor') : <>{T('Hoje ainda podes gastar')} <b>{money(Math.max(0, d.leftToday))}</b></>}</span><Ic d="M9 6l6 6-6 6" size={16} /></Link>;
}
