import { describe, expect, it } from 'vitest';
import type { Account, Budget, Goal, Salary, Transaction, Transfer } from '../db/database';
import { DEFAULT_PLAN_OPTIONS, type PlanInput } from './planning';
import { buildMonthReport } from './monthReport';
import { joinDesc } from './debtPlan';

const S = { createdAt: '2025-01-01T00:00:00Z', updatedAt: '', deletedAt: null };
const acc = (id: string, type: Account['type'], extra: Partial<Account> = {}): Account => ({ id, name: id, description: '', type, currency: 'EUR', initialBalanceCents: 0, includeInNetWorth: true, isDefault: id === 'main', showOnHome: true, order: 0, ...S, ...extra });
const main = acc('main', 'spending'), sav = acc('sav', 'savings'), debt = acc('debt', 'debt', { initialBalanceCents: 100000 });
const sal = (y: number, m: number, c: number): Salary => ({ id: `s${y}${m}`, year: y, month: m, amountCents: c, ...S });
const tx = (id: string, date: string, c: number, cat = 'food', type: 'income' | 'expense' = 'expense', extra: Partial<Transaction> = {}): Transaction => ({ id, date, type, categoryId: cat, description: id, amountCents: c, currency: 'EUR', accountId: 'main', ...S, ...extra });
const tr = (id: string, date: string, from: string, to: string, c: number): Transfer => ({ id, fromAccountId: from, toAccountId: to, amountCents: c, date, note: '', ...S });
const bud = (cat: string, limit: number, m: number): Budget => ({ id: 'b' + cat + m, categoryId: cat, limitCents: limit, period: 'month', year: 2026, month: m, ...S });
const inp = (over: Partial<PlanInput> = {}): PlanInput => ({ today: '2026-12-01', currency: 'EUR', accounts: [main, sav, debt], txs: [], transfers: [], salaries: [], recurrings: [], budgets: [], goals: [], options: { ...DEFAULT_PLAN_OPTIONS }, groups: null, ...over });

// Agosto–Outubro: 1500 € de salário, 600 € de comida + 200 € de lazer por mês. Novembro: comida 800 €, lazer 100 €, 200 € poupados, 150 € para a dívida.
const hist = ['2026-08', '2026-09', '2026-10'].flatMap((k, i) => [tx('f' + i, k + '-05', 60000), tx('l' + i, k + '-12', 20000, 'fun')]);
const nov = [tx('nf', '2026-11-05', 80000), tx('nl', '2026-11-12', 10000, 'fun'), tx('trx', '2026-11-20', 15000, 'debt', 'expense', { id: 'tr-t2', transferId: 't2' })];
const salaries = [8, 9, 10, 11].map((m) => sal(2026, m, 150000));
const transfers = [tr('t1', '2026-11-10', 'main', 'sav', 20000), tr('t2', '2026-11-20', 'main', 'debt', 15000)];

