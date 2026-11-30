// Revisão do mês (Resumo): o essencial do mês escolhido em cartões e conquistas por progresso real.
import { useEffect, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { db } from '../db/app-db';
import type { Account, Budget, Category, Transaction, Transfer } from '../db/database';
import { formatMoney } from '../core/money';
import { loadSettings } from '../core/settings';
import { CatIcon, catLabel } from '../ui/fx';
import { L } from '../i18n/phrases';
import { currentDbName } from '../db/app-db';
import { usePopSlot } from '../core/popQueue';
import { Ic } from '../ui/fx';

interface Data { txs: Transaction[]; cats: Category[]; budgets: Budget[]; trs: Transfer[]; accs: Account[] }
const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

export function MonthReview({ y: y0, m: m0, months, title, compact, bare }: { y: number; m: number; months?: Array<{ y: number; m: number }>; title?: string; compact?: boolean; bare?: boolean }) {
  const { t } = useTranslation();
  const [d, setD] = useState<Data | null>(null);
  // vários meses (Anual ou um intervalo): muda-se entre eles aqui; começa no mais recente
  const list = months && months.length > 1 ? months : null, mkey = list ? list.map((x) => x.y * 12 + x.m).join() : '';
  const [idx, setIdx] = useState(list ? list.length - 1 : 0);
  useEffect(() => { setIdx(list ? list.length - 1 : 0); }, [mkey]); // eslint-disable-line react-hooks/exhaustive-deps
  const pickM = list ? list[Math.min(idx, list.length - 1)] : { y: y0, m: m0 }, y = pickM.y, m = pickM.m;
  useEffect(() => { Promise.all([db.transactions.toArray(), db.categories.toArray(), db.budgets.toArray(), db.transfers.toArray(), db.accounts.toArray()]).then(([txs, cats, budgets, trs, accs]) => setD({ txs: txs.filter((x) => x.deletedAt === null), cats, budgets: budgets.filter((b) => b.deletedAt === null), trs: trs.filter((x) => x.deletedAt === null), accs })).catch(() => {}); }, []);
  if (!d) return <section className="mrv-card skel" />;
  const st = loadSettings(), money = (c: number) => formatMoney(c, st.currency, st.language);
  const now = new Date(), cur = new Date(y, m, 1), prev = new Date(cur.getFullYear(), cur.getMonth() - 1, 1), isNow = y === now.getFullYear() && m === now.getMonth();
  const k = ym(cur), pk = ym(prev);
  const exp = (key: string) => d.txs.filter((x) => x.date.startsWith(key) && x.type === 'expense' && !x.transferId && !x.id.startsWith('tr-'));
  const spent = exp(k).reduce((a, x) => a + x.amountCents, 0), spentPrev = exp(pk).reduce((a, x) => a + x.amountCents, 0);
  const income = d.txs.filter((x) => x.date.startsWith(k) && x.type === 'income' && !x.transferId).reduce((a, x) => a + x.amountCents, 0);
  const sav = new Set(d.accs.filter((a) => a.type === 'savings').map((a) => a.id));
  const saved = d.trs.filter((x) => x.date.startsWith(k) && sav.has(x.toAccountId) && !sav.has(x.fromAccountId)).reduce((a, x) => a + x.amountCents, 0);
  const daysLogged = new Set(d.txs.filter((x) => x.date.startsWith(k)).map((x) => x.date)).size;
  const byCat = (key: string) => { const m = new Map<string, number>(); for (const x of exp(key)) m.set(x.categoryId, (m.get(x.categoryId) ?? 0) + x.amountCents); return m; };
  const cm = byCat(k), pm = byCat(pk);
  const top = [...cm].sort((a, b) => b[1] - a[1])[0];
  const drop = [...pm].map(([id, c]) => [id, c - (cm.get(id) ?? 0)] as const).sort((a, b) => b[1] - a[1])[0];
  const bud = d.budgets.filter((b) => b.year === cur.getFullYear() && b.month === cur.getMonth() + 1);
  const within = bud.filter((b) => (cm.get(b.categoryId) ?? 0) <= b.limitCents).length;
  const pct = spentPrev ? Math.round(((spent - spentPrev) / spentPrev) * 100) : 0;
  const cat = (id: string) => d.cats.find((c) => c.id === id);
  const prevName = prev.toLocaleDateString(st.language, { month: 'long' });
  const badges = [
    { ok: daysLogged >= 20, emoji: '✍️', title: L('Registo em dia'), text: `${daysLogged} ${L('dias com registos')}`, how: L('Regista em 20 dias do mês') },
    { ok: spentPrev > 0 && spent < spentPrev, emoji: '📉', title: L('Gastaste menos'), text: spentPrev ? `${Math.abs(pct)}% ${spent < spentPrev ? L('menos que em') : L('mais que em')} ${prevName}` : '—', how: `${L('Gasta menos do que em')} ${prevName}` },
    { ok: bud.length > 0 && within === bud.length, emoji: '🎯', title: L('Dentro dos limites'), text: bud.length ? `${within} ${L('de')} ${bud.length} ${L('limites cumpridos')}` : L('Sem limites definidos'), how: L('Cumpre todos os limites do mês') },
    { ok: saved > 0, emoji: '🐷', title: L('Poupança feita'), text: saved ? `${money(saved)} ${L('postos de lado')}` : L('Nada posto de lado'), how: L('Transfere algum valor para uma poupança') },
    { ok: income > 0 && spent < income * 0.8, emoji: '💪', title: L('Sobrou dinheiro'), text: income ? `${Math.max(0, Math.round((1 - spent / income) * 100))}% ${L('do rendimento sobrou')}` : '—', how: L('Gasta menos de 80% do que recebes') },
  ];
  const won = badges.filter((b) => b.ok).length;

  return (
    <section className={'mrv-rev' + (compact ? ' compact' : bare ? ' bare' : ' mv-card')}>
      {!compact && !bare && <div className="pco-mhead"><span className="pco-mic">🏁</span><h3>{title ?? L('Revisão do mês')}</h3>
        {list ? <div className="mrv-nav">
          <button type="button" disabled={idx <= 0} onClick={() => setIdx(idx - 1)} aria-label={L('Mês anterior')}><Ic d="M15 18l-6-6 6-6" size={15} /></button>
          <span key={idx}>{cur.toLocaleDateString(st.language, { month: 'long', year: list[0].y !== list[list.length - 1].y ? 'numeric' : undefined })}{isNow && <em>{L('até agora')}</em>}</span>
          <button type="button" disabled={idx >= list.length - 1} onClick={() => setIdx(idx + 1)} aria-label={L('Mês seguinte')}><Ic d="M9 6l6 6-6 6" size={15} /></button>
          {list.length <= 12 && <i className="dots" aria-hidden="true">{list.map((_, i) => <b key={i} className={i === idx ? 'on' : ''} onClick={() => setIdx(i)} />)}</i>}
        </div> : isNow && <span className="mrv-sofar">{L('até agora')}</span>}</div>}
      <div className={'mrv-rev-hero tone-' + (won >= 4 ? 'good' : won >= 2 ? 'mid' : 'low')} key={'h' + k}>
        <span className="mrv-rev-emo">{won >= 4 ? '🏆' : won >= 2 ? '🙂' : '🌱'}</span>
        <div><b>{list && <span className="mrv-mname">{cur.toLocaleDateString(st.language, { month: 'long' })}: </span>}{won >= 4 ? L('Grande mês!') : won >= 2 ? L('Bom mês, com espaço para melhorar') : L('Um mês para recomeçar com calma')}</b><small>{won} {L('de')} {badges.length} {L('conquistas')}</small></div>
      </div>
      {!compact && <div className="mrv-rev-cards" key={'c' + k}>
        <div style={{ '--i': 0 } as CSSProperties}><small>{L('Gastaste')}</small><b className={spentPrev > 0 ? (spent < spentPrev ? 'v-good' : pct > 10 ? 'v-bad' : 'v-mid') : 'v-neu'}>{money(spent)}</b>{spentPrev > 0 && (pct === 0 ? <em>{L('Igual a')} {prevName}</em> : <em className={spent < spentPrev ? 'ok' : 'bad'}>{spent < spentPrev ? '▼' : '▲'} {Math.abs(pct)}% {L('vs')} {prevName}</em>)}</div>
        {bare && <div style={{ '--i': 0.5 } as CSSProperties}><small>{L('Recebeste')}</small><b className={income > 0 ? 'v-good' : 'v-neu'}>{money(income)}</b><em className={income >= spent ? 'ok' : 'bad'}>{income >= spent ? L('Sobraram') + ' ' + money(income - spent) : L('Faltaram') + ' ' + money(spent - income)}</em></div>}
        {bare && daysLogged > 0 && <div style={{ '--i': 1.5 } as CSSProperties}><small>{L('Média por dia')}</small><b className="v-neu">{money(Math.round(spent / Math.max(1, new Date(y, m + 1, 0).getDate())))}</b><em>{daysLogged} {L('dias com registos')}</em></div>}
        <div style={{ '--i': 1 } as CSSProperties}><small>{L('Puseste de lado')}</small><b className={saved > 0 ? 'v-good' : 'v-mid'}>{money(saved)}</b><em>{L('em poupanças')}</em></div>
        {top && <div style={{ '--i': 2 } as CSSProperties}><small>{L('Onde foi mais')}</small><b className="row v-mid"><CatIcon cat={cat(top[0]) ?? {}} size={24} />{cat(top[0]) ? catLabel(t, cat(top[0])!) : ''}</b><em>{money(top[1])}</em></div>}
        {drop && drop[1] > 0 && <div style={{ '--i': 3 } as CSSProperties}><small>{L('Onde poupaste mais')}</small><b className="row v-good"><CatIcon cat={cat(drop[0]) ?? {}} size={24} />{cat(drop[0]) ? catLabel(t, cat(drop[0])!) : ''}</b><em className="ok">−{money(drop[1])} {L('que em')} {prevName}</em></div>}
      </div>}
      <p className="mrv-ef-q">{L('Conquistas do mês')}</p>
      <div className="mrv-rev-badges" key={'b' + k}>{badges.map((b, i) => <div key={b.title} className={'mrv-badge' + (b.ok ? ' ok' : '')} style={{ '--i': i } as CSSProperties}>
        {b.ok && <i className="mrv-tick" aria-hidden="true"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg></i>}<span>{b.ok ? b.emoji : '🔒'}</span><b>{b.title}</b><small>{b.ok ? b.text : b.how}</small></div>)}</div>
    </section>
  );
}

const SHOWN = () => `wallet.mrvShown.${currentDbName()}`;
const POP_MS = 22000; // tempo para ler, depois fecha sozinho
/** No 1.º dia de cada mês: pop-up ao centro (desliza de cima para baixo, fundo desfocado) com o resultado do mês que acabou. */
export function MonthEndPopup() {
  const [show, setShow] = useState<{ y: number; m: number } | null>(null), [closing, setClosing] = useState(false), [hover, setHover] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => {
      (async () => {
        const n = new Date();
        if (n.getDate() !== 1) return; // só no primeiro dia do mês
        const prev = new Date(n.getFullYear(), n.getMonth() - 1, 1), key = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`;
        if (localStorage.getItem(SHOWN()) === key) return;
        const any = (await db.transactions.where('date').between(key + '-01', key + '-31', true, true).toArray()).some((x) => x.deletedAt === null);
        if (!any) return;
        setShow({ y: prev.getFullYear(), m: prev.getMonth() });
      })().catch(() => {});
    }, 2500);
    return () => clearTimeout(id);
  }, []);
  const turn = usePopSlot('month-end', !!show, 3);
  const close = () => {
    if (!show || closing) return;
    try { localStorage.setItem(SHOWN(), `${show.y}-${String(show.m + 1).padStart(2, '0')}`); } catch { /* */ }
    setClosing(true); setTimeout(() => { setShow(null); setClosing(false); }, 320);
  };
  // fecha sozinho depois de uns segundos (pausa se a pessoa pôr o rato em cima)
  useEffect(() => {
    if (!show || !turn || hover || closing) return;
    const id = setTimeout(close, POP_MS);
    return () => clearTimeout(id);
  }, [show, turn, hover, closing]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!show) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [show, closing]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!show || !turn) return null;
  const name = new Date(show.y, show.m, 1).toLocaleDateString(loadSettings().language, { month: 'long', year: 'numeric' });
  return createPortal(
    <div className={'mrp-back' + (closing ? ' out' : '')} onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <section className="mrp-card" role="dialog" aria-modal="true" aria-label={`${L('Como correu')} ${name}`} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)} onTouchStart={() => setHover(true)} onTouchEnd={() => setTimeout(() => setHover(false), 4000)}>
        <header><span className="mrp-ic">🏁</span><div><small>{L('Revisão do mês')}</small><h2>{`${L('Como correu')} ${name}`}</h2></div>
          <button type="button" className="mrp-x" onClick={close} aria-label={L('Fechar')}><Ic d="M6 6l12 12M18 6 6 18" size={16} /></button></header>
        <div className="mrp-body"><MonthReview y={show.y} m={show.m} bare /></div>
        <footer><button type="button" className="mrp-go" onClick={close}><span className="mrp-go-spark" aria-hidden="true">✨</span><span className="mrp-go-t">{L('Boa! Vamos a este mês')}</span><span className="mrp-go-arrow"><Ic d="M5 12h14M13 6l6 6-6 6" size={16} /></span></button></footer>
        <i className={'mrp-time' + (hover ? ' paused' : '')} style={{ animationDuration: POP_MS + 'ms' }} aria-hidden="true" />
      </section>
    </div>, document.body);
}
