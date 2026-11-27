// Acabar uma dívida mais depressa: quanto dá para abater a mais sem apertar a pessoa, e o que isso poupa em tempo e juros.
// Tudo puro (sem base de dados). Ideia base: usa-se só uma parte do que costuma sobrar e fica sempre dinheiro para poupar.
import type { Account, Goal, Transaction, Transfer } from '../db/database';
import { payoff, splitDesc } from './debtPlan';

export interface Effect { months: number; saveMonths: number; saveInterestCents: number }
/** Efeito de pagar `nowCents` já e passar a abater `monthlyCents` por mês. null = com estes valores a dívida não acaba. */
export function simulate(left: number, base: number, rate: number, nowCents: number, monthlyCents: number): Effect | null {
  const a = payoff(left, base, rate), b = payoff(Math.max(0, left - nowCents), monthlyCents, rate);
  if (!b) return null;
  return { months: b.months, saveMonths: a ? Math.max(0, a.months - b.months) : 0, saveInterestCents: a ? Math.max(0, a.totalCents - left - (b.totalCents - Math.max(0, left - nowCents))) : 0 };
}

const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b), m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };
const round = (c: number, step: number) => Math.floor(c / step) * step;

export interface Budget {
  months: number; // meses fechados com movimentos que entraram nas contas
  incomeCents: number; spendCents: number; // num mês normal (despesas do dia a dia, sem transferências)
  debtCents: number; // o que já vai para dívidas por mês (inclui esta)
  saveCents: number; // o que vai para poupanças e metas por mês (o maior entre o que juntas e o que combinaste juntar)
  freeCents: number; // o que sobra depois das despesas, dívidas e poupanças (prudente: entre um mês normal e um mês fraco)
  extraCents: number; // quanto se pode abater a mais por mês (metade do que sobra, no máximo)
  keepCents: number; // o que fica sempre de folga
  lumpCents: number; // quanto se pode pagar já, deixando 3 meses de despesas de lado
  topCats: Array<{ categoryId: string; cents: number }>; // as despesas habituais que mais pesam (média por mês)
}

const EMPTY: Omit<Budget, 'months'> = { incomeCents: 0, spendCents: 0, debtCents: 0, saveCents: 0, freeCents: 0, extraCents: 0, keepCents: 0, lumpCents: 0, topCats: [] };

/** Um mês normal da pessoa (últimos 6 meses fechados) e o que dá para abater a mais sem risco.
 *  O que vai para poupanças e metas NÃO conta como livre: é dinheiro que a pessoa decidiu guardar. */
/** Quanto um recorrente pesa por mês. */
const PER_MONTH: Record<string, number> = { daily: 365 / 12, weekly: 52 / 12, biweekly: 26 / 12, monthly: 1, bimonthly: 1 / 2, quarterly: 1 / 3, semiannual: 1 / 6, yearly: 1 / 12 };
type Rec = { type: string; amountCents: number; frequency: string; deletedAt: string | null; endDate?: string | null; toAccountId?: string | null };

