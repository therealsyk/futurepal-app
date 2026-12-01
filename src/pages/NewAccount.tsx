import { Hl } from './GoalView';
import { accKindLabel, isEmergencyAcc } from '../core/accKind';
import { DEBT_KINDS, debtKind } from '../core/debtKinds';
// Nova conta: o tipo em cima (Gastos | Poupança | Dívidas) e, conforme o tipo, o plano por mês, juros, data limite (cria a meta) e transferência.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { db } from '../db/app-db';
import type { Account, Goal, Recurring } from '../db/database';
import { addTransfer, createAccount, updateAccount } from '../core/accounts';
import { addGoal, addRecurring, materializeDueRecurrings } from '../core/finance';
import { joinDesc, monthlyFor, payoff, splitDesc, termEnd, variableRate, type DebtPlan, type DebtTerm } from '../core/debtPlan';
import { formatMoney, parseMoneyToCents } from '../core/money';
import { centsToInput } from '../core/moneyInput';
import { todayISO } from '../core/dates';
import { euriborFor, fetchEuribor, type EuriborData } from '../core/euribor';
import { milestone } from '../core/onboarding';
import { loadSettings } from '../core/settings';
import { DatePicker } from '../ui/DatePicker';
import { Ic, ICON, Popover, Seg } from '../ui/fx';
import { AccountRow, AmountField, DateRow, FI, SwitchRow, TextRow, moneyIn, onlyDigits as digits } from '../ui/formFields';
import { PC_MOBILE } from '../core/uiMode';
import { useMissing, type MissRule } from '../ui/missing';
import { L } from '../i18n/phrases';
import { emergencyInfo, type EfGroup } from './EmergencyFund';
import { fill } from '../ui/AccountPlan';
import { BottomSheet } from './SimplePages';
import { queueSavingsTip } from '../ui/RealSavingsTip';
import { useIsMobile } from '../ui/useIsMobile';

const cents = (v: string) => Math.abs(parseMoneyToCents(v || '0') ?? 0);

/** O que se pode mudar numa conta que já existe. */
export interface AccountEdit { target?: number; term?: DebtTerm | null; kind?: string; balCents: number; name: string; desc: string; monthlyCents: number; rate: number; goal: boolean; end: string | null; targetCents: number; main: boolean; inNet: boolean }
const num = (c: number) => centsToInput(c, loadSettings().language);

// grupos da janela "De que é esta dívida?", com cor própria como os grupos das categorias
const DK_GROUPS = [
  { id: 'assets', label: 'Casa e carro', color: '#0ea5e9', ids: ['home', 'car'] },
  { id: 'credit', label: 'Créditos e cartões', color: '#8b5cf6', ids: ['personal', 'card', 'student'] },
  { id: 'other', label: 'Pessoas e outros', color: '#6b7280', ids: ['family', 'other'] },
];
/** Escolha grande e explicada entre duas formas de juntar/pagar. */
export function HowCards<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: Array<{ id: T; icon: string; title: string; text: string }> }) {
  return <div className="hw-cards" role="radiogroup">{options.map((o, i) => (
    <button key={o.id} type="button" role="radio" aria-checked={value === o.id} className={'hw-card' + (value === o.id ? ' on' : '')} style={{ '--i': i } as CSSProperties} onClick={() => onChange(o.id)}>
      <span className="hw-ic"><Ic d={o.icon} size={20} /></span>
      <span className="hw-txt"><b>{o.title}</b><small>{o.text}</small></span>
      <span className="hw-radio" aria-hidden="true"><i /></span>
    </button>
  ))}</div>;
}

/** "De que é esta dívida?": botão igual ao da Categoria; abre uma janela com procura e as opções com ícone. */
function DebtKindSelect({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const [open, setOpen] = useState(false), [q, setQ] = useState('');
  const btn = useRef<HTMLButtonElement>(null);
  const norm = (x: string) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const cur = debtKind(value), list = DEBT_KINDS.filter((k) => !q || norm(L(k.label)).includes(norm(q)));
  const pick = (id: string) => { onChange(id); setOpen(false); setQ(''); };
  return <>
    <button ref={btn} type="button" className="fx-input tx-val fx-selectbtn" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}>
      <span>{cur ? L(cur.label) : L('Escolher…')}</span><Ic d={ICON.down} size={14} />
    </button>
    <Popover anchor={btn} open={open} onClose={() => { setOpen(false); setQ(''); }} minWidth={260}>
      <div className="fx-pop-search"><Ic d={ICON.search} size={15} /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={L('Procurar')} aria-label={L('Procurar')} /></div>
      <div className="fx-pop-list" role="listbox" aria-label={L('De que é esta dívida?')}>
        {DK_GROUPS.map((g) => { const items = list.filter((k) => g.ids.includes(k.id)); return items.length > 0 && <div key={g.id} className="fx-pop-sec dk-sec" style={{ ['--g' as string]: g.color }}>
          <div className="fx-pop-group"><i aria-hidden="true" />{L(g.label)}</div>
          {items.map((k) => <button key={k.id} type="button" role="option" aria-selected={k.id === value} className={'dk-opt2' + (k.id === value ? ' on' : '')} onClick={() => pick(k.id)}>
            <span className="dk-ic"><Ic d={k.icon} size={15} /></span>{L(k.label)}
          </button>)}
        </div>; })}
      </div>
    </Popover>
  </>;
}

/** Pop-up que sugere "Transferir" em vez de "Registar à mão": é mais fácil seguir o dinheiro. */
export function HandNudge({ open, onSwitch, onKeep, goal }: { open: boolean; onSwitch: () => void; onKeep: () => void; goal?: boolean }) {
  if (!open) return null;
  return createPortal(<div className="spi-back nsv-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onKeep(); }}>
    <section className="spi-card nsv-card hn-card" role="dialog" aria-modal="true" aria-label={L('Transferir é mais fácil de acompanhar')}>
      <span className="nsv-ic" aria-hidden="true"><Ic d="M7 7h12l-3-3M17 17H5l3 3" size={26} /></span>
      <h2>{L('Prefere transferir')}</h2>
      <p>{goal ? L('Ao transferir de outra conta, a app sabe sempre onde está o dinheiro da meta.') : L('Ao transferir de outra conta, a app sabe sempre para onde foi o dinheiro.')}</p>
      <ul className="nsv-why">
        <li style={{ '--i': 0 } as CSSProperties}><span><Ic d="M3 17l6-6 4 4 8-8M14 7h7v7" size={15} /></span>{L('Os saldos das duas contas atualizam-se sozinhos')}</li>
        <li style={{ '--i': 1 } as CSSProperties}><span><Ic d="M7 7h12l-3-3M17 17H5l3 3" size={15} /></span>{L('Podes repetir todos os meses, sem te lembrares')}</li>
        <li style={{ '--i': 2 } as CSSProperties}><span><Ic d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z" size={15} /></span>{L('Menos registos à mão e menos erros')}</li>
      </ul>
      <div className="nsv-acts"><button type="button" className="gl-act" onClick={onKeep}>{L('Manter à mão')}</button><button type="button" className="gl-act ok" onClick={onSwitch}><Ic d="M20 6 9 17l-5-5" size={16} />{L('Mudar para transferir')}</button></div>
    </section></div>, document.body);
}

/** Cartão animado: ícone, título, interruptor e (ao ligar) um campo que se abre por baixo. */
export function DplCard({ i, ic, title, sub, on, onToggle, children }: { i: number; ic: string; title: string; sub: string; on: boolean; onToggle: ((v: boolean) => void) | null; children?: ReactNode }) {
  const ref = useRef<HTMLElement>(null), first = useRef(true);
  // ao abrir, o cartão desliza para dentro do ecrã (nada fica cortado)
  useEffect(() => { if (first.current) { first.current = false; return; } if (!on) return; const id = setTimeout(() => ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 340); return () => clearTimeout(id); }, [on]);
  return (
    <section ref={ref} className={'dpl-card' + (on ? ' on' : '')} style={{ '--i': i } as CSSProperties}>
      <div className="dpl-h"><span className="dpl-ic"><Ic d={ic} size={18} /></span><span className="dpl-t"><b>{title}</b><small>{sub}</small></span>
        {onToggle && <button type="button" role="switch" aria-checked={on} aria-label={title} className={'ob-toggle' + (on ? ' on' : '')} onClick={() => onToggle(!on)}><i /></button>}</div>
      {children != null && <div className={'dpl-body' + (on ? ' open' : '')}><div>{children}</div></div>}
    </section>
  );
}

