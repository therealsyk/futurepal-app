// Um dia do calendário: resumo e movimentos do dia (a mesma lista da página Movimentos).
// PC: folha do dia, a semana (toca para mudar de dia) e três caixas. Telemóvel: versão compacta, com setas para o dia anterior/seguinte.
import { useCallback, useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { db } from '../db/app-db';
import type { Account, Category, Transaction } from '../db/database';
import { activeCategories, softDelete, transactionsOnDay } from '../core/finance';
import { allAccounts, loadTransfers, removeTransfer } from '../core/accounts';
import { formatMoney } from '../core/money';
import { loadSettings } from '../core/settings';
import { PC_MOBILE } from '../core/uiMode';
import { L } from '../i18n/phrases';
import { Ic, ICON } from '../ui/fx';
import { CountMoney } from '../ui/CountMoney';
import { MovementDay, type DayMoves } from '../ui/MovementDay';
import { openTxForm, useTxSaved } from '../ui/TxForm';
import { ContribEdit } from './Transactions';
import '../ui/day-detail.css';

type Edit = { goalId: string; idx: number; cents: number; date: string; name: string };
const shiftDay = (iso: string, by: number) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + by); return d.toLocaleDateString('sv-SE'); };

// ícones soltos à volta da folha do dia: carrinho, chávena e saco de compras
const AROUND: Array<[string, string]> = [['a', 'M3 4h2l2.4 11h10.2L20 7H6M9 20h.01M17 20h.01'], ['b', 'M5 8h11v6a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5zM16 10h2a2 2 0 0 1 0 5h-2M8 3v2M12 3v2'], ['c', 'M6 8h12l1 12H5zM9 8V7a3 3 0 0 1 6 0v1']];

const KPI_IC: Record<string, string> = { exp: 'M12 5v14M5 12l7 7 7-7', inc: 'M12 19V5M5 12l7-7 7 7', bal: 'M12 3v18M17 7H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6' };

/** Dia sem movimentos: o botão de registar é o centro da animação (a folha do dia recebe as moedas). */
function DayEmpty({ day, title, action, onAdd }: { day: number; title: string; action: string; onAdd: () => void }) {
  return (
    <div className="lgw dd-empty" onClick={onAdd}>
      <h3>{title}</h3>
      <p>{L('Gastaste algo neste dia? Regista em poucos segundos.')}</p>
      <div className="lgw-art">
        <svg viewBox="0 0 280 180" preserveAspectRatio="none" aria-hidden="true"><path d="M36 108Q80 108 140 82M244 108Q200 108 140 82M140 16V82" /></svg>
        {AROUND.map(([k, d]) => <span key={k} className={'lgw-who ' + k} aria-hidden="true"><Ic d={d} size={17} /></span>)}
        {['a', 'b', 'c'].map((k) => <i key={k} className={'lgw-coin ' + k} aria-hidden="true">€</i>)}
        <button type="button" className="dd-orb" aria-label={action}>
          <span className="dd-core"><i aria-hidden="true" /><i aria-hidden="true" /><span className="dd-sheet" aria-hidden="true"><b>{day}</b></span><em aria-hidden="true"><Ic d={ICON.plus} size={16} /></em></span>
          <span className="dd-label">{action}</span>
        </button>
      </div>
    </div>
  );
}

