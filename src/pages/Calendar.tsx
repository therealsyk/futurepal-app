import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { db } from '../db/app-db';
import { dailyTotals, buildCalendarGrid, weekdayLabels } from '../core/finance';
import { formatMoney } from '../core/money';
import { loadSettings } from '../core/settings';
import { PageHead } from '../ui/fx';
import { PeriodFilter, initialPeriod, periodRange, type Period } from '../ui/PeriodFilter';
import { L } from '../i18n/phrases';
import { Metric } from './PcOverview';
import { previousRange } from '../ui/PeriodFilter';
import { useIsMobile } from '../ui/useIsMobile';
import { Sponsored } from '../ui/Sponsored';
import { loadPlanInput } from '../core/planningData';
import { project, lastDayOf, type Projection, type PlanEvent } from '../core/planning';
import { Ic, CatIcon, catLabel } from '../ui/fx';
import type { Category, Transaction } from '../db/database';
import { useNavigate } from 'react-router-dom';
import { SoftNote } from '../ui/SoftNote';
import { PC_MOBILE } from '../core/uiMode';

// dias que ainda não chegaram: o que vai entrar e sair (salário, recorrentes, prestações…) e o saldo previsto
const KIND: Record<string, { emoji: string; label: string }> = {
  salary: { emoji: '💼', label: 'Salário' }, income: { emoji: '💶', label: 'Entrada' }, recurring: { emoji: '🔁', label: 'Pagamento recorrente' },
  oneoff: { emoji: '📌', label: 'Despesa marcada' }, instalment: { emoji: '🏦', label: 'Prestação' }, transfer: { emoji: '↔️', label: 'Transferência' },
};

// SPEC §6.5: grelha por dia com o gasto sob o número; clicar abre o detalhe do dia.
/** "November 1st" em inglês (com st/nd/rd/th); nas outras línguas, o formato normal ("1 de novembro"). */
function dayLong(iso: string, lang: string): string {
  const d = new Date(iso + 'T00:00:00');
  if (!lang.startsWith('en')) return d.toLocaleDateString(lang, { day: 'numeric', month: 'long' });
  const n = d.getDate(), suf = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
  return `${d.toLocaleDateString(lang, { month: 'long' })} ${n}${suf}`;
}

