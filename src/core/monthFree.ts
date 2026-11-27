// "Livre por mês": UM só cálculo, usado pelo Planeamento e pelas sugestões das dívidas (nunca dois números diferentes).
// Olha para o próximo mês (é aí que os compromissos novos vão pesar) e é prudente:
//  • rendimento = média dos últimos 3 meses completos (com ou sem extras);
//  • contas fixas e pontuais marcadas para o próximo mês, mais uma RESERVA mensal para as despesas que não são
//    mensais (IUC, seguros anuais…) e não caem nesse mês — senão o mês parece ter mais folga do que tem;
//  • prestações das dívidas, dia a dia estimado (histórico, sem gastos pontuais), poupanças e metas combinadas.
// Puro (testável): recebe os dados e devolve os números.
import { estimateDaily, isoOf, lastDayOf, project, type EstimateInfo, type PlanInput, type Projection } from './planning';
import { splitDesc } from './debtPlan';
import { isGoalPaused } from './goalPause';
import { isSalaryTx } from './salaryTx';

/** Quantas vezes por mês acontece cada frequência. */
/** Categoria do catálogo para o salário (id fixo: cat-<chave>). */
const SALARY_CAT = 'cat-catSalary';

export const PER_MONTH: Record<string, number> = { daily: 365 / 12, weekly: 52 / 12, biweekly: 26 / 12, monthly: 1, bimonthly: 1 / 2, quarterly: 1 / 3, semiannual: 1 / 6, yearly: 1 / 12 };

export interface GoalNeed { id: string; name: string; need: number; left: number; ratio: number; until: string | null; later: string | null }
export interface ReserveItem { id: string; label: string; date: string; cents: number; catId: string; every: string }
export interface MonthFree {
  start: string; end: string; days: number; ty: number; tm: number; ny: number; nm: number;
  used: number; // meses com rendimento usados na média
  income: number; incomeSalary: number; incomeExtras: number; // por mês
  p: Projection; est: EstimateInfo;
  fixed: number; // contas fixas e pontuais do próximo mês
  reserve: number; reserveList: ReserveItem[]; // parte do mês das despesas não mensais que não caem nesse mês
  debts: number; daily: number;
  goals: GoalNeed[]; goalNeed: number; savPlan: number; saveTarget: number;
  spend: number; // fixas + reserva + dívidas + dia a dia
  left: number; // livre depois de cumprir tudo (com o rendimento escolhido)
  leftSalary: number; // o mesmo, contando só com o salário (para compromissos de todos os meses)
  enough: boolean; // há dados para confiar no número
}

