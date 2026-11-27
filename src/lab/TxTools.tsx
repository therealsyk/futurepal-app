// LABORATÓRIO (só na preview): Transações — filtros, escolher vários e "Anular" depois de apagar.
// No protótipo nada é apagado nem mudado de verdade: tudo acontece só no ecrã.
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { db } from '../db/app-db';
import type { Account, Category, Transaction } from '../db/database';
import { formatMoney, parseMoneyToCents } from '../core/money';
import { moneyIn } from '../ui/formFields';
import { loadSettings } from '../core/settings';
import { CatIcon, catLabel, Ic } from '../ui/fx';
import { L } from '../i18n/phrases';

const T = L; // protótipo: textos só em português até ser aprovado
type Period = 'all' | 'week' | 'month' | '3m';

export function TxTools() {
  const { t } = useTranslation();
  const [txs, setTxs] = useState<Transaction[]>([]), [cats, setCats] = useState<Category[]>([]), [accs, setAccs] = useState<Account[]>([]);
  const [q, setQ] = useState(''), [type, setType] = useState<'' | 'expense' | 'income'>(''), [acc, setAcc] = useState(''), [period, setPeriod] = useState<Period>('month'), [min, setMin] = useState(''), [max, setMax] = useState(''), [more, setMore] = useState(false);
  const [sel, setSel] = useState<Set<string>>(new Set()), [gone, setGone] = useState<Set<string>>(new Set()), [undo, setUndo] = useState<{ ids: string[]; msg: string } | null>(null), [moved, setMoved] = useState<Record<string, string>>({}), [pickCat, setPickCat] = useState(false);
  const timer = useRef<number | null>(null);
  useEffect(() => { Promise.all([db.transactions.toArray(), db.categories.toArray(), db.accounts.toArray()]).then(([x, c, a]) => { setTxs(x.filter((v) => v.deletedAt === null && !v.transferId)); setCats(c.filter((v) => v.deletedAt === null)); setAccs(a.filter((v) => v.deletedAt === null)); }).catch(() => {}); }, []);
  const st = loadSettings(), money = (c: number) => formatMoney(c, st.currency, st.language);
  const from = useMemo(() => { const d = new Date(); if (period === 'week') d.setDate(d.getDate() - 6); else if (period === 'month') d.setDate(1); else if (period === '3m') d.setMonth(d.getMonth() - 3); else return ''; return d.toLocaleDateString('sv-SE'); }, [period]);
  const lo = parseMoneyToCents(min) ?? 0, hi = parseMoneyToCents(max) ?? 0;
  const rows = txs.filter((x) => !gone.has(x.id) && (!from || x.date >= from) && (!type || x.type === type) && (!acc || (x.accountId ?? accs.find((a) => a.isDefault)?.id) === acc) && (!lo || x.amountCents >= lo) && (!hi || x.amountCents <= hi) && (!q || x.description.toLowerCase().includes(q.toLowerCase()))).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 40);
  const total = rows.reduce((a, x) => a + (x.type === 'income' ? x.amountCents : -x.amountCents), 0);
  const cat = (x: Transaction) => cats.find((c) => c.id === (moved[x.id] ?? x.categoryId));
  const toggle = (id: string) => { const n = new Set(sel); if (n.has(id)) n.delete(id); else n.add(id); setSel(n); };
  const flash = (ids: string[], msg: string) => { if (timer.current) clearTimeout(timer.current); setUndo({ ids, msg }); timer.current = window.setTimeout(() => setUndo(null), 5000); };
  const del = () => { const ids = [...sel]; setGone(new Set([...gone, ...ids])); setSel(new Set()); flash(ids, `${ids.length} ${ids.length === 1 ? T('movimento apagado') : T('movimentos apagados')}`); };
  const doUndo = () => { if (!undo) return; const n = new Set(gone); undo.ids.forEach((i) => n.delete(i)); setGone(n); const m = { ...moved }; undo.ids.forEach((i) => { if (m[i] && undo.msg.startsWith(T('Categoria'))) delete m[i]; }); setMoved(m); setUndo(null); };
  const chips = [type && (type === 'expense' ? T('Despesas') : T('Rendimentos')), acc && accs.find((a) => a.id === acc)?.name, lo && `≥ ${money(lo)}`, hi && `≤ ${money(hi)}`].filter(Boolean) as string[];

  return (
    <section className="lab-card lab-tx">
      <header className="lab-ch-head"><span className="lab-ch-ic">🔎</span><div><h3>{T('Encontrar e arrumar movimentos')}</h3><small>{T('Filtra por valor, conta e datas, escolhe vários de uma vez e anula se te enganares.')}</small></div></header>
      <div className="lab-tx-search"><Ic d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4" size={17} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={T('Procurar (ex.: continente)')} />
        <button type="button" className={more || chips.length ? 'on' : ''} onClick={() => setMore(!more)}><Ic d="M4 6h16M7 12h10M10 18h4" size={16} />{T('Filtros')}{chips.length > 0 && <i>{chips.length}</i>}</button></div>
      <div className="lab-tx-period">{(['week', 'month', '3m', 'all'] as Period[]).map((p) => <button key={p} type="button" className={period === p ? 'on' : ''} onClick={() => setPeriod(p)}>{p === 'week' ? T('7 dias') : p === 'month' ? T('Este mês') : p === '3m' ? T('3 meses') : T('Tudo')}</button>)}</div>
      <div className={'lab-how-body' + (more ? ' open' : '')}><div className="lab-tx-more">
        <div className="lab-tx-row"><span>{T('Tipo')}</span><div className="lab-tx-seg">{([['', T('Todos')], ['expense', T('Despesas')], ['income', T('Rendimentos')]] as const).map(([v, l]) => <button key={v} type="button" className={type === v ? 'on' : ''} onClick={() => setType(v)}>{l}</button>)}</div></div>
        <div className="lab-tx-row"><span>{T('Conta')}</span><select value={acc} onChange={(e) => setAcc(e.target.value)}><option value="">{T('Todas')}</option>{accs.filter((a) => a.type !== 'debt').map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></div>
        <div className="lab-tx-row"><span>{T('Valor')}</span><div className="lab-tx-range"><input inputMode="decimal" placeholder={T('mín.')} value={min} onChange={(e) => setMin(moneyIn(e.target.value))} /><em>—</em><input inputMode="decimal" placeholder={T('máx.')} value={max} onChange={(e) => setMax(moneyIn(e.target.value))} /></div></div>
        {chips.length > 0 && <button type="button" className="lab-cancel" onClick={() => { setType(''); setAcc(''); setMin(''); setMax(''); }}>{T('Limpar filtros')}</button>}
      </div></div>
      <p className="lab-tx-count" key={rows.length + period}>{rows.length} {rows.length === 1 ? T('movimento') : T('movimentos')} · <b className={total < 0 ? 'out' : 'in'}>{total < 0 ? '−' : '+'}{money(Math.abs(total))}</b>{rows.length > 0 && <button type="button" onClick={() => setSel(sel.size === rows.length ? new Set() : new Set(rows.map((r) => r.id)))}>{sel.size === rows.length ? T('Tirar seleção') : T('Escolher todos')}</button>}</p>
      <div className="lab-tx-list">{rows.map((x, i) => { const c = cat(x), on = sel.has(x.id); return (
        <button key={x.id} type="button" className={'lab-tx-item' + (on ? ' on' : '')} style={{ '--i': Math.min(i, 12) } as CSSProperties} onClick={() => toggle(x.id)}>
          <span className="chk">{on ? '✓' : ''}</span><CatIcon cat={c ?? {}} size={32} />
          <span className="txt"><b>{x.description || (c ? catLabel(t, c) : '')}</b><small>{c ? catLabel(t, c) : ''} · {new Date(x.date + 'T12:00:00').toLocaleDateString(st.language, { day: 'numeric', month: 'short' })}</small></span>
          <em className={x.type === 'income' ? 'in' : 'out'}>{x.type === 'income' ? '+' : '−'}{money(x.amountCents)}</em>
        </button>); })}</div>

      {sel.size > 0 && <div className="lab-tx-bar"><b key={sel.size}>{sel.size} {sel.size === 1 ? T('escolhido') : T('escolhidos')}</b>
        <button type="button" onClick={() => setPickCat(true)}><Ic d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" size={15} />{T('Mudar categoria')}</button>
        <button type="button" className="danger" onClick={del}><Ic d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" size={15} />{T('Apagar')}</button>
        <button type="button" className="x" aria-label={T('Cancelar')} onClick={() => setSel(new Set())}><Ic d="M6 6l12 12M18 6 6 18" size={15} /></button></div>}
      {pickCat && <div className="lab-pick" role="dialog"><div className="lab-pick-card"><b>{T('Mudar para que categoria?')}</b>
        <div className="lab-tx-cats">{cats.filter((c) => (c as { group?: string }).group !== 'income').slice(0, 12).map((c) => <button key={c.id} type="button" onClick={() => { const ids = [...sel], m = { ...moved }; ids.forEach((id) => { m[id] = c.id; }); setMoved(m); setSel(new Set()); setPickCat(false); flash(ids, `${T('Categoria mudada em')} ${ids.length}`); }}><CatIcon cat={c} size={26} />{catLabel(t, c)}</button>)}</div>
        <button type="button" className="lab-cancel" onClick={() => setPickCat(false)}>{T('Cancelar')}</button></div></div>}
      {undo && <div className="lab-undo" key={undo.msg + undo.ids.join()}><span>{undo.msg}</span><button type="button" onClick={doUndo}>{T('Anular')}</button><i /></div>}
      <small className="lab-note">{T('No protótipo, apagar e mudar categorias só acontece no ecrã.')}</small>
    </section>
  );
}
