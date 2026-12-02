// Relatório mensal ("Revisão do mês"): UM só cálculo puro (testável) para o pop-up.
// Reutiliza o que a app já sabe: salários + rendimentos reais (como o Planeamento), transferências internas fora das
// despesas e rendimentos, poupanças e dívidas pelas transferências, metas (goalEta), gastos pontuais (oneOffExpenses),
// subscrições (detectSubscriptions) e o mês seguinte (monthFree). Devolve números e códigos; o texto é da interface.
import type { Account, Goal, Transaction, Transfer } from '../db/database';
import { accountBalanceCents, salariesUntil } from './accounts';
import { pctDelta } from './compare';
import { isEmergencyAcc } from './accKind';
import { payoff, planInfo, splitDesc, goalValueCents } from './debtPlan';
import { goalEtaMonths, goalMonthlyIn, type GoalData } from './goalEta';
import { isGoalPaused } from './goalPause';
import { debtRoom, monthFree } from './monthFree';
import { lastDayOf, oneOffExpenses, type PlanInput } from './planning';
import { detectSubscriptions } from './premium';
import { isSalaryTx } from './salaryTx';

const pad = (n: number) => String(n).padStart(2, '0');
export const reportKey = (y: number, m0: number) => { const d = new Date(y, m0, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
const shift = (y: number, m0: number, k: number) => { const d = new Date(y, m0 + k, 1); return { y: d.getFullYear(), m: d.getMonth() }; };
const roundDown = (c: number, step: number) => Math.max(0, Math.floor(c / step) * step);
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

// ───────────────────────── tipos
export type HealthKey = 'save' | 'control' | 'balance' | 'debt';
export interface HealthPart { key: HealthKey; score: number; max: number }
export type HealthLevel = 'great' | 'good' | 'fair' | 'warn' | 'low';
export interface Health { score: number | null; parts: HealthPart[]; level: HealthLevel | null }

export interface Baseline { months: number; total: number; byCat: Map<string, number>; extended: boolean }
export interface CatDelta { catId: string; cents: number; avg: number; diff: number; pct: number | null; oneOff: number }
export interface BudgetCheck { total: number; within: number; over: Array<{ catId: string; spent: number; limit: number }> }

export interface MonthCore {
  key: string; y: number; m: number;
  income: number; spent: number;
  savedIn: number; savedOut: number; saved: number; // saved = entrou − saiu das poupanças (líquido)
  debtPaid: number; debtLeft: number; debtDelta: number | null; // debtDelta > 0 = a dívida desceu
  leftover: number; // rendimento − gastos − dívidas − poupança: dinheiro que ficou parado
  rate: number | null; // % do rendimento posta de lado (0..1+); null sem rendimento
  days: number; hasData: boolean;
  base: Baseline | null; habitual: number; // gastos do mês sem os pontuais
  oneOffs: Transaction[];
  budgets: BudgetCheck;
  health: Health;
}

export interface Alert { kind: 'oneoff' | 'rise' | 'budget' | 'subNew' | 'deficit' | 'planMiss'; tone: 'warn' | 'info'; catId?: string; cents?: number; pct?: number | null; text?: string; count?: number }
export interface Opportunity { kind: 'idle' | 'catBack' | 'subs' | 'debtExtra'; cents: number; catId?: string; name?: string; count?: number }
export interface SubInfo { name: string; monthlyCents: number; annualCents: number; isNew: boolean; categoryId: string }
export interface GoalEvo { id: string; name: string; target: number; cur: number; before: number; added: number; pct: number; pctBefore: number; reached: boolean; paused: boolean; etaMonths: number | null; etaKey: string | null; targetKey: string | null; onTrack: boolean | null; planned: number; metPlan: boolean | null; need: number | null; left: number; pace: number; status: 'done' | 'ok' | 'late' | 'idle'; accel: { extra: number; monthsSaved: number } | null }
export interface LimitStatus { catId: string; limit: number; spent: number; pct: number; status: 'ok' | 'near' | 'over'; excess: number; excessPct: number }
/** Poupança com plano: quanto devia entrar por mês, quanto entrou e quando chega ao objetivo. */
export interface SavePlan { id: string; name: string; planned: number; added: number; met: boolean | null; balance: number; target: number; ratio: number; etaMonths: number | null; deadline: string | null; onTime: boolean | null; emergency: boolean }
/** Dívida: prestação planeada vs paga, quanto falta e, havendo folga, quanto mais cedo acabava. */
export interface DebtPlanStatus { id: string; name: string; planned: number; paid: number; met: boolean | null; left: number; start: number; ratio: number; reduced: number; months: number | null; deadline: string | null; onTime: boolean | null; extra: number; monthsSaved: number | null; prevLeft: number; paidOff: boolean }
export interface Miss { kind: 'goal' | 'limit' | 'save' | 'debt'; name?: string; catId?: string; cents: number; pct?: number }
export interface Plans { limits: LimitStatus[]; saves: SavePlan[]; debts: DebtPlanStatus[]; met: number; total: number; miss: { kind: 'goal' | 'save' | 'debt'; name: string; cents: number } | null; misses: Miss[] }
export interface PrepPay { date: string; label: string; cents: number; kind: string }
export interface Prep { key: string; asOf: string; incomeCents: number; incomeSource: 'confirmed' | 'usual' | 'none'; fixed: number; reserve: number; debts: number; daily: number; saveTarget: number; available: number; enough: boolean; payments: PrepPay[]; stale: boolean }
export interface RecordItem { kind: 'saved' | 'spend' | 'rate' | 'debt'; cents: number; rate?: number; key: string; isNow: boolean; prevBest: number | null }
export type Tier = 0 | 1 | 2 | 3 | 4; // 0 por ganhar · 1 Bronze · 2 Prata · 3 Ouro · 4 Platina
export interface Achievement { id: 'log' | 'less' | 'limits' | 'save' | 'left' | 'debt' | 'goals' | 'safe' | 'grow'; ok: boolean; tier: Tier; streak: number; nextIn: number | null; n?: number }
export type AdviceKind = 'start' | 'deficit' | 'debt' | 'save' | 'category' | 'keep';
export interface Advice { kind: AdviceKind; cents: number; catId?: string; name?: string; months?: number | null; rate?: number; newRate?: number; pct?: number | null; goal?: string; actions: Array<'debt' | 'save' | 'limits' | 'subs' | 'goals' | 'plan'> }

export type Tone = 'perfect' | 'good' | 'mid' | 'low';
export interface TrendPt { key: string; income: number; spent: number; saved: number; net: number; rate: number | null }
export interface CatRank { catId: string; cents: number; share: number; prev: number; delta: number; pct: number | null; avg: number; over: boolean }
export interface Split { spent: number; saved: number; debt: number; left: number }
export interface Dest { kind: 'save' | 'goal' | 'debt'; name: string; cents: number }
export interface Cheer { kind: 'goalDone' | 'debtDone' | 'limitsOk' | 'plansOk' | 'rate' | 'record' | 'noDeficit'; name?: string; cents?: number; pct?: number }
export interface Win { kind: 'rate' | 'spendLow' | 'limitsOk' | 'goalMoved' | 'debtDown' | 'plansOk' | 'netUp'; cents?: number; pct?: number; name?: string }
export interface Focus { kind: 'limitOver' | 'planMiss' | 'spendHigh' | 'deficit' | 'oneoff' | 'rateLow' | 'noEmergency' | 'subs'; cents?: number; catId?: string; name?: string; pct?: number }
export interface ActionRec { kind: 'goal' | 'limit' | 'emergency' | 'debt' | 'save' | 'subs'; catId?: string; cents?: number; name?: string; accId?: string; monthly?: number }
export interface Tip { kind: 'deficit' | 'cat' | 'save' | 'limit' | 'subs' | 'debt' | 'log' | 'plan'; cents?: number; catId?: string; name?: string; count?: number }

export interface MonthReport {
  y: number; m: number; key: string; isCurrent: boolean; hist: number; empty: boolean;
  core: MonthCore; prev: MonthCore | null;
  cats: { over: CatDelta[]; under: CatDelta[]; baseMonths: number; extended: boolean; low: boolean };
  alerts: Alert[]; opps: Opportunity[]; subs: { monthly: number; count: number; top: SubInfo[] };
  prep: Prep | null; goals: GoalEvo[]; records: RecordItem[] | null; achievements: Achievement[]; advice: Advice;
  tone: Tone; tips: Tip[]; plans: Plans;
  net: number; prevNet: number | null; netPct: number | null;
  trend: TrendPt[]; avg3: { n: number; income: number; spent: number; saved: number; rate: number | null } | null;
  catRank: CatRank[]; topSaved: { catId: string; cents: number } | null; split: Split; dest: Dest[];
  cheers: Cheer[]; wins: Win[]; focus: Focus[]; actions: ActionRec[]; hasEmergency: boolean;
}

// ───────────────────────── índices (uma só passagem pelos dados)
interface Idx {
  inp: PlanInput; exp: Map<string, Transaction[]>; inc: Map<string, Transaction[]>; sal: Map<string, number>; days: Map<string, Set<string>>; tr: Map<string, Transfer[]>;
  sav: Set<string>; debt: Account[]; cache: Map<string, number>;
}
const push = <T,>(m: Map<string, T[]>, k: string, v: T) => { const a = m.get(k); if (a) a.push(v); else m.set(k, [v]); };
function index(inp: PlanInput): Idx {
  const exp = new Map<string, Transaction[]>(), inc = new Map<string, Transaction[]>(), days = new Map<string, Set<string>>(), sal = new Map<string, number>(), tr = new Map<string, Transfer[]>();
  for (const t of inp.txs) {
    if (t.deletedAt !== null || isSalaryTx(t)) continue;
    const k = t.date.slice(0, 7);
    if (!days.has(k)) days.set(k, new Set());
    days.get(k)!.add(t.date);
    if (t.transferId || t.id.startsWith('tr-')) continue; // transferências internas: nunca são despesa nem rendimento
    push(t.type === 'expense' ? exp : inc, k, t);
  }
  for (const s of inp.salaries) if (s.deletedAt === null) { const k = `${s.year}-${pad(s.month)}`; sal.set(k, (sal.get(k) ?? 0) + s.amountCents); }
  for (const t of inp.transfers) if (t.deletedAt === null) push(tr, t.date.slice(0, 7), t);
  return { inp, exp, inc, sal, days, tr, sav: new Set(inp.accounts.filter((a) => a.type === 'savings').map((a) => a.id)), debt: inp.accounts.filter((a) => a.type === 'debt'), cache: new Map() };
}

/** O que se deve (todas as dívidas) no fim de um dia. */
function debtLeftAt(ix: Idx, endIso: string): number {
  const hit = ix.cache.get(endIso);
  if (hit !== undefined) return hit;
  const { inp } = ix, y = Number(endIso.slice(0, 4)), m = Number(endIso.slice(5, 7));
  const txs = inp.txs.filter((t) => t.date <= endIso), trs = inp.transfers.filter((t) => t.date <= endIso), sal = salariesUntil(inp.salaries, y, m);
  const v = sum(ix.debt.filter((a) => a.createdAt.slice(0, 10) <= endIso).map((a) => Math.max(0, accountBalanceCents(a, txs, inp.accounts, sal, trs))));
  ix.cache.set(endIso, v); return v;
}

// ───────────────────────── mês isolado
interface Basic { income: number; spent: number; savedIn: number; savedOut: number; saved: number; debtPaid: number; days: number; hasData: boolean }
function basic(ix: Idx, y: number, m0: number): Basic {
  const k = reportKey(y, m0);
  const spent = sum((ix.exp.get(k) ?? []).map((t) => t.amountCents));
  const income = (ix.sal.get(k) ?? 0) + sum((ix.inc.get(k) ?? []).map((t) => t.amountCents));
  const trs = ix.tr.get(k) ?? [], debtIds = new Set(ix.debt.map((a) => a.id));
  const savedIn = sum(trs.filter((t) => ix.sav.has(t.toAccountId) && !ix.sav.has(t.fromAccountId)).map((t) => t.amountCents));
  const savedOut = sum(trs.filter((t) => ix.sav.has(t.fromAccountId) && !ix.sav.has(t.toAccountId)).map((t) => t.amountCents));
  const debtPaid = sum(trs.filter((t) => debtIds.has(t.toAccountId) && !debtIds.has(t.fromAccountId)).map((t) => t.amountCents));
  return { income, spent, savedIn, savedOut, saved: savedIn - savedOut, debtPaid, days: ix.days.get(k)?.size ?? 0, hasData: spent > 0 || income > 0 || savedIn > 0 || debtPaid > 0 };
}

/** Média habitual: 3 meses anteriores com despesas (até 6 se neles houver gastos extraordinários), sem esses gastos. */
function baseline(ix: Idx, y: number, m0: number, curRows: Transaction[]): { base: Baseline | null; oneOffIds: Set<string> } {
  const monthsWithData: Array<{ k: string; rows: Transaction[] }> = [];
  for (let i = 1; i <= 12 && monthsWithData.length < 6; i++) {
    const s = shift(y, m0, -i), k = reportKey(s.y, s.m), rows = ix.exp.get(k) ?? [];
    if (rows.length) monthsWithData.push({ k, rows });
  }
  if (!monthsWithData.length) return { base: null, oneOffIds: new Set(oneOffExpenses(curRows).map((t) => t.id)) };
  const first3 = monthsWithData.slice(0, 3), extended = oneOffExpenses(first3.flatMap((x) => x.rows)).length > 0 && monthsWithData.length > 3;
  const win = extended ? monthsWithData : first3, rows = win.flatMap((x) => x.rows);
  const oneOffIds = new Set(oneOffExpenses([...rows, ...curRows]).map((t) => t.id));
  const byCat = new Map<string, number>();
  for (const t of rows) if (!oneOffIds.has(t.id)) byCat.set(t.categoryId, (byCat.get(t.categoryId) ?? 0) + t.amountCents);
  for (const [c, v] of byCat) byCat.set(c, Math.round(v / win.length));
  return { base: { months: win.length, total: sum([...byCat.values()]), byCat, extended }, oneOffIds };
}

const lin = (v: number, a: number, b: number) => Math.max(0, Math.min(1, (v - a) / (b - a))); // 0 em a, 1 em b

function healthOf(b: Basic, base: Baseline | null, habitual: number, budgets: BudgetCheck, debtLeft: number, debtDelta: number | null, hadDebt: boolean): Health {
  const parts: HealthPart[] = [];
  const rate = b.income > 0 ? Math.max(0, b.saved) / b.income : null;
  if (rate !== null) parts.push({ key: 'save', max: 30, score: Math.round(lin(rate, 0, 0.2) * 30) });
  // controlo: ritmo face à média habitual + limites cumpridos (ou, sem histórico, peso das despesas no rendimento)
  const ctl: number[] = [];
  if (base && base.total > 0) { const r = habitual / base.total; ctl.push(r <= 0.9 ? 1 : r <= 1 ? 1 - (r - 0.9) * 2 : 0.8 * (1 - lin(r, 1, 1.4))); }
  if (budgets.total > 0) ctl.push(budgets.within / budgets.total);
  if (!ctl.length && b.income > 0 && b.spent > 0) ctl.push(1 - lin(b.spent / b.income, 0.6, 1));
  if (ctl.length) parts.push({ key: 'control', max: 30, score: Math.round((sum(ctl) / ctl.length) * 30) });
  if (b.income > 0) { const mg = (b.income - b.spent) / b.income; parts.push({ key: 'balance', max: 20, score: Math.round((mg >= 0 ? 0.5 + 0.5 * lin(mg, 0, 0.25) : 0.5 * (1 - lin(-mg, 0, 0.25))) * 20) }); }
  if (hadDebt || b.debtPaid > 0) parts.push({ key: 'debt', max: 20, score: Math.round((debtDelta !== null && debtDelta > 0 ? 1 : b.debtPaid > 0 ? 0.5 : debtLeft > 0 ? 0 : 1) * 20) });
  const max = sum(parts.map((p) => p.max));
  if (max < 50) return { score: null, parts, level: null };
  const score = Math.round((sum(parts.map((p) => p.score)) / max) * 100);
  return { score, parts, level: score >= 80 ? 'great' : score >= 65 ? 'good' : score >= 50 ? 'fair' : score >= 35 ? 'warn' : 'low' };
}

function core(ix: Idx, y: number, m0: number): MonthCore {
  const k = reportKey(y, m0), b = basic(ix, y, m0), curRows = ix.exp.get(k) ?? [];
  const { base, oneOffIds } = baseline(ix, y, m0, curRows);
  const oneOffs = curRows.filter((t) => oneOffIds.has(t.id)), habitual = b.spent - sum(oneOffs.map((t) => t.amountCents));
  const bud = ix.inp.budgets.filter((x) => x.deletedAt === null && x.year === y && x.month === m0 + 1);
  const byCat = new Map<string, number>();
  for (const t of curRows) byCat.set(t.categoryId, (byCat.get(t.categoryId) ?? 0) + t.amountCents);
  const over = bud.filter((x) => (byCat.get(x.categoryId) ?? 0) > x.limitCents).map((x) => ({ catId: x.categoryId, spent: byCat.get(x.categoryId) ?? 0, limit: x.limitCents }));
  const budgets: BudgetCheck = { total: bud.length, within: bud.length - over.length, over };
  const end = lastDayOf(y, m0), ps = shift(y, m0, -1), prevEnd = lastDayOf(ps.y, ps.m);
  const debtLeft = debtLeftAt(ix, end), hadAny = ix.debt.some((a) => a.createdAt.slice(0, 10) <= prevEnd);
  const debtDelta = hadAny ? debtLeftAt(ix, prevEnd) - debtLeft : null;
  const rate = b.income > 0 ? Math.max(0, b.saved) / b.income : null;
  return {
    key: k, y, m: m0, ...b, debtLeft, debtDelta, leftover: b.income - b.spent - b.debtPaid - Math.max(0, b.saved), rate,
    base, habitual, oneOffs, budgets, health: healthOf(b, base, habitual, budgets, debtLeft, debtDelta, hadAny),
  };
}

// ───────────────────────── análise por categoria
function categories(c: MonthCore, rows: Transaction[]): MonthReport['cats'] {
  const base = c.base;
  if (!base) return { over: [], under: [], baseMonths: 0, extended: false, low: true };
  const ids = new Set(c.oneOffs.map((t) => t.id)), cur = new Map<string, number>(), one = new Map<string, number>();
  for (const t of rows) { if (ids.has(t.id)) one.set(t.categoryId, (one.get(t.categoryId) ?? 0) + t.amountCents); else cur.set(t.categoryId, (cur.get(t.categoryId) ?? 0) + t.amountCents); }
  const all = new Set([...cur.keys(), ...base.byCat.keys()]), out: CatDelta[] = [];
  for (const catId of all) {
    const cents = cur.get(catId) ?? 0, avg = base.byCat.get(catId) ?? 0, diff = cents - avg;
    out.push({ catId, cents, avg, diff, pct: avg > 0 ? Math.round((diff / avg) * 100) : null, oneOff: one.get(catId) ?? 0 });
  }
  // relevante: pelo menos 10 € de diferença e 15% (categorias novas: pelo menos 20 €)
  const sig = (x: CatDelta) => Math.abs(x.diff) >= 1000 && (x.pct === null ? Math.abs(x.diff) >= 2000 : Math.abs(x.pct) >= 15);
  const over = out.filter((x) => x.diff > 0 && sig(x)).sort((a, b) => b.diff - a.diff).slice(0, 3);
  const under = out.filter((x) => x.diff < 0 && sig(x)).sort((a, b) => a.diff - b.diff).slice(0, 3);
  return { over, under, baseMonths: base.months, extended: base.extended, low: base.months < 2 };
}

// ───────────────────────── metas
function goalsEvo(ix: Idx, y: number, m0: number, room = 0): GoalEvo[] {
  const { inp } = ix, end = lastDayOf(y, m0), endD = new Date(y, m0 + 1, 0), d: GoalData = { txs: inp.txs, accounts: inp.accounts, transfers: inp.transfers, salaries: inp.salaries };
  const txs = inp.txs.filter((t) => t.date <= end), trs = inp.transfers.filter((t) => t.date <= end), sal = salariesUntil(inp.salaries, y, m0 + 1), k = reportKey(y, m0);
  const at = (g: Goal): number => g.accountIds?.length
    ? sum(inp.accounts.filter((a) => g.accountIds!.includes(a.id)).map((a) => goalValueCents(a, accountBalanceCents(a, txs, inp.accounts, sal, trs))))
    : Math.max(0, g.currentCents - sum((g.contributions ?? []).filter((c) => c.date > end).map((c) => c.cents)));
  const out: GoalEvo[] = [];
  for (const g of inp.goals) {
    if (g.deletedAt !== null || g.targetCents <= 0 || g.startDate.slice(0, 7) > k) continue;
    const arr = goalMonthlyIn(g, d, endD), cur = at(g), added = arr[7] ?? 0, before = Math.max(0, cur - added), reached = cur >= g.targetCents && before < g.targetCents;
    if (cur >= g.targetCents && !reached) continue; // já estava concluída antes deste mês
    const eta = reached ? 0 : goalEtaMonths(g, cur, d, endD), etaKey = eta === null ? null : reportKey(y, m0 + eta), targetKey = g.targetDate ? g.targetDate.slice(0, 7) : null;
    const planned = splitDesc(g.notes).plan?.monthlyCents ?? 0, monthsLeft = targetKey ? (Number(targetKey.slice(0, 4)) - y) * 12 + Number(targetKey.slice(5, 7)) - 1 - m0 : 0;
    const pace = planned > 0 ? planned : Math.max(0, Math.round(sum(arr.slice(5, 8)) / 3));
    const needM = !reached && monthsLeft > 0 ? Math.ceil((g.targetCents - cur) / monthsLeft) : null;
    out.push({ id: g.id, name: g.name, target: g.targetCents, cur, before, added, pct: Math.min(1, cur / g.targetCents), pctBefore: Math.min(1, before / g.targetCents), reached, paused: isGoalPaused(g, end), etaMonths: eta, etaKey, targetKey, onTrack: etaKey && targetKey ? etaKey <= targetKey : null, planned, metPlan: planned > 0 ? added >= planned : null, need: needM, left: Math.max(0, g.targetCents - cur), pace, accel: null,
      status: reached ? 'done' : (planned > 0 && added < planned) || (etaKey && targetKey && etaKey > targetKey) ? 'late' : added <= 0 && pace <= 0 ? 'idle' : 'ok' });
  }
  // folga para acelerar: reparte o que sobrou do mês pelas metas em curso e vê quantos meses se ganham
  const act = out.filter((g) => !g.reached && !g.paused && g.pace > 0), extra = roundDown(room / Math.max(1, act.length), 500);
  if (extra >= 500) for (const g of act) {
    const saved = Math.ceil(g.left / g.pace) - Math.ceil(g.left / (g.pace + extra));
    if (saved >= 1) g.accel = { extra, monthsSaved: saved };
  }
  return out.sort((a, b) => Number(b.reached) - Number(a.reached) || b.added - a.added || b.pct - a.pct);
}

// ───────────────────────── subscrições
function subscriptions(ix: Idx, y: number, m0: number): MonthReport['subs'] & { newOnes: SubInfo[] } {
  const end = lastDayOf(y, m0), k = reportKey(y, m0), rows: Transaction[] = [];
  for (const [mk, v] of ix.exp) if (mk <= k) rows.push(...v);
  const list = detectSubscriptions(rows, new Date(y, m0 + 1, 0, 12)).filter((s) => s.daysUntil >= -45 && s.lastDate <= end);
  const info: SubInfo[] = list.map((s) => ({ name: s.name, monthlyCents: Math.round(s.annualCents / 12), annualCents: s.annualCents, isNew: s.count === 2 && s.lastDate.startsWith(k), categoryId: s.categoryId }));
  return { monthly: sum(info.map((s) => s.monthlyCents)), count: info.length, top: info.slice(0, 3), newOnes: info.filter((s) => s.isNew) };
}

// ───────────────────────── mês seguinte
/** Os dados "vistos a partir do fecho do mês revisto" (o que já foi registado depois não entra duas vezes). null = mês antigo demais. */
function refInput(ix: Idx, y: number, m0: number): PlanInput | null {
  const inp = ix.inp, ty = Number(inp.today.slice(0, 4)), tm = Number(inp.today.slice(5, 7)) - 1, n = shift(y, m0, 1);
  if (n.y * 12 + n.m < ty * 12 + tm) return null;
  const asOf = lastDayOf(y, m0);
  return y * 12 + m0 === ty * 12 + tm ? inp : { ...inp, today: asOf, txs: inp.txs.filter((t) => t.date <= asOf), transfers: inp.transfers.filter((t) => t.date <= asOf) };
}

// ───────────────────────── cumprimento dos planos: limites, poupanças, dívidas e metas
function plansOf(ix: Idx, y: number, m0: number, goals: GoalEvo[]): Plans {
  const { inp } = ix, end = lastDayOf(y, m0), endD = new Date(y, m0 + 1, 0), ps = shift(y, m0, -1), prevEnd = lastDayOf(ps.y, ps.m), k = reportKey(y, m0);
  const txs = inp.txs.filter((t) => t.date <= end), trs = inp.transfers.filter((t) => t.date <= end), sal = salariesUntil(inp.salaries, y, m0 + 1);
  const ptxs = inp.txs.filter((t) => t.date <= prevEnd), ptrs = inp.transfers.filter((t) => t.date <= prevEnd), psal = salariesUntil(inp.salaries, ps.y, ps.m + 1);
  const byCat = new Map<string, number>();
  for (const t of ix.exp.get(k) ?? []) byCat.set(t.categoryId, (byCat.get(t.categoryId) ?? 0) + t.amountCents);
  const limits: LimitStatus[] = inp.budgets.filter((b) => b.deletedAt === null && b.year === y && b.month === m0 + 1 && b.limitCents > 0).map((b) => {
    const spent = byCat.get(b.categoryId) ?? 0, pct = spent / b.limitCents;
    return { catId: b.categoryId, limit: b.limitCents, spent, pct, status: pct > 1 ? 'over' as const : pct >= 0.85 ? 'near' as const : 'ok' as const, excess: Math.max(0, spent - b.limitCents), excessPct: Math.max(0, spent - b.limitCents) / b.limitCents };
  }).sort((a, b) => b.pct - a.pct);
  const saves: SavePlan[] = [], debts: DebtPlanStatus[] = [], rateOf = (id: string) => splitDesc(inp.accounts.find((x) => x.id === id)?.description ?? '').plan?.rate ?? 0;
  for (const a of inp.accounts) {
    if (a.deletedAt !== null || a.type === 'spending' || a.createdAt.slice(0, 10) > end) continue;
    const plan = splitDesc(a.description).plan, bal = accountBalanceCents(a, txs, inp.accounts, sal, trs), pi = planInfo(a, bal, trs, undefined, endD);
    if (a.type === 'savings') {
      if (!plan || (!(plan.monthlyCents > 0) && !((plan.target ?? 0) > 0))) continue; // sem plano não há o que cumprir
      saves.push({ id: a.id, name: a.name, planned: plan.monthlyCents ?? 0, added: pi.inMonth, met: (plan.monthlyCents ?? 0) > 0 ? pi.inMonth >= plan.monthlyCents : null, balance: bal, target: pi.total, ratio: pi.ratio, etaMonths: pi.months, deadline: pi.deadline, onTime: pi.onTime, emergency: plan.kind === 'emergency' });
    } else if (a.type === 'debt') {
      const prevLeft = Math.max(0, accountBalanceCents(a, ptxs, inp.accounts, psal, ptrs));
      if (pi.left <= 0 && pi.inMonth <= 0) continue;
      debts.push({ id: a.id, name: a.name, planned: pi.monthly, paid: pi.inMonth, met: pi.monthly > 0 ? pi.inMonth >= pi.monthly : null, left: pi.left, start: pi.total, ratio: pi.ratio, reduced: a.createdAt.slice(0, 10) <= prevEnd ? Math.max(0, prevLeft - pi.left) : 0, months: pi.months, deadline: pi.deadline, onTime: pi.onTime, extra: 0, monthsSaved: null, prevLeft, paidOff: pi.left <= 0 && prevLeft > 0 });
    }
  }
  // folga para abater mais depressa (o mesmo cálculo prudente das sugestões das dívidas): só na dívida mais cara
  const ref = refInput(ix, y, m0), room = ref ? debtRoom(ref, 0) : null;
  const cand = debts.filter((d) => d.planned > 0 && d.left > 0 && d.months !== null).sort((a, b) => rateOf(b.id) - rateOf(a.id) || b.left - a.left)[0];
  if (cand && room && room.enough && room.extraCents >= 500) {
    const p1 = payoff(cand.left, cand.planned + room.extraCents, rateOf(cand.id));
    cand.extra = room.extraCents; cand.monthsSaved = p1 && cand.months !== null ? Math.max(0, cand.months - p1.months) : null;
  }
  // compromissos: metas com valor por mês (ou data), limites, poupanças e prestações planeadas
  let met = 0, total = 0, miss: Plans['miss'] = null;
  const misses: Miss[] = [];
  const note = (ok: boolean | null, kind: 'goal' | 'save' | 'debt', name: string, cents: number) => { if (ok === null) return; total++; if (ok) met++; else { misses.push({ kind, name, cents }); if (!miss) miss = { kind, name, cents }; } };
  for (const g of goals) { if (g.reached || g.paused) continue; if (g.planned > 0) note(g.metPlan, 'goal', g.name, Math.max(0, g.planned - g.added)); else note(g.onTrack, 'goal', g.name, g.need ? Math.max(0, g.need - g.added) : 0); }
  for (const l of limits) { total++; if (l.status !== 'over') met++; else misses.push({ kind: 'limit', catId: l.catId, cents: l.excess, pct: Math.round(l.excessPct * 100) }); }
  for (const x of saves) note(x.met, 'save', x.name, Math.max(0, x.planned - x.added));
  for (const d of debts) note(d.met, 'debt', d.name, Math.max(0, d.planned - d.paid));
  return { limits, saves, debts, met, total, miss, misses };
}

function prepare(ix: Idx, y: number, m0: number): Prep | null {
  const inp = ix.inp, ty = Number(inp.today.slice(0, 4)), tm = Number(inp.today.slice(5, 7)) - 1, n = shift(y, m0, 1);
  if (n.y * 12 + n.m < ty * 12 + tm) return null; // só faz sentido para o mês em curso ou o que vem
  const current = y * 12 + m0 === ty * 12 + tm, asOf = lastDayOf(y, m0);
  // visto a partir do fecho do mês revisto: o que já foi registado depois não entra duas vezes
  const ref: PlanInput = current ? inp : { ...inp, today: asOf, txs: inp.txs.filter((t) => t.date <= asOf), transfers: inp.transfers.filter((t) => t.date <= asOf) };
  const mf = monthFree(ref, false), ev = mf.p.events;
  const confirmed = sum(ev.filter((e) => (e.kind === 'salary' || e.kind === 'income') && e.cents > 0).map((e) => e.cents));
  const incomeCents = confirmed > 0 ? confirmed : mf.income, source = confirmed > 0 ? 'confirmed' : mf.income > 0 ? 'usual' : 'none';
  const payments = ev.filter((e) => e.cents < 0 && (e.kind === 'recurring' || e.kind === 'oneoff' || e.kind === 'instalment')).sort((a, b) => a.date.localeCompare(b.date) || a.cents - b.cents).slice(0, 5)
    .map((e) => ({ date: e.date, label: e.label, cents: -e.cents, kind: e.kind }));
  return {
    key: reportKey(n.y, n.m), asOf, incomeCents, incomeSource: source, fixed: mf.fixed, reserve: mf.reserve, debts: mf.debts, daily: mf.daily, saveTarget: mf.saveTarget,
    available: incomeCents - mf.spend - mf.saveTarget, enough: source !== 'none' && (mf.enough || confirmed > 0 || mf.fixed > 0), payments,
    stale: !current && inp.today.slice(0, 7) === reportKey(n.y, n.m) && inp.today.slice(8, 10) !== '01',
  };
}

// ───────────────────────── recordes
function recordsOf(ix: Idx, y: number, m0: number, today: string): RecordItem[] | null {
  const rows: Array<{ k: string; b: Basic }> = [];
  for (let i = 0; i < 24; i++) {
    const s = shift(y, m0, -i), k = reportKey(s.y, s.m);
    if (i > 0 || k !== today.slice(0, 7)) { const b = basic(ix, s.y, s.m); if (b.hasData && (b.income > 0 || b.spent > 0)) rows.push({ k, b }); }
  }
  if (rows.length < 2) return null; // um mês sozinho não é recorde de nada
  const out: RecordItem[] = [], cur = reportKey(y, m0);
  const best = (kind: RecordItem['kind'], val: (b: Basic) => number | null, dir: 1 | -1) => {
    const c = rows.map((r) => ({ k: r.k, v: val(r.b) })).filter((x): x is { k: string; v: number } => x.v !== null && (dir === 1 ? x.v > 0 : x.v >= 0)).sort((a, b) => dir * (b.v - a.v) || b.k.localeCompare(a.k));
    if (!c.length) return;
    const top = c[0], second = c.find((x) => x.k !== top.k);
    out.push({ kind, cents: kind === 'rate' ? 0 : top.v, rate: kind === 'rate' ? top.v : undefined, key: top.k, isNow: top.k === cur, prevBest: second ? second.v : null });
  };
  best('saved', (b) => b.saved, 1);
  best('spend', (b) => (b.spent > 0 && b.days >= 8 ? b.spent : null), -1);
  best('rate', (b) => (b.income > 0 ? Math.max(0, b.saved) / b.income : null), 1);
  best('debt', (b) => b.debtPaid, 1);
  return out;
}

// ───────────────────────── conquistas (níveis por hábito: meses seguidos, nunca por dinheiro)
const tierOf = (streak: number): Tier => (streak >= 6 ? 4 : streak >= 3 ? 3 : streak >= 2 ? 2 : streak >= 1 ? 1 : 0);
const nextTier = (streak: number): number | null => (streak >= 6 ? null : streak >= 3 ? 6 - streak : streak >= 2 ? 3 - streak : streak >= 1 ? 2 - streak : 1);

function achievementsOf(cs: MonthCore[], goalMoved: boolean[], hasGoals: boolean): Achievement[] {
  type Crit = (c: MonthCore, p: MonthCore | null, i: number) => boolean | null; // null = não se aplica
  const defs: Array<[Achievement['id'], Crit]> = [
    ['log', (c) => c.days >= 20],
    ['less', (c, p) => (p && p.spent > 0 && c.hasData ? c.spent < p.spent : false)],
    ['limits', (c) => (c.budgets.total > 0 ? c.budgets.over.length === 0 : null)],
    ['save', (c) => c.saved > 0],
    ['left', (c) => c.income > 0 && c.spent < c.income * 0.8],
    ['debt', (c) => (c.debtDelta === null ? null : c.debtPaid > 0 && c.debtDelta > 0)],
    ['goals', (_c, _p, i) => (hasGoals ? goalMoved[i] : null)],
    ['safe', (c) => (c.income > 0 ? c.leftover >= 0 && (!c.base || c.habitual <= c.base.total * 1.1) : false)],
    ['grow', (c, p) => (c.health.score === null ? false : c.health.score >= 75 || (p?.health.score != null && c.health.score >= p.health.score && c.health.score >= 50))],
  ];
  const last = cs.length - 1, out: Achievement[] = [];
  for (const [id, f] of defs) {
    const at = (i: number) => f(cs[i], i > 0 ? cs[i - 1] : null, i);
    const now = at(last);
    if (now === null) continue; // não se aplica (sem dívidas, sem limites, sem metas)
    let streak = 0;
    for (let i = last; i >= 0 && at(i) === true; i--) streak++;
    out.push({ id, ok: now === true, tier: tierOf(streak), streak, nextIn: nextTier(streak) });
  }
  return out;
}

// ───────────────────────── conselho (regras sobre os dados reais; nada inventado)
function adviceOf(r: Pick<MonthReport, 'core' | 'cats' | 'goals' | 'hist'>, ix: Idx): Advice {
  const c = r.core, topOver = r.cats.over[0];
  if (!c.hasData || (c.income <= 0 && c.spent <= 0)) return { kind: 'start', cents: 0, actions: ['plan'] };
  if (c.income > 0 && c.spent > c.income) return { kind: 'deficit', cents: c.spent - c.income, catId: topOver?.catId, pct: topOver?.pct ?? null, actions: ['limits', 'plan'] };
  const room = c.leftover > 0 ? roundDown(c.leftover / 2, 500) : 0;
  if (room >= 500) {
    // dívida com plano: mostra quanto tempo se poupa a abater com a folga do mês
    const debts = ix.debt.map((a) => ({ a, plan: splitDesc(a.description).plan })).filter((x) => x.plan && x.plan.monthlyCents > 0);
    for (const { a, plan } of debts) {
      const left = Math.max(0, accountBalanceCents(a, ix.inp.txs, ix.inp.accounts, salariesUntil(ix.inp.salaries, c.y, c.m + 1), ix.inp.transfers));
      const p0 = payoff(left, plan!.monthlyCents, plan!.rate ?? 0), p1 = payoff(Math.max(0, left - room), plan!.monthlyCents, plan!.rate ?? 0);
      if (left > room && p0 && p1) return { kind: 'debt', cents: room, name: a.name, months: Math.max(0, p0.months - p1.months), actions: ['debt'] };
    }
    if (c.rate !== null && c.rate < 0.1) return { kind: 'save', cents: room, rate: c.rate, newRate: c.income > 0 ? (Math.max(0, c.saved) + room) / c.income : 0, actions: ['save', 'goals'] };
  }
  if (topOver) return { kind: 'category', cents: topOver.diff, catId: topOver.catId, pct: topOver.pct, actions: ['limits'] };
  const g = r.goals.find((x) => !x.paused && !x.reached);
  return { kind: 'keep', cents: Math.max(0, c.leftover), rate: c.rate ?? 0, goal: g?.name, months: g?.etaMonths ?? null, actions: ['goals', 'save'] };
}

// ───────────────────────── tom do mês e ideias práticas
/** Como correu o mês, para a mensagem e a animação: perfeito, bom, médio ou difícil (sem nunca ser negativo na forma). */
function toneOf(score: number | null, ach: Achievement[]): Tone {
  const ratio = ach.length ? ach.filter((a) => a.ok).length / ach.length : 0;
  if (score === null) return ratio >= 0.7 ? 'good' : ratio >= 0.4 ? 'mid' : 'low';
  return score >= 85 && ratio >= 0.7 ? 'perfect' : score >= 65 ? 'good' : score >= 45 ? 'mid' : 'low';
}

/** Até 3 sugestões concretas, tiradas dos números do mês (nada genérico se não houver motivo). */
function tipsOf(c: MonthCore, cats: MonthReport['cats'], subs: { monthly: number; count: number }, ix: Idx, plans: Plans): Tip[] {
  const out: Tip[] = [];
  if (plans.miss) out.push({ kind: 'plan', name: plans.miss.name, cents: plans.miss.cents });
  if (c.income > 0 && c.spent > c.income) out.push({ kind: 'deficit' });
  if (cats.over[0]) out.push({ kind: 'cat', catId: cats.over[0].catId, cents: cats.over[0].diff });
  if (c.income > 0 && (c.rate ?? 0) < 0.1) out.push({ kind: 'save', cents: Math.max(500, Math.ceil((c.income * 0.05) / 500) * 500) });
  if (c.budgets.over[0]) out.push({ kind: 'limit', catId: c.budgets.over[0].catId });
  if (subs.count >= 3 || subs.monthly >= 1500) out.push({ kind: 'subs', count: subs.count, cents: subs.monthly * 12 });
  const debt = ix.debt.find((a) => a.createdAt.slice(0, 10) <= lastDayOf(c.y, c.m));
  if (debt && c.debtPaid === 0 && c.debtLeft > 0) out.push({ kind: 'debt', name: debt.name });
  if (c.hasData && c.days < 10) out.push({ kind: 'log' });
  return out.slice(0, 3);
}

// ───────────────────────── tudo junto
const avgOf = (xs: number[]) => (xs.length ? Math.round(sum(xs) / xs.length) : 0);

/** Evolução, rankings, distribuição do rendimento, parabéns, o que correu bem, o que precisa de atenção e ações recomendadas. */
function insightsOf(ix: Idx, y: number, m0: number, c: MonthCore, pc: MonthCore, goals: GoalEvo[], plans: Plans, subs: { monthly: number; count: number }, records: RecordItem[] | null) {
  const k = reportKey(y, m0), ps = shift(y, m0, -1), pk = reportKey(ps.y, ps.m), inp = ix.inp;
  const trend: TrendPt[] = [];
  for (let i = 5; i >= 0; i--) { const s2 = shift(y, m0, -i), b = basic(ix, s2.y, s2.m); trend.push({ key: reportKey(s2.y, s2.m), income: b.income, spent: b.spent, saved: b.saved, net: b.income - b.spent, rate: b.income > 0 ? Math.max(0, b.saved) / b.income : null }); }
  const prior = trend.slice(0, 5).reverse().filter((t) => t.income > 0 || t.spent > 0).slice(0, 3), rates = prior.filter((t) => t.rate !== null).map((t) => t.rate as number);
  const avg3 = prior.length ? { n: prior.length, income: avgOf(prior.map((t) => t.income)), spent: avgOf(prior.map((t) => t.spent)), saved: avgOf(prior.map((t) => Math.max(0, t.saved))), rate: rates.length ? sum(rates) / rates.length : null } : null;
  const byCat = (key: string) => { const m = new Map<string, number>(); for (const t of ix.exp.get(key) ?? []) m.set(t.categoryId, (m.get(t.categoryId) ?? 0) + t.amountCents); return m; };
  const cm = byCat(k), pm = byCat(pk);
  const catRank: CatRank[] = [...cm].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([catId, cents]) => {
    const prev = pm.get(catId) ?? 0, avg = c.base?.byCat.get(catId) ?? 0;
    return { catId, cents, share: c.spent > 0 ? cents / c.spent : 0, prev, delta: cents - prev, pct: prev > 0 ? Math.round(((cents - prev) / prev) * 100) : null, avg, over: !!c.base && cents > avg * 1.15 && cents - avg >= 1000 };
  });
  let topSaved: { catId: string; cents: number } | null = null;
  if (c.spent > 0) for (const [catId, prev] of pm) { const d = prev - (cm.get(catId) ?? 0); if (d >= 1000 && (!topSaved || d > topSaved.cents)) topSaved = { catId, cents: d }; } // sem despesas no mês não há "gastaste menos"
  const split: Split = { spent: c.spent, saved: Math.max(0, c.saved), debt: c.debtPaid, left: Math.max(0, c.leftover) };
  // para onde foi o dinheiro posto de lado
  const dest: Dest[] = [], trs = ix.tr.get(k) ?? [], nameOf = (id: string) => inp.accounts.find((a) => a.id === id)?.name ?? '', debtIds = new Set(ix.debt.map((a) => a.id));
  const agg = (pred: (t: Transfer) => boolean, kind: Dest['kind']) => { const mm = new Map<string, number>(); for (const t of trs) if (pred(t)) mm.set(nameOf(t.toAccountId), (mm.get(nameOf(t.toAccountId)) ?? 0) + t.amountCents); for (const [name, cents] of mm) dest.push({ kind, name, cents }); };
  agg((t) => ix.sav.has(t.toAccountId) && !ix.sav.has(t.fromAccountId), 'save');
  for (const g of goals) if (g.added > 0 && !inp.goals.find((x) => x.id === g.id)?.accountIds?.length) dest.push({ kind: 'goal', name: g.name, cents: g.added });
  agg((t) => debtIds.has(t.toAccountId) && !debtIds.has(t.fromAccountId), 'debt');
  // só se compara quando os dois meses têm rendimentos ou despesas
  const moves = (x: MonthCore) => x.income > 0 || x.spent > 0;
  const net = c.income - c.spent, prevNet = moves(c) && moves(pc) ? pc.income - pc.spent : null, dNet = prevNet !== null && prevNet > 0 ? pctDelta(net, prevNet) : null, netPct = dNet === null ? null : Math.round(dNet * 100);
  const hasEmergency = inp.accounts.some((a) => a.deletedAt === null && isEmergencyAcc(a));
  // parabéns
  const cheers: Cheer[] = [];
  for (const g of goals) if (g.reached) cheers.push({ kind: 'goalDone', name: g.name, cents: g.target });
  for (const d of plans.debts) if (d.paidOff) cheers.push({ kind: 'debtDone', name: d.name, cents: d.start });
  if (plans.limits.length > 0 && plans.limits.every((l) => l.status !== 'over')) cheers.push({ kind: 'limitsOk', cents: plans.limits.length });
  if (plans.total > 1 && plans.met === plans.total) cheers.push({ kind: 'plansOk', cents: plans.total });
  if (c.rate !== null && c.rate >= 0.2) cheers.push({ kind: 'rate', pct: Math.round(c.rate * 100) });
  const rec = records?.find((x) => x.kind === 'saved' && x.isNow && x.prevBest !== null);
  if (rec) cheers.push({ kind: 'record', cents: rec.cents });
  if (c.income > 0 && net >= 0 && c.spent > 0 && plans.misses.length === 0 && !cheers.length) cheers.push({ kind: 'noDeficit' });
  // o que correu bem / o que precisa de atenção
  const wins: Win[] = [], focus: Focus[] = [];
  if (c.rate !== null && c.rate >= 0.1) wins.push({ kind: 'rate', pct: Math.round(c.rate * 100) });
  if (c.base && c.habitual < c.base.total * 0.95) wins.push({ kind: 'spendLow', cents: c.base.total - c.habitual });
  if (plans.limits.length > 0 && plans.limits.every((l) => l.status !== 'over')) wins.push({ kind: 'limitsOk' });
  const moved = goals.filter((g) => g.added > 0);
  if (moved.length) wins.push({ kind: 'goalMoved', name: moved[0].name, cents: sum(moved.map((g) => g.added)) });
  const down = sum(plans.debts.map((d) => d.reduced));
  if (down > 0) wins.push({ kind: 'debtDown', cents: down });
  if (plans.total > 0 && plans.met === plans.total) wins.push({ kind: 'plansOk' });
  if (prevNet !== null && net > prevNet && net > 0) wins.push({ kind: 'netUp', cents: net - prevNet });
  const ov = plans.limits.find((l) => l.status === 'over');
  if (c.income > 0 && c.spent > c.income) focus.push({ kind: 'deficit', cents: c.spent - c.income });
  if (ov) focus.push({ kind: 'limitOver', catId: ov.catId, cents: ov.excess, pct: Math.round(ov.excessPct * 100) });
  const pm0 = plans.misses.find((x) => x.kind !== 'limit');
  if (pm0) focus.push({ kind: 'planMiss', name: pm0.name, cents: pm0.cents });
  if (c.base && c.habitual > c.base.total * 1.1) focus.push({ kind: 'spendHigh', cents: c.habitual - c.base.total });
  if (c.oneOffs[0]) focus.push({ kind: 'oneoff', cents: c.oneOffs[0].amountCents, name: c.oneOffs[0].description });
  if (c.income > 0 && (c.rate ?? 0) < 0.1) focus.push({ kind: 'rateLow', pct: Math.round((c.rate ?? 0) * 100) });
  if (!hasEmergency && c.income > 0) focus.push({ kind: 'noEmergency' });
  if (subs.count >= 3) focus.push({ kind: 'subs', cents: subs.monthly * 12, name: String(subs.count) });
  // ações concretas (as que já existem nos menus: metas, limites, fundo de emergência, dívidas, poupanças, subscrições)
  const actions: ActionRec[] = [];
  const add = (a: ActionRec) => { if (!actions.some((x) => x.kind === a.kind && x.catId === a.catId)) actions.push(a); };
  // valor sugerido para um limite: a média habitual da categoria (arredondada a 5 €) ou, sem histórico, 90% do que se gastou
  const sugLimit = (catId: string) => { const avg = c.base?.byCat.get(catId) ?? 0, v = avg > 0 ? avg : Math.round((cm.get(catId) ?? 0) * 0.9); return Math.max(500, Math.ceil(v / 500) * 500); };
  const savAcc = inp.accounts.find((a) => a.deletedAt === null && a.type === 'savings' && !isEmergencyAcc(a));
  if (ov) add({ kind: 'limit', catId: ov.catId, cents: sugLimit(ov.catId) });
  if (pm0?.kind === 'save') add({ kind: 'save', name: pm0.name, cents: pm0.cents, accId: plans.saves.find((x) => x.name === pm0.name)?.id }); else if (pm0?.kind === 'debt') add({ kind: 'debt', name: pm0.name, cents: pm0.cents, accId: plans.debts.find((x) => x.name === pm0.name)?.id });
  const db0 = plans.debts.find((d) => d.extra > 0); if (db0) add({ kind: 'debt', name: db0.name, cents: db0.extra, accId: db0.id });
  const noLimit = catRank.find((r2) => !plans.limits.some((l) => l.catId === r2.catId) && !c.oneOffs.some((t) => t.categoryId === r2.catId)); if (noLimit) add({ kind: 'limit', catId: noLimit.catId, cents: sugLimit(noLimit.catId) });
  if (!hasEmergency && c.income > 0) add({ kind: 'emergency' });
  const monthlyGoal = c.leftover >= 1000 ? roundDown(c.leftover / 2, 500) : 0;
  if (!inp.goals.some((g) => g.deletedAt === null && g.currentCents < g.targetCents)) add({ kind: 'goal', monthly: monthlyGoal, cents: monthlyGoal * 12 });
  if (subs.count >= 3) add({ kind: 'subs', cents: subs.monthly * 12 });
  if (c.leftover >= 1000 && !actions.some((a) => a.kind === 'save')) add({ kind: 'save', cents: roundDown(c.leftover / 2, 500), accId: savAcc?.id });
  return { net, prevNet, netPct, trend, avg3, catRank, topSaved, split, dest, cheers, wins, focus, actions: actions.slice(0, 4), hasEmergency };
}

export function buildMonthReport(inp: PlanInput, y: number, m0: number): MonthReport {
  const ix = index(inp), k = reportKey(y, m0), c = core(ix, y, m0), ps = shift(y, m0, -1), pc = core(ix, ps.y, ps.m);
  const rows = ix.exp.get(k) ?? [];
  let hist = 0;
  for (let i = 1; i <= 12; i++) { const s = shift(y, m0, -i); if (ix.exp.has(reportKey(s.y, s.m))) hist++; }
  const cats = categories(c, rows), goals = goalsEvo(ix, y, m0, c.leftover > 0 ? roundDown(c.leftover / 2, 500) : 0), subs = subscriptions(ix, y, m0), plans = plansOf(ix, y, m0, goals);
  // 8 meses para as sequências das conquistas
  const series: MonthCore[] = [];
  for (let i = 7; i >= 1; i--) { const s = shift(y, m0, -i); series.push(core(ix, s.y, s.m)); }
  series.push(c);
  const gd: GoalData = { txs: inp.txs, accounts: inp.accounts, transfers: inp.transfers, salaries: inp.salaries }, endD = new Date(y, m0 + 1, 0);
  const gSeries = inp.goals.filter((g) => g.deletedAt === null && g.targetCents > 0).map((g) => goalMonthlyIn(g, gd, endD)); // 8 meses por meta, o último é o revisto
  const moved = series.map((_, i) => (i === series.length - 1 ? goals.some((g) => g.added > 0 || g.reached) : gSeries.some((a) => (a[i] ?? 0) > 0)));
  const achievements = achievementsOf(series, moved, gSeries.length > 0);
  const alerts: Alert[] = [], opps: Opportunity[] = [];
  for (const t of c.oneOffs.sort((a, b) => b.amountCents - a.amountCents).slice(0, 2)) alerts.push({ kind: 'oneoff', tone: 'info', catId: t.categoryId, cents: t.amountCents, text: t.description });
  for (const x of cats.over.filter((o) => o.diff >= 2000 && (o.pct === null || o.pct >= 30)).slice(0, 2)) alerts.push({ kind: 'rise', tone: 'warn', catId: x.catId, cents: x.diff, pct: x.pct });
  for (const x of c.budgets.over.slice(0, 2)) alerts.push({ kind: 'budget', tone: 'warn', catId: x.catId, cents: x.spent - x.limit });
  if (subs.newOnes.length) alerts.push({ kind: 'subNew', tone: 'info', count: subs.newOnes.length, text: subs.newOnes[0].name, cents: subs.newOnes[0].monthlyCents });
  if (plans.miss) alerts.push({ kind: 'planMiss', tone: 'warn', text: plans.miss.name, cents: plans.miss.cents });
  if (c.income > 0 && c.spent > c.income) alerts.push({ kind: 'deficit', tone: 'warn', cents: c.spent - c.income });
  if (c.leftover >= 1000) opps.push({ kind: 'idle', cents: c.leftover });
  if (cats.over[0]) opps.push({ kind: 'catBack', cents: cats.over[0].diff, catId: cats.over[0].catId });
  if (subs.count > 0 && subs.monthly > 0) opps.push({ kind: 'subs', cents: subs.monthly * 12, count: subs.count });
  const rep = { core: c, cats, goals, hist };
  const tone = toneOf(c.health.score, achievements), tips = tipsOf(c, cats, subs, ix, plans), records = recordsOf(ix, y, m0, inp.today), more = insightsOf(ix, y, m0, c, pc, goals, plans, subs, records);
  return {
    y, m: m0, key: k, isCurrent: inp.today.slice(0, 7) === k, hist, empty: !c.hasData, core: c, prev: pc.hasData ? pc : null, cats, alerts, opps,
    subs: { monthly: subs.monthly, count: subs.count, top: subs.top }, prep: prepare(ix, y, m0), goals, records, achievements, advice: adviceOf(rep, ix), tone, tips, plans, ...more,
  };
}

/** Último mês completo: o mês que a revisão automática mostra no dia 1. */
export const lastFullMonth = (now = new Date()) => shift(now.getFullYear(), now.getMonth(), -1);
