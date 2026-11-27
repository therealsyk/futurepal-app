// LABORATÓRIO (só na preview): fundo de emergência guiado — quanto precisas (1, 3 ou 6 meses de despesas essenciais),
// quanto já tens (contas poupança escolhidas) e quanto juntar por mês para lá chegar.
import { useEffect, useState, type CSSProperties } from 'react';
import { db } from '../db/app-db';
import type { Account, Category, Recurring, Transaction, Transfer } from '../db/database';
import { accountBalanceCents } from '../core/accounts';
import { splitDesc } from '../core/debtPlan';
import { formatMoney } from '../core/money';
import { loadSettings } from '../core/settings';
import { CountMoney } from '../ui/CountMoney';
import { L } from '../i18n/phrases';

const T = L; // protótipo: textos só em português até ser aprovado
// despesas essenciais (as que não dá para cortar se perderes o rendimento)
const GROUPS: Array<{ id: string; emoji: string; label: string; keys: string[] }> = [
  { id: 'home', emoji: '🏠', label: 'Casa', keys: ['catRent', 'catMortgage', 'catCondo', 'catHome'] },
  { id: 'bills', emoji: '💡', label: 'Contas', keys: ['catElectricity', 'catWater', 'catGas', 'catInternet', 'catTelephone', 'catInsurance', 'catCarInsurance'] },
  { id: 'food', emoji: '🛒', label: 'Supermercado', keys: ['catGroceries'] },
  { id: 'move', emoji: '🚌', label: 'Transportes', keys: ['catTransport', 'catFuel', 'catGasoline'] },
  { id: 'health', emoji: '💊', label: 'Saúde', keys: ['catHealth', 'catDoctor', 'catPharmacy'] },
  { id: 'edu', emoji: '🎒', label: 'Educação', keys: ['catEducation', 'catSchool'] },
];
const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