export default function Calendar() {
  const { t } = useTranslation();
  const now = new Date();
  const [per, setPer] = useState<Period>(() => initialPeriod(now));
  const ranged = per.mode === 'range';
  const range = periodRange(per);
  // mês ou ano; com um filtro de datas mostra o mês em que o período acaba (os dias fora do período ficam apagados)
  const calYear = ranged ? +range.to.slice(0, 4) : per.y;
  const calMonth = ranged ? +range.to.slice(5, 7) : per.m + 1;
  const period: 'month' | 'year' = per.mode === 'year' ? 'year' : 'month';
  const [totals, setTotals] = useState<Record<string, number>>({});
  const [proj, setProj] = useState<Projection | null>(null), [sel, setSel] = useState<string | null>(null);
  const [dayTx, setDayTx] = useState<Transaction[]>([]), [cats, setCats] = useState<Category[]>([]);
  useEffect(() => { db.categories.toArray().then((c) => setCats(c.filter((x) => x.deletedAt === null))).catch(() => {}); }, []);
  useEffect(() => { if (!sel) { setDayTx([]); return; } db.transactions.where('date').equals(sel).toArray().then((x) => setDayTx(x.filter((t) => t.deletedAt === null).sort((a, b) => b.amountCents - a.amountCents))).catch(() => {}); }, [sel]);
  useEffect(() => { loadPlanInput(db).then((inp) => { const [y, m] = inp.today.split('-').map(Number); setProj(project(inp, inp.today, lastDayOf(y, m + 1))); }).catch(() => {}); }, []);
  const settings = loadSettings();
  const isMobile = useIsMobile();
  const goDay = useNavigate(); // APK: tocar num dia abre as transações desse dia (como na versão anterior)
  const [marks, setMarks] = useState<{ inn: Set<string>; rec: Set<string> }>({ inn: new Set(), rec: new Set() });
  const [hintOff, setHintOff] = useState(() => { try { return localStorage.getItem('wallet.calHintOff') === '1'; } catch { return false; } });

  const fromYear = ranged ? +range.from.slice(0, 4) : calYear;
  useEffect(() => {
    (async () => {
      const out: Record<string, number> = {};
      for (let y = fromYear - 1; y <= calYear; y++) Object.assign(out, await dailyTotals(db, y));
      setTotals(out);
    })().catch(() => setTotals({}));
  }, [calYear, fromYear]);

  const monthNames = t('calendar.monthNames', { returnObjects: true }) as string[];
  const grid = buildCalendarGrid(calYear, calMonth, settings.firstDayOfWeek);
  const iso = (day: number) => `${calYear}-${String(calMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const isToday = (day: number) => calYear === now.getFullYear() && calMonth === now.getMonth() + 1 && day === now.getDate();
  const money = (c: number) => formatMoney(c, settings.currency, settings.language);
  // No telemóvel os quadrados são pequenos: o valor do dia aparece arredondado ao euro (ex.: 650 €).
  const dayMoney = (c: number) => (isMobile
    ? new Intl.NumberFormat(settings.language, { style: 'currency', currency: settings.currency, maximumFractionDigits: 0 }).format(Math.round(c / 100))
    : money(c));

  const prefix = `${calYear}-${String(calMonth).padStart(2, '0')}`;
  useEffect(() => {
    db.transactions.where('date').between(prefix + '-01', prefix + '-31', true, true).toArray().then((x) => {
      const live = x.filter((t) => t.deletedAt === null && !t.transferId);
      setMarks({ inn: new Set(live.filter((t) => t.type === 'income').map((t) => t.date)), rec: new Set(live.filter((t) => t.type === 'expense' && t.recurringId).map((t) => t.date)) });
    }).catch(() => {});
  }, [prefix]);
  const monthValues = Object.entries(totals).filter(([d]) => d.startsWith(prefix));
  const monthTotal = monthValues.reduce((s, [, v]) => s + v, 0);
  const yearTotal = Object.entries(totals).filter(([d]) => d.startsWith(String(calYear))).reduce((a, [, v]) => a + v, 0);
  const rangeTotal = Object.entries(totals).filter(([d]) => d >= range.from && d <= range.to).reduce((a, [, v]) => a + v, 0);
  // comparações (como no Resumo): mês vs mês anterior, ano vs ano anterior, período vs período anterior
  const sumBetween = (f: string, to: string) => Object.entries(totals).filter(([d]) => d >= f && d <= to).reduce((a, [, v]) => a + v, 0);
  const pm = new Date(calYear, calMonth - 2, 1);
  const pmKey = `${pm.getFullYear()}-${String(pm.getMonth() + 1).padStart(2, '0')}`;
  const prevMonthTotal = sumBetween(pmKey + '-01', pmKey + '-31');
  const prevYearTotal = sumBetween(`${calYear - 1}-01-01`, `${calYear - 1}-12-31`);
  const pr = previousRange(per);
  const prevRangeTotal = sumBetween(pr.from, pr.to);
  // média por mês do ano anterior (só meses com gastos), para a comparação na vista anual
  const prevMonths = Array.from({ length: 12 }, (_, i) => sumBetween(`${calYear - 1}-${String(i + 1).padStart(2, '0')}-01`, `${calYear - 1}-${String(i + 1).padStart(2, '0')}-31`));
  const prevAvg = prevMonths.filter((v) => v > 0).length ? prevMonths.reduce((x, y) => x + y, 0) / prevMonths.filter((v) => v > 0).length : 0;
  const dl = (n: number, b: number) => (b === 0 ? null : (n - b) / b);
  const vs = t('pco.vs');
  const prevMonthName = pm.toLocaleDateString(settings.language, { month: 'long' });
  const IC_SPENT = 'M12 5v14M5 12l7 7 7-7', IC_CAL = 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4', IC_TOP = 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z';
  // futuro (a partir de amanhã): eventos e saldo previsto por dia
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const point = (d: string) => proj?.points.find((x) => x.date === d) ?? null;
  const evs = (d: string): PlanEvent[] => (point(d)?.events ?? []).filter((e) => e.kind !== 'estimate');
  const futureEv = (proj?.events ?? []).filter((e) => e.kind !== 'estimate' && e.date > todayIso && e.date.startsWith(prefix));
  const willOut = -futureEv.filter((e) => e.cents < 0).reduce((a, e) => a + e.cents, 0), willIn = futureEv.filter((e) => e.cents > 0).reduce((a, e) => a + e.cents, 0);
  const hasFuture = !!proj && prefix >= todayIso.slice(0, 7) && lastDayOf(calYear, calMonth - 1) > todayIso;
  const selEv = sel ? evs(sel) : [], selPt = sel ? point(sel) : null;
  const outOfRange = (d: string) => ranged && (d < range.from || d > range.to);
  const best = monthValues.sort((a, b) => b[1] - a[1])[0];
  const max = Math.max(1, ...monthValues.map(([, v]) => v));
  const weekdays = isMobile
    ? Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 7 + ((settings.firstDayOfWeek + i) % 7)).toLocaleDateString(settings.language, { weekday: 'narrow' }))
    : weekdayLabels(settings.language, settings.firstDayOfWeek);

  // Vista de ano: cada mês com o total e um mini-calendário colorido pelo gasto de cada dia.
  const yearMonths = Array.from({ length: 12 }, (_, i) => {
    const p = `${calYear}-${String(i + 1).padStart(2, '0')}`;
    const vals = Object.entries(totals).filter(([d]) => d.startsWith(p));
    return { i, total: vals.reduce((a, [, v]) => a + v, 0), grid: buildCalendarGrid(calYear, i + 1, settings.firstDayOfWeek) };
  });
  const yearMax = Math.max(1, ...Object.values(totals));
  const topMonth = [...yearMonths].sort((a, b) => b.total - a.total)[0];
  const monthsWithSpend = yearMonths.filter((m) => m.total > 0).length;
  const openMonth = (m: number) => setPer({ ...per, mode: 'month', y: calYear, m: m - 1 });

  return (
    <div className="fx-page">
      <PageHead title={t('calendar.title')}>
        <PeriodFilter value={per} onChange={setPer} />
      </PageHead>
      {period === 'year' ? (
        <div className="fx-grid2 wide">
          <div className="cal-year">
            {yearMonths.map((m) => (
              <button type="button" key={m.i} className={'fx-card cal-ym' + (calYear === now.getFullYear() && m.i === now.getMonth() ? ' now' : '')}
                onClick={() => openMonth(m.i + 1)} aria-label={`${monthNames[m.i]} ${calYear}: ${money(m.total)}`}>
                <div className="cal-ym-head"><b>{monthNames[m.i]}</b><span className="fx-num">{m.total > 0 ? money(m.total) : '—'}</span></div>
                <div className="cal-ym-grid" aria-hidden="true">
                  {m.grid.map((day, idx) => {
                    if (day === 0) return <i key={'b' + idx} className="blank" />;
                    const v = totals[`${calYear}-${String(m.i + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`] ?? 0;
                    return <i key={day} style={v > 0 ? { background: `color-mix(in srgb, var(--accent) ${20 + Math.round((v / yearMax) * 70)}%, var(--card-2))` } : undefined} />;
                  })}
                </div>
              </button>
            ))}
          </div>
          <div className="fx-col">
            <Metric icon={IC_SPENT} tone="exp" title={t('calendar.yearTotal')} value={money(yearTotal)} valueClass={yearTotal > 0 ? 'fx-neg' : ''} delta={dl(yearTotal, prevYearTotal)} deltaGoodUp={false} prevName={String(calYear - 1)} vsLabel={vs} bar={yearTotal > 0 ? 1 : 0} />
            <Metric icon={IC_CAL} tone="sav" title={t('calendar.monthAverage')} value={monthsWithSpend ? money(Math.round(yearTotal / monthsWithSpend)) : '—'} delta={monthsWithSpend && prevAvg ? dl(yearTotal / monthsWithSpend, prevAvg) : null} deltaGoodUp={false} prevName={String(calYear - 1)} vsLabel={vs} bar={yearMax > 0 && monthsWithSpend ? Math.min(1, (yearTotal / monthsWithSpend) / Math.max(1, topMonth?.total ?? 1)) : 0} />
            <Metric icon={IC_TOP} tone="inc" title={t('calendar.topMonth')} value={topMonth && topMonth.total > 0 ? money(topMonth.total) : '—'} delta={null} deltaGoodUp={false} prevName="" vsLabel="" corner={topMonth && topMonth.total > 0 ? monthNames[topMonth.i] : t('calendar.yearHint')} bar={topMonth && yearTotal > 0 ? topMonth.total / yearTotal : 0} />
          </div>
        </div>
      ) : (
      <div className="fx-grid2 wide">
        <div className="fx-card">
          <div className="fx-cal big">
            {weekdays.map((w, i) => <div className="fx-cal-h" key={i}>{w}</div>)}
            {grid.map((day, idx) => {
              if (day === 0) return <div key={`b${idx}`} aria-hidden="true" />;
              const spent = totals[iso(day)] ?? 0, d = iso(day), fut = d > todayIso, e = fut ? evs(d) : [];
              const bal = fut ? point(d)?.scheduled ?? null : null;
              // pontos ao lado do dia: entra dinheiro (verde), pagamento recorrente (roxo), saldo negativo (vermelho); o que se gastou continua por baixo
              const mIn = fut ? e.some((x) => x.cents > 0) : marks.inn.has(d), mRec = fut ? e.some((x) => x.cents < 0 && (x.kind === 'recurring' || x.kind === 'instalment')) : marks.rec.has(d), mNeg = bal !== null && bal < 0;
              return (
                <button type="button" key={day} className={!PC_MOBILE ? 'fx-cal-d' + (isToday(day) ? ' today' : '') + (outOfRange(d) ? ' out' : '') : 'fx-cal-d cal-tap' + (isToday(day) ? ' today' : '') + (outOfRange(d) ? ' out' : '') + (fut ? ' cal-fut' : '') + (bal !== null && bal < 0 ? ' cal-neg' : '') + (sel === d ? ' cal-sel' : '')}
                  style={spent > 0 ? { background: `color-mix(in srgb, var(--accent) ${12 + Math.round((spent / max) * 48)}%, var(--card-2))` } : undefined}
                  aria-label={`${day} ${monthNames[calMonth - 1]} — ${money(spent)}`} onClick={() => (PC_MOBILE ? setSel(sel === d ? null : d) : goDay(`/dia/${d}`))}>
                  {!PC_MOBILE ? <><span>{day}</span><b>{spent > 0 ? dayMoney(spent) : ''}</b></> /* APK: como na versão anterior, só o dia e o que se gastou (sem pontos) */
                  : <><span className="cal-num">{day}{(mIn || mRec || mNeg) && <span className="cal-mk" aria-hidden="true">{mIn && <i className="in" />}{mRec && <i className="rec" />}{mNeg && <i className="neg" />}</span>}</span><b>{spent > 0 ? dayMoney(spent) : ''}</b></>}
                </button>
              );
            })}
          </div>
          {PC_MOBILE && <div className="cal-legend cal-legend2">
            <span><i className="in" />{L('Entrou dinheiro')}</span><span><i className="rec" />{L('Pagamento recorrente')}</span><span><i className="neg" />{L('Saldo negativo')}</span><span className="val"><b>12 €</b>{L('o que gastaste no dia')}</span>
          </div>}
          {PC_MOBILE && !hintOff && <div className="cal-hint2"><span className="hi" aria-hidden="true">👆</span><span>{L('Toca num dia para ver o que gastaste ou o que vai acontecer.')}</span><button type="button" aria-label={L('Fechar')} onClick={() => { setHintOff(true); try { localStorage.setItem('wallet.calHintOff', '1'); } catch { /* */ } }}><Ic d="M6 6l12 12M18 6 6 18" size={13} /></button></div>}
          {PC_MOBILE && sel && <DayBox key={sel} sel={sel} future={sel > todayIso} bal={selPt?.scheduled ?? null} evs={selEv} txs={dayTx} cats={cats} money={money} lang={settings.language} onClose={() => setSel(null)} />}
        </div>
        <div className="fx-col">
          <Metric icon={IC_SPENT} tone="exp" title={ranged ? L('Gasto no período') : t('calendar.monthTotal')} value={money(ranged ? rangeTotal : monthTotal)} valueClass={(ranged ? rangeTotal : monthTotal) > 0 ? 'fx-neg' : ''} delta={ranged ? dl(rangeTotal, prevRangeTotal) : dl(monthTotal, prevMonthTotal)} deltaGoodUp={false} prevName={ranged ? t('pco.prev_' + per.preset) : prevMonthName} vsLabel={vs} bar={(ranged ? rangeTotal : monthTotal) > 0 ? 1 : 0} />
          {PC_MOBILE && hasFuture && !ranged && <Metric icon="M7 7h12l-3-3M17 17H5l3 3" tone="exp" title={L('Ainda vai sair')} value={money(willOut)} valueClass={willOut > 0 ? 'fx-neg' : ''} delta={null} deltaGoodUp={false} prevName="" vsLabel="" corner={(() => { const n = futureEv.filter((x) => x.cents < 0).length; return `${n} ${n === 1 ? L('pagamento marcado') : L('pagamentos marcados')}`; })()} bar={monthTotal + willOut > 0 ? willOut / (monthTotal + willOut) : 0} />}
          {PC_MOBILE && hasFuture && !ranged && willIn > 0 && <Metric icon="M12 19V5M5 12l7-7 7 7" tone="inc" title={L('Ainda vai entrar')} value={money(willIn)} valueClass="fx-pos" delta={null} deltaGoodUp prevName="" vsLabel="" corner={new Date((futureEv.find((x) => x.cents > 0)?.date ?? todayIso) + 'T12:00:00').toLocaleDateString(settings.language, { day: 'numeric', month: 'long' })} bar={1} />}
          <Metric icon={IC_TOP} tone="inc" title={t('calendar.topDay')} value={best ? money(best[1]) : '—'} delta={null} deltaGoodUp={false} prevName="" vsLabel="" corner={best ? dayLong(best[0], settings.language) : t('calendar.dayPanelHint')} bar={best && monthTotal > 0 ? best[1] / monthTotal : 0} />
        </div>
      </div>
      )}
      <Sponsored place="Calendar" />
    </div>
  );
}

/** Caixa do dia (por baixo do calendário): resumo em cartões; tocar num cartão mostra os movimentos desse tipo em resumo. */
function DayBox({ sel, future, bal, evs, txs, cats, money, lang, onClose }: {
  sel: string; future: boolean; bal: number | null; evs: PlanEvent[]; txs: Transaction[]; cats: Category[];
  money: (c: number) => string; lang: string; onClose: () => void;
}) {
  const { t } = useTranslation(), navigate = useNavigate(), mob = useIsMobile();
  const [open, setOpen] = useState<'out' | 'in' | 'all' | null>(null);
  const live = txs.filter((x) => !x.transferId);
  const outs = live.filter((x) => x.type === 'expense'), ins = live.filter((x) => x.type === 'income');
  const sum = (a: Transaction[]) => a.reduce((n, x) => n + x.amountCents, 0);
  const evOut = evs.filter((x) => x.cents < 0), evIn = evs.filter((x) => x.cents > 0);
  const evSum = (a: PlanEvent[]) => a.reduce((n, x) => n + Math.abs(x.cents), 0);
  const toggle = (k: 'out' | 'in' | 'all') => setOpen(open === k ? null : k);
  const MAX = 4;
  const kinds = (k: 'out' | 'in' | 'all') => (future ? (k === 'out' ? evOut : k === 'in' ? evIn : evs) : (k === 'out' ? outs : k === 'in' ? ins : live));
  /** A lista, presa por baixo do cartão que se tocou (como se a caixa se esticasse para baixo). */
  const panel = (k: 'out' | 'in' | 'all') => {
    const list = kinds(k);
    return (
      <div className="cdb-drop" key={k}>
        <div className="cdb-drop-h"><small>{list.length} {list.length === 1 ? L('movimento') : L('movimentos')}</small>
          <div className="cdb-links top">
          {!future && <button type="button" className="cdb-link" onClick={() => navigate(`/transacoes?dia=${sel}`)}><span className="ic"><Ic d="M4 7h13l-3-3M20 17H7l3 3" size={13} /></span>{L('Ver todos nos Movimentos')}<Ic d="M5 12h14M13 6l6 6-6 6" size={13} /></button>}
          {(future || (list as Transaction[]).some((x) => 'recurringId' in x && x.recurringId)) && <button type="button" className="cdb-link rec" onClick={() => navigate('/subscricoes')}><span className="ic"><Ic d="M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3" size={13} /></span>{L('Ver nos Recorrentes')}<Ic d="M5 12h14M13 6l6 6-6 6" size={13} /></button>}
          </div>
        </div>
        <ul>{future
          ? (list as PlanEvent[]).slice(0, MAX).map((x, i) => <li key={x.id} style={{ animationDelay: `${80 + i * 55}ms` }}><span className="emo">{KIND[x.kind]?.emoji ?? '•'}</span><span className="t"><b>{x.label || L(KIND[x.kind]?.label ?? '')}</b><small>{L(KIND[x.kind]?.label ?? '')}</small></span><em className={x.cents < 0 ? 'out' : 'in'}>{x.cents < 0 ? '−' : '+'}{money(Math.abs(x.cents))}</em></li>)
          : (list as Transaction[]).slice(0, MAX).map((x, i) => { const c = cats.find((q) => q.id === x.categoryId); return <li key={x.id} style={{ animationDelay: `${80 + i * 55}ms` }}><CatIcon cat={c ?? {}} size={26} /><span className="t"><b>{x.description || (c ? catLabel(t, c) : '')}</b><small>{c ? catLabel(t, c) : ''}</small></span><em className={x.type === 'income' ? 'in' : 'out'}>{x.type === 'income' ? '+' : '−'}{money(x.amountCents)}</em></li>; })}
        </ul>
        {list.length > MAX && <p className="cdb-rest">+{list.length - MAX} {L('movimentos')}</p>}
      </div>
    );
  };
  const card = (k: 'out' | 'in' | 'all', label: string, value: string, tone: string, n: number) => (
    <div className={'cdb-col' + (open === k ? ' open' : '')} key={k}>
      <button type="button" className={'cdb-card ' + tone + (open === k ? ' on' : '')} disabled={n === 0} aria-expanded={open === k} onClick={() => toggle(k)}>
        <small>{label}</small><b>{value}</b>
        {n > 0 && <span className="cdb-more">{n}<i className="w"> {n === 1 ? L('movimento') : L('movimentos')}</i><Ic d="M6 9l6 6 6-6" size={13} /></span>}
      </button>
      {open === k && !mob && panel(k)}
    </div>
  );
  return (
    <section className="cal-day cal-day-in cdb">
      <div className="cal-day-h"><b>{new Date(sel + 'T12:00:00').toLocaleDateString(lang, { weekday: 'long', day: 'numeric', month: 'long' })}</b>
        {future && <span className="cdb-tag">{L('Previsto')}</span>}
        <button type="button" onClick={onClose} aria-label={L('Fechar')}><Ic d="M6 6l12 12M18 6 6 18" size={14} /></button></div>
      {future ? <>
        <div className="cdb-cards cdb-flow">
          {bal !== null && <div className="cdb-col"><div className={'cdb-card static' + (bal < 0 ? ' out' : '')}><small>{L('Saldo previsto')}</small><b>{money(bal)}</b><span className="cdb-hint">{bal < 0 ? L('Fica abaixo de zero') : L('No fim deste dia')}</span></div></div>}
          {card('out', L('Vai sair'), money(evSum(evOut)), 'out', evOut.length)}
          {evIn.length > 0 && card('in', L('Vai entrar'), money(evSum(evIn)), 'in', evIn.length)}
        </div>
        {!evs.length && <SoftNote emo="🌤️" title={L('Dia livre')}>{L('Nada marcado para este dia.')}</SoftNote>}
      </> : <>
        <div className="cdb-cards cdb-flow">
          {card('out', L('Gastaste'), money(sum(outs)), 'out', outs.length)}
          {ins.length > 0 && card('in', L('Recebeste'), money(sum(ins)), 'in', ins.length)}
          {outs.length > 0 && ins.length > 0 && card('all', L('Movimentos'), String(live.length), 'all', live.length)}
        </div>
        {!live.length && <SoftNote emo="🌿" title={L('Dia tranquilo')}>{L('Neste dia não registaste nada.')}</SoftNote>}
      </>}
      {open && mob && <div className="cdb-under">{panel(open)}</div>}
      {!open && (future ? evs.length : live.length) > 0 && <SoftNote emo="👆" tone="hint">{L('Toca num cartão para ver os movimentos.')}</SoftNote>}
    </section>
  );
}
