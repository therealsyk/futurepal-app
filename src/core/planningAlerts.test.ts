import { describe, expect, it } from 'vitest';
import type { Account, Budget, Recurring, Transaction } from '../db/database';
import { DEFAULT_PLAN_OPTIONS, type PlanInput } from './planning';
import { alertParts, buildAlerts, DEFAULT_ALERT_PREFS, partsText, visibleNote, type AlertFmt, type PlanAlert } from './planningAlerts';

const S = { createdAt: '', updatedAt: '', deletedAt: null };
const main: Account = { id: 'main', name: 'main', description: '', type: 'spending', currency: 'EUR', initialBalanceCents: 20000, includeInNetWorth: true, isDefault: true, showOnHome: true, order: 0, ...S };
const rec = (id: string, nextDate: string, cents: number, frequency: Recurring['frequency'] = 'monthly'): Recurring => ({ id, type: 'expense', categoryId: 'c', description: id, amountCents: cents, currency: 'EUR', frequency, accountId: 'main', nextDate, ...S });
const inp = (over: Partial<PlanInput> = {}): PlanInput => ({ today: '2026-11-10', currency: 'EUR', accounts: [main], txs: [], transfers: [], salaries: [], recurrings: [], budgets: [], goals: [], options: { ...DEFAULT_PLAN_OPTIONS, estimate: 'off' }, groups: { oweCents: 0, owedToMeCents: 0 }, ...over });

describe('alertas do planeamento', () => {
  it('lembra uma transferência recorrente uns dias antes (uma só vez, com origem e destino)', () => {
    const sav: Account = { ...main, id: 'sav', name: 'Fundo', type: 'savings', isDefault: false };
    const r = { ...rec('t1', '2026-11-12', 15000), toAccountId: 'sav' };
    const a = buildAlerts(inp({ accounts: [main, sav], recurrings: [r] }), DEFAULT_ALERT_PREFS).filter((x) => x.id.startsWith('trRem:') || x.id.includes('t1'));
    expect(a.map((x) => x.id)).toEqual(['trRem:t1:2026-11-12']);
    expect(a[0].p).toMatchObject({ cents: 15000, name: 'Fundo', from: 'main', days: 2 });
    expect(buildAlerts(inp({ accounts: [main, sav], recurrings: [{ ...r, nextDate: '2026-11-20' }] }), DEFAULT_ALERT_PREFS).some((x) => x.id.startsWith('trRem:'))).toBe(false);
  });
  it('ids estáveis: recalcular não cria avisos novos', () => {
    const a = buildAlerts(inp({ recurrings: [rec('net', '2026-11-12', 1299)] }), DEFAULT_ALERT_PREFS).map((x) => x.id);
    const b = buildAlerts(inp({ recurrings: [rec('net', '2026-11-12', 1299)] }), DEFAULT_ALERT_PREFS).map((x) => x.id);
    expect(a).toEqual(b);
    expect(a).toContain('pay:rec:net:2026-11-12');
  });
  it('pagamento resolvido (já registado, a recorrência avançou) deixa de avisar', () => {
    const ids = buildAlerts(inp({ recurrings: [rec('net', '2026-12-12', 1299)] }), DEFAULT_ALERT_PREFS).map((x) => x.id);
    expect(ids.some((x) => x.startsWith('pay:'))).toBe(false);
  });
  it('saldo negativo previsto avisa uma vez por mês, e não com dados incompletos', () => {
    const r = [rec('rent', '2026-11-20', 65000, 'yearly')];
    expect(buildAlerts(inp({ recurrings: r }), DEFAULT_ALERT_PREFS).filter((x) => x.kind === 'lowBalance').map((x) => x.id)).toEqual(['low:2026-11']);
    const incomplete = inp({ recurrings: r, options: { ...DEFAULT_PLAN_OPTIONS, estimate: 'history' } }); // sem histórico → parcial
    expect(buildAlerts(incomplete, DEFAULT_ALERT_PREFS).some((x) => x.kind === 'lowBalance')).toBe(false);
  });
  it('despesa anual: só o patamar atual (90/60/30)', () => {
    const ids = buildAlerts(inp({ recurrings: [rec('ins', '2026-12-25', 18000, 'yearly')] }), DEFAULT_ALERT_PREFS).filter((x) => x.kind === 'annual').map((x) => x.id);
    expect(ids).toEqual(['annual:ins:2026-12-25:60']);
  });
  it('limites: patamar atingido vs previsto são avisos diferentes', () => {
    const b: Budget = { id: 'b', categoryId: 'food', limitCents: 10000, period: 'month', year: 2026, month: 11, ...S };
    const tx = (id: string, date: string, cents: number): Transaction => ({ id, date, type: 'expense', categoryId: 'food', description: id, amountCents: cents, currency: 'EUR', accountId: 'main', ...S });
    const hit = buildAlerts(inp({ budgets: [b], txs: [tx('a', '2026-11-05', 8500)] }), DEFAULT_ALERT_PREFS).filter((x) => x.kind === 'budget');
    expect(hit.map((x) => x.id)).toEqual(['budget:food:2026-11:75']); // patamares: 50, 75, 90, 100
    const at = (c: number) => buildAlerts(inp({ budgets: [b], txs: [tx('a', '2026-11-05', c)] }), DEFAULT_ALERT_PREFS).filter((x) => x.kind === 'budget').map((x) => x.id);
    expect(at(5000)).toEqual(['budget:food:2026-11:50']);
    expect(at(9200)).toEqual(['budget:food:2026-11:90']);
    expect(at(10000)).toEqual(['budget:food:2026-11:100']);
    expect(at(13000)).toEqual(['budget:food:2026-11:100']);
    const fc = buildAlerts(inp({ budgets: [b], txs: [tx('a', '2026-11-05', 4000)] }), DEFAULT_ALERT_PREFS).filter((x) => x.kind === 'budget');
    expect(fc.map((x) => x.id)).toEqual(['budgetFc:food:2026-11']);
  });
  it('preferências desligam um tipo', () => {
    const off = { ...DEFAULT_ALERT_PREFS, on: { ...DEFAULT_ALERT_PREFS.on, payment: false } };
    expect(buildAlerts(inp({ recurrings: [rec('net', '2026-11-12', 1299)] }), off).some((x) => x.kind === 'payment')).toBe(false);
  });
  it('lido ≠ dispensado; adiado volta no dia indicado', () => {
    const st = { read: { a: 'x' }, dismissed: { b: 'x' }, snoozed: { c: '2026-11-11' } };
    expect(visibleNote('a', st, '2026-11-10')).toBe(true);
    expect(visibleNote('b', st, '2026-11-10')).toBe(false);
    expect(visibleNote('c', st, '2026-11-10')).toBe(false);
    expect(visibleNote('c', st, '2026-11-11')).toBe(true);
  });
});

