// Página de uma dívida: sugestões para acabar mais depressa (com base nos gastos da pessoa), simulador e pagamentos feitos.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { db } from '../db/app-db';
import type { Account, Category, Goal, Transaction, Transfer, Recurring } from '../db/database';
import { removeTransfer, updateAccount } from '../core/accounts';
import { budget, fitOf, options, simulate, usualPayment, type Budget, type Effect, type Fit } from '../core/debtBoost';
import { reservedByAccount } from '../core/goalReserve';
import { debtRoom, type DebtRoom } from '../core/monthFree';
import { loadPlanInput } from '../core/planningData';
import type { PlanInput } from '../core/planning';
import { joinDesc, payoff, splitDesc } from '../core/debtPlan';
import { refreshVariableDebts } from '../core/euribor';
import { todayISO } from '../core/dates';
import { duration, endDate, fill } from '../ui/AccountPlan';
import { appConfirm } from '../ui/confirm';
import { CountMoney } from '../ui/CountMoney';
import { CountText } from '../ui/CountText';
import { SwitchRow } from '../ui/formFields';
import { CatIcon, catLabel, Ic, ICON } from '../ui/fx';
import { openTxForm } from '../ui/TxForm';
import { useIsMobile } from '../ui/useIsMobile';
import { L } from '../i18n/phrases';
import { centsToInput } from '../core/moneyInput';
import { parseMoneyToCents } from '../core/money';
import { moneyIn } from '../ui/formFields';

/** Transferências e entradas que serviram para abater uma dívida (ou juntar numa poupança). */
export function accountPayments(a: Account, transfers: Transfer[], txs: Transaction[]): Array<{ id: string; date: string; cents: number; from: string | null; note: string }> {
  return [
    ...transfers.filter((t) => t.deletedAt === null && t.toAccountId === a.id).map((t) => ({ id: t.id, date: t.date, cents: t.amountCents, from: t.fromAccountId, note: t.note })),
    ...txs.filter((t) => t.deletedAt === null && t.accountId === a.id && t.type === 'income').map((t) => ({ id: t.id, date: t.date, cents: t.amountCents, from: null, note: t.description })),
  ].sort((x, y) => y.date.localeCompare(x.date));
}

/** Apaga um pagamento da lista: transferência (e a despesa ligada) ou entrada direta na conta. */
export async function removePayment(id: string): Promise<void> {
  if (await db.transfers.get(id)) { await removeTransfer(db, id); return; }
  const now = new Date().toISOString();
  await db.transactions.update(id, { deletedAt: now, updatedAt: now });
}

/** Linhas no mesmo formato das transações (agrupadas por dia). */
export function DayRows<T extends { id: string; date: string }>({ rows, lang, render }: { rows: T[]; lang: string; render: (r: T) => ReactNode }) {
  const days: Array<[string, T[]]> = [];
  for (const r of rows) { const last = days[days.length - 1]; if (last && last[0] === r.date) last[1].push(r); else days.push([r.date, [r]]); }
  return <>{days.map(([day, rs]) => (
    <div key={day} className="sh-day">
      <div className="sh-dayhead"><b>{new Date(day + 'T12:00:00').toLocaleDateString(lang, { weekday: 'short', day: 'numeric', month: 'short', year: day.slice(0, 4) === String(new Date().getFullYear()) ? undefined : 'numeric' })}</b></div>
      {rs.map(render)}
    </div>
  ))}</>;
}

/** Cabeçalho de uma caixa com o "Ver mais" no canto. */
export function SecHead({ title, more }: { title: string; more?: ReactNode }) {
  return <div className="mv-card-head gl-head"><h2>{title}</h2>{more}</div>;
}

export function PaymentList({ a, transfers, txs, accounts, money, lang, short = 3, onDelete }: { a: Account; transfers: Transfer[]; txs: Transaction[]; accounts: Account[]; money: (c: number) => string; lang: string; short?: number; onDelete?: (id: string) => Promise<void> }) {
  const list = accountPayments(a, transfers, txs), debt = a.type === 'debt';
  if (!list.length) {
    // vazio: pergunta se a pessoa quer pôr já dinheiro (ou registar um pagamento), em vez de uma frase solta
    const add = () => openTxForm(debt || a.type === 'savings' ? { type: 'expense', toAccount: a.id } : { type: 'income', accountId: a.id });
    return <div className={'pay-empty' + (debt ? ' debt' : '')}>
      <span className="pay-empty-ic" aria-hidden="true"><i /><i /><i /><Ic d={debt ? 'M3 10 12 3l9 7M5 10v10h14V10M10 20v-6h4v6' : 'M12 3v18M17 7H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6'} size={22} /></span>
      <span className="pay-empty-t"><b>{debt ? L('Ainda não abateste nada nesta dívida') : L('Ainda não entrou dinheiro aqui')}</b>
        <small>{debt ? L('Queres registar já um pagamento?') : a.type === 'savings' ? L('Queres pôr já algum dinheiro de lado nesta conta?') : L('Queres adicionar já o dinheiro que recebeste?')}</small></span>
      <button type="button" className="pay-empty-go" onClick={add}><Ic d="M12 5v14M5 12h14" size={15} />{debt ? L('Registar pagamento') : L('Adicionar dinheiro')}</button>
    </div>;
  }
  return (
    <DayRows rows={list.slice(0, short)} lang={lang} render={(p) => (
      <div key={p.id} className="sh-tx gl-tx">
        <span className={'gl-txic ' + (debt ? 'debt' : 'in')}><Ic d={debt ? ICON.payIn : ICON.coins} size={17} /></span>
        <span className="sh-tx-main"><b>{p.note || (debt ? L('Pagamento da dívida') : L('Transferência para a poupança'))}</b><small>{p.from ? `${accounts.find((x) => x.id === p.from)?.name ?? ''} → ${a.name}` : a.name}</small></span>
        <b className="fx-pos">+{money(p.cents)}</b>
        {onDelete && <button type="button" className="gl-x gl-trash" onClick={async () => { if (await appConfirm(fill(debt ? L('Apagar este pagamento de {m}? O dinheiro volta para a conta de onde saiu.') : L('Apagar esta transferência de {m}? O dinheiro volta para a conta de onde saiu.'), { m: money(p.cents) }), { danger: true })) await onDelete(p.id); }} aria-label={L('Apagar')}><Ic d={ICON.trash2} size={16} /></button>}
      </div>
    )} />
  );
}

