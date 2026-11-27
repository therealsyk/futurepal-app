// LABORATÓRIO (só na preview): duplicados e reconciliação — movimentos parecidos lado a lado, com a escolha de cada um.
// No protótipo nada é alterado: as escolhas só mudam o ecrã.
import { useEffect, useState, type CSSProperties } from 'react';
import { db } from '../db/app-db';
import type { Transaction, Account } from '../db/database';
import { formatMoney } from '../core/money';
import { loadSettings } from '../core/settings';
import { Ic } from '../ui/fx';
import { L } from '../i18n/phrases';

const T = L; // protótipo: textos só em português até ser aprovado
type Choice = 'both' | 'merge' | 'replace' | 'ignore';
interface Pair { id: string; a: Transaction & { src?: string }; b: Transaction & { src?: string }; why: string }
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z]/g, '').slice(0, 8);
const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5;

function findPairs(txs: Transaction[]): Pair[] {
  const out: Pair[] = [], live = txs.filter((t) => t.deletedAt === null && !t.transferId).sort((x, y) => x.date.localeCompare(y.date));
  for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length && days(live[i].date, live[j].date) <= 2; j++) {
    const a = live[i], b = live[j];
    if (a.amountCents === b.amountCents && a.type === b.type && norm(a.description) && norm(a.description) === norm(b.description)) out.push({ id: a.id + b.id, a, b, why: a.date === b.date ? T('Mesmo valor e descrição no mesmo dia') : T('Mesmo valor e descrição com 1–2 dias de diferença') });
  }
  return out.slice(0, 6);
}
// exemplos para o protótipo quando os dados não têm nenhum (um vindo do extrato e outro registado à mão)
const EXAMPLES = (today: string): Pair[] => [
  { id: 'ex1', why: 'Um veio do extrato e o outro registaste tu', a: { id: 'x1', date: today, type: 'expense', categoryId: '', description: 'Continente', amountCents: 4820, currency: 'EUR', createdAt: '', updatedAt: '', deletedAt: null, src: 'Registado à mão' }, b: { id: 'x2', date: today, type: 'expense', categoryId: '', description: 'COMPRA CONTINENTE LISBOA', amountCents: 4820, currency: 'EUR', createdAt: '', updatedAt: '', deletedAt: null, src: 'Extrato do banco' } },
  { id: 'ex2', why: 'Cobrado duas vezes no mesmo dia', a: { id: 'x3', date: today, type: 'expense', categoryId: '', description: 'Spotify', amountCents: 1099, currency: 'EUR', createdAt: '', updatedAt: '', deletedAt: null, src: 'Extrato do banco' }, b: { id: 'x4', date: today, type: 'expense', categoryId: '', description: 'Spotify', amountCents: 1099, currency: 'EUR', createdAt: '', updatedAt: '', deletedAt: null, src: 'Extrato do banco' } },
];

export function Duplicates() {
  const [pairs, setPairs] = useState<Pair[] | null>(null), [accs, setAccs] = useState<Account[]>([]), [done, setDone] = useState<Record<string, Choice>>({});
  useEffect(() => { Promise.all([db.transactions.toArray(), db.accounts.toArray()]).then(([t, a]) => { const p = findPairs(t); setPairs(p.length ? p : EXAMPLES(new Date().toLocaleDateString('sv-SE'))); setAccs(a); }).catch(() => {}); }, []);
  if (!pairs) return <section className="lab-card skel" />;
  const st = loadSettings(), money = (c: number) => formatMoney(c, st.currency, st.language);
  const day = (s: string) => new Date(s + 'T12:00:00').toLocaleDateString(st.language, { day: 'numeric', month: 'long' });
  const acc = (t: Transaction) => accs.find((a) => a.id === t.accountId)?.name ?? accs.find((a) => a.isDefault)?.name ?? '';
  const open = pairs.filter((p) => !done[p.id]);
  const LBL: Record<Choice, [string, string]> = { both: ['Manter os dois', 'São compras diferentes'], merge: ['Juntar num só', 'Fica um, com a informação dos dois'], replace: ['Ficar com o do extrato', 'Apaga o que registaste à mão'], ignore: ['Apagar o repetido', 'Foi cobrado duas vezes por engano'] };
  const card = (t: Pair['a']) => <div className="lab-dup-tx"><small>{t.src ?? acc(t)}</small><b>{t.description}</b><span>{day(t.date)}</span><em className={t.type === 'income' ? 'in' : 'out'}>{t.type === 'income' ? '+' : '−'}{money(t.amountCents)}</em></div>;

  return (
    <section className="lab-card lab-dup">
      <header className="lab-ch-head"><span className="lab-ch-ic">🔁</span><div><h3>{T('Possíveis repetidos')}</h3><small>{T('Encontrámos movimentos muito parecidos. Escolhe o que fazer com cada par: nada é apagado sem a tua escolha.')}</small></div>
        <span className="lab-dup-count" key={open.length}>{open.length}</span></header>
      {open.length === 0 && <p className="lab-ef-done">✨ {T('Tudo arrumado! Não há mais repetidos para rever.')}</p>}
      <div className="lab-dup-list">{pairs.map((p, i) => done[p.id] ? <p key={p.id} className="lab-dup-ok"><span>✓</span>{T(LBL[done[p.id]][0])} · {p.a.description}<button type="button" onClick={() => { const n = { ...done }; delete n[p.id]; setDone(n); }}>{T('Desfazer')}</button></p> : (
        <article key={p.id} className="lab-dup-pair" style={{ '--i': i } as CSSProperties}>
          <p className="lab-dup-why"><Ic d="M12 8v5M12 16h.01M12 3l9 16H3z" size={14} />{T(p.why)}</p>
          <div className="lab-dup-two">{card(p.a)}<span className="lab-dup-vs">≈</span>{card(p.b)}</div>
          <div className="lab-dup-acts">{(Object.keys(LBL) as Choice[]).filter((c) => c !== 'replace' || p.a.src || p.b.src).map((c) => <button key={c} type="button" className={c === 'both' ? 'main' : ''} onClick={() => setDone({ ...done, [p.id]: c })}><b>{T(LBL[c][0])}</b><small>{T(LBL[c][1])}</small></button>)}</div>
        </article>
      ))}</div>
      <small className="lab-note">{T('No protótipo, as escolhas não mudam os teus dados.')}</small>
    </section>
  );
}