describe('relatório mensal: números reais', () => {
  const r = buildMonthReport(inp({ txs: [...hist, ...nov], salaries, transfers }), 2026, 10);

  it('rendimento e despesas ignoram transferências internas (e a despesa criada por elas)', () => {
    expect(r.core.income).toBe(150000);
    expect(r.core.spent).toBe(90000); // 800 + 100, sem os 150 € da transferência para a dívida
  });

  it('poupança e dívida vêm das transferências; a taxa é a parte do rendimento posta de lado', () => {
    expect(r.core.saved).toBe(20000);
    expect(r.core.debtPaid).toBe(15000);
    expect(r.core.rate).toBeCloseTo(20000 / 150000, 5);
    expect(r.core.leftover).toBe(150000 - 90000 - 15000 - 20000);
    expect(r.core.debtDelta).toBe(15000); // a dívida desceu 150 €
  });

  it('transferência entre poupanças não é poupança nova', () => {
    const sav2 = acc('sav2', 'savings');
    const x = buildMonthReport(inp({ accounts: [main, sav, sav2], txs: nov, salaries, transfers: [tr('a', '2026-11-03', 'sav', 'sav2', 99900)] }), 2026, 10);
    expect(x.core.saved).toBe(0);
  });

  it('compara cada categoria com a média dos 3 meses anteriores', () => {
    expect(r.core.base?.months).toBe(3);
    const food = r.cats.over.find((c) => c.catId === 'food');
    expect(food).toMatchObject({ cents: 80000, avg: 60000, diff: 20000, pct: 33 });
    expect(r.cats.under[0]).toMatchObject({ catId: 'fun', diff: -10000, pct: -50 });
  });

  it('saúde financeira entre 0 e 100 com as quatro partes', () => {
    expect(r.core.health.score).toBeGreaterThan(0);
    expect(r.core.health.score).toBeLessThanOrEqual(100);
    expect(r.core.health.parts.map((p) => p.key).sort()).toEqual(['balance', 'control', 'debt', 'save']);
  });

  it('meses anteriores têm menos poupança: o mês revisto traz comparação', () => {
    expect(r.prev?.key).toBe('2026-10');
    expect(r.prev?.rate).toBe(0);
  });

  it('o mês passado não tem recordes com um só mês de dados; com vários, o mês pode ser recorde', () => {
    expect(buildMonthReport(inp({ txs: nov, salaries: [sal(2026, 11, 150000)], transfers }), 2026, 10).records).toBeNull();
    const rec = r.records?.find((x) => x.kind === 'saved');
    expect(rec).toMatchObject({ key: '2026-11', isNow: true, cents: 20000 });
  });
});

describe('relatório mensal: sem histórico suficiente', () => {
  it('sem meses anteriores não há análise por categoria nem previsões inventadas', () => {
    const x = buildMonthReport(inp({ txs: nov, salaries: [sal(2026, 11, 150000)] }), 2026, 10);
    expect(x.cats.over).toEqual([]);
    expect(x.cats.low).toBe(true);
    expect(x.hist).toBe(0);
    expect(x.goals).toEqual([]);
  });

  it('mês sem movimentos fica marcado como vazio e o conselho é começar a registar', () => {
    const x = buildMonthReport(inp(), 2026, 10);
    expect(x.empty).toBe(true);
    expect(x.advice.kind).toBe('start');
    expect(x.core.health.score).toBeNull();
  });
});

describe('gastos pontuais, limites e despesas acima do rendimento', () => {
  it('um gasto muito acima do normal é pontual: fica fora da comparação e aparece nos alertas', () => {
    const big = tx('imt', '2026-11-15', 90000, 'house');
    const x = buildMonthReport(inp({ txs: [...hist, ...nov, big], salaries, transfers }), 2026, 10);
    expect(x.core.oneOffs.map((t) => t.id)).toContain('imt');
    expect(x.core.habitual).toBe(x.core.spent - 90000);
    expect(x.alerts.some((a) => a.kind === 'oneoff' && a.cents === 90000)).toBe(true);
  });

  it('limites ultrapassados geram alerta e a conquista "Dentro dos limites" falha', () => {
    const x = buildMonthReport(inp({ txs: [...hist, ...nov], salaries, transfers, budgets: [bud('food', 70000, 11)] }), 2026, 10);
    expect(x.core.budgets).toMatchObject({ total: 1, within: 0 });
    expect(x.alerts.some((a) => a.kind === 'budget' && a.cents === 10000)).toBe(true);
    expect(x.achievements.find((a) => a.id === 'limits')?.ok).toBe(false);
  });

  it('despesas acima do rendimento: conselho de défice', () => {
    const x = buildMonthReport(inp({ txs: [...hist, tx('big', '2026-11-04', 200000)], salaries }), 2026, 10);
    expect(x.advice.kind).toBe('deficit');
    expect(x.advice.cents).toBe(50000);
  });
});

