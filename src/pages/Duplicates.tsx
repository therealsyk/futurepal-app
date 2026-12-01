// Possíveis repetidos (Transações): um botão pequeno que só aparece quando há pares parecidos; abre uma janela para decidir cada um.
import { useEffect, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import type { Category } from '../db/database';
import { currentDbName, db } from '../db/app-db';
import type { Transaction, Account } from '../db/database';
import { formatMoney } from '../core/money';
import { loadSettings } from '../core/settings';
import { Ic, catLabel } from '../ui/fx';
import { L } from '../i18n/phrases';
import { BottomSheet } from './SimplePages';

type Choice = 'both' | 'merge' | 'remove';
interface Pair { id: string; a: Transaction; b: Transaction; why: string }
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z]/g, '').slice(0, 8);
const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5;
const OK_KEY = () => `wallet.dupOk.${currentDbName()}`; // pares que a pessoa disse que são diferentes
const loadOk = (): string[] => { try { return JSON.parse(localStorage.getItem(OK_KEY()) || '[]') as string[]; } catch { return []; } };

/** Mesmo valor, mesmo tipo e a mesma descrição, com no máximo 2 dias de diferença. */
function findPairs(txs: Transaction[]): Pair[] {
  const ok = new Set(loadOk()), out: Pair[] = [];
  const live = txs.filter((t) => t.deletedAt === null && !t.transferId && !t.id.startsWith('sal-')).sort((x, y) => x.date.localeCompare(y.date));
  for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length && days(live[i].date, live[j].date) <= 2; j++) {
    const a = live[i], b = live[j], id = a.id + '|' + b.id;
    if (!ok.has(id) && a.amountCents === b.amountCents && a.type === b.type && norm(a.description) && norm(a.description) === norm(b.description))
      out.push({ id, a, b, why: a.date === b.date ? L('Mesmo valor e descrição no mesmo dia') : L('Mesmo valor e descrição com 1–2 dias de diferença') });
  }
  return out;
}
const DUP_EVENT = 'wallet:dups';
/** Pares por rever (para o aviso no sino). */
export async function dupPairs(): Promise<string[]> { return findPairs(await db.transactions.toArray()).map((p) => p.id); }
function usePairs() {
  const [pairs, setPairs] = useState<Pair[] | null>(null);
  useEffect(() => {
    const go = () => { db.transactions.toArray().then((t) => setPairs(findPairs(t))).catch(() => {}); };
    go(); window.addEventListener('wallet:tx-saved', go); window.addEventListener(DUP_EVENT, go);
    return () => { window.removeEventListener('wallet:tx-saved', go); window.removeEventListener(DUP_EVENT, go); };
  }, []);
  return pairs;
}

/** Botão discreto no topo das Transações: só aparece quando há possíveis repetidos. */
export function DupButton() {
  const pairs = usePairs(), [open, setOpen] = useState(() => /[?&]rever=1/.test(window.location.hash));
  if (!pairs || (!pairs.length && !open)) return null;
  return (<>
    {pairs.length > 0 && <button type="button" className="dup-btn" onClick={() => setOpen(true)} title={L('Possíveis repetidos')}>
      <span className="ic">🔁</span><span className="t">{pairs.length} {pairs.length === 1 ? L('possível repetido') : L('possíveis repetidos')}</span><em>{L('Rever')}</em>
    </button>}
    {open && <BottomSheet title={L('Possíveis repetidos')} onClose={() => setOpen(false)}><DupReview /></BottomSheet>}
  </>);
}

