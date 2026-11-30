// Plano de uma conta de poupança ou dívida: quanto por mês, juros, quanto devia no início e a meta ligada.
// Vai guardado no fim da descrição da conta, que já é sincronizada: não precisa de colunas novas na nuvem.
import type { Account, Goal, Transfer } from '../db/database';

/** rate = juro por ano, em %; kind = de que é a dívida (habitação, carro...); auto = juntar sozinho todos os meses (metas). */
export interface DebtPlan { monthlyCents: number; startCents: number; rate?: number; goalId?: string; kind?: string; auto?: GoalAuto; term?: DebtTerm; end?: string; target?: number; rateKind?: 'fixed' | 'variable'; index?: 3 | 6 | 12; spread?: number; indexRate?: number; indexAt?: string } // rateKind...indexAt: taxa variável (Euribor + spread); rate = indexRate + spread. end/target: data limite e objetivo, mesmo sem meta ligada
/** Empréstimo com prazo conhecido (nº de prestações mensais) e data em que começou: a data final calcula-se daqui. */
export interface DebtTerm { n: number; start: string }
/** Juntar a uma meta todos os meses: próxima data (AAAA-MM-DD), conta onde fica reservado e dia do mês. */
export interface GoalAuto { next: string; acc: string; day: number }
const SEP = '⁣plan:'; // separador invisível

export function splitDesc(desc: string | undefined): { text: string; plan: DebtPlan | null } {
  const raw = desc ?? '', i = raw.indexOf(SEP);
  if (i < 0) return { text: raw, plan: null };
  const text = raw.slice(0, i), p = raw.slice(i + SEP.length).split(':');
  if (p.length < 2 || !/^\d+$/.test(p[0]) || !/^\d+$/.test(p[1])) return { text, plan: null };
  const rate = Number(p[2] || 0);
  const au = (p[5] || '').split('|'), auto = /^\d{4}-\d{2}-\d{2}$/.test(au[0]) ? { next: au[0], acc: au[1] || '', day: Number(au[2]) || Number(au[0].slice(8)) } : null;
  const pe = /^\d{4}-\d{2}-\d{2}$/.test(p[7] || '') ? p[7] : '', pt = /^\d+$/.test(p[8] || '') ? Number(p[8]) : 0;
  const tm = (p[6] || '').split('|'), term = /^\d+$/.test(tm[0]) && /^\d{4}-\d{2}-\d{2}$/.test(tm[1] || '') ? { n: Number(tm[0]), start: tm[1] } : null;
  const vr = (p[9] || '').split('|'), ix = Number(vr[1]);
  const variable = vr[0] === 'v' && (ix === 3 || ix === 6 || ix === 12) && vr[2] !== '' && vr[3] !== '' && Number.isFinite(Number(vr[2])) && Number.isFinite(Number(vr[3]));
  return { text, plan: { monthlyCents: Number(p[0]), startCents: Number(p[1]), ...(rate > 0 ? { rate } : {}), ...(p[3] ? { goalId: p[3] } : {}), ...(p[4] ? { kind: p[4] } : {}), ...(auto ? { auto } : {}), ...(term ? { term } : {}), ...(pe ? { end: pe } : {}), ...(pt > 0 ? { target: pt } : {}), ...(variable ? { rateKind: 'variable' as const, index: ix as 3 | 6 | 12, spread: Number(vr[2]), indexRate: Number(vr[3]), ...(/^\d{4}-\d{2}-\d{2}$/.test(vr[4] || '') ? { indexAt: vr[4] } : {}) } : {}) } };
}

