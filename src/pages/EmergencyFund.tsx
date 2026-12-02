import { allAccounts } from '../core/accounts';
import { useEffect, useState, type CSSProperties } from 'react';
import { isEmergencyAcc } from '../core/accKind';
import { db } from '../db/app-db';
import type { Account, Category, Recurring, Transaction, Transfer } from '../db/database';
import { accountBalanceCents } from '../core/accounts';
import { splitDesc } from '../core/debtPlan';
import { formatMoney } from '../core/money';
import { loadSettings } from '../core/settings';
import { CountMoney } from '../ui/CountMoney';
import { L } from '../i18n/phrases';
import { useIsMobile } from '../ui/useIsMobile';
import { addGoal } from '../core/finance';
import { addAccount } from '../core/accounts';
import { openTxForm } from '../ui/TxForm';
import { useNavigate } from 'react-router-dom';
import { joinDesc } from '../core/debtPlan';
import { BottomSheet } from './SimplePages';
import { Ic } from '../ui/fx';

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
export function EmergencyFund({ onDone, embed }: { onDone?: () => void; embed?: (p: { target: number; perMonth: number; end: string }) => void }) {
  const [done, setDone] = useState<{ accId: string; perMonth: number } | null>(null);
  const [d, setD] = useState<Data | null>(null), [months, setMonths] = useState(3), [inMonths, setIn] = useState(12), [pick, setPick] = useState<string[] | null>(null), [made, setMade] = useState(false), [busy, setBusy] = useState(false);
  const mobile = useIsMobile(), [essOpen, setEssOpen] = useState(!mobile);
  useEffect(() => { Promise.all([allAccounts(db), db.transactions.toArray(), db.transfers.toArray(), db.categories.toArray(), db.recurrings.toArray()]).then(([accs, txs, trs, cats, recs]) => setD({ accs: accs.filter((a) => a.deletedAt === null), txs: txs.filter((t) => t.deletedAt === null), trs: trs.filter((t) => t.deletedAt === null), cats, recs })).catch(() => {}); }, []);
  if (done) return <EfExplain accId={done.accId} perMonth={done.perMonth} onDone={() => onDone?.()} />;
  if (!d) return <section className="pef-card pef-ef skel" />;
  const st = loadSettings(), money = (c: number) => formatMoney(c, st.currency, st.language);
  // média dos últimos 3 meses fechados, por grupo de despesas essenciais
  const now = new Date(), keys = [1, 2, 3].map((k) => ym(new Date(now.getFullYear(), now.getMonth() - k, 1)));
  const catKey = new Map(d.cats.map((c) => [c.id, c.nameKey ?? '']));
  const groups = GROUPS.map((g) => ({ ...g, cents: Math.round(d.txs.filter((t) => t.type === 'expense' && !t.transferId && keys.includes(t.date.slice(0, 7)) && g.keys.includes(catKey.get(t.categoryId) ?? '')).reduce((a, t) => a + t.amountCents, 0) / 3) })).filter((g) => g.cents > 0);
  const debts = d.accs.filter((a) => a.type === 'debt').reduce((a, x) => a + (splitDesc(x.description).plan?.monthlyCents ?? 0), 0);
  const essential = groups.reduce((a, g) => a + g.cents, 0) + debts;
  const savings = d.accs.filter((a) => a.type === 'savings'), chosen = pick ?? savings.filter(isEmergencyAcc).map((a) => a.id);
  const balOf = (a: Account) => accountBalanceCents(a, d.txs, d.accs, 0, d.trs);
  const have = savings.filter((a) => chosen.includes(a.id)).reduce((a, x) => a + Math.max(0, balOf(x)), 0);
  const target = essential * months, missing = Math.max(0, target - have), perMonth = Math.ceil(missing / inMonths / 100) * 100;
  const covered = essential > 0 ? have / essential : 0, ratio = target > 0 ? Math.min(1, have / target) : 0;
  const mood = covered >= 6 ? '🛡️' : covered >= 3 ? '😌' : covered >= 1 ? '🙂' : '😟';

  return (
    <section className="pef-card pef-ef">
      <div className="pef-what">
        <b>🛟 {L('O que é um fundo de emergência?')}</b>
        <p>{L('É dinheiro guardado à parte, só para imprevistos: ficar sem rendimento, uma avaria, uma despesa de saúde. Não é para férias nem compras.')}</p>
        <p><b>{L('Como calculamos')}:</b> {L('a média das tuas despesas essenciais dos últimos 3 meses × os meses de proteção que escolheres.')}</p>
      </div>
      <header className="pef-ef-head"><span className="pef-ef-emo" key={mood}>{mood}</span>
        <div><small>{L('Hoje estás protegido durante')}</small><b className="pef-ef-big">{covered >= 1 ? `${covered.toFixed(1).replace('.', ',').replace(',0', '')} ${covered.toFixed(1) === '1.0' ? L('mês') : L('meses')}` : `${Math.round(covered * 30)} ${L('dias')}`}</b>
          <span>{L('se deixares de ter rendimento, só com as despesas essenciais')}</span></div></header>

      <div className={'pef-ef-ess' + (essOpen ? ' open' : '')}>
        {mobile ? <button type="button" className="pef-ef-esst" aria-expanded={essOpen} onClick={() => setEssOpen(!essOpen)}><span>{L('Despesas essenciais por mês')}<small>{essOpen ? L('Toca para esconder') : L('Toca para ver o que conta')}</small></span><b>{money(essential)}</b><Ic d="M6 9l6 6 6-6" size={16} /></button>
          : <p><span>{L('Despesas essenciais por mês')}</span><b>{money(essential)}</b></p>}
        {essOpen && <div className="pef-ef-chips">{groups.map((g, i) => <span key={g.id} style={{ '--i': i } as CSSProperties}>{g.emoji} {L(g.label)} <b>{money(g.cents)}</b></span>)}{debts > 0 && <span style={{ '--i': groups.length } as CSSProperties}>🏦 {L('Prestações')} <b>{money(debts)}</b></span>}</div>}
      </div>

      <p className="pef-ef-q"><span className="pef-step">1</span>{L('Quanto tempo de proteção queres ter?')}</p>
      <div className="pef-ef-seg">{[1, 3, 6].map((n) => <button key={n} type="button" className={months === n ? 'on' : ''} onClick={() => setMonths(n)}><b>{n} {n === 1 ? L('mês') : L('meses')}</b><small>{n === 1 ? L('Para começar') : n === 3 ? L('O mais comum') : L('Mais tranquilo')}</small></button>)}</div>

      <div className="pef-ef-goal">
        <p className="pef-ef-gt"><span>{L('Quanto do objetivo já tens')}</span><b>{Math.round(ratio * 100)}%</b></p>
        <div className="pef-ef-track"><i style={{ width: `${ratio * 100}%` }} />{Array.from({ length: months - 1 }, (_, k) => k + 1).map((n) => <em key={n} style={{ left: `${(n / months) * 100}%` } as CSSProperties} className={covered >= n ? 'ok' : ''} aria-hidden="true" />)}</div>
        <div className="pef-ef-marks">{Array.from({ length: months }, (_, k) => k + 1).map((n) => <span key={n} className={covered >= n ? 'ok' : ''}>{covered >= n ? '✓ ' : ''}{n} {n === 1 ? L('mês') : L('meses')}</span>)}</div>
        <p><span>{L('Já tens')} <b>{money(have)}</b></span><span>{L('Objetivo')} <b><CountMoney cents={target} money={money} /></b></span></p>
        <small className="pef-ef-hint">{L('Cada risco é um mês de despesas essenciais coberto.')}</small>
      </div>

      {savings.length > 1 && <div className="pef-ef-accs"><small>{L('Contas que contam para o fundo')}</small>{savings.map((a) => <button key={a.id} type="button" className={chosen.includes(a.id) ? 'on' : ''} onClick={() => setPick(chosen.includes(a.id) ? chosen.filter((x) => x !== a.id) : [...chosen, a.id])}>{chosen.includes(a.id) ? '✓ ' : ''}{a.name}</button>)}</div>}

      {missing > 0 ? <div className="pef-ef-plan">
        <p className="pef-ef-q"><span className="pef-step">2</span>{L('Em quanto tempo queres lá chegar?')} <b>{inMonths} {L('meses')}</b></p>
        <input type="range" min={3} max={36} step={1} value={inMonths} onChange={(e) => setIn(+e.target.value)} style={{ '--f': (inMonths - 3) / 33 } as CSSProperties} aria-label={L('Meses para chegar ao objetivo')} />
        <div className="pef-ef-need"><span>{L('Juntas por mês')}</span><b><CountMoney cents={perMonth} money={money} /></b><small>{L('Faltam')} {money(missing)}</small></div>
        {embed && <EmbedReport target={target} perMonth={perMonth} inMonths={inMonths} onReport={embed} />}
        {embed ? <small className="pef-will">{L('Estes valores ficam no objetivo e no "Juntar por mês" da conta, mais abaixo. Podes ajustá-los.')}</small> : <>
        <button type="button" className={'pef-go' + (made ? ' done' : '')} disabled={busy || made} onClick={async () => {
          setBusy(true);
          try {
            const now = new Date(), end = new Date(now.getFullYear(), now.getMonth() + inMonths, now.getDate()).toLocaleDateString('sv-SE');
            const g = await addGoal(db, L('Fundo de emergência'), target, now.toLocaleDateString('sv-SE'), end);
            // conta poupança própria, já com o objetivo e o valor por mês; a meta conta com ela (e com as poupanças escolhidas)
            const acc = await addAccount(db, { name: L('Fundo de emergência'), description: joinDesc('', { monthlyCents: perMonth, startCents: 0, goalId: g.id, target, end, kind: 'emergency' }), type: 'savings', currency: loadSettings().currency, initialBalanceCents: 0, includeInNetWorth: true, isDefault: false, showOnHome: true });
            const chosenIds = savings.filter((a) => chosen.includes(a.id)).map((a) => a.id);
            await db.goals.update(g.id, { accountIds: [acc.id, ...chosenIds], notes: joinDesc('', { monthlyCents: perMonth, startCents: 0 }) });
            setMade(true); window.dispatchEvent(new Event('wallet:tx-saved'));
            let first = true; try { first = !localStorage.getItem('wallet.efExplained'); localStorage.setItem('wallet.efExplained', '1'); } catch { /* */ }
            if (first) setDone({ accId: acc.id, perMonth }); else setTimeout(() => onDone?.(), 900);
          } finally { setBusy(false); }
        }}>{made ? `✓ ${L('Criado!')}` : `${L('Criar o meu fundo de emergência')} 🛟`}</button>
        {!made && <small className="pef-will">{L('Criamos uma meta e uma conta poupança "Fundo de emergência", já com o teu objetivo.')}</small>}</>}
      </div> : <div className="pef-ef-done">
        <p>🎉 <b>{L('Já tens dinheiro suficiente!')}</b> {money(have)} {L('cobrem')} <b>{covered.toFixed(1).replace('.', ',').replace(',0', '')} {L('meses')}</b> {L('das tuas despesas essenciais.')}</p>
        <p>{L('Ter esse dinheiro marcado como fundo de emergência ajuda a não o gastar noutras coisas e a saberes sempre quanto tens para imprevistos.')}</p>
        {embed ? <EmbedReport target={target} perMonth={0} inMonths={inMonths} onReport={embed} /> : savings[0] && !made && <button type="button" className="pef-go" disabled={busy} onClick={async () => {
          setBusy(true);
          try {
            const main = [...savings].sort((a, b) => balOf(b) - balOf(a))[0], today = new Date().toLocaleDateString('sv-SE');
            const g = await addGoal(db, L('Fundo de emergência'), target, today, null);
            await db.goals.update(g.id, { accountIds: savings.filter((a) => chosen.includes(a.id)).map((a) => a.id) });
            const pl = splitDesc(main.description);
            await db.accounts.update(main.id, { description: joinDesc(pl.text, { ...(pl.plan ?? { monthlyCents: 0, startCents: 0 }), kind: 'emergency', goalId: g.id, target }), updatedAt: new Date().toISOString() });
            setMade(true); window.dispatchEvent(new Event('wallet:tx-saved')); setTimeout(() => onDone?.(), 1200);
          } finally { setBusy(false); }
        }}>{fill(L('Usar «{n}» como fundo de emergência'), { n: [...savings].sort((a, b) => balOf(b) - balOf(a))[0].name })} 🛟</button>}
        {made && <p className="pef-will">✓ {L('Feito! Está no separador Emergência das Contas.')}</p>}
      </div>}
    </section>
  );
}

