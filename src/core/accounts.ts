import { afterPayments, joinDesc, splitDesc, termEnd } from './debtPlan';
import type { WalletDB, Account, AccountType, Transaction, Transfer } from '../db/database';
import { stampNew } from '../db/database';
import { L } from '../i18n/phrases';

// ── Contas ───────────────────────────────────────────────────────────────
// Saldo = saldo inicial + rendimentos − despesas dos movimentos da conta.
// Movimentos sem accountId contam para a conta predefinida.

export const ALL_ACCOUNTS = 'all';
const ACTIVE_KEY = 'wallet.activeAccount';

export function getActiveAccountId(): string {
  try { return localStorage.getItem(ACTIVE_KEY) || ALL_ACCOUNTS; } catch { return ALL_ACCOUNTS; }
}
export function setActiveAccountId(id: string): void {
  try { localStorage.setItem(ACTIVE_KEY, id); } catch { /* sem armazenamento */ }
}

// Só os tipos que esta versão conhece. Uma base local pode ter contas de um tipo de outra compilação:
// ficam guardadas, mas não aparecem.
const KNOWN_TYPES: string[] = ['spending', 'savings', 'debt'];
export const allAccounts = (db: WalletDB): Promise<Account[]> => db.accounts.toArray().then((rows) => rows.filter((a) => KNOWN_TYPES.includes(a.type)));

export async function listAccounts(db: WalletDB): Promise<Account[]> {
  const rows = await db.accounts.filter((a) => a.deletedAt === null && KNOWN_TYPES.includes(a.type)).toArray();
  return rows.sort((a, b) => a.order - b.order);
}

// Transação: evita duas contas "Principal" quando várias páginas chamam isto ao mesmo tempo.
export const DEFAULT_ACCOUNT_ID = 'acc-default';
// Data antiga de propósito: a conta automática nunca ganha, na sincronização, à que já existe na nuvem.
export const PLACEHOLDER_AT = '1970-01-01T00:00:00.000Z';

export async function ensureDefaultAccount(db: WalletDB, currency: string, name: string): Promise<void> {
  await db.transaction('rw', db.accounts, async () => {
    const rows = await db.accounts.filter((a) => a.deletedAt === null).count();
    if (rows > 0) return;
    // id fixo: os aparelhos da mesma conta criam a mesma conta "Principal" (a sincronização não a duplica)
    await db.accounts.put({
      ...stampNew<Account>({ name, description: '', type: 'spending', currency, initialBalanceCents: 0, includeInNetWorth: true, isDefault: true, showOnHome: true, order: 0 }),
      id: DEFAULT_ACCOUNT_ID, createdAt: PLACEHOLDER_AT, updatedAt: PLACEHOLDER_AT,
    });
  });
}

export interface NewAccount {
  name: string; description: string; type: AccountType; currency: string; initialBalanceCents: number;
  includeInNetWorth: boolean; isDefault: boolean; showOnHome: boolean;
}

export async function addAccount(db: WalletDB, input: NewAccount): Promise<Account> {
  const name = input.name.trim();
  if (!name) throw new Error('name required');
  const existing = await listAccounts(db);
  if (input.isDefault) {
    for (const a of existing.filter((x) => x.isDefault)) await db.accounts.update(a.id, { isDefault: false, updatedAt: new Date().toISOString() });
  }
  const acc = stampNew<Account>({ ...input, name, order: existing.length, isDefault: input.isDefault || existing.length === 0 });
  await db.accounts.add(acc);
  return acc;
}

/** A conta "Principal" automática que ninguém criou, editou ou usou: não se mostra como se fosse da pessoa. */
export const isUnusedPlaceholder = (a: Account, hasData: boolean): boolean => a.id === DEFAULT_ACCOUNT_ID && a.updatedAt === PLACEHOLDER_AT && !hasData;