export function joinDesc(text: string, plan: DebtPlan | null): string {
  const clean = text.replace(/⁣.*$/s, '').trim();
  if (!plan) return clean;
  // campos opcionais sempre no fim e pela mesma ordem: tipo, automático, prazo, data limite, objetivo (vazios no fim saem)
  const extra = [plan.kind ?? '', plan.auto ? `${plan.auto.next}|${plan.auto.acc}|${plan.auto.day}` : '', plan.term ? `${plan.term.n}|${plan.term.start}` : '', plan.end ?? '', plan.target ? String(plan.target) : '', plan.rateKind === 'variable' && plan.index && plan.spread !== undefined && plan.indexRate !== undefined ? `v|${plan.index}|${plan.spread}|${plan.indexRate}|${plan.indexAt ?? ''}` : ''];
  while (extra.length && !extra[extra.length - 1]) extra.pop();
  const tail = extra.length ? ':' + extra.join(':') : '';
  return `${clean}${SEP}${plan.monthlyCents}:${plan.startCents}:${plan.rate ?? ''}:${plan.goalId ?? ''}${tail}`;
}

/** Taxa total de um crédito de taxa variável: Euribor atual + spread (arredondada a 3 casas). */
export const variableRate = (indexRate: number, spread: number) => Math.round((indexRate + spread) * 1000) / 1000;

const i = (p: DebtPlan | null) => (p?.rate && p.monthlyCents > 0 ? p.rate / 1200 : 0); // juro do mês

/** Quanto falta da dívida depois de pagar `paid`: com juros, parte de cada prestação é juro e não baixa a dívida. */
export function afterPayments(owed: number, paid: number, plan: DebtPlan | null): number {
  const k = i(plan);
  if (!k || paid <= 0) return owed - paid;
  let b = owed, p = paid;
  for (let n = 0; n < 2400 && p > 0 && b > 0; n++) { const x = Math.min(p, plan!.monthlyCents); b += b * k * (x / plan!.monthlyCents) - x; p -= x; }
  return Math.round(b);
}

/** O contrário: quanto devia no início para, depois de pagar `paid`, dever `left`. */
export function beforePayments(left: number, paid: number, plan: DebtPlan | null): number {
  const k = i(plan);
  if (!k || paid <= 0) return left + paid;
  const full = Math.floor(paid / plan!.monthlyCents), rest = paid - full * plan!.monthlyCents;
  let b = left;
  if (rest > 0) b = (b + rest) / (1 + k * (rest / plan!.monthlyCents));
  for (let n = 0; n < Math.min(full, 2400); n++) b = (b + plan!.monthlyCents) / (1 + k);
  return Math.round(b);
}

/** Em quantos meses acaba e quanto se paga ao todo. null = com este valor nunca acaba. */
export function payoff(left: number, monthly: number, rate = 0): { months: number; totalCents: number } | null {
  if (left <= 0) return { months: 0, totalCents: 0 };
  const k = rate / 1200;
  if (monthly <= 0 || monthly <= left * k) return null;
  let b = left, total = 0, n = 0;
  while (b > 0.5 && n < 2400) { b += b * k; const x = Math.min(b, monthly); b -= x; total += x; n++; }
  return b > 0.5 ? null : { months: n, totalCents: Math.round(total) };
}

/** Valor de uma conta para uma meta: dinheiro que tem ou, numa dívida, o que já foi abatido. */
export const goalValueCents = (a: Account, bal: number) => (a.type === 'debt' ? Math.max(0, (splitDesc(a.description).plan?.startCents ?? a.initialBalanceCents) - bal) : bal);

export interface DebtStatus { left: number; start: number; paid: number; ratio: number; monthly: number; rate: number; inThisMonth: number; months: number | null; totalCents: number | null }

/** Como está a dívida: quanto já foi abatido, quanto entrou este mês e quando acaba a este ritmo (com juros, se houver). */
export function debtStatus(a: Account, balCents: number, transfers: Transfer[], now: Date): DebtStatus {
  const plan = splitDesc(a.description).plan;
  const left = Math.max(0, balCents), start = Math.max(left, plan?.startCents ?? a.initialBalanceCents);
  const monthly = plan?.monthlyCents ?? 0, rate = plan?.rate ?? 0, po = payoff(left, monthly, rate);
  return { left, start, paid: start - left, ratio: start > 0 ? (start - left) / start : 1, monthly, rate, inThisMonth: inThisMonth(a, transfers, now), months: po?.months ?? null, totalCents: po?.totalCents ?? null };
}