/** Caixa "Pagamentos feitos" / "Dinheiro que entrou": lista como nas transações e "Ver mais" para as Transações só desta conta. */
export function PaySection({ title, a, transfers, txs, accounts, money, lang, short = 4, inner, onDelete }: { title: string; a: Account; transfers: Transfer[]; txs: Transaction[]; accounts: Account[]; money: (c: number) => string; lang: string; short?: number; inner?: boolean; onDelete?: (id: string) => Promise<void> }) {
  const n = accountPayments(a, transfers, txs).length;
  const body = <>
    <SecHead title={title} more={n > 0 && <Link className="gl-seemore" to={`/transacoes?conta=${a.id}`}>{L('Ver mais')}{n > short ? ` (${n})` : ''}<Ic d="M9 6l6 6-6 6" size={15} /></Link>} />
    <PaymentList a={a} transfers={transfers} txs={txs} accounts={accounts} money={money} lang={lang} short={short} onDelete={onDelete} />
  </>;
  return inner ? <div className="db-inbox">{body}</div> : <section className="mv-card gl-sec">{body}</section>;
}

/** Ícone próprio das metas (alvo). */
export const GOAL_TX_IC = 'M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8zM12 12h.01';

/** Caixa "Dinheiro reservado" de uma meta: mesmo formato dos pagamentos/entradas, a partir de `goal.contributions`. */
export function ReserveSection({ goal, accounts, money, lang, short = 4, onAdd, onDelete }: { goal: Goal; accounts: Account[]; money: (c: number) => string; lang: string; short?: number; onAdd: () => void; onDelete: (idx: number, cents: number) => Promise<void> }) {
  const list = (goal.contributions ?? []).map((c, idx) => ({ ...c, idx, id: String(idx) })).sort((x, y) => y.date.localeCompare(x.date) || y.idx - x.idx), n = list.length;
  return <section className="mv-card gl-sec">
    <SecHead title={L('Dinheiro reservado')} more={n > 0 && <Link className="gl-seemore" to="/transacoes">{L('Ver mais')}{n > short ? ` (${n})` : ''}<Ic d="M9 6l6 6-6 6" size={15} /></Link>} />
    {!n ? <div className="pay-empty">
      <span className="pay-empty-ic" aria-hidden="true"><i /><i /><i /><Ic d={GOAL_TX_IC} size={22} /></span>
      <span className="pay-empty-t"><b>{L('Ainda não reservaste nada para esta meta')}</b><small>{L('Queres reservar já algum dinheiro?')}</small></span>
      <button type="button" className="pay-empty-go" onClick={onAdd}><Ic d="M12 5v14M5 12h14" size={15} />{L('Reservar dinheiro')}</button>
    </div> : <DayRows rows={list.slice(0, short)} lang={lang} render={(c) => {
      const out = c.cents < 0, accName = c.accountId ? accounts.find((x) => x.id === c.accountId)?.name : '';
      return <div key={c.id} className="sh-tx gl-tx">
        <span className={'gl-txic goal' + (out ? ' out' : '')}><Ic d={out ? ICON.takeOut : GOAL_TX_IC} size={17} /></span>
        <span className="sh-tx-main"><b>{c.note || (out ? L('Tirado da meta') : L('Reservado para a meta'))}</b><small>{out ? `${goal.name} → ${accName || L('Conta')}` : `${accName || L('Conta')} → ${goal.name}`}</small></span>
        <b className={out ? 'fx-neg' : 'fx-pos'}>{out ? '−' : '+'}{money(Math.abs(c.cents))}</b>
        <button type="button" className="gl-x gl-trash" onClick={() => onDelete(c.idx, c.cents)} aria-label={L('Apagar')}><Ic d={ICON.trash2} size={16} /></button>
      </div>;
    }} />}
  </section>;
}

type Part = 'spend' | 'debt' | 'save' | 'free';
const PART_IC: Record<Part, string> = {
  spend: 'M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4zM3 6h18M16 10a4 4 0 0 1-8 0',
  debt: 'M3 10 12 3l9 7M5 10v10h14V10M10 20v-6h4v6',
  save: 'M19 7a3 3 0 0 0-3-2H9a6 6 0 0 0-6 6c0 2 1 3.5 2 4.5V19h3v-2h5v2h3v-3a6 6 0 0 0 2-3h2V9h-2z',
  free: 'M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z',
};
const BOLT = 'M13 2 4 14h7l-1 8 9-12h-7z', SLIDERS = 'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6';
const COIN = 'M12 3v18M17 7H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6';