export function budget(txs: Transaction[], transfers: Transfer[], accounts: Account[], liquidCents: number, now = new Date(), salaryOnly = false, goals: Goal[] = [], recurrings: Rec[] = []): Budget {
  const debts = new Set(accounts.filter((a) => a.type === 'debt').map((a) => a.id));
  const savings = new Set(accounts.filter((a) => a.type === 'savings').map((a) => a.id));
  const accGoal = new Set(accounts.map((a) => splitDesc(a.description).plan?.goalId).filter(Boolean) as string[]);
  const ownGoals = goals.filter((g) => g.deletedAt === null && !accGoal.has(g.id));
  const keys = Array.from({ length: 6 }, (_, i) => ym(new Date(now.getFullYear(), now.getMonth() - 1 - i, 1)));
  const live = txs.filter((t) => t.deletedAt === null);
  const rows = keys.map((k) => {
    const m = live.filter((t) => t.date.startsWith(k)), trs = transfers.filter((t) => t.deletedAt === null && t.date.startsWith(k));
    const goalIn = ownGoals.reduce((a, g) => a + (g.contributions ?? []).filter((c) => c.date?.startsWith(k)).reduce((x, c) => x + c.cents, 0), 0);
    return {
      k, n: m.length,
      inc: m.filter((t) => t.type === 'income' && !t.transferId && (!salaryOnly || t.id.startsWith('sal-'))).reduce((a, t) => a + t.amountCents, 0),
      exp: m.filter((t) => t.type === 'expense' && !t.transferId && !t.id.startsWith('tr-')).reduce((a, t) => a + t.amountCents, 0),
      debt: trs.filter((t) => debts.has(t.toAccountId)).reduce((a, t) => a + t.amountCents, 0),
      save: trs.filter((t) => savings.has(t.toAccountId) && !savings.has(t.fromAccountId)).reduce((a, t) => a + t.amountCents, 0) + Math.max(0, goalIn),
    };
  }).filter((r) => r.n > 0 && r.inc > 0);
  if (rows.length < 2) return { months: rows.length, ...EMPTY };
  // despesas e prestações recorrentes ativas: um mês nunca conta menos do que isto (a pessoa tem de as conseguir pagar)
  const today = `${ym(now)}-${String(now.getDate()).padStart(2, '0')}`;
  const recM = (pick: (r: Rec) => boolean) => Math.round(recurrings.filter((r) => r.deletedAt === null && r.type === 'expense' && (!r.endDate || r.endDate >= today) && pick(r)).reduce((a, r) => a + r.amountCents * (PER_MONTH[r.frequency] ?? 1), 0));
  const recExp = recM((r) => !r.toAccountId), recDebt = recM((r) => !!r.toAccountId && debts.has(r.toAccountId));
  const planDebt = accounts.filter((a) => a.type === 'debt').reduce((s, a) => s + (splitDesc(a.description).plan?.monthlyCents ?? 0), 0);
  for (const r of rows) { r.exp = Math.max(r.exp, recExp); r.debt = Math.max(r.debt, recDebt, planDebt); }
  // o que a pessoa combinou juntar por mês (contas de poupança e metas com valor por mês)
  const planned = accounts.filter((a) => a.type === 'savings').reduce((a, x) => a + (splitDesc(x.description).plan?.monthlyCents ?? 0), 0)
    + ownGoals.reduce((a, g) => a + (splitDesc(g.notes).plan?.monthlyCents ?? 0), 0);
  const incomeCents = median(rows.map((r) => r.inc)), spendCents = median(rows.map((r) => r.exp)), debtCents = median(rows.map((r) => r.debt));
  const saveCents = Math.max(median(rows.map((r) => r.save)), planned);
  const free = rows.map((r) => r.inc - r.exp - r.debt - Math.max(r.save, planned)), sorted = [...free].sort((a, b) => a - b);
  // o mais prudente entre o mês do meio e um mês fraco
  const weak = sorted[Math.floor((sorted.length - 1) / 4)], freeCents = Math.max(0, Math.round((median(free) + weak) / 2));
  const extraCents = round(freeCents / 2, 500);
  // despesas habituais por categoria (média dos meses usados)
  const used = new Set(rows.map((r) => r.k)), byCat = new Map<string, number>();
  for (const t of live) if (t.type === 'expense' && !t.transferId && !t.id.startsWith('tr-') && used.has(t.date.slice(0, 7))) byCat.set(t.categoryId, (byCat.get(t.categoryId) ?? 0) + t.amountCents);
  const topCats = [...byCat].map(([categoryId, c]) => ({ categoryId, cents: Math.round(c / rows.length) })).sort((a, b) => b.cents - a.cents).slice(0, 4);
  return { months: rows.length, incomeCents, spendCents, debtCents, saveCents, freeCents, extraCents, keepCents: freeCents - extraCents, lumpCents: Math.max(0, round((liquidCents - (spendCents + debtCents) * 3) / 2, 5000)), topCats };
}