/** Quanto tempo o dinheiro de lado cobre as despesas essenciais (usado nas Metas, na Poupança e no aviso do sino). */
export interface EfGroup { emoji: string; label: string; cents: number }
export function emergencyInfo(): Promise<{ covered: number; essential: number; hasGoal: boolean; have: number; groups: EfGroup[] }> {
  return Promise.all([allAccounts(db), db.transactions.toArray(), db.transfers.toArray(), db.categories.toArray()]).then(([accs0, txs0, trs0, cats]) => {
      const accs = accs0.filter((a) => a.deletedAt === null), txs = txs0.filter((t) => t.deletedAt === null), trs = trs0.filter((t) => t.deletedAt === null);
      const now = new Date(), keys = [1, 2, 3].map((k) => ym(new Date(now.getFullYear(), now.getMonth() - k, 1)));
      const ck = new Map(cats.map((c) => [c.id, c.nameKey ?? ''])), all = GROUPS.flatMap((g) => g.keys);
      const ess = Math.round(txs.filter((t) => t.type === 'expense' && !t.transferId && keys.includes(t.date.slice(0, 7)) && all.includes(ck.get(t.categoryId) ?? '')).reduce((a, t) => a + t.amountCents, 0) / 3)
        + accs.filter((a) => a.type === 'debt').reduce((a, x) => a + (splitDesc(x.description).plan?.monthlyCents ?? 0), 0);
      const have = accs.filter(isEmergencyAcc).reduce((a, x) => a + Math.max(0, accountBalanceCents(x, txs, accs, 0, trs)), 0);
      const groups: EfGroup[] = GROUPS.map((g) => ({ emoji: g.emoji, label: g.label, cents: Math.round(txs.filter((t) => t.type === 'expense' && !t.transferId && keys.includes(t.date.slice(0, 7)) && g.keys.includes(ck.get(t.categoryId) ?? '')).reduce((a, t) => a + t.amountCents, 0) / 3) })).filter((g) => g.cents > 0);
      const debts = accs.filter((a) => a.type === 'debt').reduce((a, x) => a + (splitDesc(x.description).plan?.monthlyCents ?? 0), 0);
      if (debts > 0) groups.push({ emoji: '🏦', label: 'Prestações', cents: debts });
      return { covered: ess > 0 ? have / ess : 0, essential: ess, have, groups, hasGoal: accs.some(isEmergencyAcc) };
    });
}