function DupReview() {
  const { t: tt } = useTranslation();
  const pairs = usePairs(), [accs, setAccs] = useState<Account[]>([]), [done, setDone] = useState<Record<string, { c: Choice; undo: () => Promise<void> }>>({});
  const [at, setAt] = useState(0), [list, setList] = useState<Pair[] | null>(null), [cats, setCats] = useState<Category[]>([]), [open, setOpen] = useState<Record<string, boolean>>({}); // as duas caixas abrem de forma independente, para as poderes comparar
  useEffect(() => { db.accounts.toArray().then(setAccs).catch(() => {}); db.categories.toArray().then(setCats).catch(() => {}); }, []);
  useEffect(() => { if (pairs && !list) setList(pairs); }, [pairs, list]);
  if (!list) return <div className="dup-skel" />;
  const st = loadSettings(), money = (c: number) => formatMoney(c, st.currency, st.language);
  const day = (s: string) => new Date(s + 'T12:00:00').toLocaleDateString(st.language, { day: 'numeric', month: 'long' });
  const acc = (t: Transaction) => accs.find((a) => a.id === t.accountId)?.name ?? accs.find((a) => a.isDefault)?.name ?? '';
  const LBL: Record<Choice, [string, string]> = { both: ['Manter os dois', 'São compras diferentes'], merge: ['Juntar num só', 'Fica um, com a descrição mais completa'], remove: ['Apagar o repetido', 'Foi registado ou cobrado duas vezes'] };
  const act = async (p: Pair, c: Choice) => {
    const now = new Date().toISOString();
    let undo = async () => {};
    if (c === 'both') { const ok = loadOk(); localStorage.setItem(OK_KEY(), JSON.stringify([...ok, p.id])); undo = async () => { localStorage.setItem(OK_KEY(), JSON.stringify(loadOk().filter((x) => x !== p.id))); }; }
    else {
      const keep = p.a, drop = p.b, oldDesc = keep.description;
      if (c === 'merge' && drop.description.length > keep.description.length) await db.transactions.update(keep.id, { description: drop.description, updatedAt: now });
      await db.transactions.update(drop.id, { deletedAt: now, updatedAt: now });
      undo = async () => { const t2 = new Date().toISOString(); await db.transactions.update(drop.id, { deletedAt: null, updatedAt: t2 }); if (c === 'merge') await db.transactions.update(keep.id, { description: oldDesc, updatedAt: t2 }); };
    }
    setDone({ ...done, [p.id]: { c, undo } });
    window.dispatchEvent(new Event('wallet:tx-saved'));
  };
  const catName = (t: Transaction) => { const c = cats.find((x) => x.id === t.categoryId); return c ? catLabel(tt, c) : '—'; };
  const when = (iso: string) => { try { return new Date(iso).toLocaleString(st.language, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch { return ''; } };
  // cada movimento é uma caixa clicável: abre e mostra os detalhes para decidir com mais certeza
  const card = (t: Transaction, k: 'a' | 'b') => {
    const id = t.id, on = !!open[id];
    return <button type="button" className={'dup-tx ' + k + (on ? ' open' : '')} aria-expanded={on} onClick={() => setOpen({ ...open, [id]: !on })}>
      <small>{acc(t)}</small><b>{t.description}</b><span>{day(t.date)}</span><em className={t.type === 'income' ? 'in' : 'out'}>{t.type === 'income' ? '+' : '−'}{money(t.amountCents)}</em>
      <i className="dup-chev" aria-hidden="true"><Ic d="M6 9l6 6 6-6" size={14} /></i>
      <div className="dup-more"><div><dl>
        <div><dt>{L('Categoria')}</dt><dd>{catName(t)}</dd></div>
        <div><dt>{L('Tipo')}</dt><dd>{t.type === 'income' ? L('Rendimento') : L('Despesa')}</dd></div>
        <div><dt>{L('Data')}</dt><dd>{new Date(t.date + 'T12:00:00').toLocaleDateString(st.language, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</dd></div>
        <div><dt>{L('Registado em')}</dt><dd>{when(t.createdAt)}</dd></div>
        <div><dt>{L('Recorrente')}</dt><dd>{t.recurringId ? L('Sim') : L('Não')}</dd></div>
      </dl></div></div>
    </button>;
  };
  const pending = list.filter((p) => !done[p.id]), pos = Math.min(at, Math.max(0, pending.length - 1)), cur = pending[pos], total = list.length, decided = total - pending.length;
  const go = (d: number) => setAt(Math.max(0, Math.min(pending.length - 1, pos + d)));
  const same = (p: Pair) => [L('Mesmo valor'), L('Mesma descrição'), p.a.date === p.b.date ? L('Mesmo dia') : L('Datas próximas')];
  const undo = async (id: string) => { await done[id].undo(); const n = { ...done }; delete n[id]; setDone(n); window.dispatchEvent(new Event('wallet:tx-saved')); };

  return (
    <div className="dup">
      <div className="dup-prog" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={decided}><i><em style={{ width: `${(decided / Math.max(1, total)) * 100}%` }} /><span>{pending.length ? fill(L('{a} de {b} por rever'), { a: String(decided + 1), b: String(total) }) : L('Tudo revisto')}</span></i></div>
      {cur && pending.length > 1 && <div className="dup-nav" role="group" aria-label={L('Navegar entre repetidos')}>
        <button type="button" onClick={() => go(-1)} disabled={pos === 0} aria-label={L('Anterior')}><Ic d="M15 18l-6-6 6-6" size={18} /></button>
        <span><b>{pos + 1}</b> / {pending.length}<small>{L('Possíveis repetidos')}</small></span>
        <button type="button" onClick={() => go(1)} disabled={pos >= pending.length - 1} aria-label={L('Seguinte')}><Ic d="M9 18l6-6-6-6" size={18} /></button>
      </div>}
      {cur ? <article className="dup-focus" key={cur.id}>
        <p className="dup-q">{L('Estes dois movimentos são o mesmo?')}</p>
        <div className="dup-two">{card(cur.a, 'a')}<span className="dup-vs">=</span>{card(cur.b, 'b')}</div>
        <div className="dup-why2">{same(cur).map((x, i) => <span key={x} style={{ '--i': i } as CSSProperties}><Ic d="M20 6 9 17l-5-5" size={12} />{x}</span>)}</div>
        <div className="dup-acts2">
          <button type="button" className="del" onClick={() => { act(cur, 'remove').catch(() => {}); }}><Ic d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" size={16} /><span><b>{L('Sim, apagar o repetido')}</b><small>{L('Fica só um')}</small></span></button>
          <button type="button" className="keep" onClick={() => { act(cur, 'both').catch(() => {}); }}><Ic d="M20 6 9 17l-5-5" size={16} /><span><b>{L('Não, são diferentes')}</b><small>{L('Ficam os dois')}</small></span></button>
        </div>
        <button type="button" className="dup-merge" onClick={() => { act(cur, 'merge').catch(() => {}); }}>{L('Juntar num só, com a descrição mais completa')}</button>
      </article> : <div className="dup-alldone"><span>✨</span><b>{L('Tudo arrumado!')}</b><small>{L('Não há mais repetidos para rever.')}</small></div>}
      {decided > 0 && <div className="dup-log"><small>{L('Já decidiste')}</small>{list.filter((p) => done[p.id]).map((p) => <p key={p.id}><span className={done[p.id].c}>{done[p.id].c === 'both' ? '=' : '✓'}</span><b>{p.a.description}</b><em>{L(LBL[done[p.id].c][0])}</em><button type="button" onClick={() => { undo(p.id).catch(() => {}); }}>{L('Desfazer')}</button></p>)}</div>}
    </div>
  );
}
const fill = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');