/** Só existe a conta automática, que ninguém criou nem mexeu (ou nem essa): falta criar a primeira conta. */
export async function needsFirstAccount(db: WalletDB): Promise<boolean> {
  const live = await listAccounts(db);
  return live.length === 0 || (live.length === 1 && live[0].id === DEFAULT_ACCOUNT_ID && live[0].updatedAt === PLACEHOLDER_AT);
}
/** Cria a conta; a primeira conta de gastos fica no lugar da automática, para não sobrar uma que ninguém criou. */
export async function createAccount(db: WalletDB, input: NewAccount): Promise<Account> {
  const live = await listAccounts(db);
  if (input.type === 'spending' && live.length === 1 && await needsFirstAccount(db)) {
    const used = (await db.transactions.toArray()).some((x) => x.deletedAt === null) || (await db.transfers.toArray()).some((x) => x.deletedAt === null);
    if (!used) { await updateAccount(db, live[0].id, { ...input, name: input.name.trim(), isDefault: true }); return (await db.accounts.get(live[0].id))!; }
  }
  return addAccount(db, input);
}

export async function updateAccount(db: WalletDB, id: string, patch: Partial<NewAccount>): Promise<void> {
  if (patch.isDefault) {
    for (const a of await listAccounts(db)) if (a.isDefault && a.id !== id) await db.accounts.update(a.id, { isDefault: false, updatedAt: new Date().toISOString() });
  }
  await db.accounts.update(id, { ...patch, updatedAt: new Date().toISOString() });
}

export async function removeAccount(db: WalletDB, id: string): Promise<void> {
  const all = await listAccounts(db);
  if (all.length <= 1) return; // tem de existir sempre uma conta
  const target = all.find((a) => a.id === id);
  await db.accounts.update(id, { deletedAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
  if (target?.isDefault) {
    const next = all.find((a) => a.id !== id);
    if (next) await db.accounts.update(next.id, { isDefault: true, updatedAt: new Date().toISOString() });
  }
}

export function defaultAccountId(accounts: Account[]): string | undefined {
  return (accounts.find((a) => a.isDefault) ?? accounts[0])?.id;
}

// Movimentos de uma conta (ALL_ACCOUNTS = todos). Sem accountId → conta predefinida.
export function txsOfAccount(txs: Transaction[], accountId: string, accounts: Account[]): Transaction[] {
  if (accountId === ALL_ACCOUNTS) return txs;
  const def = defaultAccountId(accounts);
  return txs.filter((t) => (t.accountId ?? def) === accountId);
}

// Saldo de uma conta.
//  • salaryCents: salários já recebidos — contam para a conta predefinida.
//  • Conta normal: inicial + rendimentos − despesas + transferências recebidas − enviadas.
//  • Conta de dívida (o saldo é o valor em dívida): dinheiro que ENTRA (transferência/abate)
//    reduz a dívida; dinheiro que SAI (novo empréstimo) aumenta-a. Despesas reduzem-na (pagamento direto).
export function accountBalanceCents(acc: Account, txs: Transaction[], accounts: Account[], salaryCents = 0, transfers: Transfer[] = []): number {
  const def = defaultAccountId(accounts);
  let bal = acc.initialBalanceCents + (acc.id === def ? salaryCents : 0);
  // Despesa criada por uma transferência com categoria: conta nas estatísticas, mas o dinheiro já saiu pela
  // própria transferência (senão saía duas vezes do saldo).
  const fromTransfer = new Set(transfers.map((tr) => tr.transactionId).filter(Boolean) as string[]);
  for (const t of txs) {
    if (t.deletedAt !== null) continue;
    if (t.id.startsWith('sal-')) continue; // salário: já entra em salaryCents
    if (t.transferId || t.id.startsWith('tr-') || fromTransfer.has(t.id)) continue;
    if ((t.accountId ?? def) !== acc.id) continue;
    bal += t.type === 'income' ? t.amountCents : -t.amountCents;
  }
  const sign = acc.type === 'debt' ? -1 : 1;
  // dívida com juros: parte de cada prestação é juro e não baixa o que se deve
  const dp = acc.type === 'debt' ? splitDesc(acc.description).plan : null, plan = dp?.rate && dp.monthlyCents > 0 ? dp : null;
  let paid = 0;
  for (const tr of transfers) {
    if (tr.deletedAt !== null) continue;
    if (tr.toAccountId === acc.id) { if (plan) paid += tr.amountCents; else bal += sign * tr.amountCents; }
    if (tr.fromAccountId === acc.id) bal -= sign * tr.amountCents;
  }
  return plan ? afterPayments(bal, paid, plan) : bal;
}

// Património líquido: dívidas contam como negativo.
export function netWorthCents(accounts: Account[], txs: Transaction[], salaryCents = 0, transfers: Transfer[] = []): number {
  return accounts
    .filter((a) => a.includeInNetWorth)
    .reduce((s, a) => {
      const b = accountBalanceCents(a, txs, accounts, salaryCents, transfers);
      return s + (a.type === 'debt' ? -Math.abs(b) : b);
    }, 0);
}

export async function loadTransfers(db: WalletDB): Promise<Transfer[]> {
  const rows = await db.transfers.filter((t) => t.deletedAt === null).toArray();
  return rows.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
}

export interface NewTransfer { fromAccountId: string; toAccountId: string; amountCents: number; date: string; note: string; categoryId?: string | null }

export type TransferError = 'amount' | 'same' | 'currency' | 'missing' | 'date' | 'fromDebt';

/** Categoria das despesas que pagam uma dívida (catálogo: "Pagamento de dívidas"). */
export const DEBT_PAYMENT_CAT = 'cat-catDebtPayment';

// Valida e devolve o código do erro (ou null se estiver tudo certo).
export function validateTransfer(input: NewTransfer, accounts: Account[]): TransferError | null {
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) return 'amount';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) return 'date';
  if (input.fromAccountId === input.toAccountId) return 'same';
  const from = accounts.find((a) => a.id === input.fromAccountId);
  const to = accounts.find((a) => a.id === input.toAccountId);
  if (!from || !to) return 'missing';
  if (from.type === 'debt') return 'fromDebt'; // uma dívida é para ser paga: não sai dinheiro dela
  if (from.currency !== to.currency) return 'currency';
  return null;
}