/** "O teu mês normal": barra com o que entra e para onde vai; toca numa parte para ver de onde vem o valor. */
function MonthFlow({ b, room, base, money, cats }: { b: Budget; room: DebtRoom; base: number; money: (c: number) => string; cats: Category[] }) {
  const { t } = useTranslation();
  const [sel, setSel] = useState<Part>('free');
  const parts: Array<{ id: Part; label: string; cents: number }> = [
    { id: 'spend', label: L('Despesas'), cents: b.spendCents },
    { id: 'debt', label: L('Dívidas'), cents: b.debtCents },
    { id: 'save', label: L('Poupanças e metas'), cents: b.saveCents },
    { id: 'free', label: L('Sobra'), cents: b.freeCents },
  ];
  const total = Math.max(1, b.incomeCents, parts.reduce((a, p) => a + p.cents, 0));
  const pct = (c: number) => Math.round((c / Math.max(1, b.incomeCents)) * 100);
  const top = b.topCats.map((x) => ({ ...x, c: cats.find((k) => k.id === x.categoryId) })), topMax = Math.max(1, ...top.map((x) => x.cents));
  return (
    <div className="dbx-month">
      <div className="dbx-inc"><span className="dbx-inc-ic"><Ic d="M12 19V5M5 12l7-7 7 7" size={15} /></span><small>{L('Recebes num mês normal')}</small><b><CountMoney cents={b.incomeCents} money={money} /></b>
        <span className="dbx-xtra on dbx-salonly" title={L('Um aumento da prestação é para todos os meses: só conta o salário')}><Ic d="M3 7h18v12H3zM3 11h18M7 15h3" size={12} />{L('Só o salário')}</span>
      </div>
      <div className="dbx-bar" role="tablist" aria-label={L('Para onde vai o teu dinheiro')}>
        {parts.map((p, i) => p.cents > 0 && <button key={p.id} type="button" role="tab" aria-selected={sel === p.id} className={'p-' + p.id + (sel === p.id ? ' on' : '')} style={{ width: `${(p.cents / total) * 100}%`, '--i': i } as CSSProperties} onClick={() => setSel(p.id)} aria-label={p.label} />)}
      </div>
      <div className="dbx-legend">
        {parts.map((p, i) => <button key={p.id} type="button" className={'p-' + p.id + (sel === p.id ? ' on' : '')} style={{ '--i': i } as CSSProperties} onClick={() => setSel(p.id)} aria-pressed={sel === p.id}>
          <span className="dbx-lic"><Ic d={PART_IC[p.id]} size={14} /></span><small>{p.label}</small><b>{money(p.cents)}</b><em>{pct(p.cents)}%</em>
        </button>)}
      </div>
      <div className={'dbx-detail p-' + sel} key={sel} aria-live="polite">
        {sel === 'spend' && <>
          <p>{L('Contas fixas do próximo mês, a parte do mês das despesas anuais (IUC, seguros…) e o dia a dia (média dos últimos meses, sem gastos pontuais). É o mesmo cálculo do Planeamento.')}</p>
          {top.length > 0 && <ul className="dbx-cats">{top.map((x, i) => <li key={x.categoryId} style={{ '--i': i } as CSSProperties}>
            <CatIcon cat={x.c ?? {}} size={26} /><span>{x.c ? catLabel(t, x.c) : L('Outros')}</span><i><em style={{ width: `${(x.cents / topMax) * 100}%` }} /></i><b>{money(x.cents)}</b>
          </li>)}</ul>}
        </>}
        {sel === 'debt' && <p>{fill(L('Prestações das tuas dívidas por mês, já com os {m} que pagas nesta.'), { m: money(base) })}</p>}
        {sel === 'save' && <p>{L('O que juntas (ou combinaste juntar) em poupanças e metas. Fica guardado de parte: as sugestões nunca usam este dinheiro.')}</p>}
        {sel === 'free' && <div className="dbx-free">
          <div className="dbx-free-nums">
            <div><small>{L('Sobra-te por mês')}</small><b>≈ {money(b.freeCents)}</b><em className="dbx-lines"><span>{L('depois de despesas,')}</span><span>{L('dívidas e poupanças')}</span></em></div>
            <div className="use"><small>{L('As sugestões usam até')}</small><b>{money(b.extraCents)}</b><em className="dbx-lines"><span><b className="pct">{Math.round(room.capPct * 100)}%</b> {L('do que sobra')}</span></em></div>
          </div>
          <div className="dbx-free-bar" aria-hidden="true"><i style={{ width: `${b.freeCents > 0 ? Math.min(100, (b.extraCents / b.freeCents) * 100) : 0}%` }}><span>{L('para a dívida')}</span></i><span>{L('fica de folga')}</span></div>
          <p><Ic d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z" size={14} />{fill(L('O resto ({m}) fica sempre contigo, para imprevistos.'), { m: money(Math.max(0, b.freeCents - b.extraCents)) })}</p>
          {room.tight.tight === 1 && <p className="dbx-warn"><Ic d="M12 8v5M12 16h.01M12 3l9 16H3z" size={14} />{fill(L('Em 1 dos últimos {t} meses gastaste mais do que recebeste. Por cautela, as sugestões usam só 30% do que sobra.'), { t: String(room.tight.checked) })}</p>}
          {room.tight.tight >= 2 && <p className="dbx-warn"><Ic d="M12 8v5M12 16h.01M12 3l9 16H3z" size={14} />{fill(L('Em {n} dos últimos {t} meses gastaste mais do que recebeste. Por cautela, não sugerimos pagar mais por agora.'), { n: String(room.tight.tight), t: String(room.tight.checked) })}</p>}
          {room.extrasCents > 0 && <p><Ic d="M3 7h18v12H3zM3 11h18M7 15h3" size={14} />{fill(L('Contamos só com o salário, porque um aumento é para todos os meses. Os teus extras (cerca de {m}/mês) não entram aqui; no Planeamento, com extras, ficam livres {f}.'), { m: money(room.extrasCents), f: money(room.freeAllCents) })}</p>}
        </div>}
      </div>
    </div>
  );
}

/** Explicação ligada à caixa "Fica para poupar por mês": as contas que levam ao valor. */
function MathBox({ b, extra, cap, money }: { b: Budget; extra: number; cap: number; money: (c: number) => string }) {
  const rows: Array<[string, number]> = [
    [L('Salário num mês normal'), b.incomeCents],
    [L('Contas fixas e dia a dia'), -b.spendCents],
    [L('Dívidas (com a prestação de hoje)'), -b.debtCents],
    [L('Poupanças e metas'), -b.saveCents],
  ];
  return (
    <div className="dbx-math">
      <small>{L('Como chegámos a este valor')}</small>
      {rows.map(([l, c], i) => <p key={l} className={c >= 0 ? 'in' : 'out'} style={{ '--i': i } as CSSProperties}><span>{l}</span><b>{c >= 0 ? '+' : '−'}{money(Math.abs(c))}</b></p>)}
      <p className="sum" style={{ '--i': 4 } as CSSProperties}><span>{L('Livre por mês (como no Planeamento)')}</span><b>{money(b.freeCents)}</b></p>
      <p className="out" style={{ '--i': 5 } as CSSProperties}><span>{L('A mais nesta dívida')}</span><b>−{money(extra)}</b></p>
      <p className="total" style={{ '--i': 6 } as CSSProperties}><span>{L('Fica para poupar por mês')}</span><b>{money(Math.max(0, b.freeCents - extra))}</b></p>
      <em>{fill(L('É o mesmo cálculo do Planeamento, só com o salário. As sugestões usam no máximo {p}% do que sobra.'), { p: String(Math.round(cap * 100)) })}</em>
    </div>
  );
}

