// Os desafios não são um sistema à parte: ao começar um, a app cria (ou liga) a coisa certa que já existe na app —
// meta, limite, conta poupança ou conta de dívida — e o desafio passa a medir-se a partir dela.
import { db } from '../db/app-db';
import { addGoal, setBudget } from './finance';
import { addAccount } from './accounts';
import { joinDesc } from './debtPlan';
import { loadSettings } from './settings';
import type { ChLink } from './challenges';

export interface ChActions {
  goal?: { name: string; target: number; end: string | null }; // criar meta
  savings?: { name: string }; // criar conta poupança (fica ligada à meta, se houver)
  budget?: { cat: string; catName: string; limit: number; from: string; to: string }; // pôr limite mensal na categoria, nos meses do desafio
  debt?: { name: string; owed: number; monthly: number }; // criar conta de dívida
}

const monthsBetween = (from: string, to: string) => {
  const out: Array<[number, number]> = []; let y = +from.slice(0, 4), m = +from.slice(5, 7);
  const ey = +to.slice(0, 4), em = +to.slice(5, 7);
  while (y < ey || (y === ey && m <= em)) { out.push([y, m]); m++; if (m > 12) { m = 1; y++; } }
  return out;
};

/** Cria o que falta e devolve a ligação principal e a lista do que foi feito (para mostrar à pessoa). */
export async function runChallengeActions(a: ChActions, link: ChLink | undefined, today: string, fmt: (c: number) => string, L: (s: string) => string): Promise<{ link?: ChLink; made: string[] }> {
  const st = loadSettings(), made: string[] = [];
  let out = link;
  if (a.debt) {
    const acc = await addAccount(db, { name: a.debt.name, description: joinDesc('', { monthlyCents: a.debt.monthly, startCents: a.debt.owed }), type: 'debt', currency: st.currency, initialBalanceCents: a.debt.owed, includeInNetWorth: true, isDefault: false, showOnHome: true });
    out = { kind: 'debt', id: acc.id, name: acc.name }; made.push(`${L('Conta de dívida')} "${acc.name}"`);
  }
  let savId: string | undefined;
  if (a.savings) {
    const acc = await addAccount(db, { name: a.savings.name, description: '', type: 'savings', currency: st.currency, initialBalanceCents: 0, includeInNetWorth: true, isDefault: false, showOnHome: true });
    savId = acc.id; made.push(`${L('Conta poupança')} "${acc.name}"`);
    if (!a.goal) out = { kind: 'savings', id: acc.id, name: acc.name };
  }
  if (a.goal) {
    const g = await addGoal(db, a.goal.name, a.goal.target, today, a.goal.end);
    if (savId) await db.goals.update(g.id, { accountIds: [savId] });
    out = { kind: 'goal', id: g.id, name: g.name }; made.push(`${L('Meta')} "${g.name}" · ${fmt(a.goal.target)}`);
  }
  if (a.budget) {
    // mês em que começa: o que já se gastou + a parte do limite novo para os dias que faltam (não começa logo "acima do limite")
    const ty = +today.slice(0, 4), tm = +today.slice(5, 7), dim = new Date(ty, tm, 0).getDate(), left = dim - +today.slice(8, 10) + 1;
    const spent = (await db.transactions.where('date').between(today.slice(0, 7) + '-01', today, true, true).toArray())
      .filter((t) => t.deletedAt === null && t.type === 'expense' && !t.transferId && t.categoryId === a.budget!.cat).reduce((x, t) => x + t.amountCents, 0);
    const cur = (await db.budgets.where('categoryId').equals(a.budget.cat).toArray()).find((b) => b.deletedAt === null && b.year === ty && b.month === tm)?.limitCents;
    const first = Math.min(cur ?? Infinity, Math.max(a.budget.limit, Math.round((spent + (a.budget.limit * left) / dim) / 100) * 100));
    for (const [y, m] of monthsBetween(a.budget.from, a.budget.to)) await setBudget(db, a.budget.cat, y === ty && m === tm ? first : a.budget.limit, y, m);
    if (!out) out = { kind: 'budget', id: a.budget.cat, name: a.budget.catName };
    made.push(`${L('Limite de')} ${a.budget.catName}: ${fmt(a.budget.limit)}/${L('mês')}`);
  }
  window.dispatchEvent(new Event('wallet:tx-saved'));
  return { link: out, made };
}
