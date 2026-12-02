// LABORATÓRIO (só na preview): revisão do mês — o essencial do mês em cartões e conquistas por progresso real.
import { useEffect, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { db } from '../db/app-db';
import type { Account, Budget, Category, Transaction, Transfer } from '../db/database';
import { formatMoney } from '../core/money';
import { loadSettings } from '../core/settings';
import { CatIcon, catLabel } from '../ui/fx';
import { L } from '../i18n/phrases';
import { pctDelta } from '../core/compare';

const T = L; // protótipo: textos só em português até ser aprovado
interface Data { txs: Transaction[]; cats: Category[]; budgets: Budget[]; trs: Transfer[]; accs: Account[] }
const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

export function MonthReview() {
  const { t } = useTranslation();
  const [d, setD] = useState<Data | null>(null), [off, setOff] = useState(1);
  useEffect(() => { Promise.all([db.transactions.toArray(), db.categories.toArray(), db.budgets.toArray(), db.transfers.toArray(), db.accounts.toArray()]).then(([txs, cats, budgets, trs, accs]) => setD({ txs: txs.filter((x) => x.deletedAt === null), cats, budgets: budgets.filter((b) => b.deletedAt === null), trs: trs.filter((x) => x.deletedAt === null), accs })).catch(() => {}); }, []);
  if (!d) return <section className="lab-card skel" />;
  const st = loadSettings(), money = (c: number) => formatMoney(c, st.currency, st.language);
  const now = new Date(), cur = new Date(now.getFullYear(), now.getMonth() - off, 1), prev = new Date(cur.getFullYear(), cur.getMonth() - 1, 1);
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
  const dv = pctDelta(spent, spentPrev), pct = dv === null ? null : Math.round(dv * 100);
  const cat = (id: string) => d.cats.find((c) => c.id === id);
  const monthName = cur.toLocaleDateString(st.language, { month: 'long' }), prevName = prev.toLocaleDateString(st.language, { month: 'long' });
  const badges = [
    { ok: daysLogged >= 20, emoji: '✍️', title: T('Registo em dia'), text: `${daysLogged} ${T('dias com registos')}`, how: T('Regista em 20 dias do mês') },
    { ok: pct !== null && spent < spentPrev, emoji: '📉', title: T('Gastaste menos'), text: pct !== null ?`${Math.abs(pct)}% ${spent < spentPrev ? T('menos que em') : T('mais que em')} ${prevName}` : '—', how: `${T('Gasta menos do que em')} ${prevName}` },
    { ok: bud.length > 0 && within === bud.length, emoji: '🎯', title: T('Dentro dos limites'), text: bud.length ? `${within} ${T('de')} ${bud.length} ${T('limites cumpridos')}` : T('Sem limites definidos'), how: T('Cumpre todos os limites do mês') },
    { ok: saved > 0, emoji: '🐷', title: T('Poupança feita'), text: saved ? `${money(saved)} ${T('postos de lado')}` : T('Nada posto de lado'), how: T('Transfere algum valor para uma poupança') },
    { ok: income > 0 && spent < income * 0.8, emoji: '💪', title: T('Sobrou dinheiro'), text: income ? `${Math.max(0, Math.round((1 - spent / income) * 100))}% ${T('do rendimento sobrou')}` : '—', how: T('Gasta menos de 80% do que recebes') },
  ];
  const won = badges.filter((b) => b.ok).length;

  return (
    <section className="lab-card lab-rev">
      <header className="lab-cal-head">
        <button type="button" className="lab-cal-nav" onClick={() => setOff(off + 1)} aria-label={T('Mês anterior')}>‹</button>
        <b className="lab-cal-month" key={k}>{T('O teu')} {monthName}</b>
        <button type="button" className="lab-cal-nav" disabled={off <= 0} onClick={() => setOff(off - 1)} aria-label={T('Mês seguinte')}>›</button>
      </header>
      <div className="lab-rev-hero" key={'h' + k}>
        <span className="lab-rev-emo">{won >= 4 ? '🏆' : won >= 2 ? '🙂' : '🌱'}</span>
        <div><b>{won >= 4 ? T('Grande mês!') : won >= 2 ? T('Bom mês, com espaço para melhorar') : T('Um mês para recomeçar com calma')}</b><small>{won} {T('de')} {badges.length} {T('conquistas')}</small></div>
      </div>
      <div className="lab-rev-cards" key={'c' + k}>
        <div style={{ '--i': 0 } as CSSProperties}><small>{T('Gastaste')}</small><b>{money(spent)}</b>{pct !== null && (pct === 0 ? <em>{T('Igual a')} {prevName}</em> : <em className={spent < spentPrev ? 'ok' : 'bad'}>{spent < spentPrev ? '▼' : '▲'} {Math.abs(pct)}% {T('vs')} {prevName}</em>)}</div>
        <div style={{ '--i': 1 } as CSSProperties}><small>{T('Puseste de lado')}</small><b className="pos">{money(saved)}</b><em>{T('em poupanças')}</em></div>
        {top && <div style={{ '--i': 2 } as CSSProperties}><small>{T('Onde foi mais')}</small><b className="row"><CatIcon cat={cat(top[0]) ?? {}} size={24} />{cat(top[0]) ? catLabel(t, cat(top[0])!) : ''}</b><em>{money(top[1])}</em></div>}
        {drop && drop[1] > 0 && <div style={{ '--i': 3 } as CSSProperties}><small>{T('Onde poupaste mais')}</small><b className="row"><CatIcon cat={cat(drop[0]) ?? {}} size={24} />{cat(drop[0]) ? catLabel(t, cat(drop[0])!) : ''}</b><em className="ok">−{money(drop[1])} {T('que em')} {prevName}</em></div>}
      </div>
      <p className="lab-ef-q">{T('Conquistas do mês')}</p>
      <div className="lab-rev-badges" key={'b' + k}>{badges.map((b, i) => <div key={b.title} className={'lab-badge' + (b.ok ? ' ok' : '')} style={{ '--i': i } as CSSProperties}>
        <span>{b.ok ? b.emoji : '🔒'}</span><b>{b.title}</b><small>{b.ok ? b.text : b.how}</small></div>)}</div>
    </section>
  );
}