interface Data { accs: Account[]; txs: Transaction[]; trs: Transfer[]; cats: Category[]; recs: Recurring[] }
export function EmergencyFund() {
  const [d, setD] = useState<Data | null>(null), [months, setMonths] = useState(3), [inMonths, setIn] = useState(12), [pick, setPick] = useState<string[] | null>(null), [made, setMade] = useState(false);
  useEffect(() => { Promise.all([db.accounts.toArray(), db.transactions.toArray(), db.transfers.toArray(), db.categories.toArray(), db.recurrings.toArray()]).then(([accs, txs, trs, cats, recs]) => setD({ accs: accs.filter((a) => a.deletedAt === null), txs: txs.filter((t) => t.deletedAt === null), trs: trs.filter((t) => t.deletedAt === null), cats, recs })).catch(() => {}); }, []);
  if (!d) return <section className="lab-card lab-ef skel" />;
  const st = loadSettings(), money = (c: number) => formatMoney(c, st.currency, st.language);
  // média dos últimos 3 meses fechados, por grupo de despesas essenciais
  const now = new Date(), keys = [1, 2, 3].map((k) => ym(new Date(now.getFullYear(), now.getMonth() - k, 1)));
  const catKey = new Map(d.cats.map((c) => [c.id, c.nameKey ?? '']));
  const groups = GROUPS.map((g) => ({ ...g, cents: Math.round(d.txs.filter((t) => t.type === 'expense' && !t.transferId && keys.includes(t.date.slice(0, 7)) && g.keys.includes(catKey.get(t.categoryId) ?? '')).reduce((a, t) => a + t.amountCents, 0) / 3) })).filter((g) => g.cents > 0);
  const debts = d.accs.filter((a) => a.type === 'debt').reduce((a, x) => a + (splitDesc(x.description).plan?.monthlyCents ?? 0), 0);
  const essential = groups.reduce((a, g) => a + g.cents, 0) + debts;
  const savings = d.accs.filter((a) => a.type === 'savings'), chosen = pick ?? savings.map((a) => a.id);
  const balOf = (a: Account) => accountBalanceCents(a, d.txs, d.accs, 0, d.trs);
  const have = savings.filter((a) => chosen.includes(a.id)).reduce((a, x) => a + Math.max(0, balOf(x)), 0);
  const target = essential * months, missing = Math.max(0, target - have), perMonth = Math.ceil(missing / inMonths / 100) * 100;
  const covered = essential > 0 ? have / essential : 0, ratio = target > 0 ? Math.min(1, have / target) : 0;
  const mood = covered >= 6 ? '🛡️' : covered >= 3 ? '😌' : covered >= 1 ? '🙂' : '😟';

  return (
    <section className="lab-card lab-ef">
      <header className="lab-ef-head"><span className="lab-ef-emo" key={mood}>{mood}</span>
        <div><small>{T('Hoje estás protegido durante')}</small><b className="lab-ef-big">{covered >= 1 ? `${covered.toFixed(1).replace('.', ',').replace(',0', '')} ${covered.toFixed(1) === '1.0' ? T('mês') : T('meses')}` : `${Math.round(covered * 30)} ${T('dias')}`}</b>
          <span>{T('se deixares de ter rendimento, só com as despesas essenciais')}</span></div></header>

      <div className="lab-ef-ess">
        <p><span>{T('Despesas essenciais por mês')}</span><b>{money(essential)}</b></p>
        <div className="lab-ef-chips">{groups.map((g, i) => <span key={g.id} style={{ '--i': i } as CSSProperties}>{g.emoji} {T(g.label)} <b>{money(g.cents)}</b></span>)}{debts > 0 && <span style={{ '--i': groups.length } as CSSProperties}>🏦 {T('Prestações')} <b>{money(debts)}</b></span>}</div>
      </div>

      <p className="lab-ef-q">{T('Quanto tempo de proteção queres ter?')}</p>
      <div className="lab-ef-seg">{[1, 3, 6].map((n) => <button key={n} type="button" className={months === n ? 'on' : ''} onClick={() => setMonths(n)}><b>{n} {n === 1 ? T('mês') : T('meses')}</b><small>{n === 1 ? T('Para começar') : n === 3 ? T('O mais comum') : T('Mais tranquilo')}</small></button>)}</div>

      <div className="lab-ef-goal">
        <div className="lab-ef-track"><i style={{ width: `${ratio * 100}%` }} />{[1, 3, 6].filter((n) => n <= months).map((n) => <em key={n} style={{ left: `${(n / months) * 100}%` } as CSSProperties} className={covered >= n ? 'ok' : ''}>{n}m</em>)}</div>
        <p><span>{T('Já tens')} <b>{money(have)}</b></span><span>{T('Objetivo')} <b><CountMoney cents={target} money={money} /></b></span></p>
      </div>

      {savings.length > 1 && <div className="lab-ef-accs"><small>{T('Contas que contam para o fundo')}</small>{savings.map((a) => <button key={a.id} type="button" className={chosen.includes(a.id) ? 'on' : ''} onClick={() => setPick(chosen.includes(a.id) ? chosen.filter((x) => x !== a.id) : [...chosen, a.id])}>{chosen.includes(a.id) ? '✓ ' : ''}{a.name}</button>)}</div>}

      {missing > 0 ? <div className="lab-ef-plan">
        <p className="lab-ef-q">{T('Em quanto tempo queres lá chegar?')} <b>{inMonths} {T('meses')}</b></p>
        <input type="range" min={3} max={36} step={1} value={inMonths} onChange={(e) => setIn(+e.target.value)} style={{ '--f': (inMonths - 3) / 33 } as CSSProperties} aria-label={T('Meses para chegar ao objetivo')} />
        <div className="lab-ef-need"><span>{T('Juntas por mês')}</span><b><CountMoney cents={perMonth} money={money} /></b><small>{T('Faltam')} {money(missing)}</small></div>
        <button type="button" className={'lab-go' + (made ? ' done' : '')} onClick={() => setMade(true)}>{made ? `✓ ${T('No protótipo não é criada nenhuma meta')}` : `${T('Criar a meta "Fundo de emergência"')} 🛟`}</button>
      </div> : <p className="lab-ef-done">🎉 {T('Já tens o teu fundo de emergência completo. Bom trabalho!')}</p>}
    </section>
  );
}