describe('conquistas por hábito (meses seguidos)', () => {
  it('Bronze, Prata, Ouro e Platina sobem com os meses seguidos e não com o valor', () => {
    const months = ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'];
    const txs = months.map((k, i) => tx('x' + i, k + '-10', 10000));
    const trs = months.map((k, i) => tr('s' + i, k + '-15', 'main', 'sav', 1000 + i));
    const sals = months.map((k) => sal(Number(k.slice(0, 4)), Number(k.slice(5)), 150000));
    const x = buildMonthReport(inp({ txs, transfers: trs, salaries: sals }), 2026, 10);
    const a = x.achievements.find((v) => v.id === 'save')!;
    expect(a).toMatchObject({ ok: true, streak: 7, tier: 4, nextIn: null });
    const y = buildMonthReport(inp({ txs, transfers: trs.slice(-2), salaries: sals }), 2026, 10).achievements.find((v) => v.id === 'save')!;
    expect(y).toMatchObject({ streak: 2, tier: 2, nextIn: 1 });
  });
});

describe('metas e mês seguinte', () => {
  const goal: Goal = { id: 'g1', name: 'Viagem', targetCents: 100000, currentCents: 40000, startDate: '2026-06-01', contributions: [{ date: '2026-10-10', cents: 10000 }, { date: '2026-11-10', cents: 20000 }, { date: '2026-12-02', cents: 5000 }], ...S } as Goal;
  it('mostra quanto a meta avançou no mês e o valor no fecho do mês', () => {
    const x = buildMonthReport(inp({ goals: [goal], salaries }), 2026, 10);
    expect(x.goals[0]).toMatchObject({ added: 20000, cur: 35000, before: 15000, reached: false });
    expect(x.goals[0].pct).toBeCloseTo(0.35, 5);
    expect(x.goals[0].etaKey).not.toBeNull();
  });

  it('o mês seguinte usa o rendimento esperado e só aparece para o mês em curso ou o que vem', () => {
    const r1 = buildMonthReport(inp({ txs: [...hist, ...nov], salaries: [...salaries, sal(2026, 12, 160000)], transfers }), 2026, 10);
    expect(r1.prep?.key).toBe('2026-12');
    expect(r1.prep?.incomeSource).toBe('confirmed');
    expect(r1.prep?.incomeCents).toBe(160000);
    const old = buildMonthReport(inp({ txs: [...hist, ...nov], salaries, transfers }), 2026, 8);
    expect(old.prep).toBeNull();
  });
});

describe('tom do mês e ideias práticas', () => {
  it('um mês no vermelho nunca é "perfeito" e traz ideias concretas', () => {
    const x = buildMonthReport(inp({ txs: [...hist, tx('big', '2026-11-04', 200000)], salaries }), 2026, 10);
    expect(['mid', 'low']).toContain(x.tone);
    expect(x.tips.map((t) => t.kind)).toContain('deficit');
    expect(x.tips.length).toBeLessThanOrEqual(3);
  });

  it('a ideia de poupar usa 5% do rendimento, arredondado a 5 €', () => {
    const x = buildMonthReport(inp({ txs: [...hist, ...nov], salaries }), 2026, 10);
    expect(x.tips.find((t) => t.kind === 'save')?.cents).toBe(7500); // 5% de 1500 € = 75 €
  });

  it('com poupança forte, controlo e dívida a descer o tom sobe', () => {
    const txs = ['2026-08', '2026-09', '2026-10', '2026-11'].flatMap((k, i) => ['03', '08', '12', '15', '17', '20', '22', '24', '26', '28', '05', '10'].map((d, j) => tx(`g${i}${j}`, `${k}-${d}`, 2000)));
    const trs = ['2026-08', '2026-09', '2026-10', '2026-11'].flatMap((k, i) => [tr(`a${i}`, k + '-10', 'main', 'sav', 40000), tr(`b${i}`, k + '-20', 'main', 'debt', 10000)]);
    const x = buildMonthReport(inp({ txs, salaries, transfers: trs }), 2026, 10);
    expect(['perfect', 'good']).toContain(x.tone);
  });
});