/** Transferências que entraram na conta este mês. */
export function inThisMonth(a: Account, transfers: Transfer[], now: Date): number {
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  return transfers.filter((t) => t.deletedAt === null && t.toAccountId === a.id && t.date.startsWith(month)).reduce((s, t) => s + t.amountCents, 0);
}

export interface PlanInfo { total: number; done: number; left: number; ratio: number; monthly: number; inMonth: number; rate: number; payable: number | null; months: number | null; deadline: string | null; onTime: boolean | null }

/** Tudo o que se mostra de uma poupança ou dívida (caixa da conta e widget). Sem objetivo, total = 0. */
export function planInfo(a: Account, bal: number, transfers: Transfer[], goal: Goal | undefined, now: Date): PlanInfo {
  const plan = splitDesc(a.description).plan, monthly = plan?.monthlyCents ?? 0, rate = plan?.rate ?? 0, debt = a.type === 'debt';
  const aim = goal?.targetCents ?? plan?.target ?? 0, left = debt ? Math.max(0, bal) : aim ? Math.max(0, aim - bal) : 0;
  const total = debt ? Math.max(left, plan?.startCents ?? a.initialBalanceCents) : aim;
  const done = debt ? total - left : bal, po = debt ? payoff(left, monthly, rate) : null;
  const months = total === 0 ? null : debt ? po?.months ?? null : left === 0 ? 0 : monthly > 0 ? Math.ceil(left / monthly) : null;
  const deadline = goal?.targetDate ?? plan?.end ?? null;
  const e = deadline ? new Date(deadline + 'T00:00:00') : null;
  const lim = e ? Math.max(0, (e.getFullYear() - now.getFullYear()) * 12 + e.getMonth() - now.getMonth()) : 0;
  return { total, done, left, ratio: total > 0 ? Math.max(0, Math.min(1, done / total)) : 0, monthly, inMonth: inThisMonth(a, transfers, now), rate, payable: po?.totalCents ?? null, months, deadline, onTime: deadline && months !== null ? months <= lim : null };
}

const addMonths = (iso: string, k: number) => { const [y, m, d] = iso.split('-').map(Number), last = new Date(y, m - 1 + k + 1, 0).getDate(); const x = new Date(y, m - 1 + k, Math.min(d, last)); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };

/** Data da última prestação de um empréstimo com prazo: pelo contrato (início + n − 1 meses) e, se houver atrasos,
 *  pelo que falta pagar a contar do próximo mês por pagar. `paid` = prestações já pagas na app. */
export function termEnd(term: DebtTerm, paidMonths: string[], today: string): { end: string; contractEnd: string; left: number; late: number } {
  const contractEnd = addMonths(term.start, term.n - 1);
  const months = new Set(paidMonths.filter((m) => m >= term.start.slice(0, 7))), paid = months.size;
  // meses que já deviam estar pagos até hoje (inclui este, se o dia da prestação já passou)
  const start = new Date(term.start + 'T12:00:00'), t = new Date(today + 'T12:00:00');
  let due = (t.getFullYear() - start.getFullYear()) * 12 + t.getMonth() - start.getMonth() + (t.getDate() >= start.getDate() ? 1 : 0);
  due = Math.max(0, Math.min(term.n, due));
  const left = Math.max(0, term.n - paid), late = Math.max(0, due - paid);
  if (late === 0) return { end: contractEnd, contractEnd, left, late };
  // atrasado: o que falta começa a pagar-se este mês (ou no próximo, se este já está pago)
  const thisMonth = today.slice(0, 7), base = months.has(thisMonth) ? addMonths(today.slice(0, 8) + term.start.slice(8), 1) : today.slice(0, 8) + term.start.slice(8);
  const end = addMonths(base, left - 1);
  return { end: end > contractEnd ? end : contractEnd, contractEnd, left, late };
}

/** Prestação mensal que acaba a dívida em `n` meses (com juro por ano `rate`, em %). */
export function monthlyFor(left: number, n: number, rate = 0): number {
  if (n <= 0 || left <= 0) return 0;
  const k = rate / 1200;
  return Math.ceil(k ? (left * k) / (1 - Math.pow(1 + k, -n)) : left / n);
}