export function monthFree(inp: PlanInput, extras: boolean): MonthFree {
  const ty = Number(inp.today.slice(0, 4)), tm = Number(inp.today.slice(5, 7)) - 1;
  const ny = new Date(ty, tm + 1, 1).getFullYear(), nm = new Date(ty, tm + 1, 1).getMonth(); // o mês que vem
  const start = isoOf(ny, nm, 1), end = lastDayOf(ny, nm), days = Number(end.slice(8, 10));
  // rendimento: média dos últimos 3 meses completos
  const months = [1, 2, 3].map((k) => isoOf(ty, tm - k, 1).slice(0, 7));
  // salário = o da página Salários + rendimentos registados à mão na categoria "Salário" (há quem o registe assim)
  const manualSal = (x: { categoryId: string }) => x.categoryId === SALARY_CAT;
  const incOf = (mk: string) => inp.txs.filter((x) => x.deletedAt === null && x.type === 'income' && !isSalaryTx(x) && !x.transferId && x.date.startsWith(mk));
  const sal = months.map((mk) => inp.salaries.filter((x) => x.deletedAt === null && `${x.year}-${String(x.month).padStart(2, '0')}` === mk).reduce((a, x) => a + x.amountCents, 0) + incOf(mk).filter(manualSal).reduce((a, x) => a + x.amountCents, 0));
  const ext = months.map((mk) => incOf(mk).filter((x) => !manualSal(x)).reduce((a, x) => a + x.amountCents, 0));
  const used = months.map((_, i) => sal[i] + ext[i] > 0).filter(Boolean).length || 1;
  const incomeSalary = Math.round(sal.reduce((a, b) => a + b, 0) / used), incomeExtras = Math.round(ext.reduce((a, b) => a + b, 0) / used);
  const income = incomeSalary + (extras ? incomeExtras : 0);
  // compromissos do mês que vem (do mesmo motor: cada coisa uma vez)
  const p = project(inp, start, end);
  const fixed = -p.events.filter((e) => e.kind === 'recurring' || e.kind === 'oneoff').reduce((a, e) => a + e.cents, 0);
  // reserva: despesas que não são todos os meses e que não caem no próximo mês → a parte de cada mês
  const inMonth = new Set(p.events.map((e) => e.sourceId).filter(Boolean) as string[]);
  const reserveList: ReserveItem[] = inp.recurrings
    .filter((r) => r.deletedAt === null && r.type === 'expense' && !r.toAccountId && (PER_MONTH[r.frequency] ?? 1) < 1 && !inMonth.has(r.id) && (!r.endDate || r.endDate >= start))
    .map((r) => ({ id: 'rsv:' + r.id, label: r.description, date: r.nextDate, cents: Math.ceil(r.amountCents * (PER_MONTH[r.frequency] ?? 1)), catId: r.categoryId, every: r.frequency }))
    .filter((x) => x.cents > 0).sort((a, b) => b.cents - a.cents);
  const reserve = reserveList.reduce((a, x) => a + x.cents, 0);
  const debtSched = -p.events.filter((e) => e.kind === 'instalment').reduce((a, e) => a + e.cents, 0);
  const debtPlan = p.partial.reduce((a, x) => a + (x.kind === 'debtNoSchedule' ? x.monthlyCents : 0), 0);
  const debts = debtSched + debtPlan;
  // poupanças planeadas (contas de poupança com valor por mês) e metas "à mão" com data ou valor por mês
  const savPlan = inp.accounts.filter((a) => a.type === 'savings').reduce((a, x) => a + (splitDesc(x.description).plan?.monthlyCents ?? 0), 0);
  const goals: GoalNeed[] = inp.goals.filter((g) => !isGoalPaused(g, start) && !g.accountIds?.length && g.currentCents < g.targetCents && (g.targetDate || (splitDesc(g.notes).plan?.monthlyCents ?? 0) > 0)).map((g) => {
    const plan = splitDesc(g.notes).plan?.monthlyCents ?? 0;
    const ml = g.targetDate ? Math.max(1, (Number(g.targetDate.slice(0, 4)) - ty) * 12 + Number(g.targetDate.slice(5, 7)) - 1 - tm) : 0;
    return { id: g.id, name: g.name, need: Math.max(plan, ml ? Math.ceil((g.targetCents - g.currentCents) / ml) : 0), left: g.targetCents - g.currentCents, ratio: g.targetCents > 0 ? g.currentCents / g.targetCents : 0, until: g.targetDate ?? null, later: ml ? isoOf(ty, tm + ml * 2, 1).slice(0, 7) : null };
  });
  const goalNeed = goals.reduce((a, g) => a + g.need, 0);
  // dia a dia (média do histórico, sem gastos pontuais)
  const est = estimateDaily({ ...inp, options: { ...inp.options, estimate: 'history' } }, p.accounts);
  const daily = est.ok ? est.dailyCents * days : 0;
  const spend = fixed + reserve + debts + daily, saveTarget = savPlan + goalNeed;
  return {
    start, end, days, ty, tm, ny, nm, used, income, incomeSalary, incomeExtras, p, est, fixed, reserve, reserveList, debts, daily, goals, goalNeed, savPlan, saveTarget, spend,
    left: income - spend - saveTarget, leftSalary: incomeSalary - spend - saveTarget,
    enough: income > 0 && (est.ok || fixed > 0),
  };
}

