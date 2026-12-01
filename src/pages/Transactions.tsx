import { AddTile } from '../ui/EmptyState';
import { createPortal } from 'react-dom';

import { centsToInput } from '../core/moneyInput';
import type { Goal } from '../db/database';
import { openImport } from '../ui/ImportHost';
import { CountMoney } from '../ui/CountMoney';
import { markPeriodChange } from '../ui/rollGate';
import { CountText } from '../ui/CountText';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { appConfirm } from '../ui/confirm';
import { useTranslation } from 'react-i18next';
import { GTile } from './Split';
import { SIMPLE_UI } from '../core/uiMode';
import { EmptyState as EmptyHero } from '../ui/EmptyState';
import { useIsMobile } from '../ui/useIsMobile';
import { useSearchParams } from 'react-router-dom';
import { db } from '../db/app-db';
import type { Transaction, Transfer, Category, Group } from '../db/database';
import { softDelete, activeCategories, filterTransactions, listGroups, removeGoalEntry, withdrawFromGoal } from '../core/finance';
import { txsOfAccount, ALL_ACCOUNTS, loadTransfers, removeTransfer } from '../core/accounts';
import { formatMoney, parseMoneyToCents } from '../core/money';
import { loadSettings } from '../core/settings';
import { catLabel, PageHead, Seg, MonthNav, EmptyState, AccountSwitch, Ic, ICON, useAccounts, CategorySelect, CatIcon } from '../ui/fx';
import { Sponsored } from '../ui/Sponsored';
import { DupButton } from './Duplicates';
import { AccountSelect } from '../ui/AccountSelect';
import { AmountField, DateRow, moneyIn } from '../ui/formFields';
import { PeriodFilter, initialPeriod, periodRange, previousRange, type Period } from '../ui/PeriodFilter';
import { openTxForm, useTxSaved } from '../ui/TxForm';
import { L } from '../i18n/phrases';
import { confirmPending, isPendingTx } from '../core/recurringConfirm';
import { NOTES_EVENT } from '../core/planningAlerts';

const COLORS = ['#8b7cf6', '#5fd4c4', '#e58fd3', '#f5b85a', '#60a5fa', '#4ade9b', '#f87171'];

const fill = (x: string, v: Record<string, string>) => x.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');

