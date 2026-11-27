import { describe, expect, it } from 'vitest';
import type { Account, Recurring, Salary, Transaction, Transfer } from '../db/database';
import { DEFAULT_PLAN_OPTIONS, type PlanInput } from './planning';
import { debtRoom, monthFree, tightMonths } from './monthFree';

const S = { createdAt: '', updatedAt: '', deletedAt: null };
const main: Account = { id: 'main', name: 'Principal', description: '', type: 'spending', currency: 'EUR', initialBalanceCents: 0, includeInNetWorth: true, isDefault: true, showOnHome: true, order: 0, ...S };
const sal = (y: number, m: number, c: number): Salary => ({ id: `s${y}${m}`, year: y, month: m, amountCents: c, ...S });
const tx = (id: string, date: string, type: 'income' | 'expense', c: number, cat = 'c'): Transaction => ({ id, date, type, categoryId: cat, description: id, amountCents: c, currency: 'EUR', accountId: 'main', ...S });
const rec = (id: string, next: string, c: number, frequency: Recurring['frequency']): Recurring => ({ id, type: 'expense', categoryId: 'c', description: id, amountCents: c, currency: 'EUR', frequency, accountId: 'main', nextDate: next, ...S });
const inp = (over: Partial<PlanInput> = {}): PlanInput => ({ today: '2026-11-25', currency: 'EUR', accounts: [main], txs: [], transfers: [] as Transfer[], salaries: [], recurrings: [], budgets: [], goals: [], options: { ...DEFAULT_PLAN_OPTIONS, estimate: 'off' }, groups: { oweCents: 0, owedToMeCents: 0 }, ...over });
const three = [sal(2026, 8, 150000), sal(2026, 9, 150000), sal(2026, 10, 150000)];

describe('livre por mês (o mesmo para o Planeamento e para as dívidas)', () => {
  it('reserva a parte do mês das despesas anuais que não caem no próximo mês', () => {
    const iuc = rec('IUC', '2027-04-10', 15828, 'yearly');
    const a = monthFree(inp({ salaries: three, recurrings: [iuc] }), true);
    expect(a.reserve).toBe(1319); // 158,28 € / 12
    expect(a.left).toBe(150000 - 1319);
    // se o IUC cair no próximo mês, conta por inteiro nesse mês e não há reserva (não se conta duas vezes)
    const b = monthFree(inp({ salaries: three, recurrings: [{ ...iuc, nextDate: '2026-12-10' }] }), true);
    expect(b.reserve).toBe(0);
    expect(b.fixed).toBe(15828);
  });

  it('rendimentos na categoria Salário contam como salário; os outros são extras', () => {
    const txs = ['08', '09', '10'].flatMap((m) => [tx('w' + m, `2026-${m}-01`, 'income', 120000, 'cat-catSalary'), tx('x' + m, `2026-${m}-15`, 'income', 30000)]);
    const a = monthFree(inp({ txs }), false);
    expect(a.incomeSalary).toBe(120000);
    expect(a.incomeExtras).toBe(30000);
    expect(a.income).toBe(120000); // só o salário
    expect(monthFree(inp({ txs }), true).income).toBe(150000);
  });
});

describe('sugestões das dívidas: cautela', () => {
  it('usam o livre só com o salário e no máximo metade', () => {
    const r = debtRoom(inp({ salaries: three, txs: [tx('e', '2026-10-05', 'expense', 50000)] }), 0);
    expect(r.freeCents).toBe(r.incomeCents - r.spendCents - r.debtCents - r.saveCents); // o mesmo livre do Planeamento, só com o salário
    expect(r.spendCents).toBeGreaterThan(0); // o dia a dia estimado conta
    expect(r.capPct).toBe(0.5);
    expect(r.extraCents).toBeLessThanOrEqual(r.freeCents / 2);
    expect(r.extraCents % 500).toBe(0);
  });

  it('um mês no vermelho baixa para 30%; dois meses tiram as sugestões e o "abater já"', () => {
    const base = three.map((x) => tx('sal-' + x.month, `2026-${String(x.month).padStart(2, '0')}-01`, 'income', 150000));
    const red = (m: string) => tx('big' + m, `2026-${m}-20`, 'expense', 200000);
    expect(tightMonths(inp({ salaries: three, txs: [...base, red('10')] }))).toEqual({ checked: 3, tight: 1 });
    expect(debtRoom(inp({ salaries: three, txs: [...base, red('10')] }), 1000000).capPct).toBe(0.3);
    const two = debtRoom(inp({ salaries: three, txs: [...base, red('10'), red('09')] }), 1000000);
    expect(two.capPct).toBe(0);
    expect(two.extraCents).toBe(0);
    expect(two.lumpCents).toBe(0);
  });

  it('sem salário não há sugestões (nunca contar com extras para uma prestação)', () => {
    const txs = ['08', '09', '10'].map((m) => tx('x' + m, `2026-${m}-15`, 'income', 200000));
    const r = debtRoom(inp({ txs }), 0);
    expect(r.enough).toBe(false);
    expect(r.extraCents).toBe(0);
  });
});