/** Meses recentes que fecharam no vermelho (rendimento real < despesas reais + dívidas + poupanças). Serve de travão nas sugestões. */
export function tightMonths(inp: PlanInput, n = 3): { checked: number; tight: number } {
  const ty = Number(inp.today.slice(0, 4)), tm = Number(inp.today.slice(5, 7)) - 1;
  const debtIds = new Set(inp.accounts.filter((a) => a.type === 'debt').map((a) => a.id)), savIds = new Set(inp.accounts.filter((a) => a.type === 'savings').map((a) => a.id));
  let checked = 0, tight = 0;
  for (let k = 1; k <= n; k++) {
    const mk = isoOf(ty, tm - k, 1).slice(0, 7);
    const txs = inp.txs.filter((x) => x.deletedAt === null && x.date.startsWith(mk) && !x.transferId && !x.id.startsWith('tr-'));
    const inc = txs.filter((x) => x.type === 'income').reduce((a, x) => a + x.amountCents, 0);
    if (inc <= 0) continue; // sem rendimento registado: não dá para julgar esse mês
    const out = txs.filter((x) => x.type === 'expense').reduce((a, x) => a + x.amountCents, 0)
      + inp.transfers.filter((t) => t.deletedAt === null && t.date.startsWith(mk) && (debtIds.has(t.toAccountId) || (savIds.has(t.toAccountId) && !savIds.has(t.fromAccountId)))).reduce((a, t) => a + t.amountCents, 0);
    checked++;
    if (inc - out < 0) tight++;
  }
  return { checked, tight };
}

export interface DebtRoom {
  months: number; // meses com rendimento usados (precisa de ≥ 2 para sugerir)
  incomeCents: number; // só o salário: um aumento de todos os meses não pode depender de extras
  extrasCents: number; // extras por mês (só entram em "abater já", nunca na prestação)
  spendCents: number; // contas fixas + reserva das despesas anuais + dia a dia
  reserveCents: number;
  debtCents: number; saveCents: number;
  freeCents: number; // livre por mês só com o salário (o MESMO cálculo do Planeamento)
  freeAllCents: number; // livre com extras (o que o Planeamento mostra com "Salário e extras")
  capPct: number; // parte do livre que as sugestões podem usar: 50%, 30% se houve 1 mês apertado, 0% se houve mais
  extraCents: number; keepCents: number; // quanto pode subir a prestação / o que fica sempre de folga
  lumpCents: number; // quanto dá para abater já, deixando 3 meses de compromissos de lado (e só metade do resto)
  tight: { checked: number; tight: number };
  enough: boolean;
}

const roundDown = (c: number, step: number) => Math.max(0, Math.floor(c / step) * step);

/** Quanto dá para pagar a mais numa dívida, com a mesma cautela do Planeamento e sem nunca deixar a pessoa apertada. */
export function debtRoom(inp: PlanInput, liquidCents: number): DebtRoom {
  const mf = monthFree(inp, false), tight = tightMonths(inp);
  const freeCents = Math.max(0, mf.leftSalary);
  const capPct = tight.tight === 0 ? 0.5 : tight.tight === 1 ? 0.3 : 0;
  const extraCents = roundDown(freeCents * capPct, 500);
  const lumpCents = roundDown((liquidCents - mf.spend * 3) / 2, 5000);
  return {
    months: mf.used, incomeCents: mf.incomeSalary, extrasCents: mf.incomeExtras,
    spendCents: mf.fixed + mf.reserve + mf.daily, reserveCents: mf.reserve, debtCents: mf.debts, saveCents: mf.saveTarget,
    freeCents, freeAllCents: Math.max(0, mf.leftSalary + mf.incomeExtras), capPct, extraCents, keepCents: freeCents - extraCents,
    lumpCents: tight.tight >= 2 ? 0 : lumpCents, tight, enough: mf.enough && mf.incomeSalary > 0,
  };
}