export function Transactions() {
  const { t } = useTranslation();
  const settings = loadSettings();
  const now = new Date();
  const q = new URLSearchParams(window.location.hash.split('?')[1] ?? ''); // vindo do Resumo: ?mes=2026-11 ou ?ano=2026
  const qm = /^(\d{4})-(\d{2})$/.exec(q.get('mes') ?? ''), qy = Number(q.get('ano')) || 0;
  const qde = q.get('de'), qate = q.get('ate'); // vindo do Resumo com um intervalo: ?de=2026-08-01&ate=2026-11-21
  const [per, setPer] = useState<Period>(() => {
    const b = initialPeriod(now);
    if (qde && qate) return { ...b, mode: 'range', preset: (['m1', 'q', 's'].includes(q.get('p') ?? '') ? q.get('p') : 'custom') as Period['preset'], from: qde, to: qate };
    return { ...b, mode: qy && !qm ? 'year' : 'month', y: qm ? +qm[1] : qy || now.getFullYear(), m: qm ? +qm[2] - 1 : now.getMonth() };
  });
  const year = per.y, month = per.m + 1, period = per.mode; // ver um mês, o ano inteiro ou um intervalo
  const range = periodRange(per);
  const setYear = (v: number | ((y: number) => number)) => setPer((p) => ({ ...p, y: typeof v === 'function' ? v(p.y) : v }));
  const setMonth = (v: number) => setPer((p) => ({ ...p, m: v - 1 }));
  const setPeriod = (v: 'month' | 'year') => setPer((p) => ({ ...p, mode: v }));
  const { accounts, active, setActive } = useAccounts();

  const [txs, setTxs] = useState<Transaction[]>([]);
  const [cats, setCats] = useState<Category[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [goalsL, setGoalsL] = useState<Goal[]>([]); // registos de dinheiro posto nas metas
  const [kind, setKind] = useState<'all' | 'expense' | 'income'>('all');
  const [filterCat, setFilterCat] = useState(() => new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('categoria') ?? ''); // ?categoria=<id>: vindo de uma sugestão do Planeamento
  const [filterText, setFilterText] = useState('');
  // filtros da pesquisa (além do período): conta, valor e ordem
  const [fOpen, setFOpen] = useState(false), [fAcc, setFAcc] = useState(''), [fMin, setFMin] = useState(''), [fMax, setFMax] = useState(''), [fSort, setFSort] = useState<'new' | 'big' | 'small'>('new');
  // ?conta=<id>: vindo de uma meta/dívida, mostra só o dinheiro que entrou nessa conta (todas as datas)
  const [onlyAcc, setOnlyAcc] = useState<string | null>(new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('conta'));

  const refresh = async () => {
    // tudo lido ao mesmo tempo (a página abre mais depressa)
    const [rows, cs, gs, trs] = await Promise.all([filterTransactions(db, { categoryId: filterCat || undefined, text: filterText }), activeCategories(db), listGroups(db), loadTransfers(db)]);
    setGoalsL((await db.goals.toArray()).filter((x) => x.deletedAt === null && (x.contributions ?? []).length > 0));
    setTxs(onlyAcc ? rows : rows.filter((x) => x.date >= range.from && x.date <= range.to));
    setCats(cs); setGroups(gs); setTransfers(trs);
    setReady(true);
  };
  useEffect(() => { refresh().catch(() => setReady(true)); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [range.from, range.to, filterCat, filterText, onlyAcc]);

  const visible = useMemo(
    () => {
      const lo = parseMoneyToCents(fMin) ?? 0, hi = parseMoneyToCents(fMax) ?? 0, defAcc = accounts.find((a) => a.isDefault)?.id;
      return (onlyAcc ? txs.filter((x) => x.accountId === onlyAcc && x.type === 'income') : txsOfAccount(txs, active, accounts)).filter((x) => kind === 'all' || x.type === kind)
        .filter((x) => (!fAcc || (x.accountId ?? defAcc) === fAcc) && (!lo || x.amountCents >= lo) && (!hi || x.amountCents <= hi))
        .sort((a, b) => (fSort === 'big' ? b.amountCents - a.amountCents : fSort === 'small' ? a.amountCents - b.amountCents : 0) || b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
    },
    [txs, active, accounts, kind, onlyAcc, fAcc, fMin, fMax, fSort],
  );
  const money = (c: number, cur = settings.currency) => formatMoney(c, cur, settings.language);
  const income = visible.filter((x) => x.type === 'income').reduce((s, x) => s + x.amountCents, 0);
  const expense = visible.filter((x) => x.type === 'expense').reduce((s, x) => s + x.amountCents, 0);

  // Transferências entre contas também aparecem na lista (não contam como rendimento nem despesa).
  const nameOf = (id: string) => accounts.find((a) => a.id === id)?.name ?? '?';
  const visibleTransfers = useMemo(() => {
    if (onlyAcc) return transfers.filter((tr) => tr.toAccountId === onlyAcc);
    if (kind !== 'all' || filterCat) return [];
    const q = filterText.trim().toLowerCase();
    return transfers.filter((tr) => tr.date >= range.from && tr.date <= range.to
      && (active === ALL_ACCOUNTS || tr.fromAccountId === active || tr.toAccountId === active)
      && (!q || `${tr.note} ${nameOf(tr.fromAccountId)} ${nameOf(tr.toAccountId)}`.toLowerCase().includes(q)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transfers, range.from, range.to, active, kind, filterCat, filterText, accounts, onlyAcc]);

  const byDay = useMemo(() => {
    const m = new Map<string, { txs: Transaction[]; trs: Transfer[]; gls: Array<{ key: string; name: string; cents: number; acc?: string; note?: string; goalId: string; idx: number; date: string }> }>();
    const get = (d: string) => m.get(d) ?? m.set(d, { txs: [], trs: [], gls: [] }).get(d)!;
    for (const x of visible) get(x.date).txs.push(x);
    for (const tr of visibleTransfers) get(tr.date).trs.push(tr);
    if (!onlyAcc && !filterCat && kind !== 'income' && !filterText.trim()) for (const g of goalsL) (g.contributions ?? []).forEach((c, i) => { if (c.date >= range.from && c.date <= range.to && (active === ALL_ACCOUNTS || (c.accountId ?? g.accountIds?.[0]) === active)) get(c.date).gls.push({ key: g.id + i, name: g.name, cents: c.cents, acc: c.accountId ?? g.accountIds?.[0], note: c.note, goalId: g.id, idx: i, date: c.date }); });
    return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [visible, visibleTransfers, goalsL, range.from, range.to, active, kind, onlyAcc, filterCat, filterText]); // eslint-disable-line react-hooks/exhaustive-deps

  const removeTr = async (id: string) => { await removeTransfer(db, id); await refresh(); };

  const monthNames = t('calendar.monthNames', { returnObjects: true }) as string[];
  const shift = (d: number) => {
    if (period === 'year') { setYear((y) => y + d); return; }
    let m = month + d, y = year;
    if (m < 1) { m = 12; y -= 1; } else if (m > 12) { m = 1; y += 1; }
    setMonth(m); setYear(y);
  };

  const isMobile = useIsMobile();
  const openNew = () => openTxForm({ type: 'expense', accountId: active !== ALL_ACCOUNTS ? active : undefined });
  useTxSaved(() => { refresh().catch(() => {}); });

  // O botão "+" do telemóvel abre esta página com ?nova=1 -> abre logo o formulário.
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    if (!params.get('nova')) return;
    openTxForm({ type: params.get('tipo') === 'income' ? 'income' : 'expense', accountId: active !== ALL_ACCOUNTS ? active : undefined, groupId: params.get('grupo') ?? undefined, toAccount: params.get('para') ?? undefined, description: params.get('desc') ?? undefined, amountCents: Number(params.get('valor')) > 0 ? Number(params.get('valor')) : undefined });
    setParams({}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  const remove = async (id: string) => { await softDelete(db, 'transactions', id); await refresh(); };
  const dayLabel = (d: string) => new Intl.DateTimeFormat(settings.language, { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(d + 'T12:00:00'));

  const [cedit, setCedit] = useState<{ goalId: string; idx: number; cents: number; date: string; name: string } | null>(null);
  const [openRow, setOpenRow] = useState<string | null>(null);
  const [editMode, setEditMode] = useState(false); // telemóvel: mostra lápis/lixo nas linhas
  // Nº de transações do período anterior (mês ou ano), para a comparação em %
  const [prevCount, setPrevCount] = useState<number | null>(null);
  const [ready, setReady] = useState(false); // só mostra a página quando os dados chegam (sem números a 0 que depois saltam)
  // espera um instante depois dos dados (outros valores ainda se acertam) e só então mostra a página, de uma vez
  const [shown, setShown] = useState(false);
  useEffect(() => { if (!(ready && accounts.length > 0) || shown) return; const id = setTimeout(() => setShown(true), 0); return () => clearTimeout(id); }, [ready, accounts.length, shown]); // eslint-disable-line react-hooks/exhaustive-deps
  const lastPct = useRef<number | null>(null); // a percentagem anterior fica à vista até chegar a nova (sem desaparecer e voltar)
  useEffect(() => {
    const pr = previousRange(per);
    filterTransactions(db, {}).then((r) => setPrevCount(txsOfAccount(r.filter((x) => x.date >= pr.from && x.date <= pr.to), active, accounts).filter((x) => kind === 'all' || x.type === kind).length)).catch(() => setPrevCount(null));
  }, [range.from, range.to, kind, active, accounts]);  // eslint-disable-line react-hooks/exhaustive-deps
  const [dayOnly, setDayOnly] = useState<string | null>(new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('dia'));
  const simple = SIMPLE_UI && isMobile;

  return (
    <div className={'fx-page' + (simple ? ' tx-simple' : '') + (shown ? ' pg-ready' : ' pg-wait')}>
      {cedit && <ContribEdit c={cedit} money={money} onClose={() => setCedit(null)} onSaved={() => { setCedit(null); refresh().catch(() => {}); }} />}
      {simple && (
        <div className="txs-new mv sh">
          {/* Transações (telemóvel): só a lista completa, com filtros simples */}
          <header className="mv-head gpz-head"><h1 className="sh-title">{t('txs.title')}</h1><span className="pg-acts"><DupButton /><button type="button" className="imp-chip txs-imp" onClick={openImport} title={L('Junta várias despesas de uma vez, sem escrever uma a uma')}><span className="imp-chip-ic"><Ic d="M12 3v12M7 10l5 5 5-5M5 21h14" size={15} /></span>{L('Importar extrato')}</button></span></header>
          <PeriodFilter value={per} onChange={setPer} />
          <AddTile cls="txs-addtile" label={t('txs.new')} onClick={openNew} />
          {(() => {
            const kinds = [
              { id: 'all' as const, label: t('txs.all'), d: 'M4 7h13l-3-3M20 17H7l3 3', n: txsOfAccount(txs, active, accounts).length },
              { id: 'expense' as const, label: t('txs.expenses'), d: 'M12 5v14M5 12l7 7 7-7', n: txsOfAccount(txs, active, accounts).filter((x) => x.type === 'expense').length },
              { id: 'income' as const, label: t('txs.incomes'), d: 'M12 19V5M5 12l7-7 7 7', n: txsOfAccount(txs, active, accounts).filter((x) => x.type === 'income').length },
            ];
            return (
              <div className={'acc-seg txk-seg t-' + kind} role="tablist" style={{ ['--i' as string]: kinds.findIndex((k) => k.id === kind) }}>
                <span className="acc-seg-pill" aria-hidden="true" />
                {kinds.map((k) => <button key={k.id} type="button" role="tab" aria-selected={kind === k.id} className={'t-' + k.id + (kind === k.id ? ' on' : '')} onClick={() => { markPeriodChange(); setKind(k.id); }}><span className="acc-seg-ic"><Ic d={k.d} size={17} /></span>{k.label}{k.n > 0 && <em>{k.n}</em>}</button>)}
              </div>
            );
          })()}
          {(() => {
            const nOn = [filterCat, fAcc, fMin || fMax, fSort !== 'new'].filter(Boolean).length;
            const clear = () => { setFilterCat(''); setFAcc(''); setFMin(''); setFMax(''); setFSort('new'); };
            return (<div className={'txs-sbox' + (fOpen ? ' open' : '')}>
              <div className="txs-search"><Ic d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4" size={17} /><input value={filterText} onChange={(e) => setFilterText(e.target.value)} placeholder={t('txs.search')} aria-label={t('txs.search')} />
                {filterText && <button type="button" className="txs-sx" aria-label={L('Limpar')} onClick={() => setFilterText('')}><Ic d="M6 6l12 12M18 6 6 18" size={14} /></button>}
                <button type="button" className={'txs-fbtn' + (fOpen || nOn ? ' on' : '')} aria-expanded={fOpen} onClick={() => setFOpen(!fOpen)}><Ic d="M4 6h16M7 12h10M10 18h4" size={16} /><span>{L('Filtros')}</span>{nOn > 0 && <i key={nOn}>{nOn}</i>}</button></div>
              <div className={'txs-fwrap' + (fOpen ? ' open' : '')} inert={!fOpen}><div><div className="txs-fpanel">
                <label><small>{L('Categoria')}</small><CategorySelect cats={cats} value={filterCat} onChange={setFilterCat} className="txs-fsel" emptyLabel={L('Todas')} ariaLabel={L('Categoria')} /></label>
                {accounts.length > 1 && <label><small>{L('Conta')}</small><AccountSelect accounts={accounts} value={fAcc} onChange={setFAcc} emptyLabel={L('Todas')} className="txs-fsel" /></label>}
                <div className="txs-frow"><small>{L('Valor')}</small><div className="txs-frange"><input inputMode="decimal" placeholder={L('mín.')} value={fMin} onChange={(e) => setFMin(moneyIn(e.target.value))} aria-label={L('Valor mínimo')} /><em>—</em><input inputMode="decimal" placeholder={L('máx.')} value={fMax} onChange={(e) => setFMax(moneyIn(e.target.value))} aria-label={L('Valor máximo')} /></div></div>
                <div className="txs-frow"><small>{L('Ordenar')}</small><div className="txs-fchips">{([['new', L('Mais recentes')], ['big', L('Maior valor')], ['small', L('Menor valor')]] as const).map(([v, l]) => <button key={v} type="button" className={fSort === v ? 'on' : ''} onClick={() => setFSort(v)}>{l}</button>)}</div></div>
                <div className="txs-ffoot"><span key={visible.length}>{visible.length} {visible.length === 1 ? L('movimento') : L('movimentos')}</span>{nOn > 0 && <button type="button" onClick={clear}>{L('Limpar filtros')}</button>}<button type="button" className="go" onClick={() => setFOpen(false)}>{L('Ver resultados')}</button></div>
              </div></div></div>
            </div>);
          })()}
          {(() => {
            const n = visible.length;
            const nowD = new Date();
            const isCur = year === nowD.getFullYear();
            const span = period === 'year' ? (isCur ? nowD.getMonth() + 1 : 12) : 1;
            const avg = span > 0 ? n / span : 0;
            const top = visible.filter((x) => x.type === 'expense').sort((a2, b2) => b2.amountCents - a2.amountCents)[0];
            const topCat = top ? cats.find((k) => k.id === top.categoryId) : undefined;
            const fresh = prevCount ? Math.round(((n - prevCount) / prevCount) * 100) : null;
            if (fresh !== null) lastPct.current = fresh;
            const pctCmp = fresh ?? lastPct.current;
            const today = nowD.toISOString().slice(0, 10), rTo = range.to < today ? range.to : today;
            const days = period === 'range' ? Math.max(1, Math.round((new Date(rTo + 'T12:00:00').getTime() - new Date(range.from + 'T12:00:00').getTime()) / 864e5) + 1) : period === 'year' ? (isCur ? Math.max(1, Math.round((nowD.getTime() - new Date(year, 0, 1).getTime()) / 864e5) + 1) : (year % 4 === 0 ? 366 : 365))
              : (year === nowD.getFullYear() && month === nowD.getMonth() + 1 ? nowD.getDate() : new Date(year, month, 0).getDate());
            const perDay = n / Math.max(1, days);
            const prevLabel = period === 'year' ? String(year - 1) : new Date(year, month - 2, 1).toLocaleDateString(settings.language, { month: 'long' });
            const nExp = visible.filter((x) => x.type === 'expense').length, nInc = visible.filter((x) => x.type === 'income').length;
            const fmtD = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString(settings.language, { day: 'numeric', month: 'short' });
            return (<>
              {period === 'range' && <div className={'txs-range' + (kind === 'all' ? ' two' : '')} key={'r' + kind + range.from + range.to}>
                {kind !== 'income' && <div className="txs-rbox exp" style={{ ['--i' as string]: 0 }}><span className="txs-ric"><Ic d="M12 5v14M5 12l7 7 7-7" size={18} /></span><div><small><span className="txs-rl">{L('Gastaste em despesas')}</span><span className="txs-rs">{L('Gastaste')}</span></small><b><CountMoney cents={expense} money={money} /></b><em>{fill(L('{n} despesas · {a} a {b}'), { n: String(nExp), a: fmtD(range.from), b: fmtD(range.to) })}</em></div></div>}
                {kind !== 'expense' && <div className="txs-rbox inc" style={{ ['--i' as string]: 1 }}><span className="txs-ric"><Ic d="M12 19V5M5 12l7-7 7 7" size={18} /></span><div><small><span className="txs-rl">{L('Recebeste em rendimentos')}</span><span className="txs-rs">{L('Recebeste')}</span></small><b><CountMoney cents={income} money={money} /></b><em>{fill(L('{n} rendimentos · {a} a {b}'), { n: String(nInc), a: fmtD(range.from), b: fmtD(range.to) })}</em></div></div>}
                <div className="txs-rfoot">{kind === 'all' && <span className="txs-rbar" aria-hidden="true"><i style={{ width: `${expense + income > 0 ? (expense / (expense + income)) * 100 : 50}%` }} /></span>}
                  <small>{kind === 'all' ? <>{L('Saldo do período')} <b className={income - expense >= 0 ? 'fx-pos' : 'fx-neg'}>{income - expense >= 0 ? '+' : '−'}{money(Math.abs(income - expense))}</b> · </> : null}{fmtD(range.from)} – {fmtD(range.to)}</small></div>
              </div>}
              <div className="gx-tiles even txs-tiles three">
                <div className="gx-tile txs-cnt"><span aria-hidden="true"><Ic d="M4 7h13l-3-3M20 17H7l3 3" size={20} /></span><div><small>{t('txs.count_' + period)}</small>
                  <span className="txs-v"><b><CountText text={String(n)} /></b>{<span style={{ opacity: pctCmp ? 1 : 0, transition: 'opacity .45s ease, background-color .45s ease, color .45s ease' }} className={'fx-chip ' + ((pctCmp ?? 0) > 0 ? 'warn' : (pctCmp ?? 0) < 0 ? 'good' : 'neutral')} title={`${t('pco.vs')} ${prevLabel}`}><CountText text={`${pctCmp ?? 0}%`} /> <small>{t('txs.vsShort_' + period)}</small></span>}</span></div></div>
                {period === 'year' && <GTile d="M5 5h14v15H5zM5 10h14M8 3v4M16 3v4" label={L('Transações por mês (média)')} value={avg.toLocaleString(settings.language, { maximumFractionDigits: 1 })} />}
                {period !== 'year' && <GTile d="M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM12 7v5l3 2" label={L('Transações por dia (média)')} value={perDay.toLocaleString(settings.language, { maximumFractionDigits: 1 })} />}
                <div className={'gx-tile txs-top' + (top ? ' neg' : '')}><span aria-hidden="true"><Ic d="M12 19V5M5 12l7-7 7 7" size={20} /></span><div><small>{t('txs.biggest')}</small>{top && <em className="txs-topn">{top.description || (topCat ? catLabel(t, topCat) : '')}</em>}<b><CountMoney cents={top ? top.amountCents : 0} money={money} /></b></div></div>
              </div>
            </>);
          })()}
          <section className={'mv-card' + (editMode ? ' txs-editing' : '')}>
            <div className="mv-card-head"><h2>{t('txs.list')}</h2><button type="button" className={'txs-editmode' + (editMode ? ' on' : '')} aria-pressed={editMode} aria-label={L('Editar movimentos')} onClick={() => setEditMode(!editMode)}><Ic d={editMode ? 'M20 6 9 17l-5-5' : 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4'} size={16} /></button></div>
            {byDay.length === 0 && <EmptyHero icon="M4 7h13l-3-3M20 17H7l3 3" title={t('txs.empty_' + period)} text={t('txs.emptyText')} examples={[t('txs.ex1'), t('txs.ex2'), t('txs.ex3')]} />}
            {onlyAcc && <button type="button" className="txs-daychip txs-accchip" onClick={() => setOnlyAcc(null)}>{L('Só')}: {nameOf(onlyAcc)} ✕</button>}
            {dayOnly && <button type="button" className="txs-daychip" onClick={() => setDayOnly(null)}>{t('txs.onlyDay', { day: new Date(dayOnly).toLocaleDateString(settings.language, { day: 'numeric', month: 'long' }) })}</button>}
            {byDay.filter(([day]) => !dayOnly || day === dayOnly).map(([day, g], di, arr) => (
              <Fragment key={day}>
              {new Set(arr.map(([d2]) => d2.slice(0, 7))).size > 1 && (di === 0 || arr[di - 1][0].slice(0, 7) !== day.slice(0, 7)) && <div className="txs-month"><span>{new Date(day.slice(0, 7) + '-01T12:00:00').toLocaleDateString(settings.language, { month: 'long', year: 'numeric' })}</span></div>}
              <div className="sh-day">
                <div className="sh-dayhead"><b>{new Date(day).toLocaleDateString(settings.language, { weekday: 'short', day: 'numeric', month: 'short' })}</b></div>
                {g.txs.filter((x) => !x.transferId).map((x) => { const c = cats.find((k) => k.id === x.categoryId); return (
                  <div key={x.id} className={'txs-line gl-tx' + (openRow === x.id ? ' show' : '')}>
                    <button type="button" className="sh-tx txs-row" onClick={() => setOpenRow(openRow === x.id ? null : x.id)}>
                      <CatIcon cat={c ?? {}} size={36} />
                      <span className="sh-tx-main"><b>{x.description || (c ? catLabel(t, c) : '')}</b><small>{c ? catLabel(t, c) : ''}</small>{isPendingTx(db, x.id) && <em className="txs-pend"><Ic d="M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM12 7v5l3 2" size={12} />{L('Pendente de confirmação')}</em>}</span>
                      <b className={x.type === 'income' ? 'fx-pos' : 'fx-neg'}>{x.type === 'income' ? '+' : '−'}{money(x.amountCents)}</b>
                    </button>
                    {isPendingTx(db, x.id) && <button type="button" className="txs-pconf" onClick={() => { confirmPending(db, x.id); window.dispatchEvent(new Event(NOTES_EVENT)); refresh().catch(() => {}); }}><Ic d="M20 6 9 17l-5-5" size={13} />{L('Já paguei')}</button>}
                    {!x.transferId && <button type="button" className="gl-x txs-del txs-edit" onClick={() => { if (x.id.startsWith('sal-')) { window.location.hash = '#/salarios'; return; } openTxForm({ type: x.type, editId: x.id, amountCents: x.amountCents, description: x.description, date: x.date, categoryId: x.categoryId, accountId: x.accountId, groupId: x.groupId ?? undefined }); setOpenRow(null); }} aria-label={L('Editar')}><Ic d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" size={16} /></button>}
                    <button type="button" className="gl-x gl-trash txs-del" onClick={async () => { if (await appConfirm(fill(L('Apagar "{d}" de {m}?'), { d: x.description || L('este movimento'), m: money(x.amountCents) }), { danger: true, ok: L('Apagar'), icon: 'trash' })) { remove(x.id); setOpenRow(null); } }} aria-label={L('Apagar')}><Ic d={ICON.trash2} size={16} /></button>
                  </div>
                ); })}
                {g.gls.map((x) => (
                  <div key={x.key} className="sh-tx txs-goal txs-line">
                    <span className={'gl-txic goal' + (x.cents < 0 ? ' out' : '')}><Ic d={x.cents < 0 ? ICON.takeOut : 'M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8zM12 13a1 1 0 1 1 0-2 1 1 0 0 1 0 2z'} size={17} /></span>
                    <span className="sh-tx-main"><b>{x.note || (x.cents >= 0 ? fill(L('Reservado para a meta {n}'), { n: x.name }) : fill(L('Tirado da meta {n}'), { n: x.name }))}</b><small>{x.cents >= 0 ? `${x.acc ? nameOf(x.acc) : L('Conta')} → ${x.name}` : `${x.name} → ${x.acc ? nameOf(x.acc) : L('Conta')}`}</small></span>
                    <b className="txs-goalv">{x.cents >= 0 ? '' : '−'}{money(Math.abs(x.cents))}</b>
                    <button type="button" className="gl-x txs-del txs-edit" onClick={() => setCedit({ goalId: x.goalId, idx: x.idx, cents: x.cents, date: x.date, name: x.name })} aria-label={L('Editar')}><Ic d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" size={16} /></button>
                    <button type="button" className="gl-x gl-trash txs-del" onClick={async () => { if (await appConfirm(fill(L('Apagar esta reserva de {m}? O valor volta a estar disponível.'), { m: money(Math.abs(x.cents)) }), { danger: true, ok: L('Apagar'), icon: 'trash' })) { await removeGoalEntry(db, x.goalId, x.idx); await refresh(); } }} aria-label={L('Apagar')}><Ic d={ICON.trash2} size={16} /></button>
                  </div>
                ))}
                {g.trs.map((tr) => (
                  <div key={tr.id} className={'sh-tx txs-tr gl-tx' + (openRow === 'tr' + tr.id ? ' show' : '')}>
                    <button type="button" className="sh-tx-link" onClick={() => setOpenRow(openRow === 'tr' + tr.id ? null : 'tr' + tr.id)}>
                      {(() => { const to = accounts.find((x) => x.id === tr.toAccountId), isDebt = to?.type === 'debt'; return <><span className={'gl-txic ' + (isDebt ? 'debt' : 'in')}><Ic d={isDebt ? ICON.payIn : ICON.coins} size={17} /></span>
                      <span className="sh-tx-main"><b>{tr.note || (isDebt ? L('Pagamento da dívida') : to?.type === 'savings' ? L('Transferência para a poupança') : L('Transferência entre contas'))}</b><small>{`${nameOf(tr.fromAccountId)} → ${nameOf(tr.toAccountId)}`}</small></span></>; })()}
                    </button>
                    <b className={accounts.find((a) => a.id === tr.toAccountId)?.type === 'debt' ? 'fx-neg' : 'txs-move'}>−{money(tr.amountCents)}</b>
                    <button type="button" className="gl-x txs-del txs-edit" onClick={() => { openTxForm({ type: 'expense', toAccount: tr.toAccountId, accountId: tr.fromAccountId, amountCents: tr.amountCents, description: tr.note, date: tr.date, editTransferId: tr.id }); setOpenRow(null); }} aria-label={L('Editar')}><Ic d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" size={16} /></button>
                    <button type="button" className="gl-x gl-trash txs-del" onClick={async () => { if (await appConfirm(fill(L('Apagar a transferência de {m}? O dinheiro volta para a conta de onde saiu.'), { m: money(tr.amountCents) }), { danger: true, ok: L('Apagar'), icon: 'trash' })) { removeTr(tr.id); setOpenRow(null); } }} aria-label={L('Apagar')}><Ic d={ICON.trash2} size={16} /></button>
                  </div>
                ))}
              </div>
              </Fragment>
            ))}
          </section>
        </div>
      )}
      <PageHead title={t('transactions.title')}>
        <AccountSwitch accounts={accounts} active={active} onChange={setActive} />
        <button type="button" className="fx-btn primary" onClick={openNew}><Ic d={ICON.plus} size={16} />{t('transactions.new')}</button>
      </PageHead>

      {!SIMPLE_UI && <div className="fx-kpis">
        <div className="fx-card fx-kpi"><div className="fx-kpi-label">{t('overview.incomes')}</div><div className="fx-kpi-value"><span className="fx-pos">{money(income)}</span></div></div>
        <div className="fx-card fx-kpi"><div className="fx-kpi-label">{t('overview.expenses')}</div><div className="fx-kpi-value"><span>{money(expense)}</span></div></div>
        <div className="fx-card fx-kpi"><div className="fx-kpi-label">{t('overview.balance')}</div><div className="fx-kpi-value"><span className={income - expense < 0 ? 'fx-neg' : ''}>{money(income - expense)}</span></div></div>
        <div className="fx-card fx-kpi"><div className="fx-kpi-label">{t('overview.count')}</div><div className="fx-kpi-value"><span>{visible.length}</span></div></div>
      </div>}

      <div className="fx-toolbar tx-toolbar">
        <div className="fx-seg" role="group" aria-label={t('panel.period')}>
          <button type="button" className={period === 'month' ? 'on' : ''} aria-pressed={period === 'month'} onClick={() => setPeriod('month')}>{t('panel.periodMonth')}</button>
          <button type="button" className={period === 'year' ? 'on' : ''} aria-pressed={period === 'year'} onClick={() => setPeriod('year')} data-testid="tx-period-year">{t('panel.periodYear')}</button>
        </div>
        <MonthNav label={period === 'month' ? `${monthNames[month - 1]} ${year}` : String(year)} onPrev={() => shift(-1)} onNext={() => shift(1)} />
        <Seg value={kind} onChange={setKind} label={t('transactions.type')}
          options={[{ id: 'all', label: t('transactions.all') }, { id: 'expense', label: t('transactions.typeExpense') }, { id: 'income', label: t('transactions.typeIncome') }]} />
        <CategorySelect className="fx-input pill" ariaLabel={t('transactions.filterCategory')} cats={cats} value={filterCat} onChange={setFilterCat} emptyLabel={t('transactions.allCategories')} />
        <div className="fx-search"><Ic d={ICON.search} size={16} /><input value={filterText} placeholder={t('transactions.search')} onChange={(e) => setFilterText(e.target.value)} aria-label={t('transactions.search')} /></div>
      </div>

      {byDay.length === 0 ? (
        <div className="fx-card"><EmptyState icon={ICON.wallet} title={period === 'year' ? t('transactions.emptyYear') : t('transactions.empty')} sub={t('transactions.emptySub')}
          action={<button type="button" className="fx-btn primary" onClick={openNew}><Ic d={ICON.plus} size={16} />{t('transactions.new')}</button>} /></div>
      ) : (
        <div className="fx-days">
          {byDay.map(([d, { txs: rows, trs }], di) => {
            // cartão "Patrocinado" uma só vez, depois do dia em que se passam os 15 movimentos
            const before = byDay.slice(0, di).reduce((n, [, v]) => n + v.txs.length + v.trs.length, 0);
            const adHere = before < 15 && before + rows.length + trs.length >= 15;
            const dayNet = rows.reduce((s, x) => s + (x.type === 'income' ? x.amountCents : -x.amountCents), 0);
            return (
              <Fragment key={d}>
              <div className="fx-card">
                <div className="fx-card-head"><h2>{dayLabel(d)}</h2><span className={'fx-num ' + (dayNet < 0 ? '' : 'fx-pos')}>{money(dayNet)}</span></div>
                <div className="fx-list">
                  {rows.map((x) => {
                    const c = cats.find((k) => k.id === x.categoryId);
                    const color = c?.color || COLORS[0];
                    return (
                      <div className="fx-item" key={x.id}>
                        {c ? <CatIcon cat={c} size={36} /> : <div className="fx-avatar" style={{ background: color, color: '#fff' }}>?</div>}
                        <div className="fx-item-main"><b>{x.description || (c ? catLabel(t, c) : '')}</b><span>{c ? catLabel(t, c) : ''}{x.groupId ? ' · ' + (groups.find((g) => g.id === x.groupId)?.name ?? '') : ''}</span></div>
                        <span className={'fx-num ' + (x.type === 'income' ? 'fx-pos' : '')}>{x.type === 'income' ? '+' : '−'}{money(x.amountCents, x.currency)}</span>
                        {!x.transferId && <button type="button" className="fx-round sm" onClick={() => x.id.startsWith('sal-') ? (window.location.hash = '#/salarios') : openTxForm({ type: x.type, editId: x.id, amountCents: x.amountCents, description: x.description, date: x.date, categoryId: x.categoryId, accountId: x.accountId, groupId: x.groupId ?? undefined })} aria-label={L('Editar')}><Ic d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" size={15} /></button>}
                        <button type="button" className="fx-round sm" onClick={async () => { if (await appConfirm(fill(L('Apagar "{d}" de {m}?'), { d: x.description || L('este movimento'), m: money(x.amountCents) }), { danger: true, ok: L('Apagar'), icon: 'trash' })) remove(x.id); }} aria-label={t('common.delete')}><Ic d={ICON.trash} size={15} /></button>
                      </div>
                    );
                  })}
                  {trs.map((tr) => {
                    const out = active !== ALL_ACCOUNTS && tr.fromAccountId === active;
                    const into = active !== ALL_ACCOUNTS && tr.toAccountId === active;
                    return (
                      <div className="fx-item" key={tr.id} data-testid="transfer-row">
                        <div className="fx-avatar"><Ic d={ICON.repeat} size={16} /></div>
                        <div className="fx-item-main"><b>{nameOf(tr.fromAccountId)} → {nameOf(tr.toAccountId)}</b><span>{t('transactions.transfer')}{tr.note ? ' · ' + tr.note : ''}</span></div>
                        <span className={'fx-num ' + (into ? 'fx-pos' : '')}>{out ? '−' : into ? '+' : ''}{money(tr.amountCents)}</span>
                        <button type="button" className="fx-round sm" onClick={async () => { if (await appConfirm(fill(L('Apagar a transferência de {m}? O dinheiro volta para a conta de onde saiu.'), { m: money(tr.amountCents) }), { danger: true, ok: L('Apagar'), icon: 'trash' })) removeTr(tr.id); }} aria-label={t('common.delete')}><Ic d={ICON.trash} size={15} /></button>
                      </div>
                    );
                  })}
                </div>
              </div>
              {adHere && <Sponsored place="transactions" />}
              </Fragment>
            );
          })}
        </div>
      )}

    </div>
  );
}

/** Editar uma reserva de dinheiro para uma meta: ajustar valor, data, apagar ou tirar dinheiro. */
function ContribEdit({ c, money, onClose, onSaved }: { c: { goalId: string; idx: number; cents: number; date: string; name: string }; money: (n: number) => string; onClose: () => void; onSaved: () => void }) {
  const lang = loadSettings().language;
  const sign = c.cents < 0 ? -1 : 1;
  const [val, setVal] = useState(centsToInput(Math.abs(c.cents), lang)), [date, setDate] = useState(c.date), [err, setErr] = useState('');
  const [goal, setGoal] = useState<Goal | null>(null), [take, setTake] = useState(false), [takeVal, setTakeVal] = useState('');
  useEffect(() => { db.goals.get(c.goalId).then((g) => setGoal(g ?? null)).catch(() => {}); }, [c.goalId]);
  const abs = parseMoneyToCents(val) ?? 0, have = goal?.currentCents ?? 0, target = goal?.targetCents ?? 0;
  const newTotal = Math.max(0, have + (sign * abs - c.cents)), pct = target > 0 ? Math.min(100, Math.round((newTotal / target) * 100)) : 0;
  const bump = (d: number) => { setErr(''); setVal(centsToInput(Math.max(0, abs + d), lang)); };
  const save = async () => {
    if (abs <= 0) { setErr(L('Escreve um valor maior que zero.')); return; }
    const g = await db.goals.get(c.goalId), entry = g?.contributions?.[c.idx];
    if (!g || !entry) { onClose(); return; }
    const next = (g.contributions ?? []).map((x, i) => (i === c.idx ? { ...x, cents: sign * abs, date } : x));
    try { await db.goals.update(g.id, { contributions: next, currentCents: Math.max(0, g.currentCents + (sign * abs - entry.cents)), updatedAt: new Date().toISOString() }); } catch { setErr(L('Não foi possível guardar. Tenta outra vez.')); return; }
    onSaved();
  };
  const takeC = parseMoneyToCents(takeVal) ?? 0;
  const doTake = async () => {
    if (takeC <= 0) { setErr(L('Escreve um valor maior que zero.')); return; }
    if (takeC > have) { setErr(L('Não tens tanto dinheiro nesta meta.')); return; }
    try { await withdrawFromGoal(db, c.goalId, takeC); } catch { setErr(L('Não foi possível retirar. Tenta outra vez.')); return; }
    onSaved();
  };
  const steps = [500, 1000, 5000, 10000], cur = loadSettings().currency;
  return createPortal(<div className="spi-back nsv-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <section className="spi-card nsv-card ce-card" role="dialog" aria-modal="true" aria-label={L('Editar reserva')}>
      <div className="lim-hero goal ce-hero">
        <div className="lim-hero-top"><span className="gl-eic" aria-hidden="true">🎯</span><span className="lim-t"><small>{L('Meta')}</small><b>{c.name}</b></span><em>{pct}%</em></div>
        <div className="lim-bar" aria-hidden="true"><i style={{ width: pct + '%' }} /></div>
        <div className="lim-nums"><div className="good"><small>{L('Reservado agora')}</small><b>{money(have)}</b></div><div><small>{L('Objetivo')}</small><b>{money(target)}</b></div></div>
      </div>
      {!take ? <>
        <AmountField bare value={val} onChange={(v) => { setErr(''); setVal(v); }} currency={cur} />
        <div className="ce-chips" role="group" aria-label={L('Aumentar')}>
          {steps.map((n) => <button type="button" key={'p' + n} className="ce-chip up" onClick={() => bump(n)}>+{money(n)}</button>)}
          {steps.map((n) => <button type="button" key={'m' + n} className="ce-chip dn" onClick={() => bump(-n)}>−{money(n)}</button>)}
        </div>
        <p className="ce-prev">{L('Novo total reservado')}: <b>{money(newTotal)}</b></p>
        <DateRow label={L('Data')} value={date} onChange={setDate} />
        {err && <p className="nsv-sub ce-err">{err}</p>}
        <div className="nsv-acts"><button type="button" className="gl-act" onClick={onClose}>{L('Cancelar')}</button><button type="button" className="gl-act ok" onClick={save}><Ic d="M20 6 9 17l-5-5" size={16} />{L('Guardar')}</button></div>
        <div className="ce-more"><button type="button" className="gl-act" onClick={() => { setErr(''); setTake(true); }}><Ic d={ICON.takeOut} size={15} />{L('Retirar dinheiro da meta')}</button></div>
      </> : <>
        <p className="ce-prev">{L('Valor a retirar')}</p>
        <AmountField bare value={takeVal} onChange={(v) => { setErr(''); setTakeVal(v); }} currency={cur} autoFocus />
        <p className="ce-prev">{L('Novo total reservado')}: <b>{money(Math.max(0, have - takeC))}</b></p>
        {err && <p className="nsv-sub ce-err">{err}</p>}
        <div className="nsv-acts"><button type="button" className="gl-act" onClick={() => { setErr(''); setTake(false); }}>{L('Voltar')}</button><button type="button" className="gl-act ok" onClick={doTake}><Ic d="M20 6 9 17l-5-5" size={16} />{L('Confirmar retirada')}</button></div>
      </>}
    </section></div>, document.body);
}