export default function DayDetail() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const date = useParams<{ date: string }>().date ?? new Date().toLocaleDateString('sv-SE');
  const settings = loadSettings();
  const [cats, setCats] = useState<Category[]>([]), [accounts, setAccounts] = useState<Account[]>([]);
  const [day, setDay] = useState<(DayMoves & { date: string; all: Transaction[] }) | null>(null);
  const [openRow, setOpenRow] = useState<string | null>(null), [editMode, setEditMode] = useState(false), [cedit, setCedit] = useState<Edit | null>(null);

  const [week, setWeek] = useState<Array<{ date: string; spent: number }>>([]);

  const refresh = useCallback(async () => {
    const monday = shiftDay(date, -((new Date(date + 'T12:00:00').getDay() + 6) % 7));
    const days = Array.from({ length: 7 }, (_, i) => shiftDay(monday, i));
    Promise.all(days.map(async (d) => ({ date: d, spent: (await transactionsOnDay(db, d)).filter((x) => x.type === 'expense').reduce((n, x) => n + x.amountCents, 0) }))).then(setWeek).catch(() => {});
    const [all, trs, goals, cs, accs] = await Promise.all([transactionsOnDay(db, date), loadTransfers(db), db.goals.toArray(), activeCategories(db), allAccounts(db)]);
    const gls = goals.filter((g) => g.deletedAt === null).flatMap((g) => (g.contributions ?? []).map((c, i) => ({ c, i })).filter((x) => x.c.date === date)
      .map(({ c, i }) => ({ key: g.id + i, name: g.name, cents: c.cents, acc: c.accountId ?? g.accountIds?.[0], note: c.note, goalId: g.id, idx: i, date: c.date })));
    setCats(cs); setAccounts(accs.filter((a) => a.deletedAt === null));
    setDay({ date, all, txs: [...all].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), trs: trs.filter((x) => x.date === date), gls });
  }, [date]);
  useEffect(() => { setOpenRow(null); refresh().catch(() => {}); }, [refresh]);
  useTxSaved(() => { refresh().catch(() => {}); });

  const at = new Date(date + 'T12:00:00');
  const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(settings.language, o).format(at);
  const money = (c: number) => formatMoney(c, settings.currency, settings.language);
  const ready = day?.date === date ? day : null;
  const spent = ready?.all.filter((x) => x.type === 'expense').reduce((s, x) => s + x.amountCents, 0) ?? 0;
  const earned = ready?.all.filter((x) => x.type === 'income').reduce((s, x) => s + x.amountCents, 0) ?? 0;
  const count = ready ? ready.txs.filter((x) => !x.transferId).length + ready.trs.length + ready.gls.length : 0;
  const kpis: Array<[string, string, string, string]> = [
    ['exp', t('overview.expenses'), money(spent), spent ? 'fx-neg' : ''],
    ['inc', t('overview.incomes'), money(earned), earned ? 'fx-pos' : ''],
    ['bal', t('calendar.dayTotal'), money(earned - spent), earned - spent < 0 ? 'fx-neg' : earned > spent ? 'fx-pos' : ''],
  ];
  const back = () => navigate('/calendario');
  const open = (d: string) => navigate(`/dia/${d}`, { replace: true });
  const go = (by: number) => open(shiftDay(date, by));
  const weekMax = Math.max(0, ...week.map((w) => w.spent));

  const list = ready && (
    <div className="tx-simple dd-list" key={date}><div className="txs-new mv sh">
      <section className={'mv-card' + (editMode ? ' txs-editing' : '')}>
        <div className="mv-card-head"><h2>{t('txs.list')}</h2>{count > 0 && <button type="button" className={'txs-editmode' + (editMode ? ' on' : '')} aria-pressed={editMode} aria-label={L('Editar movimentos')} onClick={() => setEditMode(!editMode)}><Ic d={editMode ? 'M20 6 9 17l-5-5' : 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4'} size={16} /></button>}</div>
        {count === 0
          ? <DayEmpty day={at.getDate()} title={t('calendar.noExpenses')} action={t('transactions.new')} onAdd={() => openTxForm({ type: 'expense', date })} />
          : <MovementDay day={date} g={ready} cats={cats} accounts={accounts} money={money} openRow={openRow} setOpenRow={setOpenRow} head={false} editGoal={setCedit} refresh={refresh}
              remove={async (id) => { await softDelete(db, 'transactions', id); await refresh(); }} removeTr={async (id) => { await removeTransfer(db, id); await refresh(); }} />}
      </section>
    </div></div>
  );

  return (
    <div className={'fx-page dd-page' + (PC_MOBILE ? '' : ' dd-apk')}>
      {cedit && <ContribEdit c={cedit} money={money} onClose={() => setCedit(null)} onSaved={() => { setCedit(null); refresh().catch(() => {}); }} />}
      {PC_MOBILE ? <>
        <section className="mv-card ddp-hero">
          <div className="ddp-top">
            <span className="ddp-leaf" key={'l' + date} aria-hidden="true"><small>{fmt({ month: 'short' })}</small><b>{at.getDate()}</b></span>
            <div className="ddp-title" key={'t' + date}><h1>{fmt({ weekday: 'long' })}</h1><p>{fmt({ day: 'numeric', month: 'long', year: 'numeric' })}</p></div>
            <button type="button" className="ddp-back" onClick={back}><Ic d={ICON.left} size={16} />{t('calendar.backToCalendar')}</button>
          </div>
          <div className="ddp-week">
            <button type="button" className="ddp-arrow" onClick={() => go(-1)} aria-label={L('Dia anterior')}><Ic d={ICON.left} size={18} /></button>
            <div className="ddp-days">{week.map((w, i) => (
              <button type="button" key={w.date} className={(w.date === date ? 'on' : '') + (w.spent ? ' has' : '')} aria-current={w.date === date ? 'date' : undefined} style={{ ['--i' as string]: i, ['--h' as string]: weekMax ? w.spent / weekMax : 0 }} onClick={() => open(w.date)}>
                <small>{new Intl.DateTimeFormat(settings.language, { weekday: 'short' }).format(new Date(w.date + 'T12:00:00'))}</small>
                <b>{Number(w.date.slice(8))}</b>
                <i aria-hidden="true"><u /></i>
                <em>{w.spent ? money(w.spent) : '—'}</em>
              </button>
            ))}</div>
            <button type="button" className="ddp-arrow" onClick={() => go(1)} aria-label={L('Dia seguinte')}><Ic d={ICON.right} size={18} /></button>
          </div>
        </section>
        <div className="ddp-kpis" key={'k' + date} data-day-kpis="1">
          {kpis.map(([k, label, , tone], i) => (
            <div className={'mv-card ddp-kpi ' + k} key={k} style={{ ['--i' as string]: i }}>
              <span aria-hidden="true"><Ic d={KPI_IC[k]} size={20} /></span>
              <div><small>{label}</small><b className={tone}><CountMoney cents={k === 'exp' ? spent : k === 'inc' ? earned : earned - spent} money={money} /></b></div>
            </div>
          ))}
        </div>
      </> : <>
        <button type="button" className="dd-back" onClick={back}><Ic d={ICON.left} size={16} />{t('calendar.backToCalendar')}</button>
        <section className="mv-card dd-hero">
          <div className="dd-nav">
            <button type="button" onClick={() => go(-1)} aria-label={L('Dia anterior')}><Ic d={ICON.left} size={18} /></button>
            <div className="dd-date" key={date}><b>{fmt({ weekday: 'long' })}</b><small>{fmt({ day: 'numeric', month: 'long', year: 'numeric' })}</small></div>
            <button type="button" onClick={() => go(1)} aria-label={L('Dia seguinte')}><Ic d={ICON.right} size={18} /></button>
          </div>
          <div className="dd-kpis" key={'k' + date}>{kpis.map(([k, label, v, tone], i) => <div key={k} style={{ ['--i' as string]: i }}><small>{label}</small><b className={tone} style={{ ['--len' as string]: Math.max(8, v.length) }}>{v}</b></div>)}</div>
        </section>
      </>}
      {list}
    </div>
  );
}