export function NewAccount({ initial, accounts, balOf, endText, onClose, onDone, edit, preset, presetMonthly, emergency, efAuto, firstAcc }: {
  firstAcc?: boolean; // a primeira conta da pessoa: o mesmo fluxo por passos, só de gastos, com a explicação do que é uma conta
  efAuto?: boolean; // veio da sugestão: tudo preenchido com o sugerido, salta as perguntas
  emergency?: boolean; // conta de fundo de emergência: poupança com o planeador do fundo (quanto precisas, meses de proteção, em quanto tempo)
  presetMonthly?: string; // cêntimos sugeridos pelo Planeamento ('0' = pausar a poupança automática)
  preset?: { monthly: string; name?: string; bal?: string }; // vindo da 1.ª conta de gastos: poupança com valor fixo por mês já preenchido
  edit?: { acc: Account; goal?: Goal; onSave: (e: AccountEdit) => Promise<void>; onDelete?: () => void };
  initial: Account['type']; accounts: Account[]; balOf: (a: Account) => number; money?: (c: number) => string; endText: (months: number) => string;
  onClose: () => void; onDone: (kind: Account['type'], next?: { saveMonthly: string }) => void;
}) {
  const s = loadSettings();
  const cur = edit?.acc.currency ?? s.currency;
  const money = (c: number) => formatMoney(c, cur, s.language);
  const [kind, setKind] = useState<Account['type']>(initial);
  const was = splitDesc(edit?.acc.description), wasM = was.plan?.monthlyCents ?? 0, wasR = was.plan?.rate ?? 0, g0 = edit?.goal;
  const [bal, setBal] = useState(edit ? num(balOf(edit.acc)) : preset?.bal ?? ''), [name, setName] = useState(edit?.acc.name ?? preset?.name ?? (emergency ? L('Fundo de emergência') : '')), [desc, setDesc] = useState(was.text);
  const pm = presetMonthly !== undefined ? Number(presetMonthly) : null;
  const [hasMonthly, setHasMonthly] = useState(pm !== null ? pm > 0 : wasM > 0 || !!preset?.monthly), [monthly, setMonthly] = useState(pm ? num(pm) : wasM ? num(wasM) : preset?.monthly ?? '');
  // primeira conta de gastos: quer poupar um valor certo por mês? (depois abre a criação da poupança)
  const firstSpending = !edit && accounts.filter((a) => a.type === 'spending').length <= 1;
  const [wantSave, setWantSave] = useState(false), [saveAmt, setSaveAmt] = useState('');
  const [dKind, setDKind] = useState(was.plan?.kind ?? '');
  const [hasRate, setHasRate] = useState(wasR > 0), [rate, setRate] = useState(wasR ? String(wasR).replace('.', ',') : '');
  const [varRate, setVarRate] = useState(was.plan?.rateKind === 'variable'), [idx, setIdx] = useState<3 | 6 | 12>(was.plan?.index ?? 6);
  const [spread, setSpread] = useState(was.plan?.spread !== undefined ? String(was.plan.spread).replace('.', ',') : ''), [idxRate, setIdxRate] = useState(was.plan?.indexRate !== undefined ? String(was.plan.indexRate).replace('.', ',') : '');
  // Euribor obtida sozinha ao escolher taxa variável; o campo só se escreve à mão se não houver ligação
  const [eur, setEur] = useState<EuriborData | null | 'loading'>('loading'), idxManual = useRef(false);
  useEffect(() => {
    if (!(hasRate && varRate) || edit) return;
    let alive = true;
    fetchEuribor().then((d) => { if (!alive) return; setEur(d); if (d && !idxManual.current) setIdxRate(String(euriborFor(idx, d)).replace('.', ',')); });
    return () => { alive = false; };
  }, [hasRate, varRate, idx]);
  const [hasEnd, setHasEnd] = useState(!!(g0?.targetDate || was.plan?.end)), [end, setEnd] = useState((g0?.targetDate ?? was.plan?.end ?? '').slice(0, 10));
  const [wantGoal, setWantGoal] = useState(!!g0 || !!emergency), [target, setTarget] = useState(initial !== 'debt' && (g0?.targetCents || was.plan?.target) ? num(g0?.targetCents || was.plan?.target || 0) : '');
  const [hasTarget, setHasTarget] = useState(initial !== 'debt' && ((g0?.targetCents ?? 0) > 0 || (was.plan?.target ?? 0) > 0));
  // empréstimo sem data final conhecida: nº de prestações (ou anos) e quando começou → a app calcula quando acaba
  const t0 = was.plan?.term, [hasTerm, setHasTerm] = useState(!!t0), [termUnit, setTermUnit] = useState<'inst' | 'years'>(t0 && t0.n % 12 === 0 && t0.n >= 24 ? 'years' : 'inst');
  const [termN, setTermN] = useState(t0 ? String(t0.n % 12 === 0 && t0.n >= 24 ? t0.n / 12 : t0.n) : ''), [termStart, setTermStart] = useState(t0?.start ?? todayISO());
  const [how, setHow] = useState<'hand' | 'transfer'>('hand'), [xOpen, setXOpen] = useState(false);
  const [from, setFrom] = useState(''), [amount, setAmount] = useState<string | null>(null), [date, setDate] = useState(todayISO()), [recurring, setRecurring] = useState(false);
  const [busy, setBusy] = useState(false);
  // telemóvel: criar poupança/dívida em 2 passos (1: a conta e o plano; 2: como entra o dinheiro)
  const mob = useIsMobile(), [step, setStep] = useState<1 | 2>(1);
  // Alterar conta: a transferência automática de todos os meses (ligar, mudar ou desligar sem apagar a conta)
  const [rec0, setRec0] = useState<Recurring | null>(null), [recOn, setRecOn] = useState(false), [recFrom, setRecFrom] = useState(''), [recAmt, setRecAmt] = useState(''), [recDate, setRecDate] = useState(todayISO());
  useEffect(() => {
    if (!edit || edit.acc.type === 'spending') return;
    db.recurrings.where('toAccountId').equals(edit.acc.id).toArray().then((rows) => {
      const r = rows.find((x) => x.deletedAt === null) ?? null;
      setRec0(r); setRecOn(!!r);
      if (r) { setRecFrom(r.accountId ?? ''); setRecAmt(num(r.amountCents)); setRecDate(r.nextDate); }
    }).catch(() => {});
  }, [edit?.acc.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [main, setMain] = useState(edit?.acc.isDefault ?? false), [inNet, setInNet] = useState(edit?.acc.includeInNetWorth ?? true), [askNet, setAskNet] = useState(false);

  const debt = kind === 'debt', plan = kind !== 'spending', start = cents(bal);
  const m = plan && hasMonthly ? cents(monthly) : 0, spreadN = Number(spread.replace(',', '.')), idxN = Number(idxRate.replace(',', '.')), varOk = idxRate.trim() !== '' && spread.trim() !== '' && Number.isFinite(spreadN) && Number.isFinite(idxN) && spreadN >= 0, vr = debt && hasRate && varRate && varOk, r = debt && hasRate ? (vr ? variableRate(idxN, spreadN) : varRate ? 0 : Number(rate.replace(',', '.')) || 0) : 0;
  const termMonths = (Number(termN) || 0) * (termUnit === 'years' ? 12 : 1), useTerm = debt && hasTerm && termMonths > 0 && !!termStart;
  const term = useTerm ? termEnd({ n: termMonths, start: termStart }, [], todayISO()) : null;
  const endISO = useTerm && term ? term.contractEnd : hasEnd && end ? end : '';
  const goal = plan && wantGoal && (debt || hasTarget) && (!!endISO || !!g0), transfer = plan && !edit && how === 'transfer';
  const now = new Date(), e = endISO ? new Date(endISO + 'T00:00:00') : null;
  const monthsLeft = e ? Math.max(1, (e.getFullYear() - now.getFullYear()) * 12 + e.getMonth() - now.getMonth()) : 0;
  const auto = m && monthsLeft ? start + m * monthsLeft : 0; // objetivo, se disser quanto por mês e até quando
  const goalCents = debt ? start : (hasTarget && cents(target)) || auto;
  const sources = accounts.filter((a) => a.type !== 'debt' && a.currency === s.currency);
  const src = from || sources.find((a) => a.isDefault)?.id || sources[0]?.id || '';
  const amt = amount ?? monthly, po = debt ? payoff(start, m, r) : null;

  const missing = useMissing();
  const first: MissRule[] = [
    ['bal', debt ? L('quanto deves') : '', !debt || !!edit || start > 0], ['name', L('o nome'), !!name.trim()],
    ['monthly', debt ? L('quanto abater por mês') : L('quanto juntar por mês'), !plan || (!hasMonthly && !r) || m > 0],
    ['rate', L('os juros'), !debt || !hasRate || (varRate ? varOk : r > 0)],
    ['euribor', L('a Euribor atual e o spread'), !debt || !hasRate || !varRate || varOk],
    ['low', L('um valor por mês maior do que os juros'), !debt || !r || !m || !!po],
  ];
  const second: MissRule[] = [
    ['end', L('a data limite'), !plan || !hasEnd || useTerm || !!end], ['term', L('o número de prestações ou anos'), !debt || !hasTerm || termMonths > 0], ['target', L('quanto queres juntar no total'), (!goal && !hasTarget) || goalCents > 0],
    ['from', L('a conta de onde sai o dinheiro'), !transfer || !!src], ['amount', L('quanto transferir'), !transfer || cents(amt) > 0],
    ['recAmt', L('quanto transferir por mês'), !edit || !plan || !recOn || cents(recAmt || monthly) > 0],
    ['svTgt', L('quanto queres juntar no total'), cents(target) > 0, true], ['svMon', L('quanto juntar por mês'), (parseMoneyToCents(monthly) ?? 0) > 0, true],
  ];
  const miss = missing([...first, ...second]);
  const pickKind = (k: Account['type']) => { setKind(k); miss.reset(); };

  // poupança automática a partir da 1.ª conta de gastos
  const [askSave, setAskSave] = useState(false), [saveHow, setSaveHow] = useState<'hand' | 'transfer'>('transfer');
  const [sFrom, setSFrom] = useState('new'), [sAmt, setSAmt] = useState(''), [sDate, setSDate] = useState(todayISO()), [sRep, setSRep] = useState(true);
  const wantsSaving = kind === 'spending' && firstSpending && wantSave && cents(saveAmt) > 0;
  const [askBal, setAskBal] = useState(false), [balOk, setBalOk] = useState(false), [skipSave, setSkipSave] = useState(false);
  const oddBal = !edit && kind !== 'debt' && start > 0 && (kind === 'savings' || start >= 1000000 || (goal && start >= goalCents));
  const saveEditRecurring = async () => {
    if (!edit) return;
    const stamp = new Date().toISOString(), amtC = cents(recAmt || monthly), fromId = recFrom || src;
    if (!recOn || amtC <= 0 || !fromId) { if (rec0) await db.recurrings.update(rec0.id, { deletedAt: stamp, updatedAt: stamp }); return; }
    const patch = { amountCents: amtC, accountId: fromId, nextDate: recDate, description: rec0?.description || name.trim(), currency: cur };
    if (rec0) await db.recurrings.update(rec0.id, { ...patch, endDate: endISO && endISO >= recDate ? endISO : null, updatedAt: stamp });
    else await addRecurring(db, { type: 'expense', categoryId: '', frequency: 'monthly', endDate: endISO && endISO >= recDate ? endISO : null, toAccountId: edit.acc.id, ...patch });
    await materializeDueRecurrings(db, todayISO());
  };
  const create = async (noSave = false, okBal = false) => {
    if (!miss.check() || busy) return;
    if (oddBal && !balOk && !okBal) { setAskBal(true); return; }
    const withSave = wantsSaving && !noSave && !skipSave;
    if (withSave && !askSave) { setSAmt(saveAmt); setAskSave(true); return; }
    setBusy(true);
    try {
      if (edit && plan) await saveEditRecurring();
      if (edit) { await edit.onSave({ kind: debt ? dKind || undefined : undefined, balCents: parseMoneyToCents(bal || '0') ?? 0, name: name.trim(), desc, monthlyCents: m, rate: r, goal, end: endISO || null, target: !debt && hasTarget ? cents(target) : undefined, term: debt ? (useTerm ? { n: termMonths, start: termStart } : null) : undefined, targetCents: goalCents, main: kind === 'spending' && main, inNet }); return; }
      const p: DebtPlan | null = plan ? { monthlyCents: m, startCents: start, rate: r || undefined, ...(debt && dKind ? { kind: dKind } : svEmergency ? { kind: 'emergency' } : {}), ...(useTerm ? { term: { n: termMonths, start: termStart } } : {}), ...(endISO ? { end: endISO } : {}), ...(!debt && hasTarget && cents(target) > 0 ? { target: cents(target) } : {}), ...(vr ? { rateKind: 'variable' as const, index: idx, spread: spreadN, indexRate: idxN, indexAt: todayISO() } : {}) } : null;
      milestone('account');
      const acc = await createAccount(db, { name: name.trim(), description: joinDesc(desc, p), type: kind, currency: s.currency, initialBalanceCents: start, includeInNetWorth: inNet, isDefault: kind === 'spending' && main, showOnHome: true });
      if (goal && p) { // a meta de sempre, ligada à conta: o valor vem do saldo (na dívida, do que já foi abatido)
        const g = await addGoal(db, name.trim(), goalCents, todayISO(), endISO || null);
        await db.goals.update(g.id, { notes: desc.trim() || undefined, accountIds: [acc.id] });
        await updateAccount(db, acc.id, { description: joinDesc(desc, { ...p, goalId: g.id }) });
      }
      if (transfer) {
        if (recurring) {
          const cat = ''; // transferência: a categoria (Dívida/Poupança) é posta sozinha
          const last = debt && po && cents(amt) === m ? new Date(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1 + po.months - 1, Number(date.slice(8))) : null;
          const lastIso = last ? `${last.getFullYear()}-${String(last.getMonth() + 1).padStart(2, '0')}-${String(last.getDate()).padStart(2, '0')}` : null;
          await addRecurring(db, { type: 'expense', categoryId: cat, description: name.trim(), amountCents: cents(amt), currency: s.currency, frequency: 'monthly', nextDate: date, endDate: lastIso ?? (e && end >= date ? end : null), accountId: src, toAccountId: acc.id });
          await materializeDueRecurrings(db, todayISO());
        } else await addTransfer(db, { fromAccountId: src, toAccountId: acc.id, amountCents: cents(amt), date, note: name.trim(), categoryId: null });
      }
      if (withSave) { // a conta de poupança nasce já com o valor por mês e, se a pessoa quiser, a transferência
        const sv = await createAccount(db, { name: L('Poupanças'), description: joinDesc('', { monthlyCents: cents(saveAmt), startCents: 0 }), type: 'savings', currency: s.currency, initialBalanceCents: 0, includeInNetWorth: true, isDefault: false, showOnHome: true });
        if (saveHow === 'transfer' && cents(sAmt) > 0) {
          const fromId = sFrom === 'new' ? acc.id : sFrom;
          if (sRep) {
            const cat = '';
            await addRecurring(db, { type: 'expense', categoryId: cat, description: L('Poupança do mês'), amountCents: cents(sAmt), currency: s.currency, frequency: 'monthly', nextDate: sDate, endDate: null, accountId: fromId, toAccountId: sv.id });
            await materializeDueRecurrings(db, todayISO());
          } else await addTransfer(db, { fromAccountId: fromId, toAccountId: sv.id, amountCents: cents(sAmt), date: sDate, note: L('Poupança do mês'), categoryId: null });
        }
        setAskSave(false);
      }
      if (kind === 'savings') queueSavingsTip('account');
      onDone(kind);
    } finally { setBusy(false); }
  };

  const numIn = (v: string, set: (v: string) => void, hint: string, isMoney = true) => (
    <div className="num-in" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      {isMoney && <span className="num-sym">{cur}</span>}
      <input className="tx-val" inputMode="decimal" value={v} placeholder={hint} onChange={(x) => set(isMoney ? moneyIn(x.target.value) : digits(x.target.value))} />
      {!isMoney && <span className="num-sym">%</span>}
    </div>
  );
  const src2 = accounts.find((a) => a.id === src);
  const est = !debt && hasMonthly && m > 0 && (hasTarget || !!endISO) && goalCents > start ? (() => {
    const n = Math.ceil((goalCents - start) / m), dt = new Date(now.getFullYear(), now.getMonth() + n, 1);
    const late = !!(hasEnd && end && dt > new Date(end + 'T23:59:59'));
    return { when: dt.toLocaleDateString(s.language, { month: 'long', year: 'numeric' }), late, need: monthsLeft ? Math.ceil((goalCents - start) / monthsLeft) : 0 };
  })() : null;
  const need = !hasMonthly && e && goalCents > 0 ? Math.ceil(Math.max(0, goalCents - (debt ? 0 : start)) / monthsLeft) : 0;

  const amtLabel = edit ? (debt ? L('Quanto deves agora') : L('Quanto tem agora')) : debt ? L('Quanto deves') : L('Saldo inicial');
  const dk = debtKind(dKind);
  const pickDebtKind = (id: string) => {
    const k = debtKind(id), prev = debtKind(dKind);
    setDKind(id);
    if (!k || id === dKind) return;
    // o nome só é sugerido se a pessoa ainda não escreveu outro
    if (!name.trim() || (prev && name.trim() === L(prev.label))) setName(id === 'other' ? '' : L(k.label));
    if (!k.rate) setHasRate(false);
  };
  // "De que é esta dívida?": linha igual à da Categoria — toca e escolhe numa lista, cada opção com o seu ícone
  const kindPick = debt && <>
    <div className="tx-row dk-line"><span><Ic d={dk?.icon ?? 'M3 7h18v12H3zM3 7l3-4h12l3 4'} size={18} /><span className="acc-lbl">{L('De que é esta dívida?')}</span></span>
      <DebtKindSelect value={dKind} onChange={pickDebtKind} />
    </div>
    {dk && dk.id !== 'other' && <p className="dk-tip" key={dk.id}><Ic d="M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20zM12 16v-4M12 8h.01" size={13} /><span>{dk.rate
      ? fill(L('Num {k} os juros costumam andar entre {a}% e {b}% por ano. Confirma no teu contrato para as contas saírem certas.'), { k: L(dk.label).toLowerCase(), a: String(dk.rate[0]).replace('.', ','), b: String(dk.rate[1]).replace('.', ',') })
      : L('Normalmente não tem juros: basta dizeres quanto deves e quanto vais pagando.')}</span></p>}
  </>;
  // Campos agrupados pelo que dizem respeito: a conta, o plano por mês, acompanhar nas Metas, como entra o dinheiro e opções.
  // sem títulos de secção: as linhas seguem-se, limpas como em "Nova transação" (a ordem já agrupa o que é relacionado)
  let secN = 0;
  const sec = (t: string, i: string, body: ReactNode) => edit ? <section className="ace-sec" style={{ '--i': secN++ } as CSSProperties}><h3><span><Ic d={i} size={14} /></span>{t}</h3>{body}</section> : <div className="nac-grp">{body}</div>;
  const mainIc = 'M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z';
  const aboutSec = sec(L('Sobre a conta'), FI.name, <div className="tx-rows">
    <TextRow icon={FI.name} label={L('Nome da conta')} value={name} onChange={setName} cls={miss.cls('name')} placeholder={debt ? (dk && dk.id !== 'other' ? L(dk.label) : L('Ex.: Empréstimo da casa')) : kind === 'savings' ? L('Ex.: Poupanças') : L('Ex.: Conta do banco')} />
    <TextRow label={L('Descrição')} value={desc} onChange={setDesc} />
    {kindPick}
  </div>);
  const elapsed = useTerm ? Math.max(0, (now.getFullYear() - Number(termStart.slice(0, 4))) * 12 + now.getMonth() - (Number(termStart.slice(5, 7)) - 1)) : 0;
  const leftN = useTerm ? Math.max(1, termMonths - elapsed) : 0, estM = useTerm && start > 0 ? monthlyFor(start, leftN, r) : 0;
  // fundo de emergência: quanto precisas (despesas essenciais × meses de proteção) e em quanto tempo
  const [efEss, setEfEss] = useState<{ essential: number; covered: number; have: number; groups: EfGroup[] } | null>(null), [efM, setEfM] = useState(3), [efIn, setEfIn] = useState(12);
  const [efStep, setEfStep] = useState<'ask' | 'months' | 'time' | 'form' | 'goal'>(efAuto ? 'form' : 'ask'), [efApply, setEfApply] = useState(!!efAuto), [efOpenG, setEfOpenG] = useState(false);
  const [svEf, setSvEf] = useState(false); // tile "Fundo de emergência" escolhido dentro da poupança: usa o fluxo do fundo (ask → months → time → form)
  const svEmergency = emergency || (kind === 'savings' && !edit && !preset && svEf);
  useEffect(() => { if (svEmergency) emergencyInfo().then((x) => setEfEss({ essential: x.essential, covered: x.covered, have: x.have, groups: x.groups })).catch(() => {}); }, [svEmergency]);
  useEffect(() => {
    if (!svEmergency || !efApply || !efEss || efEss.essential <= 0) return;
    const tgt = efEss.essential * efM, have = start, per = Math.max(0, Math.ceil((tgt - have) / efIn / 100) * 100), n = new Date();
    setHasTarget(true); setTarget(num(tgt)); setHasMonthly(per > 0); setMonthly(per > 0 ? num(per) : ''); setHasEnd(true);
    setEnd(new Date(n.getFullYear(), n.getMonth() + efIn, n.getDate()).toLocaleDateString('sv-SE'));
  }, [svEmergency, efApply, efEss, efM, efIn, start]); // eslint-disable-line react-hooks/exhaustive-deps
  const efSec = emergency && sec(L('Quanto precisas'), FI.target, <div className="tx-rows nac-ef">
    <button type="button" className={'tx-row nac-efrow' + (efOpenG ? ' open' : '')} aria-expanded={efOpenG} onClick={() => setEfOpenG(!efOpenG)}><span><Ic d="M3 10l9-6 9 6M5 10v9h14v-9" size={18} /><span className="acc-lbl">{L('Despesas essenciais por mês')}<small>{efOpenG ? L('Toca para esconder') : L('Toca para ver o que conta')}</small></span></span><b>{efEss ? money(efEss.essential) : '…'}</b><Ic d="M6 9l6 6 6-6" size={15} /></button>
    {efOpenG && efEss && <div className="nac-efgroups">{efEss.groups.map((g, i) => <span key={g.label} style={{ '--i': i } as CSSProperties}><em>{g.emoji}</em>{L(g.label)}<b>{money(g.cents)}</b></span>)}<small>{L('Média dos últimos 3 meses')}</small></div>}
    <div className="tx-row nac-term"><span className="nac-eflbl"><Ic d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z" size={18} /><span>{L('Meses de proteção')}</span></span><span className="nac-term-seg" role="radiogroup" aria-label={L('Meses de proteção')}>
      {[1, 3, 6].map((n) => <button key={n} type="button" role="radio" aria-checked={efM === n} className={efM === n ? 'on' : ''} onClick={() => setEfM(n)}>{n} {n === 1 ? L('mês') : L('meses')}</button>)}</span></div>
    <div className="tx-row nac-term"><span className="nac-eflbl"><Ic d="M5 5h14v15H5zM5 10h14M8 3v4M16 3v4" size={18} /><span>{L('Juntar em')}</span></span><span className="nac-term-seg" role="radiogroup" aria-label={L('Juntar em')}>
      {[6, 12, 18, 24].map((n) => <button key={n} type="button" role="radio" aria-checked={efIn === n} className={efIn === n ? 'on' : ''} onClick={() => setEfIn(n)}>{n}m</button>)}</span></div>
    {efEss && efEss.essential > 0 && <p className="nac-efsum" key={efM + '-' + efIn}>🛟 {L('Objetivo')}: <b>{money(efEss.essential * efM)}</b> · {L('juntas')} <b>{money(Math.max(0, Math.ceil((efEss.essential * efM - start) / efIn / 100) * 100))}</b>/{L('mês')}<small>{L('Fica preenchido em "Juntar até" e "Juntar por mês". Podes ajustar.')}</small></p>}
    {efEss && efEss.essential <= 0 && <p className="nac-efsum">{L('Ainda não há despesas suficientes para calcular. Escreve o objetivo em "Juntar até".')}</p>}
  </div>);
  const efManual = !efEss || efEss.essential <= 0;
  const efTgt = (n: number) => (efManual ? cents(target) : efEss!.essential * n), efPer = (n: number, inM: number) => Math.max(0, Math.ceil((efTgt(n) - start) / inM / 100) * 100);
  // pontos de progresso: contam todos os passos do percurso, incluindo o da transferência (só se escolheres "Transferir")
  const dotsOf = (all: string[], at: string, cls = '') => <ol className={'efw-dots k-' + kind + cls} aria-hidden="true">{[...all, ...(how === 'transfer' ? ['x'] : [])].map((x) => <li key={x} className={x === (xOpen ? 'x' : at) ? 'on' : ''} />)}</ol>;
  const efPath = [...(svEf && !emergency ? ['what'] : []), 'ask', ...(efManual && efEss ? ['goal'] : ['months', 'time']), 'form'];
  const efDots = dotsOf(efPath, efStep);
  const efWizard = svEmergency && efStep !== 'form' && <div className="efw" key={efStep}>
    {efDots}
    {efStep === 'ask' && <>
      {!efOpenG && <div className="efw-hero"><span>🛟</span><div><b>{L('Vamos criar o teu fundo de emergência')}</b><small>{L('Dinheiro guardado só para imprevistos: perder o rendimento, uma avaria, uma despesa de saúde.')}</small></div></div>}
      <p className="efw-q">{L('Como queres definir quanto juntar?')}</p>
      {efEss && efEss.essential > 0 && <button type="button" className={'efw-ess' + (efOpenG ? ' open' : '')} onClick={() => setEfOpenG(!efOpenG)} aria-expanded={efOpenG}><span>{L('As tuas despesas essenciais')}<small>{efOpenG ? L('Toca para esconder') : L('Toca para ver o que conta')}</small></span><b>{money(efEss.essential)}<i>/{L('mês')}</i></b><Ic d="M6 9l6 6 6-6" size={15} /></button>}
      {efOpenG && efEss && <div className="nac-efgroups">{efEss.groups.map((g, i) => <span key={g.label} style={{ '--i': i } as CSSProperties}><em>{g.emoji}</em>{L(g.label)}<b>{money(g.cents)}</b></span>)}<small>{L('Média dos últimos 3 meses')}</small></div>}
      <div className="efw-cards">
        {(!efEss || efEss.essential <= 0) && <button type="button" className="efw-card main" onClick={() => setEfStep('goal')}><span className="ic">✨</span><span><b>{L('Definir eu o objetivo')}</b><small>{L('Ainda não há despesas suficientes para calcular. No passo seguinte escreves quanto queres juntar e em quanto tempo.')}</small></span><Ic d="M9 6l6 6-6 6" size={16} /></button>}
        {efEss && efEss.essential > 0 && <button type="button" className="efw-card main" onClick={() => { setEfM(3); setEfIn(12); setEfApply(true); setEfStep('form'); }}><span className="ic">✨</span><span><b>{L('Usar o que a app sugere')}</b><span className="efw-chips"><i><small>{L('Objetivo')}</small><b>{money(efTgt(3))}</b></i><i><small>{L('Por mês')}</small><b>{money(efPer(3, 12))}</b></i><i><small>{L('Durante')}</small><b>12 {L('meses')}</b></i></span><small>{L('3 meses de proteção, o mais comum.')}</small></span><Ic d="M9 6l6 6-6 6" size={16} /></button>}
        {efEss && efEss.essential > 0 && <button type="button" className="efw-card" onClick={() => setEfStep('months')}><span className="ic">🎯</span><span><b>{L('Escolher eu, passo a passo')}</b><small>{L('Dizes quantos meses de proteção queres e em quanto tempo.')}</small></span><Ic d="M9 6l6 6-6 6" size={16} /></button>}
      </div>
      {svEf && <button type="button" className="efw-back" onClick={() => { setSvEf(false); setName(''); }}><Ic d="M15 18l-6-6 6-6" size={14} />{L('Voltar')}</button>}
    </>}
    {efStep === 'goal' && <>
      <p className="efw-q c">{L('Quanto queres ter no fundo de emergência?')}<small>{L('Uma boa ideia é guardar o equivalente a 3 meses das tuas despesas essenciais.')}</small></p>
      <AmountField bare value={target} onChange={(v) => { setTarget(v); setHasTarget(true); }} currency={cur} label={L('Juntar até')} cls={miss.cls('svTgt')} autoFocus />
      {cents(target) > 0 && <><p className="efw-q">{L('Em quanto tempo queres juntar')} <b className="efw-hl">{money(cents(target))}</b>?<small>{L('Escolhe o ritmo que cabe no teu mês. Se já tens algum dinheiro para o fundo, escreves no saldo inicial a seguir.')}</small></p>
      <div className="efw-cards">{[6, 12, 18, 24].map((n) => <button key={n} type="button" className={'efw-card pick' + (n === 12 ? ' rec' : '')} onClick={() => { const per = Math.max(0, Math.ceil((cents(target) - start) / n / 100) * 100), d0 = new Date(); setEfIn(n); setHasTarget(true); setHasMonthly(per > 0); setMonthly(per > 0 ? num(per) : ''); setHasEnd(true); setEnd(new Date(d0.getFullYear(), d0.getMonth() + n, d0.getDate()).toLocaleDateString('sv-SE')); setWantGoal(true); setEfStep('form'); }}><span className="big">{n}<small>{L('meses')}</small></span><span><b>{money(Math.max(0, Math.ceil((cents(target) - start) / n / 100) * 100))}<i>/{L('mês')}</i></b><small>{n === 12 ? L('Ritmo equilibrado') : n < 12 ? L('Mais depressa') : L('Mais devagar, mais leve')}</small></span>{n === 12 && <em className="efw-rec">{L('Recomendado')}</em>}<Ic d="M9 6l6 6-6 6" size={16} /></button>)}</div></>}
      <button type="button" className="efw-back" onClick={() => setEfStep('ask')}><Ic d="M15 18l-6-6 6-6" size={14} />{L('Voltar')}</button>
    </>}
    {efStep === 'months' && <>
      <p className="efw-q">{L('Para quantos meses de proteção?')}<small>{L('Quanto tempo o fundo te aguenta se deixares de ter rendimento.')}</small></p>
      <div className="efw-cards">{[1, 3, 6].map((n) => <button key={n} type="button" className={'efw-card pick' + (n === 3 ? ' rec' : '')} onClick={() => { setEfM(n); setEfStep('time'); }}><span className="big">{n}<small>{n === 1 ? L('mês') : L('meses')}</small></span><span><b>{money(efTgt(n))}</b><small>{n === 1 ? L('Para começar') : n === 3 ? L('O mais comum') : L('Mais tranquilo')}</small></span>{n === 3 && <em className="efw-rec">{L('Recomendado')}</em>}<Ic d="M9 6l6 6-6 6" size={16} /></button>)}</div>
      <button type="button" className="efw-back" onClick={() => setEfStep('ask')}><Ic d="M15 18l-6-6 6-6" size={14} />{L('Voltar')}</button>
    </>}
    {efStep === 'time' && <>
      <p className="efw-q">{L('Em quanto tempo queres juntar')} <b className="efw-hl">{money(efTgt(efM))}</b>?<small>{L('Escolhe o ritmo que cabe no teu mês. Se já tens algum dinheiro para o fundo, escreves no saldo inicial a seguir.')}</small></p>
      <div className="efw-cards">{[6, 12, 18, 24].map((n) => <button key={n} type="button" className={'efw-card pick' + (n === 12 ? ' rec' : '')} onClick={() => { setEfIn(n); setEfApply(true); setEfStep('form'); }}><span className="big">{n}<small>{L('meses')}</small></span><span><b>{money(efPer(efM, n))}<i>/{L('mês')}</i></b><small>{n === 12 ? L('Ritmo equilibrado') : n < 12 ? L('Mais depressa') : L('Mais devagar, mais leve')}</small></span>{n === 12 && <em className="efw-rec">{L('Recomendado')}</em>}<Ic d="M9 6l6 6-6 6" size={16} /></button>)}</div>
      <button type="button" className="efw-back" onClick={() => setEfStep('months')}><Ic d="M15 18l-6-6 6-6" size={14} />{L('Voltar')}</button>
    </>}
  </div>;
  const planSum = <>
    {debt && po && m > 0 && start > 0 && <div className="debt-sum">
      {r > 0 && <div className="acc-sum3"><p><span>{L('Sem juros')}</span><b>{money(start)}</b></p><p><span>{L('Com juros')}</span><b>{money(po.totalCents)}</b></p><p><span>{L('Só de juros')}</span><b className="fx-neg">{money(po.totalCents - start)}</b></p></div>}
      <p className="debt-prev">{endText(po.months)}</p>
    </div>}
    {useTerm && term && <div className="nac-est term" key={term.contractEnd + leftN}>
      <span className="nac-est-ic"><Ic d="M5 5h14v15H5zM5 10h14M8 3v4M16 3v4" size={18} /></span>
      <div><small>{L('Quando acaba')}</small><p><Hl text={fill(L('A última prestação é em {d}. Faltam {n} prestações.'), { d: new Date(term.contractEnd + 'T12:00:00').toLocaleDateString(s.language, { month: 'long', year: 'numeric' }), n: String(leftN) })} /></p>
        <em>{L('Se algum pagamento atrasar, a app empurra esta data para a frente sozinha.')}</em>
        {estM > 0 && (!hasMonthly || Math.abs(m - estM) > 100) && <button type="button" className="nac-use" onClick={() => { setHasMonthly(true); setMonthly(num(estM)); }}>{fill(L('Prestação estimada: {m}/mês · usar este valor'), { m: money(estM) })}</button>}
      </div>
    </div>}
    {!debt && est && <div className={'nac-est' + (est.late ? ' late' : '')}>
      <span className="nac-est-ic"><Ic d="M3 17l6-6 4 4 8-8M14 7h7v7" size={18} /></span>
      <div><small>{L('Estimativa')}</small><p><Hl text={fill(L('Juntando {m} por mês, chegas aos {t} em {d}.'), { m: money(m), t: money(goalCents), d: est.when })} /></p>
        {hasEnd && end && <em>{est.late ? fill(L('Depois da data limite: precisavas de {n} por mês.'), { n: money(est.need) }) : L('Chegas antes da data limite ✓')}</em>}</div>
    </div>}
    {!useTerm && need > 0 && <p className="debt-prev">{fill(debt ? L('Para acabar a tempo precisas de abater cerca de {m} por mês') : L('Para lá chegares a tempo precisas de juntar cerca de {m} por mês'), { m: money(need) })}</p>}
  </>;
  // dívida: "Como estás a pagar?" em cartões simples, cada um abre ao ligar (valor por mês → juros → quando acaba)
  const endMode: 'none' | 'date' | 'term' = hasTerm ? 'term' : hasEnd ? 'date' : 'none';
  const setEndMode = (md: 'none' | 'date' | 'term') => { setHasEnd(md === 'date'); setHasTerm(md === 'term'); };
  const dpCard = (i: number, ic: string, title: string, sub: string, on: boolean, onToggle: ((v: boolean) => void) | null, body: ReactNode) => <DplCard i={i} ic={ic} title={title} sub={sub} on={on} onToggle={onToggle}>{body}</DplCard>;
  const debtPlanSec = debt && <div className="dpl k-debt">
    {dpCard(0, FI.month, L('Quanto pagas por mês?'), L('O valor da prestação. Se pagas quando podes, deixa desligado.'), hasMonthly, (v) => { setHasMonthly(v); if (!v) setHasRate(false); },
      <div className={'dpl-in' + (miss.cls('monthly') || miss.cls('low') ? ' miss' : '')}><span>{cur}</span><input className="tx-val" inputMode="decimal" value={monthly} placeholder={L('Ex.: 500')} onChange={(x) => setMonthly(moneyIn(x.target.value))} /><em>{L('por mês')}</em></div>)}
    {dpCard(1, FI.pct, L('Tem juros?'), L('A taxa que o banco cobra por ano. Está no contrato.'), hasRate, (v) => { setHasRate(v); if (v) setHasMonthly(true); },
      <>
        <div className="dpl-seg two" role="radiogroup" aria-label={L('Tipo de taxa')}>
          {([[false, L('Taxa fixa')], [true, L('Taxa variável')]] as const).map(([v, l]) => <button key={l} type="button" role="radio" aria-checked={varRate === v} className={varRate === v ? 'on' : ''} onClick={() => { setVarRate(v); miss.reset(); }}>{l}</button>)}
        </div>
        <div className={'dpl-body' + (!varRate ? ' open' : '')}><div><div className={'dpl-in' + (miss.cls('rate') && !varRate ? ' miss' : '')}><input className="tx-val" inputMode="decimal" value={rate} placeholder={dk?.rate ? fill(L('Ex.: {r}'), { r: String((dk.rate[0] + dk.rate[1]) / 2).replace('.', ',') }) : L('Ex.: 3,5')} onChange={(x) => setRate(digits(x.target.value))} /><span>%</span><em>{L('por ano')}</em></div></div></div>
        <div className={'dpl-body' + (varRate ? ' open' : '')}><div className="dpl-var">
          <div className="nac-term-seg" role="radiogroup" aria-label={L('Indexante')}>
            {([3, 6, 12] as const).map((m) => <button key={m} type="button" role="radio" aria-checked={idx === m} className={idx === m ? 'on' : ''} onClick={() => setIdx(m)}>{`Euribor ${m}M`}</button>)}
          </div>
          <div className={'dpl-in' + (miss.cls('rate') || miss.cls('euribor') ? ' miss' : '')}><input className="tx-val" inputMode="decimal" value={spread} placeholder={L('Ex.: 1,2')} aria-label={L('Spread')} onChange={(x) => setSpread(digits(x.target.value))} /><span>%</span><em>{L('Spread')}</em></div>
          <div className={'dpl-in' + (miss.cls('rate') || miss.cls('euribor') ? ' miss' : '')}><input className="tx-val" inputMode="decimal" value={idxRate} placeholder={L('Ex.: 2,5')} aria-label={L('Euribor atual')} onChange={(x) => { idxManual.current = true; setIdxRate(digits(x.target.value)); }} /><span>%</span><em>{L('Euribor atual')}</em></div>
          <p className="dpl-var-sum" key={vr ? 'ok' : 'no'}>{vr ? fill(L('Taxa atual: {t}% (Euribor {i}M {e}% + spread {s}%)'), { t: String(r).replace('.', ','), i: String(idx), e: String(idxN).replace('.', ','), s: String(spreadN).replace('.', ',') }) : L('Preenche o spread e a Euribor atual.')}</p>
          <p className="dk-tip"><span>{eur === 'loading' ? L('A obter a Euribor…') : eur ? fill(L('Euribor {i}M (média do último mês): {e}%'), { i: String(idx), e: String(euriborFor(idx, eur)).replace('.', ',') }) : L('Sem ligação: escreve a Euribor atual; depois atualiza sozinha.')}</span></p>
        </div></div>
      </>)}
    {dpCard(2, FI.date, L('Quando acaba de pagar?'), L('Escolhe a opção que sabes. Podes mudar depois.'), true, null,
      <>
        <div className="dpl-seg" role="radiogroup" aria-label={L('Quando acaba de pagar?')}>
          {([['none', L('Não sei')], ['date', L('Sei a data final')], ['term', L('Sei só as prestações')]] as const).map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={endMode === k} className={endMode === k ? 'on' : ''} onClick={() => setEndMode(k)}>{l}</button>)}
        </div>
        <div className={'dpl-body' + (endMode === 'date' ? ' open' : '')}><div><div className="tx-rows"><div className={'tx-row' + miss.cls('end')}><span><Ic d={FI.date} size={18} /><span className="acc-lbl">{L('Data da última prestação')}</span></span><DatePicker value={end} onChange={setEnd} className="fx-input tx-val" /></div></div></div></div>
        <div className={'dpl-body' + (endMode === 'term' ? ' open' : '')}><div className="dpl-term">
          <div className="nac-term-seg" role="radiogroup" aria-label={L('Prazo em')}>
            {(['inst', 'years'] as const).map((u) => <button key={u} type="button" role="radio" aria-checked={termUnit === u} className={termUnit === u ? 'on' : ''} onClick={() => setTermUnit(u)}>{u === 'inst' ? L('Prestações') : L('Anos')}</button>)}
          </div>
          <div className={'dpl-in' + (miss.cls('term') ? ' miss' : '')}><input className="tx-val" inputMode="numeric" value={termN} placeholder={termUnit === 'inst' ? L('Ex.: 48') : L('Ex.: 30')} onChange={(x) => setTermN(x.target.value.replace(/\D/g, ''))} /><em>{termUnit === 'inst' ? L('prestações no total') : L('anos no total')}</em></div>
          <div className="tx-rows"><DateRow label={L('Começou em')} value={termStart} onChange={setTermStart} /></div>
        </div></div>
      </>)}
    {planSum}
  </div>;
  const planSec = plan && sec(debt ? L('Pagamento') : L('Quanto juntar'), FI.month, <>
    <div className="tx-rows">
      {!debt && <SwitchRow icon={FI.target} cls={miss.cls('target')} label={hasTarget ? L('Juntar até') : L('Juntar até um valor?')} sub={hasTarget ? undefined : L('Ex.: 5000 € para um fundo de emergência')} on={hasTarget} onChange={setHasTarget}>{numIn(target, setTarget, auto ? money(auto) : L('Ex.: 5000'))}</SwitchRow>}
      <SwitchRow icon={FI.month} cls={miss.cls('monthly') || miss.cls('low')} label={hasMonthly ? (debt ? L('Abater por mês') : L('Juntar por mês')) : debt ? L('Abater um valor certo por mês?') : L('Juntar um valor certo por mês?')}
        sub={hasMonthly ? undefined : debt ? L('Se não, vais abatendo quando puderes') : L('Se não, vais juntando quando puderes')} on={hasMonthly} onChange={(v) => { setHasMonthly(v); if (!v) setHasRate(false); }}>{numIn(monthly, setMonthly, L('Ex.: 500'))}</SwitchRow>
      {debt && <SwitchRow icon={FI.pct} cls={miss.cls('rate')} label={hasRate ? L('Juros por ano (%)') : L('Tem juros?')} on={hasRate} onChange={(v) => { setHasRate(v); if (v) setHasMonthly(true); }}>{numIn(rate, setRate, dk?.rate ? fill(L('Ex.: {r}'), { r: String((dk.rate[0] + dk.rate[1]) / 2).replace('.', ',') }) : L('Ex.: 3,5'), false)}</SwitchRow>}
      {!useTerm && <SwitchRow icon={FI.date} cls={miss.cls('end')} label={hasEnd ? L('Data limite') : L('Tem data limite?')} sub={hasEnd ? undefined : debt ? L('Quando acaba de pagar') : L('Esta conta passa a mostrar se vais a tempo')} on={hasEnd} onChange={(v) => { setHasEnd(v); if (v) setHasTerm(false); }}><DatePicker value={end} onChange={setEnd} className="fx-input tx-val" /></SwitchRow>}
      {debt && !hasEnd && <SwitchRow icon="M5 5h14v15H5zM5 10h14M8 3v4M16 3v4M9 14h2M13 14h2M9 17h2" cls={miss.cls('term')} label={hasTerm ? L('Prazo do empréstimo') : L('Não sabes a data final?')} sub={hasTerm ? undefined : L('Diz quantas prestações (ou anos) tem e quando começou')} on={hasTerm} onChange={(v) => { setHasTerm(v); if (v) setHasEnd(false); }} />}
      {debt && hasTerm && <div className="nac-sub">
        <div className="tx-row nac-term"><span className="nac-term-seg" role="radiogroup" aria-label={L('Prazo em')}>
          {(['inst', 'years'] as const).map((u) => <button key={u} type="button" role="radio" aria-checked={termUnit === u} className={termUnit === u ? 'on' : ''} onClick={() => setTermUnit(u)}>{u === 'inst' ? L('Prestações') : L('Anos')}</button>)}
        </span><span className="acc-in">{numIn(termN, (v) => setTermN(v.replace(/\D/g, '')), termUnit === 'inst' ? L('Ex.: 48') : L('Ex.: 30'), false)}</span></div>
        <DateRow label={L('Começou em')} value={termStart} onChange={setTermStart} />
      </div>}
    </div>
    {planSum}
  </>);
  // acompanhar nas Metas: a última opção, independente da data limite e do objetivo
  const trackSec = plan && (debt || hasTarget) && (!!endISO || !!g0) && sec(L('Acompanhar nas Metas'), FI.track, <div className="tx-rows">
    <SwitchRow icon={FI.track} label={debt ? L('Acompanhar esta dívida?') : L('Acompanhar esta poupança?')} sub={goal ? L('Aparece nas Metas com quanto falta e quando lá chegas') : L('Se não, fica só aqui nas Contas')} on={goal} onChange={setWantGoal} />
  </div>);
  const howSec = plan && (edit ? sec(debt ? L('Pagamento automático') : L('Transferência automática'), 'M7 7h12l-3-3M17 17H5l3 3', <>
    <div className={'tx-rows acc-recbox' + (recOn ? ' on' : '')}>
      <SwitchRow icon={FI.month} cls={miss.cls('recAmt')} label={debt ? L('Abater todos os meses sozinho?') : L('Juntar todos os meses sozinho?')} sub={recOn ? undefined : rec0 ? L('Desligado: a transferência deixa de se repetir') : L('O dinheiro passa sozinho da conta escolhida, todos os meses')} on={recOn} onChange={(v) => { setRecOn(v); if (v && !recAmt && monthly) setRecAmt(monthly); }} />
      {recOn && <>
        <AccountRow label={L('Da conta')} value={recFrom || src} options={sources.filter((a) => a.id !== edit.acc.id).map((a) => ({ id: a.id, name: a.name, sub: accKindLabel(a), right: money(balOf(a)) }))} onChange={setRecFrom} />
        <TextRow icon={FI.money} money label={L('Valor por mês')} value={recAmt} onChange={setRecAmt} placeholder={monthly || '0'} />
        <DateRow label={rec0 ? L('Próxima em') : L('A primeira em')} value={recDate} onChange={setRecDate} />
      </>}
    </div>
    {recOn && cents(recAmt || monthly) > 0 && <p className="acc-recsum"><Ic d="M7 7h12l-3-3M17 17H5l3 3" size={15} /><span><Hl text={fill(L('Todos os meses, a partir de {d}, passam {m} de {a} para {n}.'), { d: new Date(recDate + 'T12:00:00').toLocaleDateString(s.language, { day: 'numeric', month: 'long' }), m: money(cents(recAmt || monthly)), a: accounts.find((x) => x.id === (recFrom || src))?.name ?? '', n: name.trim() || edit.acc.name })} /> {debt ? L('Conta como despesa de dívida.') : L('É só uma transferência: não conta como gasto.')}</span></p>}
  </>) : sec(debt ? L('Como queres pagar?') : L('Como queres juntar?'), 'M7 7h12l-3-3M17 17H5l3 3', <>
    <div className="tx-seg"><Seg value={how} onChange={setHow} label={debt ? L('Como queres pagar?') : L('Como queres juntar?')} options={[{ id: 'hand', label: L('Registar à mão') }, { id: 'transfer', label: L('Transferir de outra conta') }]} /></div>
    {transfer && <div className="tx-rows">
      <AccountRow label={L('Da conta')} cls={miss.cls('from')} value={src} options={sources.map((a) => ({ id: a.id, name: a.name, sub: accKindLabel(a), right: money(balOf(a)) }))} balance={src2 && money(balOf(src2))} onChange={setFrom} />
      <TextRow icon={FI.money} money label={L('Valor a transferir')} value={amt} onChange={setAmount} placeholder="0" cls={miss.cls('amount')} />
      <DateRow label={recurring ? L('A primeira em') : L('Data')} value={date} onChange={setDate} />
      <SwitchRow icon={FI.month} label={L('Repetir todos os meses')} on={recurring} onChange={setRecurring} />
    </div>}
  </>));
  const transferRows = <>
    {transfer && <div className="tx-rows">
      <AccountRow label={L('Da conta')} cls={miss.cls('from')} value={src} options={sources.map((a) => ({ id: a.id, name: a.name, sub: accKindLabel(a), right: money(balOf(a)) }))} balance={src2 && money(balOf(src2))} onChange={setFrom} />
      <TextRow icon={FI.money} money label={L('Valor a transferir')} value={amt} onChange={setAmount} placeholder="0" cls={miss.cls('amount')} />
      <DateRow label={recurring ? L('A primeira em') : L('Data')} value={date} onChange={setDate} />
      <SwitchRow icon={FI.month} label={L('Repetir todos os meses')} on={recurring} onChange={setRecurring} />
    </div>}
  </>;
  const optSec = sec(L('Opções'), 'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6', <div className="tx-rows">
    {kind === 'spending' && !edit?.acc.isDefault && <SwitchRow icon={mainIc} label={L('Tornar esta a conta principal?')} sub={main ? undefined : L('As despesas e rendimentos novos vão para esta conta')} on={main} onChange={setMain} />}
    {kind === 'spending' && edit?.acc.isDefault && <div className="tx-row acc-mainrow"><span><Ic d={mainIc} size={18} /><span className="acc-lbl">{L('Esta é a tua conta principal')}</span></span></div>}
    {kind === 'spending' && firstSpending && <SwitchRow icon="M19 7a3 3 0 0 0-3-2H9a6 6 0 0 0-6 6c0 2 1 3.5 2 4.5V19h3v-2h5v2h3v-3a6 6 0 0 0 2-3h2V9h-2z" label={wantSave ? L('Quanto queres poupar por mês?') : L('Queres poupar um valor fixo todos os meses?')} sub={wantSave ? L('Criamos também uma conta de poupança com este valor') : L('Criamos uma conta de poupança à parte, para veres quanto já juntaste')} on={wantSave} onChange={setWantSave}>{numIn(saveAmt, setSaveAmt, L('Ex.: 200'))}</SwitchRow>}
    <SwitchRow icon="M3 17l6-6 4 4 8-8M14 7h7v7" label={L('Contar para o património líquido?')} sub={inNet ? undefined : L('Fica de fora do total do que tens menos o que deves')} on={inNet} onChange={(v) => (debt && v ? setAskNet(true) : setInNet(v))} />
  </div>);
  // mesmo texto em todos os fluxos (poupança, fundo de emergência e dívida)
  const howQ = debt ? L('Como queres pagar?') : L('Como queres juntar?');
  const howOpts: Array<{ id: 'hand' | 'transfer'; icon: string; title: string; text: string }> = [
    { id: 'hand', icon: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4', title: L('Registar à mão'), text: debt ? L('Quando pagares a prestação no banco, registas aqui o pagamento.') : L('Quando puseres dinheiro de lado no banco, registas aqui quanto juntaste.') },
    { id: 'transfer', icon: 'M7 7h12l-3-3M17 17H5l3 3', title: L('Transferir de outra conta'), text: debt ? L('O pagamento sai de uma conta tua e entra nesta dívida. Podes repeti-lo todos os meses.') : L('O dinheiro passa de uma conta tua para esta conta. Podes repeti-lo todos os meses.') },
  ];
  // versão em cartões (animada) de "acompanhar" e "opções", usada nos passos finais dos fluxos
  const trackCard = plan && (debt || hasTarget) && (!!endISO || !!g0) && dpCard(0, FI.track, debt ? L('Acompanhar esta dívida?') : L('Acompanhar esta poupança?'), goal ? L('Aparece nas Metas com quanto falta e quando lá chegas') : L('Se não, fica só aqui nas Contas'), goal, setWantGoal, null);
  const optCards = <>
    {kind === 'spending' && firstSpending && dpCard(2, 'M19 7a3 3 0 0 0-3-2H9a6 6 0 0 0-6 6c0 2 1 3.5 2 4.5V19h3v-2h5v2h3v-3a6 6 0 0 0 2-3h2V9h-2z', wantSave ? L('Quanto queres poupar por mês?') : L('Queres poupar um valor fixo todos os meses?'), wantSave ? L('Criamos também uma conta de poupança com este valor') : L('Criamos uma conta de poupança à parte, para veres quanto já juntaste'), wantSave, setWantSave,
      <div className="dpl-in"><span>{cur}</span><input className="tx-val" inputMode="decimal" value={saveAmt} placeholder={L('Ex.: 200')} onChange={(x) => setSaveAmt(moneyIn(x.target.value))} /><em>{L('por mês')}</em></div>)}
    {kind === 'spending' && dpCard(1, mainIc, L('Tornar esta a conta principal?'), main ? L('As despesas e rendimentos novos vão para esta conta') : L('Podes mudar isto quando quiseres'), main, setMain, null)}
    {dpCard(3, 'M3 17l6-6 4 4 8-8M14 7h7v7', L('Contar para o património líquido?'), inNet ? L('O total do que tens menos o que deves inclui esta conta') : L('Fica de fora do total do que tens menos o que deves'), inNet, (v) => (debt && v ? setAskNet(true) : setInNet(v)), null)}
  </>;
  const afterSum = <><div className={'dpl k-' + kind}>{trackCard}{optCards}</div><hr className="eff-div" /></>;
  // texto do botão de criar: o mesmo em qualquer passo do mesmo fluxo
  const finalLabel = <>{svEmergency ? (svEf ? L('Criar poupança') : L('Criar o meu fundo')) + ' 🛟' : (kind === 'savings' && !edit && !preset) ? L('Criar a poupança') + ' 🐷' : L('Criar conta')}</>;
  const efEnd = (() => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth() + efIn, 1).toLocaleDateString(s.language, { month: 'long', year: 'numeric' }); })();
  const goCreate = () => { if (how === 'transfer') setXOpen(true); else create(); };
  const [handAsk, setHandAsk] = useState(false);
  const pickHow = (v: 'hand' | 'transfer') => { setHow(v); if (v === 'transfer') setXOpen(true); else if (!edit && sources.length > 0) setHandAsk(true); }; // escolher "Transferir" segue logo para o passo da transferência
  const efFinal = svEmergency && efStep === 'form' && !xOpen && <div className="eff">
    {efDots}
    <div className="eff-sum">
      <div className="eff-top"><span className="ic">🛟</span><b>{L('O teu fundo de emergência')}</b><button type="button" onClick={() => setEfStep(efManual ? 'goal' : 'months')}><Ic d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" size={13} />{L('Alterar')}</button></div>
      <div className="eff-grid">
        {!efManual && <span style={{ '--i': 0 } as CSSProperties}><small>{L('Proteção')}</small><b>{efM} {efM === 1 ? L('mês') : L('meses')}</b></span>}
        <span style={{ '--i': 1 } as CSSProperties}><small>{L('Objetivo')}</small><b>{money(efTgt(efM))}</b></span>
        <span style={{ '--i': 2 } as CSSProperties}><small>{L('Juntas por mês')}</small><b className="pos">{money(efPer(efM, efIn))}</b></span>
        <span style={{ '--i': 3 } as CSSProperties}><small>{L('Completo em')}</small><b className="cap">{efEnd}</b></span>
      </div>
    </div>
    {afterSum}
    <p className="hw-q">{L('Já tens algum dinheiro para o fundo?')}<small>{L('Se ainda não tens, deixa a 0.')}</small></p>
    <AmountField bare value={bal} onChange={setBal} currency={cur} label={L('Saldo inicial')} cls={miss.cls('bal')} />
    <p className="hw-q">{howQ}</p>
    <HowCards value={how} onChange={pickHow} options={howOpts} />
    <button type="button" className="tx-addbtn" disabled={busy} onClick={goCreate}>{how === 'transfer' ? <>{L('Continuar')}<Ic d="M5 12h14M13 6l6 6-6 6" size={16} /></> : finalLabel}</button>
  </div>;
  // ── Nova conta poupança: perguntas passo a passo (para quê → até um valor? → quanto/quando → resumo)
  const svOn = kind === 'savings' && !edit && !preset; // poupança: o tile "Fundo de emergência" encaminha para o fluxo do fundo
  const [svStep, setSvStep] = useState<'what' | 'target' | 'months' | 'when' | 'monthly' | 'form'>('what');
  const SV_KINDS: Array<[string, string]> = [['🏖️', L('Férias')], ['🚗', L('Carro')], ['🏠', L('Casa')], ['🎓', L('Estudos')], ['💰', L('Poupanças')], ['🛟', L('Fundo de emergência')]];
  const svTgt = parseMoneyToCents(target) ?? 0;
  const svSetWhen = (n: number) => { const d0 = new Date(); setHasEnd(true); setEnd(new Date(d0.getFullYear(), d0.getMonth() + n, d0.getDate()).toLocaleDateString('sv-SE')); const per = Math.max(0, Math.ceil((svTgt - start) / n / 100) * 100); setHasMonthly(per > 0); setMonthly(per > 0 ? num(per) : ''); setWantGoal(true); setSvStep('form'); };
  const svPath = ['what', 'target', 'when', 'form'];
  const svDots = dotsOf(svPath, svStep === 'monthly' ? 'when' : svStep === 'months' ? 'target' : svStep, ' sv');
  const svWizard = svOn && !svEf && !xOpen && <div className="svw" key={svStep}>
    {svDots}
    {svStep === 'what' && <>
      <p className="efw-q">{L('Para que é esta poupança?')}<small>{L('Dá-lhe um nome. Os tipos em baixo são só sugestões.')}</small></p>
      <div className="svw-kinds">{SV_KINDS.map(([e, l], i) => <button key={l} type="button" style={{ '--i': i } as CSSProperties} className={name === l ? 'on' : ''} onClick={() => setName(l)}><span>{e}</span>{l}</button>)}</div>
      <div className="svw-in"><input value={name} onChange={(e) => setName(e.target.value)} placeholder={L('Nome da conta')} aria-label={L('Nome da conta')} /><button type="button" onClick={() => { if (!miss.checkOnly(['name'])) return; if (name.trim().toLowerCase() === L('Fundo de emergência').toLowerCase()) { setSvEf(true); setEfStep('ask'); return; } setSvStep('target'); }}>{L('Continuar')}<Ic d="M5 12h14M13 6l6 6-6 6" size={15} /></button></div>
    </>}
    {svStep === 'target' && svEmergency && <>
      {!efEss ? <p className="efw-q">{L('A app está a calcular as tuas despesas essenciais…')}<small>{L('Fundo de emergência = dinheiro guardado só para imprevistos.')}</small></p> : efEss.essential <= 0 ? <>
        <p className="efw-q">{L('Ainda não há despesas suficientes para calcular o fundo.')}<small>{L('Escreve o valor que queres juntar e escolhe até quando.')}</small></p>
        <AmountField bare value={target} onChange={(v) => { setTarget(v); setHasTarget(true); }} currency={cur} label={L('Juntar até')} autoFocus />
        <button type="button" className="efw-card main" onClick={() => { if (!miss.checkOnly(['svTgt'])) return; setHasTarget(true); setSvStep('when'); }}><span className="ic">🎯</span><span><b>{L('Continuar')}</b><small>{L('A seguir escolhes o ritmo.')}</small></span><Ic d="M9 6l6 6-6 6" size={16} /></button>
      </> : <>
        <div className="efw-hero"><span>🛟</span><div><b>{L('Vamos criar o teu fundo de emergência')}</b><small>{L('Dinheiro guardado só para imprevistos: perder o rendimento, uma avaria, uma despesa de saúde.')}<br />{L('Despesas essenciais:')} <b>{money(efEss.essential)}<i>/{L('mês')}</i></b></small></div></div>
        <p className="efw-q">{L('Como queres definir quanto juntar?')}</p>
        <div className="efw-cards">
          <button type="button" className="efw-card main" onClick={() => { setEfM(3); setEfIn(12); setTarget(num(efTgt(3))); setHasTarget(true); setMonthly(num(efPer(3, 12))); setHasMonthly(true); setHasEnd(true); setEnd(new Date(new Date().getFullYear(), new Date().getMonth() + 12, 1).toLocaleDateString('sv-SE')); setWantGoal(true); setSvStep('form'); }}><span className="ic">✨</span><span><b>{L('Usar o que a app sugere')}</b><span className="efw-chips"><i><small>{L('Objetivo')}</small><b>{money(efTgt(3))}</b></i><i><small>{L('Por mês')}</small><b>{money(efPer(3, 12))}</b></i><i><small>{L('Durante')}</small><b>12 {L('meses')}</b></i></span><small>{L('3 meses de proteção, o mais comum.')}</small></span><Ic d="M9 6l6 6-6 6" size={16} /></button>
          <button type="button" className="efw-card" onClick={() => setSvStep('months')}><span className="ic">🎯</span><span><b>{L('Escolher eu, passo a passo')}</b><small>{L('Dizes quantos meses de proteção queres e em quanto tempo.')}</small></span><Ic d="M9 6l6 6-6 6" size={16} /></button>
        </div>
      </>}
      <button type="button" className="efw-back" onClick={() => { setSvEf(false); setName(''); setSvStep('what'); }}><Ic d="M15 18l-6-6 6-6" size={14} />{L('Voltar')}</button>
    </>}
    {svStep === 'months' && svEmergency && <>
      <p className="efw-q">{L('Para quantos meses de proteção?')}<small>{L('Quanto tempo o fundo te aguenta se deixares de ter rendimento.')}</small></p>
      <div className="efw-cards">{[1, 3, 6].map((n) => <button key={n} type="button" className={'efw-card pick' + (n === 3 ? ' rec' : '')} onClick={() => { setEfM(n); setTarget(num(efTgt(n))); setHasTarget(true); setSvStep('when'); }}><span className="big">{n}<small>{n === 1 ? L('mês') : L('meses')}</small></span><span><b>{money(efTgt(n))}</b><small>{n === 1 ? L('Para começar') : n === 3 ? L('O mais comum') : L('Mais tranquilo')}</small></span>{n === 3 && <em className="efw-rec">{L('Recomendado')}</em>}<Ic d="M9 6l6 6-6 6" size={16} /></button>)}</div>
      <button type="button" className="efw-back" onClick={() => setSvStep('target')}><Ic d="M15 18l-6-6 6-6" size={14} />{L('Voltar')}</button>
    </>}
    {svStep === 'target' && !svEmergency && <>
      <p className="efw-q">{L('Queres juntar até um valor?')}<small>{L('Com um objetivo, a app mostra quanto falta e quando lá chegas.')}</small></p>
      <AmountField bare value={target} onChange={(v) => { setTarget(v); setHasTarget(true); }} currency={cur} label={L('Juntar até')} autoFocus />
      <div className="efw-cards">
        <button type="button" className="efw-card main" onClick={() => { if (!miss.checkOnly(['svTgt'])) return; setHasTarget(true); setSvStep('when'); }}><span className="ic">🎯</span><span><b>{svTgt > 0 ? <>{L('Sim, até')} <span className="efw-hl">{money(svTgt)}</span></> : L('Escreve o valor acima')}</b><small>{L('A seguir escolhes até quando.')}</small></span><Ic d="M9 6l6 6-6 6" size={16} /></button>
        <button type="button" className="efw-card" onClick={() => { setHasTarget(false); setTarget(''); setWantGoal(false); setHasEnd(false); setSvStep('monthly'); }}><span className="ic">🌱</span><span><b>{L('Não, só ir juntando')}</b><small>{L('Sem objetivo. Fica só nas Contas.')}</small></span><Ic d="M9 6l6 6-6 6" size={16} /></button>
      </div>
      <button type="button" className="efw-back" onClick={() => setSvStep('what')}><Ic d="M15 18l-6-6 6-6" size={14} />{L('Voltar')}</button>
    </>}
    {svStep === 'when' && svEmergency && <>
      <p className="efw-q">{L('Em quanto tempo queres juntar')} <b className="efw-hl">{money(svTgt)}</b>?<small>{L('Escolhe o ritmo que cabe no teu mês. Se já tens algum dinheiro para o fundo, escreves no saldo inicial a seguir.')}</small></p>
      <div className="efw-cards">{[6, 12, 18, 24].map((n) => <button key={n} type="button" className={'efw-card pick' + (n === 12 ? ' rec' : '')} onClick={() => { setEfIn(n); setHasMonthly(true); setMonthly(num(efPer(efM, n))); setHasEnd(true); setEnd(new Date(new Date().getFullYear(), new Date().getMonth() + n, 1).toLocaleDateString('sv-SE')); setWantGoal(true); setSvStep('form'); }}><span className="big">{n}<small>{L('meses')}</small></span><span><b>{money(efPer(efM, n))}<i>/{L('mês')}</i></b><small>{n === 12 ? L('Ritmo equilibrado') : n < 12 ? L('Mais depressa') : L('Mais devagar, mais leve')}</small></span>{n === 12 && <em className="efw-rec">{L('Recomendado')}</em>}<Ic d="M9 6l6 6-6 6" size={16} /></button>)}</div>
      <button type="button" className="efw-back" onClick={() => setSvStep('target')}><Ic d="M15 18l-6-6 6-6" size={14} />{L('Voltar')}</button>
    </>}
    {svStep === 'when' && !svEmergency && <>
      <p className="efw-q">{L('Até quando queres juntar')} <b className="efw-hl">{money(svTgt)}</b>?<small>{L('Mostramos quanto juntas por mês em cada caso.')}</small></p>
      <div className="efw-cards">{[3, 6, 12, 24].map((n) => <button key={n} type="button" className={'efw-card pick' + (n === 12 ? ' rec' : '')} onClick={() => svSetWhen(n)}><span className="big">{n}<small>{L('meses')}</small></span><span><b>{money(Math.max(0, Math.ceil((svTgt - start) / n / 100) * 100))}<i>/{L('mês')}</i></b><small>{new Date(new Date().getFullYear(), new Date().getMonth() + n, 1).toLocaleDateString(s.language, { month: 'long', year: 'numeric' })}</small></span>{n === 12 && <em className="efw-rec">{L('Recomendado')}</em>}<Ic d="M9 6l6 6-6 6" size={16} /></button>)}
        <button type="button" className="efw-card ghost" onClick={() => { setHasEnd(false); setHasMonthly(false); setWantGoal(true); setSvStep('form'); }}><span className="ic">∞</span><span><b>{L('Sem data')}</b><small>{L('Vais juntando quando puderes.')}</small></span><Ic d="M9 6l6 6-6 6" size={16} /></button></div>
      <button type="button" className="efw-back" onClick={() => setSvStep('target')}><Ic d="M15 18l-6-6 6-6" size={14} />{L('Voltar')}</button>
    </>}
    {svStep === 'monthly' && <>
      <p className="efw-q">{L('Queres juntar um valor certo por mês?')}<small>{L('Ajuda a criar o hábito. Podes mudar quando quiseres.')}</small></p>
      <div className="svw-kinds">{[50, 100, 200, 300].map((v, i) => <button key={v} type="button" style={{ '--i': i } as CSSProperties} onClick={() => { setHasMonthly(true); setMonthly(num(v * 100)); setSvStep('form'); }}><span>💶</span>{money(v * 100)}</button>)}</div>
      <div className="svw-in"><input inputMode="decimal" value={monthly} onChange={(e) => setMonthly(moneyIn(e.target.value))} placeholder={L('Outro valor')} aria-label={L('Juntar por mês')} /><button type="button" onClick={() => { if (!miss.checkOnly(['svMon'])) return; setHasMonthly(true); setSvStep('form'); }}>{L('Continuar')}<Ic d="M5 12h14M13 6l6 6-6 6" size={15} /></button></div>
      <button type="button" className="efw-card ghost" onClick={() => { setHasMonthly(false); setMonthly(''); miss.reset(); setSvStep('form'); }}><span className="ic">🕊️</span><span><b>{L('Não, junto quando puder')}</b><small>{L('Sem valor fixo.')}</small></span><Ic d="M9 6l6 6-6 6" size={16} /></button>
      <button type="button" className="efw-back" onClick={() => setSvStep('target')}><Ic d="M15 18l-6-6 6-6" size={14} />{L('Voltar')}</button>
    </>}
    {svStep === 'form' && <div className="eff">
      <div className="eff-sum sv">
        <div className="eff-top"><span className="ic">🐷</span><b>{name || L('Poupança')}</b><button type="button" onClick={() => setSvStep('what')}><Ic d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" size={13} />{L('Alterar')}</button></div>
        <div className="eff-grid">
          <span style={{ '--i': 0 } as CSSProperties}><small>{L('Objetivo')}</small><b>{hasTarget && svTgt > 0 ? money(svTgt) : L('Sem objetivo')}</b></span>
          <span style={{ '--i': 1 } as CSSProperties}><small>{L('Juntas por mês')}</small><b className="pos">{hasMonthly && (parseMoneyToCents(monthly) ?? 0) > 0 ? money(parseMoneyToCents(monthly) ?? 0) : '—'}</b></span>
          {hasTarget && hasEnd && <span style={{ '--i': 2 } as CSSProperties}><small>{L('Até')}</small><b className="cap">{new Date(end + 'T12:00:00').toLocaleDateString(s.language, { month: 'long', year: 'numeric' })}</b></span>}
          {hasTarget && <span style={{ '--i': 3 } as CSSProperties}><small>{L('Nas Metas')}</small><b>{L('Sim')}</b></span>}
        </div>
      </div>
      {afterSum}
      <p className="hw-q">{L('Já tens algum dinheiro nesta poupança?')}<small>{L('Se ainda não tens, deixa a 0.')}</small></p>
      <AmountField bare value={bal} onChange={setBal} currency={cur} label={L('Saldo inicial')} cls={miss.cls('bal')} />
      <p className="hw-q">{howQ}</p>
      <HowCards value={how} onChange={pickHow} options={howOpts} />
      <button type="button" className="tx-addbtn" disabled={busy} onClick={() => { if (miss.checkOnly(['name'])) goCreate(); }}>{how === 'transfer' ? <>{L('Continuar')}<Ic d="M5 12h14M13 6l6 6-6 6" size={16} /></> : finalLabel}</button>
    </div>}
  </div>;
  // passo da transferência: de que conta, valor já agora, e se repete todos os meses (com a 1.ª data)
  const xferPane = xOpen && how === 'transfer' && <div className="wzx" key="x">
    {svEmergency ? efDots : svOn ? svDots : dotsOf(debt ? ['start', 'owed', 'plan', 'form'] : ['start', 'bal', 'form'], 'x')}
    <p className="efw-q c">{debt ? L('De que conta sai o pagamento?') : L('De que conta vem o dinheiro?')}</p>
    <div className="tx-rows"><AccountRow label={L('Da conta')} cls={miss.cls('from')} value={src} options={sources.map((a) => ({ id: a.id, name: a.name, sub: accKindLabel(a), right: money(balOf(a)) }))} balance={src2 && money(balOf(src2))} onChange={setFrom} /></div>
    <p className="hw-q">{recurring ? L('Quanto transferes de cada vez?') : L('Queres já transferir algum valor?')}<small>{L('Se ainda não, deixa a 0.')}</small></p>
    <AmountField bare value={amt ?? ''} onChange={setAmount} currency={cur} cls={miss.cls('amount')} />
    <div className="tx-rows">
      <SwitchRow icon={FI.month} label={recurring ? L('Sim, todos os meses') : L('Repetir todos os meses?')} sub={recurring ? undefined : L('A transferência passa a repetir-se sozinha')} on={recurring} onChange={setRecurring} />
      <DateRow label={recurring ? L('A primeira em') : L('Data')} value={date} onChange={setDate} />
    </div>
    <button type="button" className="tx-addbtn" disabled={busy} onClick={() => create()}>{finalLabel}</button>
    <button type="button" className="efw-back" onClick={() => setXOpen(false)}><Ic d="M15 18l-6-6 6-6" size={14} />{L('Voltar')}</button>
  </div>;

  // ── Conta de gastos e conta de dívida, também por passos (todos os campos continuam lá)
  const acOn = !edit && !preset && !emergency && (kind === 'spending' || kind === 'debt');
  const [acStep, setAcStep] = useState('start');
  const SP_KINDS: Array<[string, string]> = [['🏦', L('Conta do banco')], ['💳', L('Cartão')], ['💶', L('Dinheiro')], ['📱', L('Carteira digital')]];
  // ao trocar de tipo, um nome sugerido pelo outro percurso não passa para este
  useEffect(() => { setAcStep('start'); setXOpen(false); if (!edit && (SP_KINDS.some(([, l]) => l === name) || DEBT_KINDS.some((k) => L(k.label) === name))) setName(''); }, [kind]); // eslint-disable-line react-hooks/exhaustive-deps
  const acDots = (all: string[]) => dotsOf(all, acStep);
  const acNext = (to: string) => () => { if (kind !== 'debt' || miss.checkOnly(['monthly', 'rate', 'euribor', 'low', 'end', 'term'])) setAcStep(to); };
  const acSum = (rows: Array<[string, ReactNode]>) => <div className="eff-sum ac">
    <div className="eff-top"><span className="ic">{debt ? '💳' : '👛'}</span><b>{name || (debt ? L('Dívida') : L('Conta'))}</b><button type="button" onClick={() => setAcStep('start')}><Ic d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" size={13} />{L('Alterar')}</button></div>
    <div className="eff-grid">{rows.map(([k, v], i) => <span key={k} style={{ '--i': i } as CSSProperties}><small>{k}</small><b>{v}</b></span>)}</div>
  </div>;
  const acWizard = acOn && !xOpen && <div className="acw" key={kind + acStep}>
    {kind === 'spending' ? <>
      {acDots(['start', 'bal', 'form'])}
      {acStep === 'start' && <>
        <p className="efw-q">{L('Que conta é esta?')}<small>{L('Escreve o nome. Os tipos em baixo são só sugestões.')}</small></p>
        <div className="svw-kinds">{SP_KINDS.map(([e, l], i) => <button key={l} type="button" style={{ '--i': i } as CSSProperties} className={name === l ? 'on' : ''} onClick={() => setName(l)}><span>{e}</span>{l}</button>)}</div>
        <div className="svw-in"><input value={name} onChange={(e) => setName(e.target.value)} placeholder={L('Nome da conta')} aria-label={L('Nome da conta')} /><button type="button" onClick={() => miss.checkOnly(['name']) && setAcStep('bal')}>{L('Continuar')}<Ic d="M5 12h14M13 6l6 6-6 6" size={15} /></button></div>
      </>}
      {acStep === 'bal' && <>
        <p className="efw-q c">{L('Quanto tens nesta conta hoje?')}<small>{L('Vê no banco ou na carteira. Podes acertar depois.')}</small></p>
        <AmountField bare value={bal} onChange={setBal} currency={cur} label={L('Saldo inicial')} cls={miss.cls('bal')} autoFocus />
        <button type="button" className="tx-addbtn" onClick={acNext('form')}>{L('Continuar')}<Ic d="M5 12h14M13 6l6 6-6 6" size={16} /></button>
        <button type="button" className="efw-back" onClick={() => setAcStep('start')}><Ic d="M15 18l-6-6 6-6" size={14} />{L('Voltar')}</button>
      </>}
      {acStep === 'form' && <div className="eff">
        {acSum([[L('Saldo inicial'), money(start)], [L('Tipo'), L('Gastos')]])}
        <p className="efw-q c">{L('Últimos detalhes')}</p>
        <div className={'dpl k-' + kind}>{optCards}</div>
        <button type="button" className="tx-addbtn" disabled={busy} onClick={() => { if (miss.checkOnly(['name'])) create(); }}>{L('Criar conta')}</button>
      </div>}
    </> : <>
      {acDots(['start', 'owed', 'plan', 'form'])}
      {acStep === 'start' && <>
        <p className="efw-q">{L('Como se chama esta dívida?')}<small>{L('Escolhe um tipo para sugerirmos os juros, ou escreve só o nome.')}</small></p>
        <div className="acw-debt">{DEBT_KINDS.filter((k) => k.id !== 'other').map((k, i) => <button key={k.id} type="button" style={{ '--i': i } as CSSProperties} className={dKind === k.id ? 'on' : ''} onClick={() => pickDebtKind(k.id)}><span className="ic"><Ic d={k.icon} size={20} /></span><b>{L(k.label)}</b></button>)}</div>
        <div className="svw-in"><input value={name} onChange={(e) => setName(e.target.value)} placeholder={L('Nome da dívida')} aria-label={L('Nome da conta')} /><button type="button" onClick={() => miss.checkOnly(['name']) && setAcStep('owed')}>{L('Continuar')}<Ic d="M5 12h14M13 6l6 6-6 6" size={15} /></button></div>
      </>}
      {acStep === 'owed' && <>
        <p className="efw-q c">{L('Quanto deves hoje?')}<small>{L('O valor em falta, como aparece no banco.')}</small></p>
        <AmountField bare kind="expense" value={bal} onChange={setBal} currency={cur} label={L('Quanto deves')} cls={miss.cls('bal')} autoFocus />
        {kindPick && dk && dk.id !== 'other' && <p className="dk-tip"><Ic d="M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20zM12 16v-4M12 8h.01" size={13} /><span>{dk.rate ? fill(L('Num {k} os juros costumam andar entre {a}% e {b}% por ano. Confirma no teu contrato para as contas saírem certas.'), { k: L(dk.label).toLowerCase(), a: String(dk.rate[0]).replace('.', ','), b: String(dk.rate[1]).replace('.', ',') }) : L('Normalmente não tem juros: basta dizeres quanto deves e quanto vais pagando.')}</span></p>}
        <button type="button" className="tx-addbtn" onClick={() => { if (miss.checkOnly(['bal'])) setAcStep('plan'); }}>{L('Continuar')}<Ic d="M5 12h14M13 6l6 6-6 6" size={16} /></button>
        <button type="button" className="efw-back" onClick={() => setAcStep('start')}><Ic d="M15 18l-6-6 6-6" size={14} />{L('Voltar')}</button>
      </>}
      {acStep === 'plan' && <>
        <p className="efw-q c">{L('Como estás a pagar?')}<small>{L('Prestação, juros e quando acaba. Se não souberes tudo, deixa desligado.')}</small></p>
        {debtPlanSec}
        <button type="button" className="tx-addbtn" onClick={acNext('form')}>{L('Continuar')}<Ic d="M5 12h14M13 6l6 6-6 6" size={16} /></button>
        <button type="button" className="efw-back" onClick={() => setAcStep('owed')}><Ic d="M15 18l-6-6 6-6" size={14} />{L('Voltar')}</button>
      </>}
      {acStep === 'form' && <div className="eff">
        {acSum([[L('Deves'), <span className="neg">{money(start)}</span>], [L('Pagas por mês'), hasMonthly && m > 0 ? money(m) : '—'], ...(r > 0 ? [[L('Juros'), `${String(r).replace('.', ',')}%`] as [string, ReactNode]] : []), ...(po ? [[L('Acabas em'), <span className="cap">{endText(po.months)}</span>] as [string, ReactNode]] : [])])}
        {afterSum}
        <p className="hw-q">{howQ}</p>
        <HowCards value={how} onChange={pickHow} options={howOpts} />
        <button type="button" className="tx-addbtn" disabled={busy} onClick={goCreate}>{how === 'transfer' ? <>{L('Continuar')}<Ic d="M5 12h14M13 6l6 6-6 6" size={16} /></> : L('Criar conta')}</button>
      </div>}
    </>}
  </div>;
  const editHead = edit && <div className={'ace-head ' + kind + (emergency || edit.acc.name.match(/fundo de emerg|emergency fund/i) ? ' ef' : '')}>
    <span className="ic">{debt ? '💳' : kind === 'savings' ? (emergency || /fundo de emerg|emergency fund/i.test(edit.acc.name) ? '🛟' : '🐷') : '👛'}</span>
    <span className="tx"><small>{debt ? L('Dívida') : emergency || isEmergencyAcc(edit.acc) ? L('Fundo de emergência') : kind === 'savings' ? L('Poupança') : L('Gastos')}</small><b>{name || edit.acc.name}</b></span>
  </div>;
  // "Voltar" do topo: volta ao passo anterior (pelo caminho que a pessoa fez); no 1.º passo fecha
  const hist = useRef<Array<{ e: typeof efStep; s: typeof svStep; a: string; x: boolean }>>([]), popping = useRef(false);
  useEffect(() => { if (popping.current) { popping.current = false; return; } hist.current.push({ e: efStep, s: svStep, a: acStep, x: xOpen }); }, [efStep, svStep, acStep, xOpen]);
  // 1.º passo do percurso: só aqui aparecem os botões do tipo de conta
  const atFirst = !xOpen && (svEmergency ? efStep === 'ask' : svOn ? svStep === 'what' : acOn ? acStep === 'start' : true);
  const goBack = () => {
    // no 1.º passo do percurso, "Voltar" fecha a janela e volta à página onde estavas
    const first = atFirst;
    if (first || hist.current.length < 2) { onClose(); return; }
    hist.current.pop(); const p = hist.current[hist.current.length - 1];
    popping.current = true; setEfStep(p.e); setSvStep(p.s); setAcStep(p.a); setXOpen(p.x);
  };
  // ── Alterar conta: cartão compacto + opções em cartões (como "Alterar meta")
  const [renaming, setRenaming] = useState(false), [nameBefore, setNameBefore] = useState('');
  const isEf = !!edit && (emergency || isEmergencyAcc(edit.acc) || /fundo de emerg|emergency fund/i.test(edit.acc.name));
  const heroIc = debt ? '💳' : kind === 'savings' ? (isEf ? '🛟' : '🐷') : '👛';
  const heroLbl = debt ? L('Dívida') : isEf ? L('Fundo de emergência') : kind === 'savings' ? L('Poupança') : L('Gastos');
  const absBal = Math.abs(start), tgtC = !debt && hasTarget ? cents(target) : 0, startC = was.plan?.startCents ?? 0;
  const pctE = debt ? (startC > 0 ? Math.max(0, Math.min(100, Math.round((1 - absBal / startC) * 100))) : -1) : tgtC > 0 ? Math.max(0, Math.min(100, Math.round((start / tgtC) * 100))) : -1;
  const anyOpen = recOn; // só os cartões que se podem abrir/fechar; o plano (valor por mês, juros, data final, objetivo) define-se ao criar
  const nums: Array<[string, string, string]> = debt
    ? [[L('Deves agora'), money(absBal), 'bad'], m > 0 ? [L('Pagas por mês'), money(m), 'warn'] : [L('Falta pagar'), money(absBal), 'warn']]
    : kind === 'savings'
      ? [[L('Tens agora'), money(start), 'good'], ...(tgtC > 0 ? [[L('Falta para o objetivo'), start >= tgtC ? '✓' : money(tgtC - start), start >= tgtC ? 'good' : 'warn'] as [string, string, string]] : [])]
      : [[L('Saldo'), money(start), start < 0 ? 'bad' : 'good']];
  const editLayout = edit && <div className={'apk-edit' + (anyOpen ? ' open' : '')}>
    {!anyOpen ? <div className={'lim-hero ' + kind}>
      <div className="lim-hero-top"><span className="gl-eic" aria-hidden="true">{heroIc}</span><span className="lim-t"><small>{heroLbl}</small>{renaming
        ? <span className="gl-rename"><input autoFocus value={name} onChange={(x) => setName(x.target.value)} onKeyDown={(x) => { if (x.key === 'Enter' && name.trim()) setRenaming(false); if (x.key === 'Escape') { setName(nameBefore); setRenaming(false); } }} maxLength={60} aria-label={L('Nome da conta')} placeholder={L('Nome da conta')} /><button type="button" className="ok" disabled={!name.trim()} onClick={() => setRenaming(false)} aria-label={L('Confirmar nome')}><Ic d="M20 6 9 17l-5-5" size={15} /></button></span>
        : <span className="gl-name"><b>{name || edit.acc.name}</b><button type="button" className="pen" onClick={() => { setNameBefore(name); setRenaming(true); }} aria-label={L('Editar nome')}><Ic d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" size={14} /></button></span>}</span>{pctE >= 0 && <em>{fill(debt ? L('{p}% pago') : L('{p}% feito'), { p: String(pctE) })}</em>}</div>
      {pctE >= 0 && <div className="lim-bar" aria-hidden="true"><i style={{ width: pctE + '%' }} /></div>}
      <div className="lim-nums" style={nums.length < 2 ? { gridTemplateColumns: '1fr' } : undefined}>{nums.map(([k, v, c]) => <div key={k} className={c}><small>{k}</small><b>{v}</b></div>)}</div>
    </div> : <div className="lim-mini"><span className="gl-eic" aria-hidden="true">{heroIc}</span><b>{name || edit.acc.name}</b><em>{money(debt ? absBal : start)}</em></div>}
    {kind === 'spending' && <><p className="hw-q lim-q">{amtLabel}</p>
    <AmountField bare signed value={bal} onChange={setBal} currency={cur} cls={miss.cls('bal')} /></>}
    <div className={'dpl k-' + kind + ' apk-edit-opts'}>
      {trackCard}
      {plan && dpCard(6, 'M7 7h12l-3-3M17 17H5l3 3', debt ? L('Abater todos os meses sozinho?') : L('Juntar todos os meses sozinho?'), recOn ? L('O dinheiro passa sozinho todos os meses') : rec0 ? L('Desligado: a transferência deixa de se repetir') : L('Passa sozinho da conta escolhida, todos os meses'), recOn, (v) => { setRecOn(v); if (v && !recAmt && monthly) setRecAmt(monthly); },
        <>
          <div className={'tx-rows' + miss.cls('recAmt')}>
            <AccountRow label={L('Da conta')} value={recFrom || src} options={sources.filter((a) => a.id !== edit.acc.id).map((a) => ({ id: a.id, name: a.name, sub: accKindLabel(a), right: money(balOf(a)) }))} onChange={setRecFrom} />
            <TextRow icon={FI.money} money label={L('Valor por mês')} value={recAmt} onChange={setRecAmt} placeholder={monthly || '0'} />
            <DateRow label={rec0 ? L('Próxima em') : L('A primeira em')} value={recDate} onChange={setRecDate} />
          </div>
          {cents(recAmt || monthly) > 0 && <p className="acc-recsum"><Ic d="M7 7h12l-3-3M17 17H5l3 3" size={15} /><span><Hl text={fill(L('Todos os meses, a partir de {d}, passam {m} de {a} para {n}.'), { d: new Date(recDate + 'T12:00:00').toLocaleDateString(s.language, { day: 'numeric', month: 'long' }), m: money(cents(recAmt || monthly)), a: accounts.find((x) => x.id === (recFrom || src))?.name ?? '', n: name.trim() || edit.acc.name })} /></span></p>}
        </>)}
      {kind === 'spending' && !edit.acc.isDefault && dpCard(7, mainIc, L('Tornar esta a conta principal?'), main ? L('As despesas e rendimentos novos vão para esta conta') : L('Podes mudar isto quando quiseres'), main, setMain, null)}
      {kind === 'spending' && edit.acc.isDefault && dpCard(7, mainIc, L('Esta é a tua conta principal'), L('As despesas e rendimentos novos vão para esta conta'), true, null, null)}
      {dpCard(8, 'M3 17l6-6 4 4 8-8M14 7h7v7', L('Contar para o património líquido?'), inNet ? L('O total do que tens menos o que deves inclui esta conta') : L('Fica de fora do total do que tens menos o que deves'), inNet, (v) => (debt && v ? setAskNet(true) : setInNet(v)), null)}
    </div>
    <button type="button" className="tx-addbtn" disabled={busy || !name.trim()} onClick={() => create()}>{L('Guardar')}</button>
  </div>;
  const partA = <>
    {editHead}
    <AmountField signed={!!edit} kind={debt && !edit ? 'expense' : undefined} value={bal} onChange={setBal} currency={cur} label={amtLabel} cls={miss.cls('bal')} autoFocus={PC_MOBILE && !edit} />
    {aboutSec}
    {efSec}
    {planSec}
  </>;
  const partB = <>
    {trackSec}
    {howSec}
    {optSec}
  </>;
  return (
    <BottomSheet title={firstAcc ? L('Primeiro, cria a tua conta') : edit ? L('Alterar conta') : svEmergency && !emergency ? L('Nova poupança') : emergency ? L('Novo fundo de emergência') : L('Nova conta')} onClose={onClose} onBack={edit ? undefined : goBack}>
      <div className={'acc-form' + (firstAcc ? ' fa-form' : '')}>
        {miss.note}
        {firstAcc && <ul className="fa-points">
          <li style={{ '--i': 0 } as CSSProperties}><i aria-hidden="true">🔗</i><span>{L('As despesas que registares ficam ligadas a esta conta.')}</span></li>
          <li style={{ '--i': 1 } as CSSProperties}><i aria-hidden="true">🛡️</i><span>{L('É só para te organizares: a app não se liga ao teu banco nem mexe no teu dinheiro.')}</span></li>
          <li style={{ '--i': 2 } as CSSProperties}><i aria-hidden="true">✏️</i><span>{L('Podes mudar o nome e o saldo quando quiseres.')}</span></li>
        </ul>}
        {!edit && !preset && !firstAcc && atFirst && <div className="tx-seg acc-kind"><Seg value={kind} onChange={(k) => pickKind(k as Account['type'])} label={L('Tipo de conta')} options={[{ id: 'spending', label: L('Gastos') }, { id: 'savings', label: L('Poupança') }, { id: 'debt', label: L('Dívidas') }]} /></div>}
        {efWizard}
        {efFinal}
        {svWizard}
        {acWizard}
        {xferPane}
        {mob && !edit && plan ? (step === 1 ? <>
          {partA}
          {trackSec}
          {optSec}
          <button type="button" className="tx-addbtn hw-next" onClick={() => { if (miss.check()) setStep(2); }}>{L('Continuar')}<Ic d="M5 12h14M13 6l6 6-6 6" size={17} /></button>
        </> : <>
          <p className="hw-q">{howQ}</p>
          <HowCards value={how} onChange={setHow} options={howOpts} />
          {transferRows}
          <button type="button" className="tx-addbtn" disabled={busy} onClick={() => create()}>{L('Criar conta')}</button>
          <button type="button" className="hw-back" onClick={() => setStep(1)}><Ic d="M19 12H5M11 18l-6-6 6-6" size={15} />{L('Voltar ao passo 1')}</button>
        </>) : edit ? editLayout : <>
          {partA}
          {partB}
          <button type="button" className="tx-addbtn" disabled={busy} onClick={() => create()}>{L('Criar conta')}</button>
        </>}
        <HandNudge open={handAsk} onKeep={() => setHandAsk(false)} onSwitch={() => { setHandAsk(false); setHow('transfer'); setXOpen(true); }} />
        {askNet && createPortal(<div className="spi-back nsv-back" onMouseDown={(e2) => { if (e2.target === e2.currentTarget) setAskNet(false); }}>
          <section className="spi-card nsv-card" role="dialog" aria-modal="true" aria-label={L('Contar para o património líquido?')}>
            <span className="nsv-ic warn" aria-hidden="true"><Ic d="M3 17l6-6 4 4 8-8M14 7h7v7" size={26} /></span>
            <h2>{L('Contar esta dívida no património líquido?')}</h2>
            <p>{L('O património líquido é o que tens menos o que deves. Se contares esta dívida, o total desce e pode ficar negativo.')}{start > 0 ? <> {L('Neste caso desce')} <b className="fx-neg">{money(start)}</b>.</> : null} {L('As contas de dívida servem para acompanhares o que estás a abater.')}</p>
            <div className="nsv-acts"><button type="button" className="gl-act" onClick={() => { setInNet(false); setAskNet(false); }}>{L('Não contar')}</button><button type="button" className="gl-act ok" onClick={() => { setInNet(true); setAskNet(false); }}>{L('Sim, contar')}</button></div>
          </section></div>, document.body)}
        {askBal && createPortal(<div className="spi-back nsv-back" onMouseDown={(e2) => { if (e2.target === e2.currentTarget) setAskBal(false); }}>
          <section className="spi-card nsv-card" role="dialog" aria-modal="true" aria-label={L('Confirmar saldo inicial')}>
            <span className="nsv-ic warn" aria-hidden="true"><Ic d="M12 8v5M12 16h.01M12 3l9 16H3z" size={26} /></span>
            <h2>{L('Começar esta conta com')} <span className="nsv-val">{money(start)}</span>?</h2>
            <p>{L('O saldo inicial é o dinheiro que já está nesta conta hoje.')}{kind === 'savings' ? ' ' + L('Se querias dizer quanto queres juntar, usa "Juntar até um valor".') : ''}</p>
            <div className="nsv-acts"><button type="button" className="gl-act" onClick={() => setAskBal(false)}>{L('Corrigir')}</button><button type="button" className="gl-act ok" onClick={() => { setAskBal(false); setBalOk(true); create(false, true); }}>{fill(L('Sim, já tenho {m}'), { m: money(start) })}</button></div>
          </section></div>, document.body)}
        {askSave && createPortal(<div className="spi-back nsv-back" onMouseDown={(e2) => { if (e2.target === e2.currentTarget && !busy) setAskSave(false); }}>
          <section className="spi-card nsv-card" role="dialog" aria-modal="true" aria-label={L('Criamos também a tua conta de poupança')}>
            <span className="nsv-ic" aria-hidden="true"><Ic d="M19 7h-1V5a3 3 0 0 0-6 0v2H5v13h14zM14 5a1 1 0 0 1 2 0v2h-2z" size={26} /></span>
            <h2>{L('Criamos também a tua conta de poupança')}</h2>
            <p>{L('Disseste que queres poupar')} <span className="nsv-val">{money(cents(saveAmt))}</span> {L('por mês.')}</p>
            <ul className="nsv-why">
              <li style={{ '--i': 0 } as CSSProperties}><span><Ic d="M3 17l6-6 4 4 8-8M14 7h7v7" size={15} /></span>{L('Vês quanto já juntaste, mês a mês')}</li>
              <li style={{ '--i': 1 } as CSSProperties}><span><Ic d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z" size={15} /></span>{L('Não gastas sem querer o que é para poupar')}</li>
              <li style={{ '--i': 2 } as CSSProperties}><span><Ic d="M7 7h12l-3-3M17 17H5l3 3" size={15} /></span>{L('Pode encher-se sozinha todos os meses')}</li>
            </ul>
            <b className="nsv-q">{L('Como queres juntar?')}</b>
            <div className="nsv-opts">
              <button type="button" className={saveHow === 'transfer' ? 'on' : ''} onClick={() => setSaveHow('transfer')}><Ic d="M7 7h12l-3-3M17 17H5l3 3" size={20} /><span><b>{L('Transferir de outra conta')}</b><small>{L('O dinheiro passa sozinho, por exemplo da conta de gastos')}</small></span></button>
              <button type="button" className={saveHow === 'hand' ? 'on' : ''} onClick={() => setSaveHow('hand')}><Ic d="M12 5v14M5 12h14" size={20} /><span><b>{L('Registar à mão')}</b><small>{L('Vais registando quando puseres dinheiro de lado')}</small></span></button>
            </div>
            {saveHow === 'transfer' && <div className="tx-rows nsv-rows">
              <AccountRow label={L('Da conta')} value={sFrom} options={[{ id: 'new', name: name.trim() || L('Esta conta nova'), sub: L('A conta que estás a criar'), right: money(start) }, ...sources.map((a) => ({ id: a.id, name: a.name, sub: accKindLabel(a), right: money(balOf(a)) }))]} onChange={setSFrom} />
              <TextRow icon={FI.money} money label={L('Valor a transferir')} value={sAmt} onChange={setSAmt} placeholder="0" />
              <SwitchRow icon={FI.month} label={L('Repetir todos os meses')} on={sRep} onChange={setSRep} />
              <DateRow label={sRep ? L('A primeira em') : L('Data')} value={sDate} onChange={setSDate} />
            </div>}
            <div className="nsv-acts"><button type="button" className="gl-act" disabled={busy} onClick={() => { setAskSave(false); setSkipSave(true); create(true, true); }}>{L('Só a conta de gastos')}</button><button type="button" className="gl-act ok" disabled={busy} onClick={() => create(false, true)}><Ic d="M20 6 9 17l-5-5" size={16} />{L('Criar as duas contas')}</button></div>
          </section></div>, document.body)}
        {edit?.onDelete && <button type="button" className="gx-rm lm-del" onClick={edit.onDelete}>{L('Apagar conta')}</button>}
      </div>
    </BottomSheet>
  );
}
