import { describe, expect, it } from 'vitest';
import { joinDesc, monthlyFor, splitDesc, termEnd } from './debtPlan';

describe('empréstimo com prazo (nº de prestações + início)', () => {
  it('guarda e lê o prazo sem perder o resto do plano', () => {
    const plan = { monthlyCents: 25000, startCents: 850000, rate: 6.5, kind: 'car', term: { n: 48, start: '2025-03-10' } };
    expect(splitDesc(joinDesc('Carro', plan)).plan).toEqual(plan);
    const withAuto = { monthlyCents: 100, startCents: 0, auto: { next: '2026-12-01', acc: 'a', day: 1 } };
    expect(splitDesc(joinDesc('', withAuto)).plan).toEqual(withAuto); // formato antigo continua igual
  });
  it('em dia: acaba na data do contrato', () => {
    const paid = ['2026-09', '2026-10', '2026-11'];
    expect(termEnd({ n: 12, start: '2026-09-05' }, paid, '2026-11-20')).toMatchObject({ end: '2027-08-05', left: 9, late: 0 });
  });
  it('com atraso: a data final anda para a frente', () => {
    const r = termEnd({ n: 12, start: '2026-09-05' }, ['2026-09'], '2026-11-20'); // devia ter pago 3, pagou 1
    expect(r.late).toBe(2);
    expect(r.end).toBe('2027-09-05'); // faltam 11, a começar em novembro: nov/2026 + 10 meses
  });
  it('prestação que acaba a tempo', () => {
    expect(monthlyFor(120000, 12)).toBe(10000);
    expect(monthlyFor(1000000, 120, 3)).toBeGreaterThan(1000000 / 120);
  });
});
