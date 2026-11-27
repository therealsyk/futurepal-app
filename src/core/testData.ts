// Dados de teste (painel de admin > Testes): gera, nesta app, uma pessoa fictícia com um perfil escolhido.
// Tudo é aleatório dentro do perfil, por isso cada geração é diferente. Os dados anteriores são apagados (com deletedAt, como na app).
import type { WalletDB } from '../db/database';
import { addTransaction, setBudget, addGoal, addRecurring } from './finance';
import { syncSalaryTransactions } from './salaryTx';
import { ensureDefaultAccount, addAccount, addTransfer } from './accounts';
import { joinDesc } from './debtPlan';

export type Scenario = 'calm' | 'broke' | 'goals' | 'debts' | 'irregular' | 'fresh' | 'saver';

/** Cada perfil: salário, gastos por mês (multiplicador), saldo inicial, poupanças, dívidas, metas e quantos meses de histórico. */
interface Profile {
  salary: number; spend: number; start: number; months: number; extras?: [number, number]; // rendimentos extra (min, max) por mês
  savings?: Array<{ name: string; bal: number; monthly: number; target?: number }>;
  debts?: Array<{ name: string; bal: number; monthly: number; rate: number; kind: string; paid?: boolean }>;
  goals?: Array<{ name: string; target: number; have: number; months: number; monthly?: number }>;
  budgets?: boolean;
}
const P: Record<Scenario, Profile> = {
  calm: { salary: 2900, spend: 0.9, start: 6500, months: 4, budgets: true,
    savings: [{ name: 'Fundo de emergência', bal: 9500, monthly: 300, target: 12000 }, { name: 'Investimentos', bal: 4200, monthly: 200 }],
    debts: [{ name: 'Crédito auto', bal: 4200, monthly: 220, rate: 5.9, kind: 'car', paid: true }],
    goals: [{ name: 'Férias no Japão', target: 3500, have: 2100, months: 8, monthly: 200 }, { name: 'Portátil novo', target: 1200, have: 900, months: 3 }] },
  broke: { salary: 1050, spend: 1.25, start: 180, months: 4, extras: [0, 60],
    debts: [{ name: 'Cartão de crédito', bal: 3200, monthly: 90, rate: 19.5, kind: 'card' }, { name: 'Crédito pessoal', bal: 6800, monthly: 160, rate: 11.9, kind: 'personal' }],
    goals: [{ name: 'Fundo para imprevistos', target: 1000, have: 20, months: 4, monthly: 100 }] },
  goals: { salary: 1550, spend: 1.0, start: 900, months: 4,
    savings: [{ name: 'Poupança casa', bal: 1800, monthly: 450, target: 25000 }],
    goals: [{ name: 'Entrada da casa', target: 20000, have: 1500, months: 12, monthly: 600 }, { name: 'Carro', target: 8000, have: 300, months: 10, monthly: 400 }, { name: 'Casamento', target: 6000, have: 0, months: 6 }] },
  debts: { salary: 2100, spend: 0.95, start: 1400, months: 5,
    debts: [{ name: 'Crédito habitação', bal: 142000, monthly: 640, rate: 3.8, kind: 'house', paid: true }, { name: 'Crédito auto', bal: 11500, monthly: 260, rate: 7.2, kind: 'car', paid: true }, { name: 'Cartão de crédito', bal: 2300, monthly: 120, rate: 18.9, kind: 'card', paid: true }, { name: 'Empréstimo dos pais', bal: 3000, monthly: 0, rate: 0, kind: 'family' }],
    savings: [{ name: 'Fundo de emergência', bal: 1200, monthly: 50 }] },
  irregular: { salary: 0, spend: 0.85, start: 2600, months: 6, extras: [700, 3400], budgets: true,
    savings: [{ name: 'Reserva para meses fracos', bal: 3000, monthly: 250, target: 6000 }],
    goals: [{ name: 'Equipamento novo', target: 2500, have: 800, months: 6 }] },
  fresh: { salary: 1400, spend: 0.6, start: 600, months: 1 },
  saver: { salary: 2300, spend: 0.55, start: 3200, months: 6, budgets: true,
    savings: [{ name: 'Fundo de emergência', bal: 14000, monthly: 400, target: 15000 }, { name: 'Reforma', bal: 22000, monthly: 300 }],
    goals: [{ name: 'Volta ao mundo', target: 9000, have: 7200, months: 5, monthly: 400 }] },
};