describe('cumprimento dos planos (metas, limites, poupanças, dívidas)', () => {
  const savP = acc('sav', 'savings', { description: joinDesc('', { monthlyCents: 30000, startCents: 0, target: 300000 }) });
  const debtP = acc('debt', 'debt', { initialBalanceCents: 100000, description: joinDesc('', { monthlyCents: 15000, startCents: 100000, rate: 5 }) });
  const base = (over: Partial<PlanInput> = {}) => inp({ accounts: [main, savP, debtP], txs: [...hist, ...nov], salaries, transfers, budgets: [bud('food', 70000, 11), bud('fun', 20000, 11)], ...over });

  it('poupança abaixo do planeado falha; prestação paga cumpre', () => {
    const pl = buildMonthReport(base(), 2026, 10).plans;
    expect(pl.saves[0]).toMatchObject({ planned: 30000, added: 20000, met: false });
    expect(pl.debts[0]).toMatchObject({ planned: 15000, paid: 15000, met: true });
    expect(pl.miss).toMatchObject({ kind: 'save', cents: 10000 });
  });

  it('limites: ultrapassado e dentro do limite', () => {
    const pl = buildMonthReport(base(), 2026, 10).plans;
    expect(pl.limits.find((l) => l.catId === 'food')?.status).toBe('over');
    expect(pl.limits.find((l) => l.catId === 'fun')?.status).toBe('ok');
    expect(pl.total).toBeGreaterThanOrEqual(4);
    expect(pl.met).toBeLessThan(pl.total);
  });

  it('meta com valor por mês: cumpriu ou não conforme o que entrou', () => {
    const g = { id: 'g9', name: 'Casa', targetCents: 500000, currentCents: 120000, startDate: '2026-06-01', notes: joinDesc('', { monthlyCents: 30000, startCents: 0 }), contributions: [{ date: '2026-11-10', cents: 20000 }], createdAt: '', updatedAt: '', deletedAt: null } as unknown as Goal;
    const r = buildMonthReport(base({ goals: [g] }), 2026, 10);
    expect(r.goals[0]).toMatchObject({ planned: 30000, added: 20000, metPlan: false });
    expect(r.alerts.some((a) => a.kind === 'planMiss')).toBe(true);
  });
});