export async function addTransfer(db: WalletDB, input: NewTransfer): Promise<Transfer> {
  const err = validateTransfer(input, await listAccounts(db));
  if (err) throw new Error('transfer:' + err);
  const accounts = await listAccounts(db);
  const toAcc = accounts.find((a) => a.id === input.toAccountId);
  // Regras (sem duplicar dinheiro):
  //  • para uma DÍVIDA: é uma despesa a sério (abate um empréstimo) → despesa ligada, categoria "Pagamento de dívidas",
  //    com a informação "conta X → dívida". O saldo só desce uma vez (o saldo ignora despesas ligadas a transferências).
  //  • para uma POUPANÇA (ou outra conta de gastos): é só uma transferência — o dinheiro muda de conta, não é gasto.
  const debtDest = toAcc?.type === 'debt';
  const categoryId = debtDest ? (input.categoryId || DEBT_PAYMENT_CAT) : null;
  const row = stampNew<Transfer>({ ...input, note: input.note.trim(), categoryId });
  if (debtDest && categoryId) {
    const tx = stampNew<Transaction>({
      date: input.date, type: 'expense', categoryId,
      description: row.note || L('Transferência'), amountCents: input.amountCents,
      currency: (await listAccounts(db)).find((a) => a.id === input.fromAccountId)?.currency ?? 'EUR',
      accountId: input.fromAccountId, transferId: row.id,
    });
    tx.id = 'tr-' + row.id; // id ligado à transferência: os outros aparelhos reconhecem-na depois de sincronizar
    await db.transactions.add(tx);
    row.transactionId = tx.id;
  }
  await db.transfers.add(row);
  return row;
}