// despesas do dia a dia: [dia, categoria, descrição, euros base]
const BASE: Array<[number, string, string, number]> = [
  [1, 'catRent', 'Renda', 650], [2, 'catGroceries', 'Continente', 55], [3, 'catCoffee', 'Café', 2.5], [5, 'catElectricity', 'EDP', 42],
  [6, 'catInternet', 'NOS', 33], [8, 'catGas', 'Galp', 48], [9, 'catGroceries', 'Pingo Doce', 39], [11, 'catFood', 'Restaurante', 28],
  [12, 'catSubscriptions', 'Netflix', 12.99], [14, 'catPharmacy', 'Farmácia', 10], [15, 'catGroceries', 'Lidl', 46], [17, 'catLeisure', 'Cinema', 14],
  [18, 'catCoffee', 'Pastelaria', 4.5], [20, 'catClothes', 'Zara', 40], [22, 'catTransport', 'Navegante', 40], [24, 'catGroceries', 'Continente', 61],
  [26, 'catFood', 'Pizzaria', 22], [28, 'catGas', 'Galp', 45],
];
// impulsos (perfil que gasta mal): compras extra aleatórias
const IMPULSE: Array<[string, string, number]> = [['catClothes', 'Compras online', 85], ['catLeisure', 'Concerto', 60], ['catFood', 'Entregas ao domicílio', 24], ['catLeisure', 'Jogos', 35], ['catClothes', 'Sapatilhas', 110]];

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const jitter = (eur: number, k = 0.25) => Math.max(1, Math.round(eur * (1 - k + Math.random() * 2 * k) * 100)); // cêntimos
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/** Apaga (deletedAt) tudo o que a pessoa tem nesta app. A conta principal fica, com saldo novo. */
async function wipe(db: WalletDB): Promise<void> {
  const stamp = new Date().toISOString(), patch = { deletedAt: stamp, updatedAt: stamp };
  await db.transaction('rw', [db.transactions, db.transfers, db.goals, db.recurrings, db.salaries, db.budgets, db.accounts], async () => {
    for (const t of [db.transactions, db.transfers, db.goals, db.recurrings, db.salaries, db.budgets] as const) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const tbl = t as any; const ids = (await tbl.toArray()).filter((x: { deletedAt: string | null }) => x.deletedAt === null).map((x: { id: string }) => x.id);
      for (const id of ids) await tbl.update(id, patch);
    }
    for (const a of await db.accounts.toArray()) if (a.deletedAt === null && a.id !== 'acc-default') await db.accounts.update(a.id, patch);
  });
}