/** Sugestão compacta: nas Metas (só se ainda não há meta de fundo de emergência) e em Contas › Poupança (sempre). */
export function EmergencyNudge({ where, onCreate }: { where: 'goals' | 'savings'; onCreate?: () => void }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false), [info, setInfo] = useState<{ covered: number; hasGoal: boolean; essential: number } | null>(null);
  useEffect(() => {
    const go = () => emergencyInfo().then(setInfo).catch(() => {});
    go(); window.addEventListener('wallet:tx-saved', go); return () => window.removeEventListener('wallet:tx-saved', go);
  }, []);
  // vindo do aviso do sino ("Criar o meu fundo"): abre logo o guia
  useEffect(() => { if (where === 'goals' && /[?&]fundo=1/.test(window.location.hash)) setOpen(true); }, [where]);
  if (where === 'goals') return open ? <BottomSheet title={L('Fundo de emergência')} onClose={() => setOpen(false)}><EmergencyFund onDone={() => setOpen(false)} /></BottomSheet> : null;
  if (!info || info.essential <= 0 || info.hasGoal) return null;
  const c = info.covered, mood = c >= 6 ? '🛡️' : c >= 3 ? '😌' : c >= 1 ? '🙂' : '😟';
  const months = c >= 1 ? `${c.toFixed(1).replace('.', ',').replace(',0', '')} ${c.toFixed(1) === '1.0' ? L('mês') : L('meses')}` : `${Math.round(c * 30)} ${L('dias')}`;
  const tone = c >= 3 ? 'ok' : c >= 1 ? 'mid' : 'low';
  const st = loadSettings(), money = (v: number) => formatMoney(v, st.currency, st.language);
  const sheet = open && <BottomSheet title={L('Fundo de emergência')} onClose={() => setOpen(false)}><EmergencyFund onDone={() => setOpen(false)} /></BottomSheet>;
  return (<>
    {info.hasGoal ? <button type="button" className={'pef-nudge ' + tone} onClick={() => navigate('/contas?tab=emergency')}>
      <span className="emo">{mood}</span>
      <span className="t"><b>{`${L('Fundo de emergência')}: ${L('estás protegido durante')} ${months}`}</b>
        <small>{c >= 3 ? L('Tens uma boa reserva para imprevistos. Toca para ajustar o objetivo.') : L('O ideal é ter 3 meses de despesas essenciais de lado. Toca para ver quanto juntar por mês.')}</small></span>
      <span className="go">{L('Ver')}<Ic d="M5 12h14M13 6l6 6-6 6" size={14} /></span>
    </button> : <button type="button" className={'pef-nudge sugg ' + tone} onClick={() => (onCreate ? onCreate() : navigate('/contas?tab=emergency&novo=sugerido'))}>
      <span className="emo">🛟</span>
      <span className="t"><em className="tag">{L('Sugestão')}</em><b>{c >= 3 ? L('Já tens dinheiro para um fundo de emergência') : L('Cria o teu fundo de emergência')}</b>
        <small>{c >= 3 ? <>{L('Tens')} <strong>{money(Math.round(c * info.essential))}</strong> {L('de lado, que cobrem')} <strong>{months}</strong> {L('de despesas essenciais. Marcá-lo como fundo de emergência ajuda a não o gastar noutras coisas. Queres criar?')}</>
          : <>{L('O ideal para ti são')} <strong>{money(info.essential * 3)}</strong> ({L('3 meses de despesas essenciais')}). {L('Hoje estás protegido durante')} <strong>{months}</strong>.</>}</small></span>
      <span className="go">{L('Criar')}<Ic d="M5 12h14M13 6l6 6-6 6" size={14} /></span>
    </button>}
    {sheet}
  </>);
}

