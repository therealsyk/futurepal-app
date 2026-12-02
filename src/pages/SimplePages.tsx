import { allAccounts } from '../core/accounts';
import { reservedByAccount } from '../core/goalReserve';
import { isEmergencyAcc } from '../core/accKind';
import { PC_MOBILE } from '../core/uiMode';
import { markPeriodChange } from '../ui/rollGate';
import { EmergencyNudge } from './EmergencyFund';
import { ChallengesRow } from './Challenges';
// Contas e Limites, organizados como no vídeo de referência, no estilo MyFuturePal.
import { beforePayments, goalValueCents, joinDesc, payoff, planInfo, splitDesc } from '../core/debtPlan';
import { AccountPlanBox, endText as planEnd, fill } from '../ui/AccountPlan';
import { NewAccount, DplCard, type AccountEdit } from './NewAccount';
import { addGoal } from '../core/finance';
import { todayISO } from '../core/dates';
import { NewGoal } from './NewGoal';
import { DeleteGoalModal, GoalCard, GoalView, type GoalInfo } from './GoalView';
import { isGoalPaused } from '../core/goalPause';
import { GoalRing } from '../ui/GoalRing';
import { milestone } from '../core/onboarding';
import { DebtBoost, MoreInfo, PaySection, removePayment } from './DebtBoost';
import { debtKind } from '../core/debtKinds';
import { CountMoney } from '../ui/CountMoney';
import { CountText } from '../ui/CountText';
import { allPayments, inPeriod, isEssential } from '../core/payments';
import { hasFeature } from '../core/plan';
import { ignoredList } from './Recurring';
import { cmpShort, pctDelta } from '../core/compare';
import { useMissing } from '../ui/missing';
import { useEffect, useRef, useState } from 'react';
import { useFitSheet } from '../ui/useFitSheet';
import { appConfirm } from '../ui/confirm';
import type { CSSProperties, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { db } from '../db/app-db';
import type { Account, Budget, Category, Goal, Recurring, Salary, Transaction, Transfer } from '../db/database';
import { accountBalanceCents, isUnusedPlaceholder, removeAccount, updateAccount } from '../core/accounts';
import { setBudget } from '../core/finance';
import { formatMoney, parseMoneyToCents } from '../core/money';
import { loadSettings } from '../core/settings';
import { forecastGoal, type GoalForecast } from '../core/goalForecast';
import { goalMonthlyIn } from '../core/goalEta';
import { Ic, ICON, CatIcon, catLabel } from '../ui/fx';
import { AmountField, CategoryRow, FI, SwitchRow } from '../ui/formFields';
import { AddTile, EmptyState } from '../ui/EmptyState';
import { L } from '../i18n/phrases';
import { activeLinks, CHALLENGES_ON } from '../core/challenges';
import { DatePicker } from '../ui/DatePicker';
import { openTxForm } from '../ui/TxForm';
import { ChartEmpty } from '../ui/EmptyNudge';
import { EmptyScene } from '../ui/EmptyScene';
import { EI } from '../ui/emptyIcons';
import { commonLimitCats } from '../core/limitDefaults';

// Folha que sobe do fundo do ecrã (resto desfocado). Voltar, tocar fora ou Esc fecham.
export function BottomSheet({ title, sub, onClose, onBack, children }: { title: string; sub?: string; onClose: () => void; onBack?: () => void; children: ReactNode }) {
  const body = useRef<HTMLDivElement>(null);
  useFitSheet(body);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  return createPortal(
    <div className="bs-backdrop" onClick={onClose}>
      <div className="bs-sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <span className="bs-grab" aria-hidden="true" />
        <header className="bs-head"><button type="button" className="bs-back" onClick={onBack ?? onClose}><Ic d={ICON.left} size={18} />{L('Voltar')}</button><h2>{title}{sub && <small className="bs-sub" key={sub}>{sub}</small>}</h2><span /></header>
        <div className="bs-body" ref={body}>{children}</div>
      </div>
    </div>,
    document.body,
  );
}

type Data = { txs: Transaction[]; cats: Category[]; accounts: Account[]; transfers: Transfer[]; salaries: Salary[]; budgets: Budget[] };
const live = <T extends { deletedAt: string | null }>(a: T[]) => a.filter((x) => x.deletedAt === null);
async function loadAll(): Promise<Data> {
  return {
    txs: live(await db.transactions.toArray()), cats: live(await db.categories.toArray()), accounts: live(await allAccounts(db)),
    transfers: live(await db.transfers.toArray()), salaries: live(await db.salaries.toArray()), budgets: live(await db.budgets.toArray()),
  };
}
/** Sem conta criada pela pessoa, a lista fica vazia (aparece o convite a criar) em vez de mostrar a conta automática. */
const withoutPlaceholder = (d: Data): Data => { const used = d.txs.length > 0 || d.transfers.length > 0; return { ...d, accounts: d.accounts.filter((a) => !isUnusedPlaceholder(a, used)) }; };
const useMoney = () => { const s = loadSettings(); return (c: number) => formatMoney(c, s.currency, s.language); };

// ── Contas: total no topo, separadores Gastos / Poupança / Dívidas, um cartão por conta
// nomes lidos na altura: assim seguem a língua escolhida
const TYPES = [{ id: 'spending', get label() { return L('Gastos'); } }, { id: 'savings', get label() { return L('Poupança'); } }, { id: 'debt', get label() { return L('Dívidas'); } }] as const;
/** Conta do fundo de emergência: uma poupança marcada como tal (os cálculos da app tratam-na como poupança). */
const isEf = isEmergencyAcc;
const inTab = (a: Account, tab: string) => a.type === tab; // fundos de emergência ficam na aba Poupança (marcados como poupança)
const TYPE_IC: Record<string, string> = { spending: ICON.wallet, savings: 'M19 7a3 3 0 0 0-3-2H9a6 6 0 0 0-6 6c0 2 1 3.5 2 4.5V19h3v-2h5v2h3v-3a6 6 0 0 0 2-3h2V9h-2z', debt: 'M3 10l9-6 9 6M5 10v9h14v-9M9 19v-5h6v5', emergency: 'M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z' };

export function SimpleAccounts() {
  const money = useMoney();
  const s = loadSettings();
  const [d, setD] = useState<Data | null>(null);
  const [tab, setTab] = useState<'spending' | 'savings' | 'debt'>(() => { const q = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('tab'); return q === 'debt' || q === 'savings' ? q : 'spending'; });
  const [form, setForm] = useState(false);
  const [edit, setEdit] = useState<string | null>(null);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [openAcc, setOpenAcc] = useState<string | null>(null); // poupança/dívida aberta na lista
  const resv = reservedByAccount(goals);
  const [presetM, setPresetM] = useState<string | undefined>(undefined); // valor por mês sugerido pelo Planeamento
  const reload = () => { loadAll().then((x) => setD(withoutPlaceholder(x))).catch(() => {}); db.goals.toArray().then((g) => setGoals(live(g))).catch(() => {}); };
  useEffect(() => { reload(); }, []);
  const [prefill, setPrefill] = useState<{ name?: string; bal?: string } | null>(null);
  useEffect(() => { // ?nova=1&nome=…: vindo de uma meta que parecia poupança/dívida
    const q = new URLSearchParams(window.location.hash.split('?')[1] ?? '');
    if (q.get('nova') !== '1') return;
    const v = Number(q.get('valor') || 0);
    setPrefill({ name: q.get('nome') || undefined, bal: q.get('tab') === 'debt' && v > 0 ? (v / 100).toFixed(2).replace('.', ',') : undefined });
    setForm(true);
    window.history.replaceState(null, '', window.location.href.split('?')[0] + '?tab=' + (q.get('tab') || 'savings'));
  }, []);
  useEffect(() => { // ?editar=<conta>&mensal=<cêntimos>: abre a conta já com o valor por mês sugerido
    const q = new URLSearchParams(window.location.hash.split('?')[1] ?? '');
    if (!q.get('editar')) return;
    setEdit(q.get('editar')); setPresetM(String(Number(q.get('mensal') || 0)));
    window.history.replaceState(null, '', window.location.href.split('?')[0] + '?tab=' + (q.get('tab') || 'savings'));
  }, []);

  const now = new Date();
  const salaryToDate = (d?.salaries ?? []).filter((x) => x.year * 100 + x.month <= now.getFullYear() * 100 + now.getMonth() + 1).reduce((a, x) => a + x.amountCents, 0);
  const balOf = (a: Account) => (d ? accountBalanceCents(a, d.txs, d.accounts, salaryToDate, d.transfers) : 0);
  // Mesma conta que o Início: dinheiro nas contas (sem dívidas) e, à parte, quanto se deve
  const openEdit = (a: Account) => setEdit(a.id);
  const closeEdit = () => setEdit(null);
  const saveEdit = async (a: Account, e: AccountEdit) => {
    const before = balOf(a), old = splitDesc(a.description).plan, v = e.balCents;
    // dívida: o que devia no início não muda quando a pessoa corrige quanto deve agora (a não ser que deva mais)
    const plan = a.type === 'spending' ? null : { monthlyCents: e.monthlyCents, startCents: a.type === 'debt' ? Math.max(v, old?.startCents ?? Math.max(a.initialBalanceCents, before)) : old?.startCents ?? 0, rate: (a.type === 'debt' && e.rate) || undefined, goalId: old?.goalId, ...(a.type === 'debt' && (e.kind ?? old?.kind) ? { kind: e.kind ?? old?.kind } : {}), ...(a.type === 'debt' && (e.term === undefined ? old?.term : e.term) ? { term: (e.term === undefined ? old?.term : e.term)! } : {}), ...(a.type === 'debt' && old?.rateKind === 'variable' ? { rateKind: old.rateKind, index: old.index, spread: old.spread, indexRate: old.indexRate, indexAt: old.indexAt } : {}), ...(e.end ? { end: e.end } : {}), ...(a.type !== 'debt' && e.target ? { target: e.target } : {}) };
    // acompanhamento (meta ligada à conta): data limite e quanto juntar
    if (plan && e.goal) {
      const total = a.type === 'debt' ? plan.startCents : e.targetCents, g = goals.find((x) => x.id === old?.goalId);
      if (g) await db.goals.update(g.id, { name: e.name, targetDate: e.end, targetCents: total || g.targetCents, updatedAt: new Date().toISOString() });
      else {
        const n = await addGoal(db, e.name, total, todayISO(), e.end);
        await db.goals.update(n.id, { notes: e.desc.trim() || undefined, accountIds: [a.id] });
        plan.goalId = n.id;
      }
    }
    if (plan && !e.goal && old?.goalId) { // deixou de acompanhar: sai das Metas (a conta e o dinheiro ficam)
      const t0 = new Date().toISOString();
      await db.goals.update(old.goalId, { deletedAt: t0, updatedAt: t0 });
      plan.goalId = undefined;
    }
    // com juros, o valor inicial é o que dá exatamente o saldo escrito depois do que já foi pago
    const paid = a.type === 'debt' ? (d?.transfers ?? []).filter((t2) => t2.toAccountId === a.id).reduce((x, t2) => x + t2.amountCents, 0) : 0;
    const base = d ? accountBalanceCents(a, d.txs, d.accounts, salaryToDate, d.transfers.filter((t2) => t2.toAccountId !== a.id)) : 0;
    const init = a.type === 'debt' ? a.initialBalanceCents + beforePayments(v, paid, plan) - base : a.initialBalanceCents + (v - before);
    await updateAccount(db, a.id, { name: e.name, description: joinDesc(e.desc, plan), initialBalanceCents: init, includeInNetWorth: e.inNet, ...(e.main ? { isDefault: true } : {}) });
    closeEdit(); reload();
  };
  const delAcc = async (a: Account) => {
    if ((d?.accounts ?? []).filter((x) => x.type === a.type).length <= 1 && a.type === 'spending') return; // tem de existir sempre uma conta de gastos
    const gid = splitDesc(a.description).plan?.goalId;
    if (a.isDefault && !(await appConfirm(`"${a.name}" ${L('é a tua conta principal. Se a apagares, outra conta passa a ser a principal.')} ${L('Queres mesmo apagar?')}`, { ok: L('Sim, apagar'), danger: true }))) return;
    if (!(await appConfirm(`${L('Apagar conta')} "${a.name}"?` + (gid ? ' ' + L('O acompanhamento desta conta também é apagado.') : ''), { danger: true }))) return;
    const t2 = new Date().toISOString();
    if (gid) await db.goals.update(gid, { deletedAt: t2, updatedAt: t2 });
    for (const x of await db.recurrings.toArray()) if (x.toAccountId === a.id && x.deletedAt === null) await db.recurrings.update(x.id, { deletedAt: t2, updatedAt: t2 }); // sem transferências para uma conta que já não existe
    await removeAccount(db, a.id); closeEdit(); reload();
  };
  // vindo da sugestão do fundo de emergência ("Criar"): abre já o formulário, preenchido com o sugerido
  const [efAuto, setEfAuto] = useState(false);
  const loc = useLocation();
  useEffect(() => { if (/[?&]novo=(sugerido|1)/.test(window.location.hash)) { setTab('savings'); setEfAuto(false); setForm(true); window.history.replaceState(null, '', window.location.href.replace(/&?novo=(sugerido|1)/, '')); } }, [loc.key]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = (d?.accounts ?? []).filter((a) => inTab(a, tab)).sort((a, b) => a.order - b.order);
  const endText = (months: number) => planEnd(months, s.language);
  const editing = (d?.accounts ?? []).find((a) => a.id === edit);
  const [preset, setPreset] = useState<string | null>(null); // poupança por mês pedida ao criar a 1.ª conta de gastos
  // vindo da simulação de compra às prestações: nova dívida já preenchida
  const [debtPre] = useState(() => { const q = new URLSearchParams(window.location.hash.split('?')[1] ?? ''); return q.get('nova') === 'debt' ? { name: q.get('nome') ?? '', bal: (Number(q.get('valor') || 0) / 100).toFixed(2).replace('.', ','), monthly: (Number(q.get('mes') || 0) / 100).toFixed(2).replace('.', ',') } : null; });
  const [debtOpen, setDebtOpen] = useState(!!debtPre);

  return (
    <div className="fx-page mv sh">
      <header className="mv-head gpz-head"><h1 className="sh-title">{L('Contas')}</h1></header>
      {(() => { // telemóvel: uma só caixa com o património líquido (as quatro caixas ficam só no PC)
        const accs = d?.accounts ?? [], net = accs.filter((a) => a.includeInNetWorth).reduce((x, a) => x + (a.type === 'debt' ? -Math.abs(balOf(a)) : balOf(a)), 0);
        return <section className="mv-card acc-netcard"><span className="acc-netic"><Ic d="M3 17l6-6 4 4 8-8M14 7h7v7" size={20} /></span><div><small>{L('Património líquido')}</small><b className={net < 0 ? 'fx-neg' : 'fx-pos'}><CountMoney cents={net} money={money} /></b><em>{L('O que tens nas contas menos o que deves.')}</em></div></section>;
      })()}
      <div className={'acc-seg t-' + tab} role="tablist" style={{ ['--i' as string]: Math.max(0, TYPES.findIndex((x) => x.id === tab)) }}>
        <span className="acc-seg-pill" aria-hidden="true" />
        {TYPES.map((x) => {
          const n = (d?.accounts ?? []).filter((a) => inTab(a, x.id)).length;
          return <button key={x.id} type="button" role="tab" aria-selected={tab === x.id} className={'t-' + x.id + (tab === x.id ? ' on' : '')} onClick={() => { markPeriodChange(); setTab(x.id); setForm(false); }}><span className="acc-seg-ic"><Ic d={TYPE_IC[x.id]} size={17} /></span>{x.label}{n > 0 && <em>{n}</em>}</button>;
        })}
      </div>
      {tab === 'savings' && list.length === 0 && <EmergencyNudge where="savings" onCreate={() => { setEfAuto(true); setForm(true); }} />}
      {(() => {
        const accs = d?.accounts ?? [];
        const sumOf = (k: string) => accs.filter((a) => inTab(a, k)).reduce((x, a) => x + balOf(a), 0);
        const net = accs.filter((a) => a.includeInNetWorth).reduce((x, a) => x + (a.type === 'debt' ? -Math.abs(balOf(a)) : balOf(a)), 0);
        const out = accs.filter((a) => !a.includeInNetWorth).length;
        const tile = (k: 'spending' | 'savings' | 'debt', d2: string, label: string, v: number, tone: string, i: number) => (
          <button key={k} type="button" className={'gx-tile acc-tile t-' + k + (tab === k ? ' on' : '')} style={{ ['--i' as string]: i }} onClick={() => { markPeriodChange(); setTab(k); setForm(false); }} aria-pressed={tab === k}>
            <span aria-hidden="true"><Ic d={d2} size={20} /></span><div><small>{label}</small><b className={tone}>{money(v)}</b></div>
          </button>
        );
        return (
          <div className="gx-tiles even acc-tiles">
            {tile('spending', TYPE_IC.spending, L('Gastos'), sumOf('spending'), sumOf('spending') < 0 ? 'fx-neg' : '', 0)}
            {tile('savings', TYPE_IC.savings, L('Poupança'), sumOf('savings'), sumOf('savings') > 0 ? 'fx-pos' : '', 1)}
            {tile('debt', TYPE_IC.debt, L('Dívidas'), -Math.abs(sumOf('debt')), sumOf('debt') !== 0 ? 'fx-neg' : '', 2)}
            <div className="gx-tile acc-tile acc-net" style={{ ['--i' as string]: 3 }} title={L('O que tens nas contas menos o que deves.')}>
              <span aria-hidden="true"><Ic d="M3 17l6-6 4 4 8-8M14 7h7v7" size={20} /></span>
              <div><small>{L('Património líquido')}</small><b className={net < 0 ? 'fx-neg' : 'fx-pos'}>{money(net)}</b>{out > 0 && <em>{out === 1 ? L('1 conta fora das contas') : fill(L('{n} contas fora das contas'), { n: String(out) })}</em>}</div>
            </div>
          </div>
        );
      })()}
      {list.length === 0 && <EmptyState icon="M3 7a2 2 0 0 1 2-2h13v4M3 7v11a2 2 0 0 0 2 2h14a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1H5a2 2 0 0 1-2-2zM16 14.5h.01" title={tab === 'debt' ? L('Sem dívidas registadas') : tab === 'savings' ? L('Sem contas de poupança') : L('Sem contas de gastos')} text={tab === 'debt' ? L('Regista um empréstimo para acompanhares quanto ainda falta pagar.') : L('Cria uma conta para veres o teu saldo sempre atualizado.')} examples={tab === 'debt' ? ['🏠 Crédito habitação', '🚗 Crédito auto'] : tab === 'savings' ? ['🐷 Poupanças', '🛟 Fundo de emergência'] : ['🏦 Conta do banco', '💶 Dinheiro']} ask={tab === 'debt' ? L('Adicionar dívida') : tab === 'savings' ? L('Criar conta de poupança') : L('Criar conta')} onAsk={() => { setEfAuto(false); setForm(true); }} />}
      {list.map((a) => (
        <div key={a.id} className="sh-accwrap">
          <button type="button" className={'acc-card sh-acc t-' + a.type} onClick={() => (a.type === 'spending' ? openEdit(a) : setOpenAcc(openAcc === a.id ? null : a.id))} aria-expanded={a.type === 'spending' ? undefined : openAcc === a.id} aria-label={a.type === 'spending' ? `${L('Alterar conta')}: ${a.name}` : a.name}>
            {a.type !== 'spending' && <span className="acc-chev"><Ic d={ICON.down} size={18} /></span>}
            <div className="acc-card-top"><span className="acc-card-ic"><Ic d={(a.type === 'debt' && debtKind(splitDesc(a.description).plan?.kind)?.icon) || TYPE_IC[a.type]} size={16} /></span><b>{a.name}</b>{a.isDefault && a.name !== L('Principal') && <small>{L('Principal')}</small>}</div>
            <div className={'acc-card-val' + (a.type === 'debt' || balOf(a) < 0 ? ' neg' : '')}><CountMoney cents={a.type === 'debt' ? -Math.abs(balOf(a)) : balOf(a) - (resv.get(a.id) ?? 0)} money={money} /></div>
            {a.type !== 'debt' && (resv.get(a.id) ?? 0) > 0 && <small className="acc-resv">{fill(L('Disponível · {m} reservado em metas'), { m: money(resv.get(a.id) ?? 0) })}</small>}
          </button>
          {a.type === 'spending' ? splitDesc(a.description).text && <p className="acc-desc">{splitDesc(a.description).text}</p> : (
            <div className={'acc-exp' + (openAcc === a.id ? ' open' : '')} aria-hidden={openAcc !== a.id} inert={openAcc !== a.id}><div>
              <AccountPlanBox a={a} p={planInfo(a, balOf(a), d?.transfers ?? [], goals.find((x) => x.id === splitDesc(a.description).plan?.goalId), now)} money={money} lang={s.language} onEdit={() => openEdit(a)} more={<MoreInfo id={a.id} />}>
                <PaySection inner title={a.type === 'debt' ? L('Pagamentos feitos') : L('Dinheiro que entrou')} a={a} transfers={d?.transfers ?? []} txs={d?.txs ?? []} accounts={d?.accounts ?? []} money={money} lang={s.language} short={3} onDelete={(id: string) => removePayment(id).then(reload)} />
              </AccountPlanBox>
            </div></div>
          )}
        </div>
      ))}
      {list.length > 0 && <AddTile label={tab === 'debt' ? L('Adicionar dívida') : tab === 'savings' ? L('Criar conta de poupança') : L('Criar conta')} onClick={() => { setEfAuto(false); setForm(true); }} />}
      {tab === 'debt' && list.length > 0 && <p className="acc-tip"><Ic d="M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20zM12 16v-4M12 8h.01" size={15} />{L('Para baixar uma dívida, faz uma transferência de uma conta de gastos ou de poupança para a conta da dívida.')}</p>}

      {debtOpen && debtPre && <NewAccount key="debtpre" initial="debt" preset={debtPre} accounts={d?.accounts ?? []} balOf={balOf} money={money} endText={endText} onClose={() => setDebtOpen(false)} onDone={() => { setDebtOpen(false); setTab('debt'); reload(); }} />}
      {form && <NewAccount key={preset ?? (prefill ? 'pre' : 'new') + tab} initial={preset ? 'savings' : tab === 'debt' ? 'debt' : 'savings'} efAuto={efAuto} preset={preset ? { monthly: preset } : prefill ? { monthly: '', name: prefill.name, bal: prefill.bal } : undefined} accounts={d?.accounts ?? []} balOf={balOf} money={money} endText={endText} onClose={() => { setForm(false); setPreset(null); setPrefill(null); }}
        onDone={(k, next) => { reload(); setPrefill(null); if (next) { setTab('savings'); setPreset(next.saveMonthly); setForm(true); } else { setForm(false); setPreset(null); setTab(k); } }} />}
      {editing && <NewAccount key={editing.id} initial={editing.type} presetMonthly={presetM} accounts={d?.accounts ?? []} balOf={balOf} money={money} endText={endText} onClose={() => { closeEdit(); setPresetM(undefined); }} onDone={() => setPresetM(undefined)}
        edit={{ acc: editing, goal: goals.find((x) => x.id === splitDesc(editing.description).plan?.goalId), onSave: (e) => saveEdit(editing, e), onDelete: (d?.accounts ?? []).filter((x) => x.type === 'spending').length <= 1 && editing.type === 'spending' ? undefined : () => delAcc(editing) }} />}
    </div>
  );
}

// ── Limites do mês: resumo (recebido, gasto, sobra) e um círculo por categoria com "quanto sobra"
export function SimpleLimits() {
  const { t } = useTranslation();
  const money = useMoney();
  const s = loadSettings();
  const [d, setD] = useState<Data | null>(null);
  const now = new Date();
  const [cur, setCur] = useState({ y: now.getFullYear(), m: now.getMonth() });
  const [form, setForm] = useState(false);
  const [edit, setEdit] = useState<Budget | null>(null);
  const [editAmt, setEditAmt] = useState('');
  const [editHas, setEditHas] = useState(false), [editEnd, setEditEnd] = useState(''); // alterar: data limite (AAAA-MM)
  const [delConfirm, setDelConfirm] = useState(false);
  const missing = useMissing();
  const missingEdit = useMissing();
  const [cat, setCat] = useState('');
  const [amt, setAmt] = useState('');
  const [hasEnd, setHasEnd] = useState(false);
  const [endM, setEndM] = useState(''); // AAAA-MM
  const [lStep, setLStep] = useState<'cat' | 'amt' | 'end'>('cat'); // novo limite por passos
  const reload = () => loadAll().then(setD).catch(() => {});
  useEffect(() => { reload(); }, []);
  // vindo de uma sugestão do Planeamento: abre "Novo limite" com a categoria e o valor sugeridos (para o mês que vem)
  useEffect(() => {
    const q = new URLSearchParams(window.location.hash.split('?')[1] ?? '');
    if (q.get('novo') !== '1') return;
    const v = Number(q.get('valor') || 0);
    if (q.get('cat')) { setCat(q.get('cat')!); setLStep('amt'); }
    if (v > 0) setAmt((v / 100).toFixed(2).replace('.', ','));
    setCur({ y: new Date(now.getFullYear(), now.getMonth() + 1, 1).getFullYear(), m: new Date(now.getFullYear(), now.getMonth() + 1, 1).getMonth() });
    setForm(true);
    window.history.replaceState(null, '', window.location.href.split('?')[0]);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const shift = (k: number) => setCur((c) => ({ y: c.y + Math.floor((c.m + k) / 12), m: ((c.m + k) % 12 + 12) % 12 }));
  const prefix = `${cur.y}-${String(cur.m + 1).padStart(2, '0')}`;
  const month = (d?.txs ?? []).filter((x) => x.date.startsWith(prefix));
  const limits = (d?.budgets ?? []).filter((b) => b.year === cur.y && b.month === cur.m + 1);
  const catOf = (id: string) => d?.cats.find((c) => c.id === id);
  const spentIn = (id: string) => month.filter((x) => x.type === 'expense' && x.categoryId === id).reduce((a, x) => a + x.amountCents, 0);
  const expenseCats = (d?.cats ?? []).filter((c) => c.group !== 'income' && !limits.some((b) => b.categoryId === c.id));
  // média dos últimos 3 meses por categoria, para ajudar a escolher
  const avg3 = (id: string) => { let sum = 0; for (let k = 1; k <= 3; k++) { const dt = new Date(cur.y, cur.m - k, 1), pre = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`; sum += (d?.txs ?? []).filter((x) => x.type === 'expense' && x.categoryId === id && x.date.startsWith(pre)).reduce((a, x) => a + x.amountCents, 0); } return Math.round(sum / 3); };
  const topCats = expenseCats.map((c) => ({ c, v: avg3(c.id) })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v).slice(0, 8);
  const common = topCats.length ? [] : commonLimitCats(expenseCats);
  const round5 = (c: number) => { const st = c < 5000 ? 100 : 500; return Math.max(st, Math.round(c / st) * st); }; // até 50 € arredonda ao euro, acima disso a 5 €
  const miss = missing([['amount', L('o valor'), (parseMoneyToCents(amt) ?? 0) > 0], ['cat', L('a categoria'), !!cat], ['end', L('a data limite'), !hasEnd || !!endM]]);
  const ymOf = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}`;
  const missEdit = missingEdit([['amount', L('o valor'), (parseMoneyToCents(editAmt) ?? 0) > 0], ['end', L('a data limite'), !editHas || (!!edit && editEnd >= ymOf(edit.year, edit.month))]]);
  // meses seguidos, depois deste, que já têm o mesmo limite: é até aí que ele vai
  const chain = (b: Budget): Budget[] => {
    const out: Budget[] = [];
    for (let y = b.year, m = b.month; ;) {
      m++; if (m > 12) { m = 1; y++; }
      const next = (d?.budgets ?? []).filter((x) => x.categoryId === b.categoryId && x.year === y && x.month === m);
      if (!next.length) return out;
      out.push(...next);
    }
  };
  const openEdit = (b: Budget) => {
    const last = chain(b).pop();
    setEdit(b); setEditAmt((b.limitCents / 100).toFixed(2).replace('.', ',')); setEditHas(!!last); setEditEnd(last ? ymOf(last.year, last.month) : '');
  };
  const saveEdit = async () => {
    const cents = parseMoneyToCents(editAmt);
    if (!edit || !missEdit.check() || !cents) return;
    const end = editHas ? editEnd : ymOf(edit.year, edit.month);
    for (let y = edit.year, m = edit.month; ymOf(y, m) <= end;) { await setBudget(db, edit.categoryId, Math.abs(cents), y, m); m++; if (m > 12) { m = 1; y++; } }
    const t2 = new Date().toISOString(); // os meses para lá da data deixam de ter este limite
    for (const x of chain(edit)) if (ymOf(x.year, x.month) > end) await db.budgets.update(x.id, { deletedAt: t2, updatedAt: t2 });
    setEdit(null); missEdit.reset(); reload();
  };
  const closeForm = () => { setForm(false); setLStep('cat'); miss.reset(); };
  const create = async () => {
    const cents = parseMoneyToCents(amt);
    if (!miss.check() || !cents) return;
    milestone('limit');
    // com data limite: o mesmo limite em todos os meses até lá; sem data: só este mês
    let y = cur.y, mo = cur.m + 1;
    const [ey, em] = hasEnd && endM ? endM.split('-').map(Number) : [y, mo];
    while (y * 100 + mo <= ey * 100 + em) { await setBudget(db, cat, Math.abs(cents), y, mo); mo++; if (mo > 12) { mo = 1; y++; } }
    setHasEnd(false); setEndM('');
    setCat(''); setAmt(''); setLStep('cat'); setForm(false); reload();
  };
  const label = new Date(cur.y, cur.m, 1).toLocaleDateString(s.language, { month: 'long', year: 'numeric' });

  const total = limits.reduce((a, b) => a + b.limitCents, 0), used = limits.reduce((a, b) => a + spentIn(b.categoryId), 0), left = total - used;
  const ratio = total > 0 ? used / total : 0, toneOf = (r: number) => (r > 1 ? 'over' : r > 0.85 ? 'warn' : '');
  const isNow = cur.y === now.getFullYear() && cur.m === now.getMonth(), daysLeft = new Date(cur.y, cur.m + 1, 0).getDate() - now.getDate() + 1; // hoje conta
  const rows = limits.map((b) => { const u = spentIn(b.categoryId); return { b, u, r: b.limitCents > 0 ? u / b.limitCents : 0, left: b.limitCents - u, c: catOf(b.categoryId) }; }).sort((a, b) => b.r - a.r); // primeiro os que estão mais perto do fim

  return (
    <div className="fx-page mv sh lm-page">
      <header className="mv-head gpz-head"><h1 className="sh-title">{L('Limites do mês')}</h1></header>
      {(d?.budgets.length ?? 0) > 0 && <section className={'mv-hero sh-hero lm-hero' + (limits.length ? '' : ' none')}>
        <div className="mv-hero-top">
          <button type="button" className="mv-chev" onClick={() => shift(-1)} aria-label={L('Mês anterior')}><Ic d={ICON.left} size={18} /></button>
          <span className="mv-month">{label}</span>
          <button type="button" className="mv-chev" onClick={() => shift(1)} aria-label={L('Mês seguinte')}><Ic d={ICON.right} size={18} /></button>
        </div>
        {limits.length > 0 && (() => {
          const tone = toneOf(ratio), r = Math.min(1, ratio);
          return <div className={'gt-v2 lm-v2' + (tone ? ' t-' + tone : '')} key={prefix}>
            <span className="gt-glow" aria-hidden="true" />
            <GoalRing r={r} size={104} tone={tone}><b className="gt-pct"><CountText text={`${Math.round(ratio * 100)}%`} /></b><small>{L('gasto')}</small></GoalRing>
            <div className="gt-main">
              <small className="mv-hero-label">{left >= 0 ? L('Ainda podes gastar') : L('Passaste os limites em')}</small>
              <strong className={'mv-balance ' + (left >= 0 ? 'fx-pos' : 'fx-neg')}><CountMoney cents={Math.abs(left)} money={money} /></strong>
              <div className="gt-bar" aria-hidden="true"><i style={{ width: `${r * 100}%` }} /></div>
            </div>
            <div className="gt-chips">
              <span><small>{L('Limite total')}</small><b>{money(total)}</b></span>
              <span className={left < 0 ? 'bad' : ''}><small>{L('Já gastaste')}</small><b>{money(used)}</b></span>
              {isNow && left > 0 ? <span className="ok"><small>{L('Por dia')}</small><b>{money(Math.floor(left / daysLeft))}</b></span>
                : <span><small>{L('Limites')}</small><b>{limits.length}</b></span>}
            </div>
          </div>;
        })()}
      </section>}
      {d && limits.length === 0 && <EmptyState icon="M12 3a9 9 0 1 0 9 9h-9zM15 3.5V9h5.5A9 9 0 0 0 15 3.5z" title={L('Sem limites este mês')} text={L('Define quanto queres gastar no máximo numa categoria. A app avisa quando estiveres perto.')} examples={['🛒 Supermercado', '⛽ Combustível', '🍽️ Restaurantes']} ask={L('Queres criar o teu primeiro limite?')} onAsk={() => setForm(true)} />}
      {rows.length > 0 && <div className="gl-grid" key={prefix + 'g'}>
        {rows.map(({ b, u, r, left: l, c }, i) => (
          <button type="button" key={b.id} className="mv-card gl-card lm-card" style={{ ['--i' as string]: i }}
            onClick={() => openEdit(b)} aria-label={`${L('Alterar limite')}: ${c ? catLabel(t, c) : ''}`}>
            <GoalRing r={Math.min(1, r)} size={86} tone={toneOf(r)}><CatIcon cat={c ?? {}} size={52} /></GoalRing>
            <span className="gl-main">
              <b className="gl-name">{c ? catLabel(t, c) : '—'}</b>{c && activeLinks().has('budget:' + c.id) && <em className="lm-ch">🏆 {L('Desafio a decorrer')}</em>}
              <span className={'lm-left2 ' + (l < 0 ? 'over' : r > 0.85 ? 'warn' : 'ok')}><Ic d={l < 0 ? 'M12 8v5M12 16h.01M12 3l9 16H3z' : 'M20 6 9 17l-5-5'} size={13} /><small>{l >= 0 ? L('Podes gastar') : L('Passaste')}</small><b>{money(Math.abs(l))}</b></span>
              <span className={'gl-amts lm-amts' + (toneOf(r) ? ' t-' + toneOf(r) : '')}>
                <span className="gl-now"><small>{L('Gasto')}</small><b><CountMoney cents={u} money={money} /></b></span>
                <span className="gl-amt-sep" aria-hidden="true"><i style={{ width: `${Math.round(Math.min(1, r) * 100)}%` }} /></span>
                <span className="gl-goalv"><small>{L('Limite')}</small><b>{money(b.limitCents)}</b></span>
              </span>
            </span>
            <span className={'lm-tag heat ' + (toneOf(r) || 'ok')} style={heatOf(r)}>{Math.round(r * 100)}%</span>
          </button>
        ))}
        <AddTile label={L('Novo limite')} onClick={() => setForm(true)} />
      </div>}
      {edit && (() => { const c = catOf(edit.categoryId); return (
        <BottomSheet title={L('Alterar limite')} onClose={() => { setEdit(null); setDelConfirm(false); missEdit.reset(); }}>
          <div className="acc-form">
            {missEdit.note}
            {(() => {
              const spent = spentIn(edit.categoryId), newC = Math.abs(parseMoneyToCents(editAmt) ?? 0), pctU = newC > 0 ? Math.min(100, Math.round((spent / newC) * 100)) : 0, over = newC > 0 && spent > newC;
              const avg = avg3(edit.categoryId), cur0 = edit.limitCents;
              const opts: Array<{ v: number; l: string; ic: string; k: string }> = [];
              const add = (v: number, l: string, ic: string, k: string) => { if (v > 0 && !opts.some((o) => o.v === v)) opts.push({ v, l, ic, k }); };
              add(cur0, L('Atual'), '📍', 'cur'); add(round5(cur0 * 0.9), L('Poupar'), '⬇', 'less'); add(round5(cur0 * 1.1), L('Mais margem'), '⬆', 'more'); if (avg > 0) add(round5(avg), L('Média 3 meses'), '📊', 'avg');
              const recV = opts.length ? (avg > 0 ? opts.reduce((m, o) => (Math.abs(o.v - avg) < Math.abs(m.v - avg) ? o : m)).v : (opts.find((o) => o.k === (spent > cur0 ? 'more' : 'less')) ?? opts[0]).v) : 0;
              return <>
                <div className={'lim-hero' + (over ? ' over' : '')}>
                  <div className="lim-hero-top"><CatIcon cat={c ?? {}} size={44} /><span className="lim-t"><small>{L('Limite de')}</small><b>{c ? catLabel(t, c) : '—'}</b></span><em>{over ? L('Ultrapassado') : L('Dentro do limite')}</em></div>
                  <div className="lim-bar" aria-hidden="true"><i style={{ width: pctU + '%' }} /></div>
                  <div className="lim-nums"><div className={over ? 'bad' : 'good'}><small>{L('Já gastaste')}</small><b>{money(spent)}</b></div><div className={newC <= 0 ? '' : over ? 'bad' : 'good'}><small>{over ? L('Acima do limite') : L('Ainda podes gastar')}</small><b>{newC > 0 ? money(Math.abs(newC - spent)) : '—'}</b></div></div>
                </div>
                <p className="hw-q lim-q">{L('Máximo por mês')}<small>{L('O valor que não queres passar nesta categoria.')}</small></p>
                <AmountField bare value={editAmt} onChange={setEditAmt} currency={s.currency} cls={missEdit.cls('amount')} autoFocus />
                {opts.length > 0 && <div className="lim-sg"><p className="lim-sg-h"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z" /></svg><b>{L('Sugestões')}</b></p><div className="lim-chips" role="group" aria-label={L('Valores sugeridos')}>{opts.map((o, i) => { const pc = Math.min(100, Math.round((spent / o.v) * 100)); return <button key={o.v} type="button" className={'lim-chip k-' + o.k + (newC === o.v ? ' on' : '')} style={{ '--i': i } as CSSProperties} aria-pressed={newC === o.v} onClick={() => setEditAmt((o.v / 100).toFixed(2).replace('.', ','))}>{o.v === recV && <em className="lim-rec">{L('Recomendado')}</em>}<span className="lim-top"><i className="lim-ic" aria-hidden="true">{o.ic}</i><small>{o.l}</small></span><span className="lim-v">{money(o.v)}</span><span className="lim-bar2" aria-hidden="true"><b style={{ width: pc + '%' }} /></span><span className="lim-pc">{L('Já gastaste')} {pc}%</span><u aria-hidden="true"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7" /></svg></u></button>; })}</div></div>}
              </>;
            })()}
            <div className="dpl k-goal"><DplCard i={0} ic={FI.date} title={editHas ? L('Até ao mês') : L('Tem data limite?')} sub={editHas ? L('O limite repete-se até este mês') : L('Se não ativares, fica só para este mês')} on={editHas} onToggle={setEditHas}>
              <div className={'tx-rows' + missEdit.cls('end')}><div className="tx-row"><span><Ic d={FI.date} size={18} />{L('Último mês')}</span><DatePicker value={editEnd ? editEnd + '-01' : ''} onChange={(v) => setEditEnd(v.slice(0, 7))} className="fx-input tx-val" /></div></div>
            </DplCard></div>
            <button type="button" className="tx-addbtn" onClick={saveEdit}>{L('Guardar')}</button>
            <button type="button" className="gx-rm lm-del" onClick={async () => {
              // 1.º toque pede confirmação no próprio botão (sem janelas do sistema); 2.º apaga todos os registos deste limite neste mês
              if (!delConfirm) { setDelConfirm(true); return; }
              const t2 = new Date().toISOString();
              const same = (await db.budgets.toArray()).filter((x) => x.deletedAt === null && x.categoryId === edit.categoryId && x.year === edit.year && x.month === edit.month);
              for (const x of same) await db.budgets.update(x.id, { deletedAt: t2, updatedAt: t2 });
              setDelConfirm(false); setEdit(null); reload();
            }}>{delConfirm ? L('Toca outra vez para apagar') : L('Apagar limite')}</button>
          </div>
        </BottomSheet>); })()}
      {form && <BottomSheet title={L('Novo limite')} onClose={closeForm} onBack={lStep === 'end' ? () => setLStep('amt') : lStep === 'amt' ? () => setLStep('cat') : undefined}>
          <div className="acc-form">
            {miss.note}
            <div className="lmw" key={lStep}>
            <ol className="efw-dots" aria-hidden="true">{(['cat', 'amt', 'end'] as const).map((x) => <li key={x} className={x === lStep ? 'on' : ''} />)}</ol>
            {lStep === 'cat' && <>
              <p className="efw-q c">{L('Em que queres gastar menos?')}<small>{L('Escolhe a categoria ou toca numa sugestão.')}</small></p>
              <div className="tx-rows">
                <CategoryRow required cats={expenseCats} kind="expense" value={cat} onChange={(v) => { setCat(v); if (v) setLStep('amt'); }} cls={miss.cls('cat')} />
              </div>
              {common.length > 0 && <><p className="lmw-sugt"><Ic d="M12 3l1.9 5.8H20l-4.9 3.6 1.9 5.8-5-3.6-5 3.6 1.9-5.8L4 8.8h6.1z" size={13} />{L('Sugestões comuns para começar')}</p><div className="lmw-cats">{common.map(({ c, v }, n) => <button key={c.id} type="button" style={{ '--i': n } as CSSProperties} className={cat === c.id ? 'on' : ''} onClick={() => { if (cat !== c.id || !amt) setAmt((round5(v) / 100).toFixed(2).replace('.', ',')); setCat(c.id); setLStep('amt'); }}><CatIcon cat={c} size={30} /><b>{catLabel(t, c)}</b><small>~{money(v)}{L('/mês')}</small></button>)}</div></>}
              {topCats.length > 0 && <><p className="lmw-sugt"><Ic d="M12 3l1.9 5.8H20l-4.9 3.6 1.9 5.8-5-3.6-5 3.6 1.9-5.8L4 8.8h6.1z" size={13} />{L('Sugestões, pelo que costumas gastar')}</p><div className="lmw-cats">{topCats.map(({ c, v }, n) => <button key={c.id} type="button" style={{ '--i': n } as CSSProperties} className={cat === c.id ? 'on' : ''} onClick={() => { if (cat !== c.id || !amt) setAmt((round5(v) / 100).toFixed(2).replace('.', ',')); setCat(c.id); setLStep('amt'); }}><CatIcon cat={c} size={30} /><b>{catLabel(t, c)}</b><small>{money(v)}{L('/mês')}</small></button>)}</div></>}
            </>}
            {lStep === 'amt' && (() => { const c = catOf(cat), v = avg3(cat); return <>
              <div className="lmw-cat"><CatIcon cat={c ?? {}} size={34} /><b>{c ? catLabel(t, c) : '—'}</b><button type="button" onClick={() => setLStep('cat')}>{L('Trocar')}</button></div>
              <p className="efw-q c">{L('Quanto queres gastar, no máximo, por mês?')}{v > 0 && <small>{L('Em média gastas')} <b className="lmw-hl">{money(v)}</b> {L('por mês.')}</small>}</p>
              <AmountField bare value={amt} onChange={setAmt} currency={s.currency} label={L('Máximo por mês')} cls={miss.cls('amount')} autoFocus />
              {v > 0 && <div className="lmw-sug">{([[L('Igual ao normal'), round5(v)], [L('Um pouco menos'), round5(v * 0.9)], [L('Bem menos'), round5(v * 0.75)]] as Array<[string, number]>).filter(([, c2], n, all) => all.findIndex(([, c3]) => c3 === c2) === n).map(([l, c2], n) => <button key={l} type="button" style={{ '--i': n } as CSSProperties} className={(parseMoneyToCents(amt) ?? 0) === c2 ? 'on' : ''} onClick={() => setAmt((c2 / 100).toFixed(2).replace('.', ','))}><small>{l}</small><b>{money(c2)}</b></button>)}</div>}
              <button type="button" className="tx-addbtn" onClick={() => { if (miss.checkOnly(['amount'])) setLStep('end'); }}>{L('Continuar')}<Ic d="M5 12h14M13 6l6 6-6 6" size={16} /></button>
              <button type="button" className="efw-back" onClick={() => setLStep('cat')}><Ic d="M15 18l-6-6 6-6" size={14} />{L('Voltar')}</button>
            </>; })()}
            {lStep === 'end' && (() => { const c = catOf(cat); return <>
              <div className="eff-sum ac lmw-sum"><div className="eff-top"><CatIcon cat={c ?? {}} size={30} /><b>{c ? catLabel(t, c) : '—'}</b><button type="button" onClick={() => setLStep('amt')}><Ic d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" size={13} />{L('Alterar')}</button></div>
                <div className="eff-grid"><span style={{ '--i': 0 } as CSSProperties}><small>{L('Máximo por mês')}</small><b>{money(Math.abs(parseMoneyToCents(amt) ?? 0))}</b></span><span style={{ '--i': 1 } as CSSProperties}><small>{L('Começa em')}</small><b className="cap">{label}</b></span></div></div>
              <p className="efw-q c">{L('Até quando?')}<small>{L('Liga para repetir o limite nos meses seguintes.')}</small></p>
              <div className="tx-rows">
              <SwitchRow icon={FI.date} cls={miss.cls('end')} label={hasEnd ? L('Até ao mês') : L('Tem data limite?')} sub={hasEnd ? undefined : L('Se não ativares, fica só para este mês')} on={hasEnd} onChange={setHasEnd}><DatePicker value={endM ? endM + '-01' : ''} onChange={(v) => setEndM(v.slice(0, 7))} className="fx-input tx-val" /></SwitchRow>
              </div>
              <button type="button" className="tx-addbtn" onClick={create}>{L('Guardar limite')}</button>
              <button type="button" className="efw-back" onClick={() => setLStep('amt')}><Ic d="M15 18l-6-6 6-6" size={14} />{L('Voltar')}</button>
            </>; })()}
            </div>
          </div>
        
      </BottomSheet>}
    </div>
  );
}

// ── Metas (como no vídeo): lista de cartões; tocar abre o detalhe; "Criar meta" com valor, notas e contas que contam
export function SimpleGoals() {
  const money = useMoney();
  const s = loadSettings();
  const [d, setD] = useState<(Data & { goals: Goal[] }) | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [fromAcc] = useState(() => new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('conta')); // vindo de uma conta de poupança/dívida
  const [left_, setLeft] = useState(false);
  const navigate = useNavigate();
  const [form, setForm] = useState(false);
  const [preset, setPreset] = useState<string | undefined>(undefined); // data sugerida pelo Planeamento (AAAA-MM-DD)
  const [pre, setPre] = useState<{ name: string; target: number; monthly: number; end: string } | undefined>(undefined); // meta sugerida pela Revisão do mês
  const [pause, setPause] = useState(false);
  const [congrats, setCongrats] = useState<string | null>(null), [delGoal, setDelGoal] = useState<string | null>(null); // meta concluída: parabéns e opções
  const [showDone, setShowDone] = useState(false), [doneIdx, setDoneIdx] = useState(0); // metas concluídas em meses passados (como os meses dos Limites)
  const reload = async () => setD({ ...(await loadAll()), goals: live(await db.goals.toArray()) });
  useEffect(() => { reload().catch(() => {}); }, []);
  useEffect(() => {
    const q = new URLSearchParams(window.location.hash.split('?')[1] ?? '');
    if (q.get('meta')) { setOpen(q.get('meta')); if (q.get('data')) setPreset(q.get('data') + '-01'); setForm(true); }
    if (q.get('pausar') === '1') setPause(true);
    if (q.get('nova') === '1') { setPre({ name: q.get('nome') ?? '', target: Number(q.get('valor') || 0), monthly: Number(q.get('mensal') || 0), end: q.get('data') ?? '' }); setForm(true); }
    if (q.get('meta') || q.get('pausar') || q.get('nova')) window.history.replaceState(null, '', window.location.href.split('?')[0]);
  }, []);

  const now = new Date();
  const salaryToDate = (d?.salaries ?? []).filter((x) => x.year * 100 + x.month <= now.getFullYear() * 100 + now.getMonth() + 1).reduce((a, x) => a + x.amountCents, 0);
  const balOf = (a: Account) => (d ? accountBalanceCents(a, d.txs, d.accounts, salaryToDate, d.transfers) : 0);
  // só as metas que pertencem a uma conta de poupança/dívida usam o saldo dela; nas outras conta o que se juntou
  const planGoal = (g: Goal) => g.id.startsWith('acc:') || (d?.accounts ?? []).some((a) => splitDesc(a.description).plan?.goalId === g.id);
  const currentOf = (g: Goal) => (g.accountIds?.length && planGoal(g) ? (d?.accounts ?? []).filter((a) => g.accountIds!.includes(a.id)).reduce((x, a) => x + goalValueCents(a, balOf(a)), 0) : g.currentCents);
  // Quanto entrou na meta em cada um dos últimos 8 meses (o último é o mês atual)
  const monthlyIn = (g: Goal): number[] => (d ? goalMonthlyIn(g, d, now) : []);
  const dayRatio = now.getDate() / new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const fc = (g: Goal, cur: number): GoalForecast => {
    // conta com um valor certo por mês: a previsão é a do plano (a mesma que aparece na conta)
    const acc = (d?.accounts ?? []).find((a) => 'acc:' + a.id === g.id || splitDesc(a.description).plan?.goalId === g.id), plan = acc ? splitDesc(acc.description).plan : null;
    if (acc && plan && plan.monthlyCents > 0) {
      const left = Math.max(0, g.targetCents - cur), m = plan.monthlyCents;
      const etaMonths = acc.type === 'debt' ? payoff(Math.max(0, balOf(acc)), m, plan.rate)?.months ?? null : Math.ceil(left / m);
      return { etaMonths, perMonthCents: m, usualCents: m, trend: 'stable', months: 3 };
    }
    const gm = splitDesc(g.notes).plan?.monthlyCents ?? 0; // meta com um valor certo por mês
    if (gm > 0) return { etaMonths: Math.ceil(Math.max(0, g.targetCents - cur) / gm), perMonthCents: gm, usualCents: gm, trend: 'stable', months: 3 };
    return forecastGoal(monthlyIn(g), Math.max(0, g.targetCents - cur), dayRatio);
  };
  const etaLabel = (f: GoalForecast) => f.etaMonths === null ? '' : new Date(now.getFullYear(), now.getMonth() + f.etaMonths, 1).toLocaleDateString(s.language, { month: 'long', year: 'numeric' });
  // Quanto sobra por mês, em média, nos últimos 3 meses (rendimento − gastos)
  const surplus = (() => {
    const ks = [1, 2, 3].map((k) => { const dt = new Date(now.getFullYear(), now.getMonth() - k, 1); return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`; });
    const v = ks.map((k) => (d?.txs ?? []).filter((x) => x.date.startsWith(k)).reduce((a, x) => a + (x.type === 'income' ? x.amountCents : -x.amountCents), 0));
    return Math.round(v.reduce((a, b) => a + b, 0) / 3);
  })();
  // Aviso de prazo: com data limite, compara o ritmo atual (e o que costuma sobrar) com o que é preciso por mês
  const deadlineInfo = (g: Goal, cur: number) => {
    if (!g.targetDate) return null;
    const left = Math.max(0, g.targetCents - cur);
    if (left === 0) return null;
    const end = new Date(g.targetDate);
    const monthsLeft = Math.max(1, (end.getFullYear() - now.getFullYear()) * 12 + end.getMonth() - now.getMonth());
    const need = Math.ceil(left / monthsLeft);
    const f = fc(g, cur);
    const late = f.etaMonths === null || f.etaMonths > monthsLeft;
    const tight = surplus < need;
    const until = end.toLocaleDateString(s.language, { day: 'numeric', month: 'long', year: 'numeric' });
    if (!late) return { ok: true, short: fill(L('Vais a tempo: {d}'), { d: until }), long: fill(L('Estás no bom caminho: a este ritmo chegas antes de {d}.'), { d: until }) };
    return { ok: false, short: fill(L('⚠ A este ritmo não chegas até {d}'), { d: until }),
      long: fill(L('A este ritmo não chegas até {d}. Precisas de juntar cerca de {m} por mês.'), { d: until, m: money(need) }) + ' ' + (tight ? fill(L('Com os teus gastos atuais sobram-te cerca de {m} por mês, por isso terias de gastar menos ou adiar a data.'), { m: money(Math.max(0, surplus)) }) : fill(L('Costuma sobrar-te cerca de {m} por mês: consegues, se juntares mais à meta.'), { m: money(surplus) })) };
  };
  const forecastLong = (g: Goal, cur: number, debt = false) => {
    const f = fc(g, cur);
    if (f.etaMonths === 0) return L('Parabéns, chegaste ao objetivo! 🎉');
    if (f.etaMonths === null) return L('Ainda não há dados suficientes. Junta dinheiro durante um ou dois meses e a previsão aparece aqui.');
    const v = { m: money(f.perMonthCents), u: money(f.usualCents) };
    const how = f.trend === 'up' ? fill(L('Estás a juntar mais do que antes: cerca de {m} por mês (antes eram {u}).'), v) : f.trend === 'down' ? fill(L('Nos últimos meses juntaste menos: cerca de {m} por mês (antes eram {u}).'), v) : fill(L('Costumas juntar cerca de {m} por mês.'), v);
    return how + ' ' + fill(debt ? L('A este ritmo, acabas em {d}.') : L('A este ritmo, chegas lá em {d}.'), { d: etaLabel(f) });
  };
  const date = (iso: string) => new Date(iso).toLocaleDateString(s.language, { day: 'numeric', month: 'short', year: 'numeric' });

  // metas criadas à parte e, separadas, as que pertencem a uma conta
  const accGoals = (d?.goals ?? []).flatMap((x) => { const acc = (d?.accounts ?? []).find((a) => splitDesc(a.description).plan?.goalId === x.id); return acc ? [{ g: x, acc }] : []; });
  const ownGoals = (d?.goals ?? []).filter((x) => !accGoals.some((y) => y.g.id === x.id));
  /** Quando a meta chegou ao objetivo: o dia do registo que a completou (ou a última alteração). */
  const doneAt = (x: Goal) => {
    let sum = 0;
    for (const c of [...(x.contributions ?? [])].sort((a, b) => a.date.localeCompare(b.date))) { sum += c.cents; if (x.targetCents > 0 && sum >= x.targetCents) return c.date; }
    return x.updatedAt.slice(0, 10);
  };
  // concluídas antes deste mês saem da lista principal e ficam em "Metas concluídas" (com os meses, como nos Limites)
  const thisYm = todayISO().slice(0, 7);
  const pastDone = ownGoals.filter((x) => x.targetCents > 0 && currentOf(x) >= x.targetCents && doneAt(x).slice(0, 7) < thisYm);
  const activeOwn = ownGoals.filter((x) => !pastDone.includes(x));
  const info = (x: Goal): GoalInfo => {
    const cur = currentOf(x), f = fc(x, cur);
    return { cur, r: x.targetCents > 0 ? Math.max(0, Math.min(1, cur / x.targetCents)) : 0, eta: etaLabel(f), per: f.etaMonths === null ? 0 : f.perMonthCents, done: x.targetCents > 0 && cur >= x.targetCents, when: deadlineInfo(x, cur), long: forecastLong(x, cur, (accGoals.find((y) => y.g.id === x.id)?.acc ?? (x.id.startsWith('acc:') ? d?.accounts.find((y) => y.id === x.id.slice(4)) : undefined))?.type === 'debt') };
  };
  const viaAcc = fromAcc && !left_ ? d?.accounts.find((x) => x.id === fromAcc) : undefined, viaPlan = viaAcc && splitDesc(viaAcc.description).plan;
  const viaGoal: Goal | undefined = viaAcc && (d?.goals.find((x) => x.id === viaPlan?.goalId) ?? { id: 'acc:' + viaAcc.id, name: viaAcc.name, targetCents: viaAcc.type === 'debt' ? Math.max(balOf(viaAcc), viaPlan?.startCents ?? viaAcc.initialBalanceCents) : 0, currentCents: 0, startDate: viaAcc.createdAt.slice(0, 10), targetDate: null, accountIds: [viaAcc.id], createdAt: viaAcc.createdAt, updatedAt: viaAcc.updatedAt, deletedAt: null });
  const g = viaGoal ?? d?.goals.find((x) => x.id === open);
  const gAcc = viaAcc ?? accGoals.find((y) => y.g.id === g?.id)?.acc;
  if (g && d) return (
    <>
      <GoalView g={g} acc={gAcc} info={info(g)} accounts={d.accounts} extra={gAcc?.type === 'debt' ? <DebtBoost key={gAcc.id} a={gAcc} left={Math.max(0, balOf(gAcc))} txs={d.txs} accounts={d.accounts} transfers={d.transfers} balOf={balOf} money={money} lang={s.language} reload={reload} goals={d.goals} /> : gAcc ? <PaySection title={L('Dinheiro que entrou')} a={gAcc} transfers={d.transfers} txs={d.txs} accounts={d.accounts} money={money} lang={s.language} short={5} onDelete={(id) => removePayment(id).then(reload)} /> : undefined} valueOf={(a) => goalValueCents(a, balOf(a))} money={money} date={date} onBack={() => { if (viaGoal) { setLeft(true); navigate('/contas'); } else setOpen(null); }} onEdit={() => setForm(true)} reload={reload} onNew={viaGoal ? undefined : () => { setOpen(null); setForm(true); }} />
      {form && <NewGoal edit={g} presetEnd={preset} current={currentOf(g)} accounts={d.accounts} balOf={balOf} money={money} onClose={() => { setForm(false); setPreset(undefined); }} onDone={() => { setForm(false); setPreset(undefined); reload(); }} />}
    </>
  );
  // total juntado: cada conta conta uma só vez, mesmo que sirva para várias metas
  // poupanças sem objetivo definido ("Juntar até") não têm progresso: ficam fora do resumo do topo
  const noTarget = (g: Goal) => accGoals.some((y) => y.g.id === g.id && y.acc.type === 'savings' && !isEf(y.acc) && !(splitDesc(y.acc.description).plan?.target));
  const saveGoals = (d?.goals ?? []).filter((x) => !noTarget(x) && !accGoals.some((y) => y.g.id === x.id && y.acc.type === 'debt'));
  const usedAccs = new Set(saveGoals.flatMap((x) => x.accountIds ?? []));
  const savedTotal = saveGoals.reduce((a, x) => a + (x.accountIds?.length ? 0 : x.currentCents), 0) + (d?.accounts ?? []).filter((a) => usedAccs.has(a.id)).reduce((a, x) => a + goalValueCents(x, balOf(x)), 0);
  const aim = saveGoals.reduce((a, x) => a + x.targetCents, 0), doneN = (d?.goals ?? []).filter((x) => info(x).done).length;

  return (
    <div className="fx-page mv sh">
      <header className="mv-head gpz-head"><h1 className="sh-title">{L('Metas')}</h1>
        <span className="pg-acts">        {pastDone.length > 0 && !(saveGoals.length > 1 && aim > 0) && <button type="button" className="gpz-pill gt-donepill" onClick={() => setShowDone(true)}>🏆 {L('Metas concluídas')} <em>{pastDone.length}</em></button>}
        {(d?.goals ?? []).some((x) => !isGoalPaused(x)) && <button type="button" className="gpz-pill" onClick={() => setPause(true)} title={L('Para quando o mês aperta. Retomas quando quiseres.')}><span className="gpz-ic sm"><i /><i /></span>{L('Pausar metas')}</button>}</span>
      </header>
      {d && ownGoals.length === 0 && accGoals.length === 0 && <EmptyState icon="M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8zM12 12h.01" title={L('Ainda não tens metas')} text={L('Uma meta é um objetivo para juntar dinheiro. A app mostra quanto falta e quando lá chegas.')} examples={['🏖️ Férias', '🚗 Carro', '🛟 Emergências', '🏠 Casa']} ask={L('Queres criar a tua primeira meta?')} onAsk={() => setForm(true)} />}
      {saveGoals.length > 1 && aim > 0 && (() => {
        const r = Math.max(0, Math.min(1, savedTotal / aim)), left = Math.max(0, aim - savedTotal);
        return <section className="mv-hero sh-hero gl-total gt-v2">
          <span className="gt-glow" aria-hidden="true" />
          <GoalRing r={r} size={104}><b className="gt-pct"><CountText text={`${Math.round(r * 100)}%`} /></b></GoalRing>
          <div className="gt-main">
            <small className="mv-hero-label">{L('Já juntaste nas tuas metas')}</small>
            <strong className={'mv-balance ' + (savedTotal < 0 ? 'fx-neg' : 'fx-pos')}><CountMoney cents={savedTotal} money={money} /></strong>
            <div className="gt-bar" aria-hidden="true"><i style={{ width: `${r * 100}%` }} /></div>
          </div>
            <div className="gt-chips">
              <span><small>{L('Objetivo')}</small><b>{money(aim)}</b></span>
              {left > 0 && <span><small>{L('Falta')}</small><b>{money(left)}</b></span>}
              {pastDone.length > 0 ? <button type="button" className="ok gt-done" onClick={() => setShowDone(true)}><small>{L('Concluídas')}</small><b>🏆 {pastDone.length}<Ic d="M9 6l6 6-6 6" size={13} /></b></button>
                : doneN > 0 && <span className="ok"><small>{L('Concluídas')}</small><b>✓ {doneN}</b></span>}
            </div>
        </section>;
      })()}
      {(() => {
        const pausedN = (d?.goals ?? []).filter((x) => isGoalPaused(x)).length, until = (d?.goals ?? []).find((x) => isGoalPaused(x))?.paused?.until;
        return pausedN > 0 && <section className="mv-card gpz-on"><span className="gpz-ic"><i /><i /></span><div><b>{pausedN === 1 ? L('1 meta em pausa') : fill(L('{n} metas em pausa'), { n: String(pausedN) })}</b><small>{until ? fill(L('Até {d}. Depois voltam sozinhas.'), { d: new Date(until + 'T12:00:00').toLocaleDateString(s.language, { day: 'numeric', month: 'long' }) }) : L('Até as retomares. Não contam no Planeamento.')}</small></div>
          <button type="button" className="gpz-go" onClick={async () => { const t2 = new Date().toISOString(); for (const x of d?.goals ?? []) if (x.paused) await db.goals.update(x.id, { paused: null, updatedAt: t2 }); reload(); }}><Ic d="M7 5l12 7-12 7z" size={14} />{L('Retomar')}</button></section>;
      })()}
      {ownGoals.length > 0 && accGoals.length > 0 && <div className="goal-sec gl-part"><h2><span className="pco-mic"><Ic d="M6 21V4h11l-2 4 2 4H6" size={18} /></span>{L('As tuas metas')}</h2></div>}
      {ownGoals.length > 0 && <div className="gl-grid">{activeOwn.map((x, i) => <GoalCard key={x.id} g={x} info={info(x)} money={money} i={i} onOpen={() => (info(x).done ? setCongrats(x.id) : setOpen(x.id))} />)}<AddTile label={L('Criar meta')} onClick={() => setForm(true)} /></div>}
      {pastDone.length > 0 && (() => {
        const months = [...new Set(pastDone.map((x) => doneAt(x).slice(0, 7)))].sort().reverse(), i = Math.min(doneIdx, months.length - 1), ym = months[i];
        const list = pastDone.filter((x) => doneAt(x).startsWith(ym)), label = new Date(ym + '-01T12:00:00').toLocaleDateString(s.language, { month: 'long', year: 'numeric' });
        if (!showDone) return null;
        return <BottomSheet title={L('Metas concluídas')} onClose={() => setShowDone(false)}><div className="gdn-pop">
          <div className="gdn-hero"><span className="gdn-trophy" aria-hidden="true">🏆<i /><i /><i /><i /></span><div><b><CountText text={String(pastDone.length)} /></b><small>{pastDone.length === 1 ? L('1 meta concluída em meses anteriores') : fill(L('{n} metas concluídas em meses anteriores'), { n: String(pastDone.length) }).replace(/^\d+\s/, '')}</small></div></div>
          {months.length > 1 && <div className="mv-hero-top gdn-nav">
            <button type="button" className="mv-chev" disabled={i >= months.length - 1} onClick={() => setDoneIdx(i + 1)} aria-label={L('Mês anterior')}><Ic d={ICON.left} size={18} /></button>
            <span className="mv-month gdn-month" key={ym}>{label}<em>{list.length}</em></span>
            <button type="button" className="mv-chev" disabled={i <= 0} onClick={() => setDoneIdx(i - 1)} aria-label={L('Mês seguinte')}><Ic d={ICON.right} size={18} /></button>
          </div>}
          {months.length === 1 && <div className="gdn-nav one"><span className="mv-month gdn-month">{label}<em>{list.length}</em></span></div>}
          <div className="gl-grid gdn-grid" key={ym}>{list.map((x, k) => <GoalCard key={x.id} g={x} info={info(x)} money={money} i={k} onOpen={() => { setShowDone(false); setCongrats(x.id); }} />)}</div>
        </div></BottomSheet>;
      })()}
      {accGoals.length > 0 && <div className={'goal-sec gl-part' + (ownGoals.length > 0 ? ' line' : '')}><h2><span className="pco-mic"><Ic d={ICON.wallet} size={18} /></span>{L('Das tuas contas')}</h2></div>}
      {accGoals.length > 0 && <div className="gl-grid">{accGoals.map(({ g: x, acc }, i) => <GoalCard key={x.id} g={x} acc={acc} icon={TYPE_IC[acc.type]} info={info(x)} money={money} i={i} onOpen={() => setOpen(x.id)} />)}{ownGoals.length === 0 && <AddTile label={L('Criar meta')} onClick={() => setForm(true)} />}</div>}
      <div className="pef-tail"><EmergencyNudge where="goals" />{CHALLENGES_ON && <ChallengesRow />}</div>
      {congrats && (() => { const cg = d?.goals.find((x) => x.id === congrats); if (!cg) return null; return createPortal(<div className="spi-back gcg-back" onMouseDown={(e) => { if (e.target === e.currentTarget) setCongrats(null); }}>
        <section className="spi-card gcg-card" role="dialog" aria-modal="true" aria-label={L('Objetivo concluído')}>
          <button type="button" className="gcg-ret" onClick={() => setCongrats(null)}><Ic d={ICON.left} size={16} />{L('Voltar')}</button>
          <span className="gcg-art" aria-hidden="true"><i /><i /><b>🏆</b></span>
          <h2>{L('Parabéns, já concluíste este objetivo!')}</h2>
          <div className="gcg-hl"><b>{cg.name}</b><strong>{money(currentOf(cg))}</strong><small>{L('juntados')} 🎉</small></div>
          <div className="gcg-acts">
            <button type="button" className="gcg-opt main" onClick={() => { setCongrats(null); setForm(true); }}><Ic d={ICON.plus} size={18} /><span><b>{L('Criar uma nova meta')}</b><small>{L('Põe o próximo objetivo a andar')}</small></span></button>
            <button type="button" className="gcg-opt" onClick={() => { setCongrats(null); setOpen(cg.id); }}><Ic d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z" size={18} /><span><b>{L('Ver os detalhes')}</b><small>{L('Tudo o que juntaste e quando')}</small></span></button>
            <button type="button" className="gcg-opt del" onClick={() => { setCongrats(null); setDelGoal(cg.id); }}><Ic d={ICON.trash} size={18} /><span><b>{L('Apagar esta meta')}</b><small>{L('Sai da lista; as transações ficam')}</small></span></button>
          </div>
        </section></div>, document.body); })()}
      {delGoal && (() => { const dg = d?.goals.find((x) => x.id === delGoal); return dg ? <DeleteGoalModal name={dg.name} onCancel={() => setDelGoal(null)} onConfirm={async () => { const now = new Date().toISOString(); await db.goals.update(dg.id, { deletedAt: now, updatedAt: now }); setDelGoal(null); reload(); }} /> : null; })()}
      {pause && <PauseGoals goals={d?.goals ?? []} onClose={() => setPause(false)} onDone={() => { setPause(false); reload(); }} />}
      {form && <NewGoal prefill={pre} accounts={d?.accounts ?? []} balOf={balOf} money={money} onClose={() => { setForm(false); setPre(undefined); }} onDone={() => { setForm(false); setPre(undefined); reload(); }} />}
    </div>
  );
}

// ── Resumo do mês (como o "Overview" do vídeo): mês com setas → Resumo | Categorias →
//    barras dos últimos 6 meses → saldo do mês → Recebido / Gasto → movimentos agrupados por dia
export type OverviewPart = 'chart' | 'totals' | 'lines' | 'cal' | 'cats';
/** embed: mostra só um bloco, com o período escolhido fora (Painel do PC). */
export function SimpleOverview({ yearly = false, embed }: { yearly?: boolean; embed?: { y: number; m: number; part: OverviewPart; range?: { from: string; to: string } } }) {
  const { t } = useTranslation();
  const money = useMoney();
  const s = loadSettings();
  const now = new Date();
  const [d, setD] = useState<Data | null>(null);
  const qYear = Number(new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('ano')) || now.getFullYear();
  const [curS, setCur] = useState({ y: yearly ? qYear : now.getFullYear(), m: now.getMonth() });
  const cur = embed ? { y: embed.y, m: embed.m } : curS;
  const [tab, setTab] = useState<'sum' | 'cat' | 'cal'>('sum');
  const navigate = useNavigate();
  const [kind, setKind] = useState<'expense' | 'income'>('expense');
  const [tip, setTip] = useState<string | null>(null);
  useEffect(() => { if (!tip) return; const id = setTimeout(() => setTip(null), 2500); const off = () => setTip(null); document.addEventListener('click', off); return () => { clearTimeout(id); document.removeEventListener('click', off); }; }, [tip]);
  const [recs, setRecs] = useState<Recurring[]>([]);
  useEffect(() => { loadAll().then(setD).catch(() => {}); db.recurrings.toArray().then((x) => setRecs(live(x))).catch(() => {}); }, []);

  const shift = (k: number) => setCur((c) => (yearly ? { y: c.y + k, m: c.m } : { y: c.y + Math.floor((c.m + k) / 12), m: ((c.m + k) % 12 + 12) % 12 }));
  const key = (y: number, m: number) => `${y}-${String(m + 1).padStart(2, '0')}`;
  const sumOf = (pref: string) => {
    const rows = (d?.txs ?? []).filter((x) => x.date.startsWith(pref));
    const inc = rows.filter((x) => x.type === 'income'), exp = rows.filter((x) => x.type === 'expense');
    return { rows, income: inc.reduce((a, x) => a + x.amountCents, 0), salary: inc.filter((x) => x.id.startsWith('sal-')).reduce((a, x) => a + x.amountCents, 0), expense: exp.reduce((a, x) => a + x.amountCents, 0) };
  };
  const pref = yearly ? String(cur.y) : key(cur.y, cur.m);
  const rng = embed?.range;
  const m = rng ? (() => { const rows = (d?.txs ?? []).filter((x) => x.date >= rng.from && x.date <= rng.to); const inc = rows.filter((x) => x.type === 'income'), exp = rows.filter((x) => x.type === 'expense'); return { rows, income: inc.reduce((a, x) => a + x.amountCents, 0), salary: 0, expense: exp.reduce((a, x) => a + x.amountCents, 0) }; })() : sumOf(pref);
  const bal = m.income - m.expense;
  // comparação com o mês (ou ano) anterior, como no Início
  const pm = yearly ? sumOf(String(cur.y - 1)) : sumOf(key(cur.m === 0 ? cur.y - 1 : cur.y, (cur.m + 11) % 12));
  const prevBal = pm.income - pm.expense;
  // nome do período anterior, em palavras ("outubro", "2025")
  const prevName = yearly ? String(cur.y - 1)
    : new Intl.DateTimeFormat(loadSettings().language, { month: 'long' }).format(new Date(cur.m === 0 ? cur.y - 1 : cur.y, (cur.m + 11) % 12, 1));
  // etiqueta com a % ao lado do valor; ao tocar mostra "Em comparação com outubro"
  const cmp = (id: string, now_: number, before: number, upIsGood: boolean) => {
    const dv = m.rows.length === 0 || pm.rows.length === 0 ? null : pctDelta(now_, before);
    if (dv === null) return null; // falta informação num dos períodos: não há com que comparar
    const pctv = Math.round(dv * 100);
    if (pctv === 0) return null; // igual: não mostra nada
    const tone = pctv === 0 ? 'same' : (pctv > 0) === upIsGood ? 'good' : 'bad';
    const label = `${L('Em comparação com')} ${prevName}`;
    return (
      <span className="sh-trend-box">
        <button type="button" className={'sh-trend ' + tone} aria-label={`${pctv > 0 ? L('Mais') : pctv < 0 ? L('Menos') : L('Igual')} ${Math.abs(pctv)}%. ${label}`}
          onClick={(e) => { e.stopPropagation(); setTip(tip === id ? null : id); }}>
          {cmpShort(t, pctv)}
        </button>
        {tip === id && <span className="sh-tip" role="status">{label}</span>}
      </span>
    );
  };
  const bars = Array.from({ length: yearly ? 12 : 24 }, (_, i) => { const dt = new Date(yearly ? cur.y : cur.y - 1, i, 1); const v = sumOf(key(dt.getFullYear(), dt.getMonth())); return { y: dt.getFullYear(), mo: dt.getMonth(), ...v }; });
  const max = Math.max(1, ...bars.map((b) => Math.max(b.income, b.expense)));
  const label = yearly ? String(cur.y) : new Date(cur.y, cur.m, 1).toLocaleDateString(s.language, { month: 'long', year: 'numeric' });
  const days = new Date(cur.y, cur.m + 1, 0).getDate();
  const isNow = cur.y === now.getFullYear() && cur.m === now.getMonth();
  const monthsOfYear = cur.y === now.getFullYear() ? now.getMonth() + 1 : 12;
  const perDay = Math.round(m.expense / (isNow ? now.getDate() : days));
  const perMonth = Math.round(m.expense / monthsOfYear);
  // média do período anterior, para comparar (mês anterior inteiro / ano anterior inteiro)
  const prevDays = new Date(cur.m === 0 ? cur.y - 1 : cur.y, cur.m === 0 ? 12 : cur.m, 0).getDate();
  const prevPerDay = Math.round(pm.expense / prevDays);
  const prevPerMonth = Math.round(pm.expense / 12);
  const catOf = (id: string) => d?.cats.find((c) => c.id === id);
  // movimentos agrupados por dia
  const byDay = new Map<string, Transaction[]>();
  for (const x of [...m.rows].sort((a, b) => b.date.localeCompare(a.date))) { const k = yearly ? x.date.slice(0, 7) : x.date; byDay.set(k, [...(byDay.get(k) ?? []), x]); }
  // categorias
  const catRows = (() => {
    const map = new Map<string, number>();
    for (const x of m.rows.filter((r) => r.type === kind)) map.set(x.categoryId, (map.get(x.categoryId) ?? 0) + x.amountCents);
    const total = [...map.values()].reduce((a, b) => a + b, 0);
    return { total, list: [...map.entries()].sort((a, b) => b[1] - a[1]).map(([id, v]) => ({ id, v, r: total ? v / total : 0, c: catOf(id) })) };
  })();
  const COLS = ['var(--mv)', '#8b5cf6', '#f59e0b', '#ef4444', '#3b82f6', '#ec4899', '#22c55e', '#94a3b8'];
  let acc = 0;
  const donut = catRows.list.map((x, i) => { const from = acc; acc += x.r; return `${COLS[i % COLS.length]} ${from * 360}deg ${acc * 360}deg`; }).join(', ');

  const monthCal = () => {
        // Calendário do mês: gasto de cada dia; cor mais forte = dia com mais despesas; tocar abre as transações desse dia
        const spentDay: Record<number, number> = {};
        for (const x of m.rows) if (x.type === 'expense') { const dd = +x.date.slice(8, 10); spentDay[dd] = (spentDay[dd] ?? 0) + x.amountCents; }
        const top = Math.max(0, ...Object.values(spentDay));
        const lead = (new Date(cur.y, cur.m, 1).getDay() + 6) % 7; // semana começa à segunda
        const best = Object.entries(spentDay).sort((a2, b2) => b2[1] - a2[1])[0];
        const short = (c: number) => (c >= 10000 ? new Intl.NumberFormat(s.language, { style: 'currency', currency: s.currency, maximumFractionDigits: 0 }).format(Math.round(c / 100)) : money(c));
        return (
          <section className="mv-card">
            <div className="mv-card-head"><h2>{t('blk.perDay')}</h2></div>
            <div className="sh-cal">
              {Array.from({ length: 7 }, (_, k) => new Date(2024, 0, 1 + k).toLocaleDateString(s.language, { weekday: 'narrow' })).map((w, k) => <span key={k} className="sh-calh">{w}</span>)}
              {Array.from({ length: lead }, (_, k) => <span key={'e' + k} />)}
              {Array.from({ length: days }, (_, k) => {
                const dd = k + 1, v = spentDay[dd] ?? 0;
                const iso = `${pref}-${String(dd).padStart(2, '0')}`;
                const today = isNow && dd === now.getDate();
                return (
                  <button key={dd} type="button" className={'sh-calday' + (today ? ' today' : '') + (v ? ' has' : '')} style={{ ['--i' as string]: top && v ? 0.15 + 0.6 * (v / top) : 0 }} onClick={() => navigate(`/transacoes?mes=${pref}&dia=${iso}`)} aria-label={`${dd}: ${money(v)}`}>
                    <span>{dd}</span>{v > 0 && <small>{short(v)}</small>}
                  </button>
                );
              })}
            </div>
            {best && <div className="sh-bestcard"><i><Ic d="M12 19V5M5 12l7-7 7 7" size={16} /></i><span><small>{t('blk.biggest')}</small><b>{new Date(cur.y, cur.m, +best[0]).toLocaleDateString(s.language, { day: 'numeric', month: 'long' })}</b></span><strong>{money(best[1])}</strong></div>}
          </section>
        );
  };

  // Ano: 12 quadrados (um por mês) com o total gasto; cor mais forte = mês com mais despesas; tocar abre as transações desse mês
  const yearCal = () => {
    const tot = Array.from({ length: 12 }, (_, k) => (d?.txs ?? []).filter((x) => x.type === 'expense' && x.date.startsWith(key(cur.y, k))).reduce((a2, x) => a2 + x.amountCents, 0));
    const top = Math.max(0, ...tot);
    const bestM = tot.indexOf(top);
    return (
      <section className="mv-card">
        <div className="mv-card-head"><h2>{t('blk.perMonth')}</h2></div>
        <div className="sh-ycal">
          {tot.map((v, k) => (
            <button key={k} type="button" className={'sh-ymonth' + (cur.y === now.getFullYear() && k === now.getMonth() ? ' today' : '')} style={{ ['--i' as string]: top && v ? 0.15 + 0.6 * (v / top) : 0 }} onClick={() => navigate(`/transacoes?mes=${key(cur.y, k)}`)}>
              <span>{new Date(cur.y, k, 1).toLocaleDateString(s.language, { month: 'short' }).replace('.', '')}</span>
              <small>{v ? money(v) : '—'}</small>
            </button>
          ))}
        </div>
        {top > 0 && <div className="sh-bestcard"><i><Ic d="M12 19V5M5 12l7-7 7 7" size={16} /></i><span><small>{t('blk.biggest')}</small><b>{new Date(cur.y, bestM, 1).toLocaleDateString(s.language, { month: 'long', year: 'numeric' })}</b></span><strong>{money(top)}</strong></div>}
      </section>
    );
  };

  const chartEl = (<>
          <section className="mv-card">
            <div className="sh-bars" aria-label={L('Meses')} ref={(el) => { const all = el ? [...el.querySelectorAll('.sh-barcol.has')] : []; const on = (el?.querySelector('.sh-barcol.on') ?? all[all.length - 1] ?? null) as HTMLElement | null; if (el && on) el.scrollTo({ left: on.offsetLeft - el.clientWidth / 2 + on.clientWidth / 2, behavior: 'smooth' }); }}>
              {bars.map((b) => (
                <button key={b.y + '-' + b.mo} type="button" className={'sh-barcol' + (!yearly && b.y === cur.y && b.mo === cur.m ? ' on' : '') + (b.income || b.expense ? ' has' : '')} onClick={() => setCur({ y: b.y, m: b.mo })} aria-pressed={!yearly && b.y === cur.y && b.mo === cur.m}>
                  <span className="sh-barpair"><i className="inc" style={{ height: `${(b.income / max) * 100}%` }} /><i className="exp" style={{ height: `${(b.expense / max) * 100}%` }} /></span>
                  <small>{new Date(b.y, b.mo, 1).toLocaleDateString(s.language, { month: 'short' }).replace('.', '')}{b.mo === 0 ? ` ${String(b.y).slice(2)}` : ''}</small>
                </button>
              ))}
            </div>
            <div className="sh-legend"><span><i className="sh-dot saved" />{L('Rendimentos')}</span><span><i className="sh-dot spent" />{L('Despesas')}</span></div>
          </section>

  </>);
  const totalsEl = (<>
          <div className="sh-kpis three">
            <div className="sh-kpi inc"><span className="sh-kpi-ic"><Ic d="M12 19V5M5 12l7-7 7 7" size={17} /></span><small>{L('Rendimentos')}</small><span className="sh-valline"><b className="fx-pos">{money(m.income)}</b>{cmp('inc', m.income, pm.income, true)}</span></div>
            <div className="sh-kpi exp"><span className="sh-kpi-ic"><Ic d="M12 5v14M5 12l7 7 7-7" size={17} /></span><small>{L('Despesas')}</small><span className="sh-valline"><b className="fx-neg">{money(m.expense)}</b>{cmp('exp', m.expense, pm.expense, false)}</span></div>
            <div className="sh-kpi sav"><span className="sh-kpi-ic"><Ic d="M19 7a3 3 0 0 0-3-2H9a6 6 0 0 0-6 6c0 2 1 3.5 2 4.5V19h3v-2h5v2h3v-3a6 6 0 0 0 2-3h2V9h-2z" size={17} /></span><small>{yearly ? L('Poupança') : L('Saldo')}</small><span className="sh-valline"><b className={bal < 0 ? 'fx-neg' : 'fx-pos'}>{money(bal)}</b>{cmp('bal', bal, prevBal, true)}</span></div>
          </div>
  </>);
  const linesEl = (<>
          <section className="mv-card sh-lines">
            {m.income > 0 && <div className="sh-line"><span>{L('Salário')}</span><b>{money(m.salary)}</b></div>}
            {m.income > 0 && <div className="sh-line"><span>{L('Extras')}</span><b>{money(m.income - m.salary)}</b></div>}
            {(yearly ? perMonth : perDay) > 0 && <div className="sh-line"><span>{yearly ? L('Despesas por mês') : L('Despesas por dia')}</span><span className="sh-valline"><b>{money(yearly ? perMonth : perDay)}</b>{yearly ? cmp('pm', perMonth, prevPerMonth, false) : cmp('pd', perDay, prevPerDay, false)}</span></div>}
            {m.income > 0 && <div className="sh-line"><span>{L('Poupaste')}</span><b className={bal < 0 ? 'fx-neg' : 'fx-pos'}>{Math.round((bal / m.income) * 100)}% {L('dos rendimentos')}</b></div>}
            <Link to={yearly ? `/transacoes?ano=${cur.y}` : `/transacoes?mes=${pref}`} className="sh-line sh-linkrow"><span>{L('Movimentos')}</span><b>{m.rows.length} <Ic d={ICON.right} size={14} /></b></Link>
          </section>
  </>);
  const catsEl = (<>
        <section className="mv-card">
          <div className="sh-seg small" role="tablist">
            <button type="button" className={kind === 'expense' ? 'on' : ''} onClick={() => setKind('expense')}>{t('blk.spending')}</button>
            <button type="button" className={kind === 'income' ? 'on' : ''} onClick={() => setKind('income')}>{t('blk.income')}</button>
          </div>
          {!d ? null : catRows.total === 0 ? <ChartEmpty kind={kind} /> : (
            <div className="sh-cats">
              <div className="sh-donut" style={{ background: `conic-gradient(${donut})` }}><span><small>{t('blk.total')}</small><b><CountMoney cents={catRows.total} money={money} /></b></span></div>
              <div className="sh-catlist">{catRows.list.map((x, i) => (
                <div key={x.id} className="sh-catrow">
                  <i className="sh-dot" style={{ background: COLS[i % COLS.length] }} />
                  <span className="sh-tx-main"><b>{x.c ? catLabel(t, x.c) : '—'}</b><span className="sh-catbar"><i style={{ width: `${x.r * 100}%`, background: COLS[i % COLS.length] }} /></span></span>
                  <span className="sh-catval"><b>{money(x.v)}</b><small>{Math.round(x.r * 100)}%</small></span>
                </div>
              ))}</div>
            </div>
          )}
        </section>
  </>);
  // pagamentos recorrentes e subscrições deste mês/ano, e o que se podia ter poupado com os que não são essenciais
  const recEl = (() => {
    if (!d) return null;
    const { added, found } = allPayments(d.txs, recs, ignoredList());
    const from = pref + (yearly ? '-01-01' : '-01'), to = yearly ? pref + '-12-31' : `${pref}-${String(days).padStart(2, '0')}`;
    const list = [...added, ...(hasFeature('subscriptions') ? found : [])].map((p) => { const v = inPeriod(p, from, to); const now_ = !yearly && (cur.y > now.getFullYear() || isNow); return { p, cents: v.paid + v.due || (now_ ? p.monthlyCents : 0) }; }).filter((x) => x.cents > 0); // no mês atual conta também o que é habitual
    if (!list.length) return null;
    const total = list.reduce((a, x) => a + x.cents, 0), free = list.filter((x) => !isEssential(x.p, catOf(x.p.categoryId))).reduce((a, x) => a + x.cents, 0);
    const share = Math.min(1, m.expense > 0 ? total / Math.max(total, m.expense) : 1);
    return (
      <Link to="/subscricoes" className="mv-card rs-card">
        <span className="rs-head"><span className="pco-mic"><Ic d="M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3" size={18} /></span><b>{L('Recorrentes e subscrições')}</b><Ic d={ICON.right} size={16} /></span>
        <span className="rs-main"><GoalRing r={share} size={92}><b>{Math.round(share * 100)}%</b></GoalRing>
          <span className="rs-vals"><small>{yearly ? L('Gasto no ano') : L('Gasto no mês')}</small><strong className="fx-neg"><CountMoney cents={total} money={money} /></strong>
            {total > 0 && <em>{yearly ? fill(L('{m} por mês'), { m: money(Math.round(total / 12)) }) : fill(L('{m} por dia'), { m: money(Math.round(total / days)) })}</em>}</span></span>
        {free > 0 && <span className="rs-save"><Ic d="M12 5v14M5 12l7 7 7-7" size={15} /><span>{L('Podias ter poupado')}</span><b className="fx-pos">{money(free)}</b></span>}
      </Link>
    );
  })();
  // widgets do Resumo sem nada para desenhar: a cena animada no lugar das barras ou do calendário em branco
  const noBars = !!d && bars.every((b) => !b.income && !b.expense);
  const noCal = !!d && !(yearly ? bars.some((b) => b.expense) : m.rows.some((x) => x.type === 'expense'));
  const barsEmpty = (
    <section className="mv-card">
      <EmptyScene icon={EI.bars} around={[EI.up, EI.down, EI.cal]} color="#7cc4ff" title={L('Ainda sem barras para comparar')} text={L('Rendimentos e despesas de cada mês aparecem lado a lado.')} />
    </section>
  );
  const calEmpty = (
    <section className="mv-card">
      <div className="mv-card-head"><h2>{yearly ? t('blk.perMonth') : t('blk.perDay')}</h2></div>
      <EmptyScene icon={EI.cal} around={[EI.food, EI.bag, EI.sun]} color="#b79cff" title={yearly ? L('Ainda sem gastos neste ano') : L('Ainda sem gastos neste mês')} text={yearly ? L('Os meses com gastos ganham cor aqui.') : L('Os dias com gastos ganham cor aqui.')} />
    </section>
  );
  if (embed) return <div className="mv sh sh-embed">{{ chart: noBars ? barsEmpty : chartEl, totals: totalsEl, lines: linesEl, cal: noCal ? calEmpty : yearly ? yearCal() : monthCal(), cats: catsEl }[embed.part]}</div>;

  return (
    <div className="fx-page mv sh">
      <header className="mv-head"><Link to="/" className="mv-sq" aria-label={L('Voltar')}><Ic d={ICON.left} size={20} /></Link><h1 className="sh-title">{yearly ? L('Resumo do ano') : L('Resumo do mês')}</h1></header>
      <div className="sh-seg sh-sumseg" role="tablist">
        <button type="button" role="tab" aria-selected={!yearly} className={yearly ? '' : 'on'} onClick={() => navigate('/visao-mensal', { replace: true })}>{t('period.month')}</button>
        <button type="button" role="tab" aria-selected={yearly} className={yearly ? 'on' : ''} onClick={() => navigate('/resumo-ano', { replace: true })}>{t('period.year')}</button>
      </div>
      <div className="sh-monthnav">
        <button type="button" className="mv-chev" onClick={() => shift(-1)} aria-label={yearly ? L('Ano anterior') : L('Mês anterior')}><Ic d={ICON.left} size={18} /></button>
        <span className="mv-month">{label}</span>
        <button type="button" className="mv-chev" onClick={() => shift(1)} aria-label={yearly ? L('Ano seguinte') : L('Mês seguinte')}><Ic d={ICON.right} size={18} /></button>
      </div>
      <div className="sh-seg" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'sum'} className={tab === 'sum' ? 'on' : ''} onClick={() => setTab('sum')}>{L('Resumo')}</button>
        <button type="button" role="tab" aria-selected={tab === 'cat'} className={tab === 'cat' ? 'on' : ''} onClick={() => setTab('cat')}>{L('Categorias')}</button>
        {!PC_MOBILE && <button type="button" role="tab" aria-selected={tab === 'cal'} className={tab === 'cal' ? 'on' : ''} onClick={() => setTab('cal')}>{L('Calendário')}</button>}
      </div>

      {d && m.rows.length === 0 ? (<>
        {tab === 'sum' && bars.some((b) => b.income + b.expense > 0) && chartEl}
        <EmptyState icon="M4 20V10M10 20V4M16 20v-7M22 20H2" title={yearly ? L('Nada registado neste ano') : L('Nada registado neste mês')} text={L('Adiciona uma despesa ou um rendimento e vês aqui para onde vai o teu dinheiro.')} />
        <button type="button" className="sh-btn in" onClick={() => openTxForm({ type: 'expense' })}><Ic d={ICON.plus} size={18} />{L('Adicionar despesa')}</button>
      </>) : tab === 'sum' ? (
        <>
          {chartEl}
          {totalsEl}
          {linesEl}
          {recEl}
          {PC_MOBILE && (yearly ? yearCal() : monthCal())}
        </>
      ) : tab === 'cal' ? <div className="sh-tabpane">{yearly ? yearCal() : monthCal()}</div> : catsEl}
    </div>
  );
}

/** Pausar todas as metas de uma vez: porquê, e se é só por um tempo (até uma data). */
const PAUSE_REASONS = ['Tive despesas inesperadas', 'Recebi menos este mês', 'Quero pagar dívidas primeiro', 'Preciso de folga no orçamento', 'Nenhuma destas opções'];
function PauseGoals({ goals, onClose, onDone }: { goals: Goal[]; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState(''), [temp, setTemp] = useState(false), [until, setUntil] = useState(() => { const n = new Date(), e = new Date(n.getFullYear(), n.getMonth() + 2, 0); return `${e.getFullYear()}-${String(e.getMonth() + 1).padStart(2, '0')}-${String(e.getDate()).padStart(2, '0')}`; }); // por omissão: até ao fim do mês que vem
  const [busy, setBusy] = useState(false);
  const missing = useMissing();
  const miss = missing([['reason', L('o motivo'), !!reason], ['until', L('até quando'), !temp || !!until]]);
  const go = async () => {
    if (!miss.check() || busy) return;
    setBusy(true);
    const t2 = new Date().toISOString();
    for (const g of goals) if (g.currentCents < g.targetCents || g.accountIds?.length) await db.goals.update(g.id, { paused: { at: t2, until: temp ? until : null, reason }, updatedAt: t2 });
    setBusy(false); onDone();
  };
  return (
    <BottomSheet title={L('Pausar metas')} onClose={onClose}>
      <div className="acc-form gp-form">
        {miss.note}
        <div className="gp-hero"><span><Ic d="M8 5v14M16 5v14" size={22} /></span><p>{L('Enquanto estiverem em pausa, as metas não contam no Planeamento nem nos avisos. O dinheiro que já juntaste fica igual.')}</p></div>
        <div className={'gp-sec' + (miss.cls('reason') ? ' ' + miss.cls('reason') : '')}><b>{L('Porque queres pausar?')}</b>
          <div className="gp-reasons">{PAUSE_REASONS.map((x, i) => <button key={x} type="button" className={reason === x ? 'on' : ''} style={{ ['--i' as string]: i }} onClick={() => setReason(x)}><i>{reason === x && <Ic d="M20 6 9 17l-5-5" size={13} />}</i>{L(x)}</button>)}</div>
        </div>
        <div className="tx-rows">
          <SwitchRow icon={FI.date} cls={miss.cls('until')} label={temp ? L('Pausar até') : L('Pausar só por um tempo?')} sub={temp ? undefined : L('Se não ativares, ficam em pausa até as retomares')} on={temp} onChange={setTemp}><DatePicker value={until} onChange={setUntil} className="fx-input tx-val" /></SwitchRow>
        </div>
        <button type="button" className="tx-addbtn" disabled={busy} onClick={go}>{L('Pausar todas as metas')}</button>
      </div>
    </BottomSheet>
  );
}

/** Cor da percentagem dos limites, como uma temperatura: cinzento (pouco gasto), azul (normal) e cada vez mais vermelho a chegar aos 100%. */
function heatOf(r: number): CSSProperties {
  if (r < 0.35) return { ['--hc' as string]: 'var(--muted)' };
  const t = Math.min(1, r), hue = t <= 0.75 ? 210 - ((t - 0.35) / 0.4) * 165 : 45 - ((t - 0.75) / 0.25) * 45;
  return { ['--hc' as string]: `hsl(${Math.round(Math.max(0, hue))} 85% 62%)` };
}