export async function generateScenario(db: WalletDB, sc: Scenario, mainName: string, currency = 'EUR', onStep?: (s: string) => void): Promise<void> {
  const p = P[sc], now = new Date(), today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  onStep?.('wipe'); await wipe(db);
  await ensureDefaultAccount(db, currency, mainName);
  await db.accounts.update('acc-default', { initialBalanceCents: jitter(p.start, 0.15), deletedAt: null, updatedAt: new Date().toISOString() });
  const cats = (await db.categories.toArray()).filter((c) => c.deletedAt === null);
  const cat = (k: string) => cats.find((c) => c.nameKey === k)?.id ?? cats[0]?.id ?? '';
  const months = Array.from({ length: p.months }, (_, i) => new Date(now.getFullYear(), now.getMonth() - (p.months - 1 - i), 1));

  onStep?.('spend');
  for (const m of months) {
    const days = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate(), y = m.getFullYear(), mo = m.getMonth() + 1;
    const lines = BASE.map(([d, k, desc, eur]) => [d, k, desc, k === 'catRent' ? eur : eur * p.spend] as [number, string, string, number]);
    if (sc === 'broke') for (let i = 0; i < 3 + Math.floor(Math.random() * 3); i++) { const [k, desc, eur] = IMPULSE[Math.floor(Math.random() * IMPULSE.length)]; lines.push([1 + Math.floor(Math.random() * 28), k, desc, eur]); }
    for (const [d, k, desc, eur] of lines) {
      const date = new Date(y, m.getMonth(), Math.min(d, days));
      if (date > today || Math.random() < 0.08) continue; // até hoje; às vezes falha uma despesa (mais realista)
      await addTransaction(db, { date: iso(date), type: 'expense', categoryId: cat(k), description: desc, amountCents: k === 'catRent' ? Math.round(eur * 100) : jitter(eur), currency });
    }
    const st = new Date().toISOString();
    if (p.salary > 0) await db.salaries.add({ id: `test-sal-${y}-${mo}-${Math.random().toString(36).slice(2, 7)}`, year: y, month: mo, amountCents: jitter(p.salary, 0.03), createdAt: st, updatedAt: st, deletedAt: null });
    if (p.extras) {
      const d = new Date(y, m.getMonth(), 10 + Math.floor(Math.random() * 15));
      const c = Math.round(rnd(p.extras[0], p.extras[1]) * 100);
      if (d <= today && c > 0) await addTransaction(db, { date: iso(d), type: 'income', categoryId: cat('extras') || cats.find((x) => x.group === 'income')?.id || '', description: sc === 'irregular' ? 'Projeto freelance' : 'Venda online', amountCents: c, currency });
    }
    if (p.budgets) { await setBudget(db, cat('catGroceries'), 25000, y, mo); await setBudget(db, cat('catFood'), 12000, y, mo); await setBudget(db, cat('catLeisure'), 6000, y, mo); }
  }

  onStep?.('accounts');
  const main = (await db.accounts.toArray()).find((a) => a.id === 'acc-default');
  for (const s of p.savings ?? []) {
    const a = await addAccount(db, { name: s.name, description: joinDesc('', { monthlyCents: s.monthly * 100, startCents: 0, ...(s.target ? { target: s.target * 100 } : {}) }), type: 'savings', currency, initialBalanceCents: jitter(s.bal, 0.1), includeInNetWorth: true, isDefault: false, showOnHome: true });
    if (main && s.monthly > 0) for (const m of months) { const d = new Date(m.getFullYear(), m.getMonth(), 4); if (d <= today) await addTransfer(db, { fromAccountId: main.id, toAccountId: a.id, amountCents: s.monthly * 100, date: iso(d), note: '' }); }
  }
  for (const x of p.debts ?? []) {
    const a = await addAccount(db, { name: x.name, description: joinDesc('', { monthlyCents: x.monthly * 100, startCents: x.bal * 100, ...(x.rate ? { rate: x.rate } : {}), kind: x.kind }), type: 'debt', currency, initialBalanceCents: x.bal * 100, includeInNetWorth: true, isDefault: false, showOnHome: true });
    if (main && x.monthly > 0) {
      if (x.paid) for (const m of months) { const d = new Date(m.getFullYear(), m.getMonth(), 5); if (d <= today) await addTransfer(db, { fromAccountId: main.id, toAccountId: a.id, amountCents: x.monthly * 100, date: iso(d), note: '' }); }
      const next = new Date(today.getFullYear(), today.getMonth() + (today.getDate() > 5 ? 1 : 0), 5);
      await addRecurring(db, { type: 'expense', categoryId: '', description: x.name, amountCents: x.monthly * 100, currency, frequency: 'monthly', nextDate: iso(next), endDate: null, accountId: main.id, toAccountId: a.id });
    }
  }

  onStep?.('goals');
  for (const g of p.goals ?? []) {
    const end = new Date(today.getFullYear(), today.getMonth() + g.months, 28);
    const goal = await addGoal(db, g.name, g.target * 100, iso(months[0]), iso(end));
    await db.goals.update(goal.id, { currentCents: g.have * 100, ...(g.monthly ? { notes: joinDesc('', { monthlyCents: g.monthly * 100, startCents: 0 }) } : {}) });
  }
  if (main) {
    await addRecurring(db, { type: 'expense', categoryId: cat('catSubscriptions'), description: 'Spotify', amountCents: 1099, currency, frequency: 'monthly', nextDate: iso(today), endDate: null, accountId: main.id });
    if (sc !== 'fresh') await addRecurring(db, { type: 'expense', categoryId: cat('catInternet'), description: 'Telemóvel', amountCents: jitter(18, 0.1), currency, frequency: 'monthly', nextDate: iso(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 6)), endDate: null, accountId: main.id });
  }
  onStep?.('sync');
  await syncSalaryTransactions(db, currency).catch(() => {});
}