describe('relatório mensal: evolução, rankings, destinos, parabéns e foco', () => {
  const full = (over: Partial<PlanInput> = {}) => inp({ txs: [...hist, ...nov], salaries, transfers, ...over });
  const r = buildMonthReport(full(), 2026, 10);

  it('net e netPct comparam com o mês anterior', () => {
    expect(r.net).toBe(60000); // 1500 - 900
    expect(r.prevNet).toBe(70000); // 1500 - 800
    expect(r.netPct).toBe(-14); // -10000 / 70000
  });

  it('trend tem 6 pontos e avg3 usa os 3 meses anteriores com dados', () => {
    expect(r.trend).toHaveLength(6);
    expect(r.trend[0].key).toBe('2026-06');
    expect(r.trend[5]).toMatchObject({ key: '2026-11', income: 150000, spent: 90000, saved: 20000, net: 60000 });
    expect(r.avg3).toMatchObject({ n: 3, income: 150000, spent: 80000, saved: 0 });
  });

  it('catRank ordena por valor e calcula delta e pct vs mês anterior', () => {
    expect(r.catRank.map((x) => x.catId)).toEqual(['food', 'fun']);
    expect(r.catRank[0]).toMatchObject({ cents: 80000, prev: 60000, delta: 20000, pct: 33, avg: 60000 });
    expect(r.catRank[1]).toMatchObject({ cents: 10000, prev: 20000, delta: -10000, pct: -50 });
  });

  it('split soma o rendimento quando sobra dinheiro', () => {
    expect(r.split).toEqual({ spent: 90000, saved: 20000, debt: 15000, left: 25000 });
    expect(r.split.spent + r.split.saved + r.split.debt + r.split.left).toBe(r.core.income);
  });

  it('dest separa poupança e dívida', () => {
    expect(r.dest).toEqual([{ kind: 'save', name: 'sav', cents: 20000 }, { kind: 'debt', name: 'debt', cents: 15000 }]);
  });

  it('limite ultrapassado gera miss com excesso e pct, e foco limitOver', () => {
    const x = buildMonthReport(full({ budgets: [bud('food', 70000, 11)] }), 2026, 10);
    expect(x.plans.misses).toContainEqual({ kind: 'limit', catId: 'food', cents: 10000, pct: 14 });
    expect(x.plans.limits[0]).toMatchObject({ status: 'over', excess: 10000 });
    expect(x.focus.find((f) => f.kind === 'limitOver')).toMatchObject({ catId: 'food', cents: 10000, pct: 14 });
  });

  it('todos os limites cumpridos geram cheer limitsOk e win limitsOk', () => {
    const x = buildMonthReport(full({ budgets: [bud('food', 90000, 11), bud('fun', 20000, 11)] }), 2026, 10);
    expect(x.cheers).toContainEqual({ kind: 'limitsOk', cents: 2 });
    expect(x.wins.some((w) => w.kind === 'limitsOk')).toBe(true);
    expect(x.focus.some((f) => f.kind === 'limitOver')).toBe(false);
  });

  it('dívida paga na totalidade gera cheer debtDone', () => {
    const debtP = acc('debt', 'debt', { initialBalanceCents: 100000, description: joinDesc('', { monthlyCents: 15000, startCents: 100000 }) });
    const x = buildMonthReport(full({ accounts: [main, sav, debtP], transfers: [tr('t3', '2026-11-20', 'main', 'debt', 100000)] }), 2026, 10);
    expect(x.plans.debts[0]).toMatchObject({ paidOff: true, prevLeft: 100000, left: 0 });
    expect(x.cheers.find((c) => c.kind === 'debtDone')).toMatchObject({ name: 'debt' });
  });

  it('meta atingida no mês gera cheer goalDone', () => {
    const g: Goal = { id: 'g2', name: 'Carro', targetCents: 100000, currentCents: 100000, startDate: '2026-06-01', contributions: [{ date: '2026-11-10', cents: 20000 }], ...S } as Goal;
    const x = buildMonthReport(full({ goals: [g] }), 2026, 10);
    expect(x.goals[0]).toMatchObject({ reached: true, status: 'done' });
    expect(x.cheers).toContainEqual({ kind: 'goalDone', name: 'Carro', cents: 100000 });
  });

  it('meta com ritmo e folga no mês traz accel com meses poupados', () => {
    const g: Goal = { id: 'g1', name: 'Viagem', targetCents: 100000, currentCents: 40000, startDate: '2026-06-01', contributions: [{ date: '2026-10-10', cents: 10000 }, { date: '2026-11-10', cents: 20000 }, { date: '2026-12-02', cents: 5000 }], ...S } as Goal;
    const x = buildMonthReport(full({ goals: [g] }), 2026, 10);
    expect(x.goals[0]).toMatchObject({ pace: 10000, left: 65000 });
    expect(x.goals[0].accel?.extra).toBe(12500); // metade dos 250 € que sobraram
    expect(x.goals[0].accel?.monthsSaved).toBeGreaterThanOrEqual(1);
  });

  it('sem conta de fundo de emergência: hasEmergency false e foco noEmergency', () => {
    expect(r.hasEmergency).toBe(false);
    expect(r.focus.some((f) => f.kind === 'noEmergency')).toBe(true);
  });

  it('mês sem dados não rebenta e devolve estruturas vazias', () => {
    const x = buildMonthReport(inp(), 2026, 10);
    expect(x.empty).toBe(true);
    expect(x.trend).toHaveLength(6);
    expect(x.avg3).toBeNull();
    expect(x.prevNet).toBeNull();
    expect(x.netPct).toBeNull();
    expect(x.catRank).toEqual([]);
    expect(x.cheers).toEqual([]);
    expect(x.dest).toEqual([]);
  });
});