export async function removeTransfer(db: WalletDB, id: string): Promise<void> {
  const tr = await db.transfers.get(id);
  if (tr?.transactionId) await db.transactions.update(tr.transactionId, { deletedAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
  await db.transfers.update(id, { deletedAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
}

// Conta de origem sugerida para abater uma dívida: a predefinida (ou a primeira que não seja dívida).
export function suggestedSource(accounts: Account[], targetId: string): Account | undefined {
  const def = accounts.find((a) => a.isDefault && a.id !== targetId && a.type !== 'debt');
  return def ?? accounts.find((a) => a.id !== targetId && a.type !== 'debt');
}

export const CURRENCIES: Array<{ code: string; name: string }> = [
  { code: 'EUR', name: 'Euro' }, { code: 'USD', name: 'US Dollar' }, { code: 'GBP', name: 'British Pound' },
  { code: 'BRL', name: 'Real brasileiro' }, { code: 'CHF', name: 'Swiss Franc' }, { code: 'CAD', name: 'Canadian Dollar' },
  { code: 'AUD', name: 'Australian Dollar' }, { code: 'JPY', name: 'Japanese Yen' }, { code: 'CNY', name: 'Chinese Yuan' },
  { code: 'SEK', name: 'Swedish Krona' }, { code: 'NOK', name: 'Norwegian Krone' }, { code: 'DKK', name: 'Danish Krone' },
  { code: 'PLN', name: 'Polish Zloty' }, { code: 'CZK', name: 'Czech Koruna' }, { code: 'MXN', name: 'Mexican Peso' },
];

// Soma dos salários registados até ao mês indicado (inclusive).
export function salariesUntil(salaries: Array<{ year: number; month: number; amountCents: number; deletedAt: string | null }>, year: number, month: number): number {
  return salaries
    .filter((s) => s.deletedAt === null && (s.year < year || (s.year === year && s.month <= month)))
    .reduce((a, s) => a + s.amountCents, 0);
}

/** Dados antigos → regras atuais (corre no arranque; pode correr várias vezes):
 *  • despesas de pagamento de dívida com a categoria provisória 'transfer-debt' passam a "Pagamento de dívidas";
 *  • transferências para poupanças deixam de ter despesa ligada (são só transferências, não gastos). */
export async function migrateTransferExpenses(db: WalletDB): Promise<number> {
  const accounts = await db.accounts.toArray(), typeOf = new Map(accounts.map((a) => [a.id, a.type]));
  const transfers = await db.transfers.toArray(), byId = new Map(transfers.map((t) => [t.id, t]));
  const now = new Date().toISOString();
  let n = 0;
  for (const tx of await db.transactions.toArray()) {
    if (tx.deletedAt !== null || !(tx.transferId || tx.id.startsWith('tr-'))) continue;
    const tr = byId.get(tx.transferId ?? tx.id.slice(3)), dest = tr ? typeOf.get(tr.toAccountId) : undefined;
    if (dest === 'debt' && (tx.categoryId === 'transfer-debt' || !tx.categoryId)) {
      await db.transactions.update(tx.id, { categoryId: DEBT_PAYMENT_CAT, updatedAt: now });
      if (tr) await db.transfers.update(tr.id, { categoryId: DEBT_PAYMENT_CAT, updatedAt: now });
      n++;
    } else if (dest === 'savings' || dest === 'spending') {
      await db.transactions.update(tx.id, { deletedAt: now, updatedAt: now });
      if (tr) await db.transfers.update(tr.id, { transactionId: null, categoryId: null, updatedAt: now });
      n++;
    }
  }
  return n;
}

/** Empréstimos com prazo (nº de prestações + início): atualiza a data final da meta ligada.
 *  Os meses antes de a conta existir na app contam como pagos (foram pagos na vida real); depois disso, conta o que entrou
 *  na conta da dívida. Se houver atrasos, a data anda para a frente; se a pessoa pagar em dia, volta à do contrato. */
export async function refreshDebtTerms(db: WalletDB, today = new Date().toLocaleDateString('sv-SE')): Promise<number> {
  const transfers = (await db.transfers.toArray()).filter((t) => t.deletedAt === null);
  let n = 0;
  for (const a of (await db.accounts.toArray()).filter((x) => x.deletedAt === null && x.type === 'debt')) {
    const plan = splitDesc(a.description).plan;
    if (!plan?.term) continue;
    const created = a.createdAt.slice(0, 7), before: string[] = [];
    for (let k = 0; k < plan.term.n; k++) { const d = new Date(Number(plan.term.start.slice(0, 4)), Number(plan.term.start.slice(5, 7)) - 1 + k, 1); const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; if (ym >= created) break; before.push(ym); }
    const paid = [...before, ...transfers.filter((t) => t.toAccountId === a.id).map((t) => t.date.slice(0, 7))];
    const { end } = termEnd(plan.term, paid, today);
    const g = plan.goalId ? await db.goals.get(plan.goalId) : undefined;
    if (g && !g.deletedAt) { if (g.targetDate?.slice(0, 10) !== end) { await db.goals.update(g.id, { targetDate: end, updatedAt: new Date().toISOString() }); n++; } }
    else if (plan.end !== end) { const { text } = splitDesc(a.description); await db.accounts.update(a.id, { description: joinDesc(text, { ...plan, end }), updatedAt: new Date().toISOString() }); n++; }
  }
  return n;
}