/** Taxa da dívida em "Mais informações": cartão com a taxa (fixa ou Euribor + spread); a Euribor atualiza-se sozinha (core/euribor.ts). */
function RateInfo({ a, reload }: { a: Account; reload: () => void }) {
  const { plan } = splitDesc(a.description), variable = plan?.rateKind === 'variable';
  useEffect(() => { if (variable) void refreshVariableDebts(db, todayISO()).then((n) => { if (n > 0) reload(); }); }, [a.id, variable]); // eslint-disable-line react-hooks/exhaustive-deps
  const isVar = variable && plan?.spread !== undefined && plan.indexRate !== undefined;
  if (!plan || (!isVar && !(plan.rate && plan.rate > 0))) return null; // sem juros: nada
  const pct = (n: number) => n.toLocaleString(lang0() || 'pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 3 }), rate = plan.rate ?? 0;
  const eu = Math.max(0, plan.indexRate ?? 0), sp = Math.max(0, plan.spread ?? 0), tot = eu + sp || 1, at = plan.indexAt;
  return <section className="mv-card rate-card" aria-label={L('Taxa de juro')}>
    <div className="rc-head">
      <span className="rc-ic" aria-hidden="true"><Ic d="M19 5L5 19M7 7h.01M17 17h.01" size={18} /></span>
      <div className="rc-main"><small>{L('Taxa de juro')}</small><b className="rc-num"><CountText text={`${pct(rate)}%`} /></b></div>
      <span className={'rc-badge' + (isVar ? ' var' : '')}>{isVar ? L('Variável') : L('Fixa')}</span>
    </div>
    {isVar && <>
      <div className="rc-bar" role="img" aria-label={`Euribor ${plan.index ?? 6}M ${pct(eu)}% + ${L('Spread')} ${pct(sp)}%`}><i className="e" style={{ flexGrow: eu / tot }} /><i className="s" style={{ flexGrow: sp / tot }} /></div>
      <div className="rc-leg"><span><i className="e" />{`Euribor ${plan.index ?? 6}M ${pct(eu)}%`}</span><span><i className="s" />{`${L('Spread')} ${pct(sp)}%`}</span></div>
      {at && <small className="rc-auto"><i className="rc-dot" />{fill(L('Média mensal do BCE, atualizada sozinha a {d}'), { d: new Date(at + 'T12:00:00').toLocaleDateString(lang0(), { day: 'numeric', month: 'short', year: 'numeric' }) })}</small>}
    </>}
  </section>;
}
const lang0 = () => document.documentElement.lang || undefined;

export function DebtBoost({ a, left, txs, accounts, transfers, balOf, money, lang, reload, goals = [] }: {
  a: Account; left: number; txs: Transaction[]; accounts: Account[]; transfers: Transfer[]; balOf: (a: Account) => number; money: (c: number) => string; lang: string; reload: () => void; goals?: Goal[];
}) {
  const { text, plan } = splitDesc(a.description), rate = plan?.rate ?? 0;
  const base = usualPayment(plan?.monthlyCents ?? 0, a.id, transfers);
  // dinheiro livre real: saldo menos reservas de metas normais (guardado na conta, não gastável)
  const resv = reservedByAccount(goals, accounts);
  const liquid = accounts.filter((x) => x.type !== 'debt').reduce((s, x) => s + Math.max(0, balOf(x) - (resv.get(x.id) ?? 0)), 0);
  const [inp, setInp] = useState<PlanInput | null>(null); // os mesmos dados do Planeamento
  useEffect(() => { loadPlanInput(db, undefined, false).then(setInp).catch(() => {}); }, [txs.length, transfers.length, a.description]);
  const [cats, setCats] = useState<Category[]>([]);
  const [recs, setRecs] = useState<Recurring[]>([]);
  useEffect(() => { db.recurrings.toArray().then(setRecs).catch(() => {}); }, []);
  useEffect(() => { db.categories.toArray().then((c) => setCats(c.filter((x) => x.deletedAt === null))).catch(() => {}); }, []);
  const [now, setNow] = useState(0), [per, setPer] = useState<number | null>(null), [ask, setAsk] = useState<{ cents: number; e: Effect } | null>(null);
  const simRef = useRef<HTMLElement>(null);
  // telemóvel: "Acabar mais depressa" e "Simulador" numa só caixa com separadores (como Resumo | Categorias | Calendário)
  const mob = useIsMobile(), [dtab, setDtab] = useState<'tips' | 'sim'>('tips');
  const dseg = mob && <div className="sh-seg dbx-seg" role="tablist" style={{ '--n': 2, '--i': dtab === 'tips' ? 0 : 1 } as CSSProperties}>
    <button type="button" role="tab" aria-selected={dtab === 'tips'} className={dtab === 'tips' ? 'on' : ''} onClick={() => setDtab('tips')}><Ic d={BOLT} size={14} />{L('Sugestões')}</button>
    <button type="button" role="tab" aria-selected={dtab === 'sim'} className={dtab === 'sim' ? 'on' : ''} onClick={() => setDtab('sim')}><Ic d={SLIDERS} size={14} />{L('Simulador')}</button>
  </div>;
  const optsRef = useRef<HTMLDivElement>(null), [optIdx, setOptIdx] = useState(0); // sugestões: qual está à vista (pontos por baixo)
  if (left <= 0) return null;
  if (!inp) return null;
  // O "livre por mês" é o do Planeamento (só com o salário) e as sugestões usam só uma parte dele (core/monthFree)
  const room = debtRoom(inp, liquid), hist = budget(txs, transfers, accounts, liquid, new Date(), false, goals, recs);
  const b: Budget = { months: room.enough ? room.months : 0, incomeCents: room.incomeCents, spendCents: room.spendCents, debtCents: room.debtCents, saveCents: room.saveCents,
    freeCents: room.freeCents, extraCents: room.extraCents, keepCents: room.keepCents, lumpCents: room.lumpCents, topCats: hist.topCats };
  const opts = base > 0 ? options(left, base, rate, b) : [];
  const nowEnd = base > 0 ? payoff(left, base, rate) : null; // como está hoje: é com isto que tudo se compara
  const lump = Math.min(b.lumpCents, left), lumpEffect = lump > 0 && base > 0 ? simulate(left, base, rate, lump, base) : null;
  const top = Math.max(base * 3, base + b.extraCents * 2, Math.ceil(left / 24), 10000), step = top > 200000 ? 5000 : 1000;
  const monthly = per ?? base, sim = monthly > 0 ? simulate(left, base, rate, now, monthly) : null;

  const setPlanM = async (cents: number) => {
    await updateAccount(db, a.id, { description: joinDesc(text, { ...(plan ?? {}), startCents: plan?.startCents ?? Math.max(left, a.initialBalanceCents), monthlyCents: cents }) });
    // a transferência automática (se existir) acompanha o novo valor
    for (const r of await db.recurrings.where('toAccountId').equals(a.id).toArray()) if (r.deletedAt === null) await db.recurrings.update(r.id, { amountCents: cents, updatedAt: new Date().toISOString() });
  };
  const save = async (cents: number) => { await setPlanM(cents); setAsk(null); setPer(null); reload(); };
  const apply = async (cents: number, e?: Effect | null) => {
    if (e && b.months >= 2 && cents > base) { setAsk({ cents, e }); return; }
    if (!(await appConfirm(fill(L('Passar a abater {m} por mês nesta dívida?'), { m: money(cents) }), { ok: L('Sim'), danger: false }))) return;
    await setPlanM(cents); setPer(null); reload();
  };
  const payNow = (cents: number) => openTxForm({ type: 'expense', toAccount: a.id, amountCents: cents, description: L('Pagamento extra da dívida') });
  const tryLump = () => { setNow(lump); setPer(null); setDtab('sim'); simRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  const names = [L('Leve'), L('Equilibrada'), L('Mais rápida')];
  const nameOf = (i: number) => names[opts.length === 3 ? i : opts.length === 2 ? i + 1 : 1];
  const extraNow = Math.max(0, monthly - base), fit = fitOf(extraNow, b.freeCents);
  // quantos meses de despesas (do dia a dia + prestações) ficam de reserva depois de pagar já um valor
  const outM = b.spendCents + b.debtCents, monthsFor = (c: number) => (outM > 0 ? Math.max(0, Math.floor(c / outM)) : null);
  const rest = liquid - now, restMonths = monthsFor(rest), lumpMonths = monthsFor(liquid - lump);
  const noFunds = now > 0 && rest < 0; // não há saldo para pagar isto
  const noReserve = now > 0 && !noFunds && (restMonths !== null ? restMonths < 1 : rest === 0); // sobra, mas não chega para 1 mês de despesas
  const lumpTight = now > 0 && !noFunds && !noReserve && restMonths !== null && restMonths < 3; // fica com menos de 3 meses de reserva
  const restCls = rest < 0 ? 'neg' : rest === 0 ? 'zero' : noReserve ? 'neg' : lumpTight ? 'tight' : 'pos';
  // a partir de 80% do que sobra já é vermelho; meses recentes no vermelho tornam tudo mais apertado (a mesma cautela das sugestões)
  const fit2: Fit = (room.capPct === 0 && extraNow > 0) || extraNow > b.freeCents * 0.8 ? 'tight' : extraNow > b.extraCents && fit === 'ok' ? 'meh' : fit;
  const verdict: Fit = noFunds || noReserve ? 'tight' : lumpTight && fit2 === 'ok' ? 'meh' : fit2;
  const lumpFrom = (() => {
    let need = now; const out: Array<[string, number]> = [];
    const list = accounts.filter((x) => x.type !== 'debt').map((x) => ({ x, free: Math.max(0, balOf(x) - (resv.get(x.id) ?? 0)) }))
      .sort((p, q) => (p.x.type === 'spending' ? 0 : 1) - (q.x.type === 'spending' ? 0 : 1) || (q.x.isDefault ? 1 : 0) - (p.x.isDefault ? 1 : 0) || q.free - p.free);
    for (const { x, free } of list) { if (need <= 0) break; const take = Math.min(free, need); if (take > 0) { out.push([x.name, take]); need -= take; } }
    return { out, short: Math.max(0, need) };
  })();
  const diff = nowEnd && sim ? nowEnd.months - sim.months : 0, longest = Math.max(1, nowEnd?.months ?? 0, sim?.months ?? 0);
  const interestNow = nowEnd ? Math.max(0, nowEnd.totalCents - left) : 0;
  const keepFree = Math.max(0, b.freeCents - extraNow);
  const verdictText = noFunds ? fill(L('Não tens saldo para abater {m} já. Baixa o valor a abater.'), { m: money(now) })
    : noReserve ? L('Abater isto deixa-te sem dinheiro para as despesas do próximo mês. Baixa o valor a abater.')
    : room.capPct === 0 && extraNow > 0 ? L('Nos últimos meses gastaste mais do que recebeste: por agora não é seguro pagar mais por mês.')
    : extraNow <= 0 && !lumpTight ? L('Não pagas mais por mês do que hoje.')
    : verdict === 'tight' && extraNow > b.freeCents ? fill(L('Pagas {m} a mais por mês, mas só te sobram {f}. Baixa o valor.'), { m: money(extraNow), f: money(b.freeCents) })
    : verdict === 'tight' ? fill(L('Pagas {m} a mais por mês: é quase tudo o que te sobra ({f}). Fica muito apertado.'), { m: money(extraNow), f: money(b.freeCents) })
    : lumpTight && extraNow <= b.freeCents * 0.5 ? L('O valor por mês cabe, mas pagar isto já deixa pouca reserva.')
    : verdict === 'meh' ? fill(L('Usa mais de metade do que te sobra ({f}).'), { f: money(b.freeCents) })
    : fill(L('Pagas {m} a mais por mês e ainda te sobram {f}.'), { m: money(extraNow), f: money(keepFree) });

  return (
    <>
      <RateInfo a={a} reload={reload} />
      {(!mob || dtab === 'tips') && <section className="mv-card gl-sec dbx dbx-tips">
        {dseg}
        <header className="dbx-head"><span className="dbx-hic"><Ic d={BOLT} size={20} /></span><div><h2>{L('Acabar mais depressa')}</h2><small>{b.months >= 2 ? fill(L('Sugestões feitas com os teus últimos {n} meses'), { n: String(b.months) }) : L('Sugestões feitas com os teus gastos')}</small></div></header>
        {b.months < 2 ? <p className="dbx-empty">{L('Quando houver dois meses com rendimentos e despesas, aparecem aqui sugestões feitas para ti.')}</p>
          : base <= 0 ? <p className="dbx-empty">{L('Define quanto abates por mês em "Ver conta" para veres sugestões.')}</p>
          : <>
            <MonthFlow b={b} room={room} base={base} money={money} cats={cats} />
            {opts.length === 0 && !lumpEffect && <div className="dbx-hold" role="status">
              <span className="dbx-hold-ic" aria-hidden="true"><i /><Ic d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4" size={22} /></span>
              <div className="dbx-hold-tx"><b>{L('Por agora, mantém o valor atual')}</b><small>{L('Pagar mais agora deixava o teu mês apertado.')}</small></div>
              <div className="dbx-hold-n"><small>{L('Sobra num mês normal')}</small><strong>{money(b.freeCents)}</strong><i aria-hidden="true"><em style={{ width: `${Math.max(4, Math.min(100, (b.freeCents / Math.max(1, b.incomeCents)) * 100))}%` }} /></i></div>
            </div>}
            {opts.length > 0 && <>
              <div className="dbx-pick">
                <span className="dbx-pick-ic" aria-hidden="true"><Ic d="M12 19V5M5 12l7-7 7 7" size={16} /></span>
                <div><b>{L('Escolhe quanto queres pagar a mais por mês')}</b>
                  <small><Ic d="M9 11V6a2 2 0 1 1 4 0v5M13 10V8a2 2 0 1 1 4 0v4M17 11a2 2 0 1 1 4 0v3a7 7 0 0 1-7 7h-1a7 7 0 0 1-6-3l-2.5-4a1.8 1.8 0 0 1 3-2L9 14" size={12} />{L('Toca numa opção para ver o que muda')}</small></div>
                {opts.length > 1 && <span className="dbx-swipe" aria-hidden="true">{L('Desliza')}<Ic d="M5 12h14M13 6l6 6-6 6" size={13} /></span>}
              </div>
              <div className="dbx-opts" ref={optsRef} onScroll={(e) => { const el = e.currentTarget, w = (el.firstElementChild as HTMLElement | null)?.offsetWidth ?? 1; setOptIdx(Math.round(el.scrollLeft / (w + 10))); }}>{opts.map((o, i) => (
                <button key={o.extra} type="button" style={{ '--i': i } as CSSProperties} onClick={() => apply(o.monthly, o.effect)}>
                  <span className="dbx-otag">{nameOf(i)}</span>
                  <b className="dbx-oplus">+{money(o.extra)}<i>/{L('mês')}</i></b>
                  <small>{fill(L('Passas a pagar {m}'), { m: money(o.monthly) })}</small>
                  {nowEnd && <span className="dbx-otime" aria-hidden="true"><i style={{ width: `${(o.effect.months / nowEnd.months) * 100}%` }} /></span>}
                  <span className="dbx-oend">{L('Acabas em')} <strong>{endDate(o.effect.months, lang)}</strong></span>
                  <em>{fill(L('{t} mais cedo'), { t: duration(o.effect.saveMonths) })}</em>
                </button>
              ))}</div>
              {opts.length > 1 && <div className="dbx-dots" role="tablist" aria-label={L('Sugestões')}>{opts.map((o, i) => <button key={o.extra} type="button" role="tab" aria-selected={optIdx === i} aria-label={nameOf(i)} className={optIdx === i ? 'on' : ''} onClick={() => { const el = optsRef.current, c = el?.children[i] as HTMLElement | undefined; if (el && c) el.scrollTo({ left: c.offsetLeft - el.offsetLeft, behavior: 'smooth' }); }} />)}</div>}
            </>}
            {lumpEffect && <div className="dbx-lump">
              <span className="dbx-lump-ic"><Ic d={BOLT} size={19} /></span>
              <div className="dbx-lump-main"><small>{L('Podias pagar já')}</small><b>{money(lump)}</b></div>
              <div className="dbx-lump-chips">
                <span><Ic d="M5 5h14v15H5zM5 10h14M8 3v4M16 3v4" size={12} />{endDate(lumpEffect.months, lang)}</span>
                <span className="good"><Ic d="M13 2 4 14h7l-1 8 9-12h-7z" size={12} />{fill(L('{t} mais cedo'), { t: duration(lumpEffect.saveMonths) })}</span>
              </div>
              <small className="dbx-lump-note"><Ic d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z" size={12} />{lumpMonths !== null ? fill(lumpMonths === 1 ? L('Continuas com dinheiro para {n} mês de despesas.') : L('Continuas com dinheiro para {n} meses de despesas.'), { n: String(lumpMonths) }) : L('Continuas com uma reserva para imprevistos.')}</small>
              <button type="button" className="gl-act dbx-lump-go" onClick={tryLump}><Ic d={SLIDERS} size={16} />{L('Simular')}</button>
            </div>}
          </>}
      </section>}

      {ask && createPortal(<div className="spi-back dbx-back" onMouseDown={(ev) => { if (ev.target === ev.currentTarget) setAsk(null); }}><div className="spi-card db-ask dbx-ask" role="dialog" aria-modal="true" aria-label={L('Confirmar')}>
        <span className="on-logo sm"><Ic d={BOLT} size={30} /></span>
        <h2>{fill(L('Passar a pagar {m} por mês?'), { m: '' })}<b className="db-gold">{money(ask.cents)}</b></h2>
        <div className="db-ask-rows">
          <div style={{ '--i': 0 } as CSSProperties}><span className="pco-mic good"><Ic d="M5 12l4 4L19 6" size={18} /></span><p>{L('Acabas em')} <b>{endDate(ask.e.months, lang)}</b><small className="fx-pos">{fill(L('{t} mais cedo'), { t: duration(ask.e.saveMonths) })}</small></p></div>
          {ask.e.saveInterestCents > 0 && <div style={{ '--i': 1 } as CSSProperties}><span className="pco-mic good"><Ic d={COIN} size={18} /></span><p>{L('Poupas em juros')} <b className="fx-pos">{money(ask.e.saveInterestCents)}</b></p></div>}
          <div className="dbx-keep" style={{ '--i': 2 } as CSSProperties}>
            <div className="dbx-keep-top"><span className="pco-mic gold"><Ic d="M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM12 7v5l3 2" size={18} /></span><p>{L('Fica para poupar por mês')} <b className="db-gold">{money(Math.max(0, b.freeCents - Math.max(0, ask.cents - base)))}</b><small><s>{money(b.freeCents)}</s></small></p></div>
            <MathBox b={b} extra={Math.max(0, ask.cents - base)} cap={room.capPct} money={money} />
          </div>
        </div>
        <button type="button" className="ob-cta lg-go" onClick={() => { save(ask.cents).catch(() => {}); }}>{L('Sim, passar a pagar')}<Ic d="M5 12h14M13 6l6 6-6 6" size={18} /></button>
        <button type="button" className="on-skip" onClick={() => setAsk(null)}>{L('Agora não')}</button>
      </div></div>, document.body)}

      {/* Simulador: o plano de hoje ao lado do plano novo; pagar mais por mês e/ou abater já um valor */}
      {(!mob || dtab === 'sim') && <section ref={simRef} className="mv-card gl-sec dbx dbx-sim">
        {dseg}
        <header className="dbx-head"><span className="dbx-hic sim"><Ic d={SLIDERS} size={20} /></span><div><h2>{L('Simulador')}</h2><small>{L('Mexe nos valores e compara com o que pagas hoje. Nada muda até confirmares.')}</small></div></header>
        <div className="dbx-plans" aria-live="polite">
          <div className="dbx-plan cur">
            <small>{L('Plano atual')}</small>
            <b>{base > 0 ? money(base) : '—'}<i>/{L('mês')}</i></b>
            <span>{nowEnd ? <>{L('Acabas em')} <strong>{endDate(nowEnd.months, lang)}</strong></> : L('Sem valor por mês definido')}</span>
            {nowEnd && <span className="dbx-pm1">{L('Faltam')} <strong>{duration(nowEnd.months)}</strong>{interestNow > 0 && <> · {L('Juros')} <strong>{money(interestNow)}</strong></>}</span>}
          </div>
          <span className="dbx-vs" aria-hidden="true"><Ic d="M5 12h14M13 6l6 6-6 6" size={16} /></span>
          <div className={'dbx-plan new' + (diff > 0 ? ' better' : diff < 0 ? ' worse' : '')}>
            <small>{L('Plano novo')}</small>
            <b><CountMoney cents={monthly} money={money} /><i>/{L('mês')}</i></b>
            {now > 0 && <span className="dbx-lumpline"><Ic d={BOLT} size={13} />{fill(L('+ {m} pagos já'), { m: money(now) })}</span>}
            <span>{sim ? <>{L('Acabas em')} <strong>{endDate(sim.months, lang)}</strong></> : L('Com este valor não acaba')}</span>
            {sim && nowEnd && <em className={'dbx-cmp ' + (diff > 0 ? 'good' : diff < 0 ? 'bad' : 'same')} key={diff}>{diff > 0 ? <>{'🚀 '}{fill(L('{t} mais cedo'), { t: duration(diff) })}</> : diff < 0 ? fill(L('{t} mais tarde'), { t: duration(-diff) }) : L('Igual ao plano atual')}</em>}
          </div>
        </div>
        {nowEnd && sim && <div className="dbx-race" aria-hidden="true">
          <div><small>{L('Atual')}</small><span><i className="cur" style={{ width: `${(nowEnd.months / longest) * 100}%` }} /></span><em>{duration(nowEnd.months)}</em></div>
          <div><small>{L('Novo')}</small><span><i className="new" style={{ width: `${(sim.months / longest) * 100}%` }} /></span><em>{duration(sim.months)}</em></div>
        </div>}
        <div className="dp-ctl dbx-ctl">
          <div className="dp-row"><span>{L('Pagar por mês')}</span>
            <div className="dp-step"><button type="button" aria-label={L('Menos')} onClick={() => setPer(Math.max(step, monthly - step))}>−</button><b><CountMoney cents={monthly} money={money} /></b><button type="button" aria-label={L('Mais')} onClick={() => setPer(Math.min(top, monthly + step))}>+</button></div></div>
          <input type="range" min={0} max={top} step={step} value={monthly} style={{ '--f': Math.min(1, monthly / top) } as CSSProperties} onChange={(e) => setPer(+e.target.value)} aria-label={L('Pagar por mês')} />
          {base > 0 && <div className="dbx-chips">
            <button type="button" className={monthly === base ? 'on' : ''} onClick={() => setPer(null)}>{fill(L('Manter {m}'), { m: money(base) })}</button>
            {opts.map((o, i) => <button key={o.extra} type="button" className={monthly === o.monthly ? 'on' : ''} onClick={() => setPer(o.monthly)}>{nameOf(i)} · +{money(o.extra)}</button>)}
          </div>}
        </div>
        <div className={'dp-ctl dbx-ctl dbx-lumpctl' + (now > 0 ? ' on' : '')}>
          <div className="tx-rows"><SwitchRow icon={BOLT} label={L('Abater já um valor')} sub={now > 0 ? L('Pagas uma parte de uma vez e manténs o valor por mês') : lump > 0 ? fill(L('Podias abater cerca de {m} sem ficares apertado'), { m: money(lump) }) : L('Pagar uma parte de uma vez')} on={now > 0} onChange={(v) => setNow(v ? Math.max(step, lump || Math.round(left / 10 / 1000) * 1000) : 0)} /></div>
          {now > 0 && <>
            <div className="dbx-lumphead"><span className="dbx-lumplbl"><Ic d={BOLT} size={14} />{L('Valor a abater já')}</span>
              <label className="dbx-lumpval" title={L('Toca para escrever o valor')}><input inputMode="decimal" value={centsToInput(now, lang)} onChange={(e) => setNow(Math.min(left, parseMoneyToCents(moneyIn(e.target.value)) ?? 0))} onFocus={(e) => e.target.select()} aria-label={L('Valor a abater já')} /><em>€</em><Ic d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" size={13} /></label></div>
            <input type="range" min={0} max={left} step={Math.max(1000, Math.round(left / 200 / 1000) * 1000)} value={now} style={{ '--f': now / left } as CSSProperties} onChange={(e) => setNow(+e.target.value)} aria-label={L('Valor a abater já')} />
            <div className={'dbx-leftbox' + (noFunds || noReserve ? ' bad' : lumpTight ? ' warn' : '')} key={noFunds ? 'nf' : noReserve ? 'nr' : 'ok'}><Ic d={noFunds || noReserve ? 'M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM15 9l-6 6M9 9l6 6' : lumpTight ? 'M12 8v5M12 16h.01M12 3l9 16H3z' : 'M3 7a2 2 0 0 1 2-2h13v4M3 7v11a2 2 0 0 0 2 2h14a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1H5a2 2 0 0 1-2-2zM16 14.5h.01'} size={16} />
              <span>{noFunds && <strong className="dbx-nofunds">{L('Não tens saldo suficiente para abater este valor.')}</strong>}{noReserve && <strong className="dbx-nofunds">{L('Ficas sem reserva: o que sobra não chega para um mês de despesas.')}</strong>}{L('Depois de abater, ficas com')} <b className={'dbx-rest ' + restCls}>{money(rest)}</b> {L('disponível nas contas')}
                {!noFunds && !noReserve && restMonths !== null && <small>{lumpTight ? fill(L('Só dá para {n} de despesas. O seguro é ter pelo menos 3 meses de reserva.'), { n: restMonths === 1 ? L('1 mês') : fill(L('{n} meses'), { n: String(restMonths) }) }) : fill(L('Dá para {n} meses de despesas.'), { n: String(restMonths) })}</small>}</span></div>
          </>}
        </div>
        {sim ? <>
          <div className="dbx-stats">
            {now > 0 && <div className="dbx-stat-lump" style={{ '--i': 0 } as CSSProperties}><span><Ic d={BOLT} size={16} /></span><small>{L('Pagas já')}</small><b className={noFunds ? 'fx-neg' : ''}>{money(now)}</b><em className="dbx-lines">{lumpFrom.out.length ? lumpFrom.out.map(([n, c]) => <span key={n}><b>{money(c)}</b> {L('de')} {n}</span>) : L('Sem saldo nas contas')}{lumpFrom.short > 0 && <> · <span className="fx-neg">{fill(L('faltam {m}'), { m: money(lumpFrom.short) })}</span></>}</em></div>}
            <div style={{ '--i': 0 } as CSSProperties}><span><Ic d={PART_IC.save} size={16} /></span><small>{L('Continuas a juntar')}</small><b>{b.months >= 2 ? <>{money(b.saveCents + keepFree)}<i>/{L('mês')}</i></> : '—'}</b><em className="dbx-lines">{b.months >= 2 ? <><span><b>{money(b.saveCents)}</b> {L('em poupanças e metas')}</span><span><b>{money(keepFree)}</b> {L('de folga')}</span></> : L('Precisa de 2 meses de movimentos')}</em></div>
            {rate > 0 &&             <div style={{ '--i': 1 } as CSSProperties}><span><Ic d={COIN} size={16} /></span><small>{L('Poupas em juros')}{sim.saveInterestCents > 0 && ' 💰'}</small><b className={sim.saveInterestCents > 0 ? 'fx-pos' : ''}>{money(sim.saveInterestCents)}</b><em className="dbx-lines">{rate > 0 ? <span>{L('Juros de')} <b>{String(rate).replace('.', ',')}%</b> {L('por ano')}</span> : L('Esta dívida não tem juros')}</em></div>}
            <div style={{ '--i': 2 } as CSSProperties}><span><Ic d="M20 6 9 17l-5-5" size={16} /></span><small>{L('Depois de acabares')} 🎉</small><b className="fx-pos">+{money(monthly)}<i>/{L('mês')}</i></b><em className="dbx-lines"><span>{L('Livres a partir de')}</span><span><b>{endDate(sim.months, lang)}</b></span></em></div>
          </div>
          {b.months >= 2 ? <div className={'pl3-verdict dbx-verdict ' + verdict} key={verdict}>
            <span><Ic d={verdict === 'ok' ? 'M20 6 9 17l-5-5' : verdict === 'meh' ? 'M5 12h14' : 'M12 8v5M12 16h.01M12 3l9 16H3z'} size={20} /></span>
            <p><b>{verdict === 'ok' && <span className="dbx-emo" aria-hidden="true">🎉</span>}{verdict === 'ok' ? L('Cabe no teu orçamento') : verdict === 'meh' ? L('Cabe, mas à justa') : L('Não cabe no teu orçamento')}</b><small>{verdictText}</small>
              {extraNow > 0 && <i className="dbx-vbar" aria-hidden="true"><em style={{ width: `${Math.min(100, (extraNow / Math.max(1, b.freeCents)) * 100)}%` }} /></i>}</p>
          </div> : <p className="dbx-empty">{L('Com dois meses de movimentos vês aqui se o plano cabe no teu orçamento.')}</p>}
        </> : <p className="sh-alert">{L('Com este valor a dívida não acaba: escolhe um valor por mês maior.')}</p>}
        {(monthly !== base || now > 0) && <div className="dbx-acts">
          {sim && monthly !== base && monthly > 0 && <button type="button" className="gl-act main" onClick={() => apply(monthly, sim)}><Ic d="M20 6 9 17l-5-5" size={17} />{fill(L('Passar a pagar {m}/mês'), { m: money(monthly) })}</button>}
          {now > 0 && <button type="button" className={'gl-act' + (monthly === base ? ' main' : '')} onClick={() => payNow(now)}><Ic d={BOLT} size={17} />{fill(L('Abater {m} agora'), { m: money(now) })}</button>}
          <button type="button" className="dp-reset" onClick={() => { setPer(null); setNow(0); }}>{L('Voltar ao plano atual')}</button>
        </div>}
      </section>}
      <PaySection title={L('Pagamentos feitos')} a={a} transfers={transfers} txs={txs} accounts={accounts} money={money} lang={lang} short={4} onDelete={(id) => removePayment(id).then(reload)} />
    </>
  );
}

/** Ligação da caixa da conta para a página completa. */
export function MoreInfo({ id }: { id: string }) {
  return <Link to={`/metas?conta=${id}`} className="gl-act db-more"><Ic d="M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM12 11v5M12 8h.01" size={18} />{L('Mais informações')}</Link>;
}