/** Cabe no mês? O mesmo critério do Planeamento: até metade do que sobra é tranquilo, até tudo é à justa. */
export type Fit = 'ok' | 'meh' | 'tight';
export const fitOf = (extraCents: number, freeCents: number): Fit => (extraCents <= freeCents * 0.5 ? 'ok' : extraCents <= freeCents ? 'meh' : 'tight');

/** Quanto se abate hoje por mês: o valor combinado ou a média do que tem sido pago. */
export function usualPayment(planMonthly: number, accId: string, transfers: Transfer[], now = new Date()): number {
  if (planMonthly > 0) return planMonthly;
  const keys = Array.from({ length: 6 }, (_, i) => ym(new Date(now.getFullYear(), now.getMonth() - 1 - i, 1)));
  const v = keys.map((k) => transfers.filter((t) => t.deletedAt === null && t.toAccountId === accId && t.date.startsWith(k)).reduce((a, t) => a + t.amountCents, 0)).filter((x) => x > 0);
  return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : 0;
}

export interface Option { extra: number; monthly: number; effect: Effect }
/** Três formas de acabar mais cedo: leve, equilibrada e a mais rápida dentro do que é seguro. */
export function options(left: number, base: number, rate: number, b: Budget): Option[] {
  const out: Option[] = [];
  for (const k of [0.35, 0.65, 1]) {
    const extra = round(b.extraCents * k, 500), effect = extra > 0 ? simulate(left, base, rate, 0, base + extra) : null;
    if (effect && !out.some((o) => o.extra === extra)) out.push({ extra, monthly: base + extra, effect });
  }
  return out;
}

/** Sugestões para os avisos: em cada dívida com valor por mês, se o orçamento deixa pagar mais sem aperto,
 *  a opção "equilibrada" (ou a única que houver) e quanto tempo se ganha. Só quando se ganha pelo menos 1 mês. */
export function boostTips(txs: Transaction[], transfers: Transfer[], accounts: Account[], balOf: (a: Account) => number, goals: Goal[] = [], recurrings: Parameters<typeof budget>[7] = [], now = new Date()) {
  const b = budget(txs, transfers, accounts, 0, now, false, goals, recurrings);
  if (b.months < 2 || b.extraCents <= 0) return [];
  const out: Array<{ acc: Account; extra: number; monthly: number; saveMonths: number; saveInterestCents: number }> = [];
  for (const a of accounts) {
    if (a.deletedAt !== null || a.type !== 'debt') continue;
    const plan = splitDesc(a.description).plan, left = Math.max(0, balOf(a));
    const base = usualPayment(plan?.monthlyCents ?? 0, a.id, transfers, now);
    if (!plan || left <= 0 || base <= 0) continue;
    const opts = options(left, base, plan.rate ?? 0, b), o = opts[opts.length === 3 ? 1 : 0];
    if (o && o.effect.saveMonths >= 1) out.push({ acc: a, extra: o.extra, monthly: o.monthly, saveMonths: o.effect.saveMonths, saveInterestCents: o.effect.saveInterestCents });
  }
  return out;
}

/** Metas com valor por mês: se o orçamento deixa juntar mais sem aperto, quanto tempo se ganha. */
export function goalTips(txs: Transaction[], transfers: Transfer[], accounts: Account[], goals: Goal[] = [], recurrings: Parameters<typeof budget>[7] = [], now = new Date()) {
  const b = budget(txs, transfers, accounts, 0, now, false, goals, recurrings);
  if (b.months < 2 || b.extraCents <= 0) return [];
  const extra = Math.floor((b.extraCents * 0.65) / 500) * 500, out: Array<{ goal: Goal; extra: number; saveMonths: number }> = [];
  if (extra <= 0) return out;
  for (const g of goals) {
    if (g.deletedAt !== null) continue;
    const m = splitDesc(g.notes ?? '').plan?.monthlyCents ?? 0, left = g.targetCents - (g.currentCents ?? 0);
    if (m <= 0 || left <= 0) continue;
    const a = Math.ceil(left / m), c = Math.ceil(left / (m + extra));
    if (a - c >= 1) out.push({ goal: g, extra, saveMonths: a - c });
  }
  return out;
}