/** Primeira vez: onde acompanhar a meta e a conta, como juntar dinheiro e como juntar todos os meses. */
function EfExplain({ accId, perMonth, onDone }: { accId: string; perMonth: number; onDone: () => void }) {
  const navigate = useNavigate();
  const st = loadSettings(), money = (c: number) => formatMoney(c, st.currency, st.language);
  const steps: Array<{ ic: string; t: string; d: string; act?: [string, () => void] }> = [
    { ic: '🏁', t: L('Acompanha a meta nas Metas'), d: L('Vês quanto já juntaste, quanto falta e quando lá chegas.'), act: [L('Ver nas Metas'), () => { onDone(); navigate('/metas'); }] },
    { ic: '🐷', t: L('A conta está em Contas › Poupança'), d: L('O saldo desta conta é o dinheiro que tens de lado para imprevistos.'), act: [L('Ver a conta'), () => { onDone(); navigate('/contas?tab=savings'); }] },
    { ic: '➕', t: L('Para juntar dinheiro, faz uma transferência'), d: L('Da tua conta principal para a conta "Fundo de emergência". Conta logo para a meta.'), act: [L('Juntar agora'), () => { onDone(); openTxForm({ type: 'expense', toAccount: accId }); }] },
    { ic: '🔁', t: L('Junta todos os meses sem pensar nisso'), d: `${L('Cria uma transferência recorrente de')} ${money(perMonth)} ${L('por mês. A app lembra-te sozinha.')}`, act: [L('Criar transferência mensal'), () => { onDone(); openTxForm({ type: 'expense', toAccount: accId, amountCents: perMonth, recurring: true }); }] },
  ];
  return (
    <section className="pef-exp">
      <div className="pef-exp-top"><span className="emo">🛟</span><div><b>{L('O teu fundo de emergência está pronto!')}</b><small>{L('Criámos a meta e a conta poupança. Eis como funciona:')}</small></div></div>
      <ol>{steps.map((x, i) => <li key={i} style={{ '--i': i } as CSSProperties}><span className="ic">{x.ic}</span><div><b>{x.t}</b><small>{x.d}</small>{x.act && <button type="button" onClick={x.act[1]}>{x.act[0]}<Ic d="M5 12h14M13 6l6 6-6 6" size={13} /></button>}</div></li>)}</ol>
      <button type="button" className="pef-go" onClick={onDone}>{L('Percebi')} 👍</button>
    </section>
  );
}

const fill = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');
/** Envia os valores do planeador para o formulário de conta (quando muda). */
function EmbedReport({ target, perMonth, inMonths, onReport }: { target: number; perMonth: number; inMonths: number; onReport: (p: { target: number; perMonth: number; end: string }) => void }) {
  useEffect(() => { const n = new Date(); onReport({ target, perMonth, end: new Date(n.getFullYear(), n.getMonth() + inMonths, n.getDate()).toLocaleDateString('sv-SE') }); }, [target, perMonth, inMonths]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