describe('texto curto dos avisos (título + detalhe + destaque)', () => {
  const f: AlertFmt = { money: (c) => (c / 100).toFixed(2).replace('.', ',') + ' €', day: (d) => d ?? '', month: () => 'dezembro' };
  const A = (id: string, priority: 1 | 2 | 3, p: PlanAlert['p']): PlanAlert => ({ id, kind: 'payment', priority, date: '2026-11-25', to: '/', p });
  it('pagamento recorrente: nome, quando e valor em destaque', () => {
    const x = alertParts(A('pay:x', 2, { cents: 4500, name: 'Netflix', days: 1, rec: 1, ratio: 15000 }), f);
    expect(x).toMatchObject({ title: 'Netflix', detail: 'Amanhã · recorrente', chip: '−45,00 €', tone: 'amber' });
    expect(x.more?.[0]).toContain('150,00'); // a poupança só aparece ao expandir
  });
  it('limites: ultrapassado é urgente e destaca a percentagem', () => {
    const x = alertParts(A('budget:c:2026-11:100', 1, { name: 'Mercearia', tier: 100, ratio: 1.12 }), f);
    expect(x).toMatchObject({ title: 'Limite de Mercearia ultrapassado', chip: '112%', tone: 'red' });
  });
  it('meta concluída: tom positivo sem destaque', () => {
    expect(alertParts(A('goalDone:g', 3, { name: 'Férias' }), f)).toMatchObject({ title: 'Meta concluída 🎉', detail: 'Férias', tone: 'pos' });
  });
  it('títulos curtos (até 6 palavras, sem o nome) e detalhes até 12', () => {
    const all: PlanAlert[] = [A('low:1', 1, { cents: -500, date: '2026-12-01' }), A('pay:1', 2, { cents: 100, days: 0 }), A('trRem:1', 2, { cents: 100, name: 'Poupança', from: 'Conta', days: 2 }), A('annual:1', 2, { cents: 100, days: 40 }), A('budgetFc:1', 3, { name: 'X', ratio: 1.2 }), A('goalDue:1', 2, { name: 'X', days: 5, cents: 100 }), A('debtEnd:1', 3, { name: 'X', cents: 100 }), A('plan:1', 2, { date: '2026-12-01' }), A('grpOwe:1', 3, { cents: 100 })];
    for (const a of all) { const x = alertParts(a, f); expect(x.title.split(/\s+/).length, x.title).toBeLessThanOrEqual(6); expect((x.detail ?? '').split(/\s+/).length, x.detail).toBeLessThanOrEqual(12); expect(partsText(x)).toContain(x.title); }
    expect(alertParts(all[0], f)).toMatchObject({ title: 'Saldo pode ficar negativo', chip: '-5,00 €' });
  });
});
