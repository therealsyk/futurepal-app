import 'fake-indexeddb/auto';
import { describe, it, beforeEach, expect } from 'vitest';
import { createDatabase } from '../db/database';
import type { WalletDB } from '../db/database';
import { listAccounts, createAccount, addTransfer, removeTransfer, loadTransfers, accountBalanceCents, migrateTransferExpenses, DEBT_PAYMENT_CAT } from './accounts';
import { reservedByAccount } from './goalReserve';

let db: WalletDB;
beforeEach(async () => { db = createDatabase(); });

async function acc(name: string, type: 'spending' | 'savings' | 'debt', initial: number) {
  return createAccount(db, { name, description: '', type, currency: 'EUR', initialBalanceCents: initial, includeInNetWorth: true, isDefault: false, showOnHome: true });
}

// Saldo como a UI o mostra: txs + transfers (accountBalanceCents ignora tx ligados a transfers).
async function bal(accObj: any) {
  const accounts = await listAccounts(db);
  const txs = await db.transactions.toArray();
  const transfers = await loadTransfers(db);
  return accountBalanceCents(accObj, txs, accounts, 0, transfers);
}

describe('Transferências para debt/savings — contabilização única', () => {
  it('meta normal: contribuição NÃO reduz saldo, apenas reserva', async () => {
    const main = await acc('Main', 'spending', 100000);
    const accounts = await listAccounts(db);
    const goals = [{ id: 'g1', name: 'Casa', targetCents: 50000, accountIds: [main.id], contributions: [{ cents: 10000, date: '2026-11-25', accountId: main.id }] } as any];
    expect(await bal(main)).toBe(100000); // saldo intacto
    const reserved = reservedByAccount(goals, accounts);
    expect(reserved.get(main.id)).toBe(10000); // só reservado
  });

  it('meta ligada a conta debt: transferência reduz Spendings e abate dívida, despesa uma só vez', async () => {
    const main = await acc('Main', 'spending', 100000);
    const debt = await acc('Casa', 'debt', 0);
    const t = await addTransfer(db, { fromAccountId: main.id, toAccountId: debt.id, amountCents: 10000, date: '2026-11-25', note: '' });
    expect(await bal(main)).toBe(90000);
    const txs = await db.transactions.toArray();
    const linked = txs.filter((x) => x.transferId === t.id && !x.deletedAt);
    expect(linked.length).toBe(1);
    expect(linked[0].amountCents).toBe(10000);
    expect(linked[0].categoryId).toBe(DEBT_PAYMENT_CAT); // categorizada como pagamento de dívida
  });

  it('não deixa transferir a partir de uma conta de dívida', async () => {
    const main = await acc('Main', 'spending', 100000);
    const debt = await acc('Casa', 'debt', 500000);
    await expect(addTransfer(db, { fromAccountId: debt.id, toAccountId: main.id, amountCents: 10000, date: '2026-11-25', note: '' })).rejects.toThrow('transfer:fromDebt');
  });

  it('migra dados antigos: dívida → "Pagamento de dívidas", poupança → só transferência', async () => {
    const main = await acc('Main', 'spending', 100000);
    const debt = await acc('Carro', 'debt', 500000), sav = await acc('Fundo', 'savings', 0);
    const td = await addTransfer(db, { fromAccountId: main.id, toAccountId: debt.id, amountCents: 10000, date: '2026-11-25', note: '' });
    const ts = await addTransfer(db, { fromAccountId: main.id, toAccountId: sav.id, amountCents: 5000, date: '2026-11-25', note: '' });
    // simula registos antigos
    await db.transactions.update('tr-' + td.id, { categoryId: 'transfer-debt' });
    await db.transactions.add({ id: 'tr-' + ts.id, date: '2026-11-25', type: 'expense', categoryId: 'transfer-savings', description: '', amountCents: 5000, currency: 'EUR', accountId: main.id, transferId: ts.id, createdAt: '', updatedAt: '', deletedAt: null });
    expect(await migrateTransferExpenses(db)).toBe(2);
    expect((await db.transactions.get('tr-' + td.id))?.categoryId).toBe(DEBT_PAYMENT_CAT);
    expect((await db.transactions.get('tr-' + ts.id))?.deletedAt).not.toBeNull();
    expect(await bal(main)).toBe(85000); // o saldo não muda com a migração
    expect(await migrateTransferExpenses(db)).toBe(0); // pode correr outra vez
  });

  it('meta ligada a conta savings: Spendings -X, Savings +X, é só transferência (sem despesa)', async () => {
    const main = await acc('Main', 'spending', 100000);
    const sav = await acc('Casa', 'savings', 0);
    const t = await addTransfer(db, { fromAccountId: main.id, toAccountId: sav.id, amountCents: 10000, date: '2026-11-25', note: '' });
    expect(await bal(main)).toBe(90000);
    expect(await bal(sav)).toBe(10000);
    const txs = await db.transactions.toArray();
    const linked = txs.filter((x) => x.transferId === t.id && !x.deletedAt);
    expect(linked.length).toBe(0);
  });

  it('meta ligada a debt/savings NÃO reserva saldo (anti-duplicação)', async () => {
    const main = await acc('Main', 'spending', 100000);
    const sav = await acc('Casa', 'savings', 0);
    await addTransfer(db, { fromAccountId: main.id, toAccountId: sav.id, amountCents: 10000, date: '2026-11-25', note: '' });
    const accounts = await listAccounts(db);
    const goals = [{ id: 'g1', name: 'Casa', targetCents: 50000, accountIds: [sav.id], contributions: [{ cents: 10000, date: '2026-11-25', accountId: sav.id }] } as any];
    const reserved = reservedByAccount(goals, accounts);
    expect(reserved.get(main.id)).toBeUndefined(); // dinheiro já saiu, não reserva
  });

  it('eliminar transferência elimina a despesa associada e restaura saldos', async () => {
    const main = await acc('Main', 'spending', 100000);
    const sav = await acc('Casa', 'savings', 0);
    const t = await addTransfer(db, { fromAccountId: main.id, toAccountId: sav.id, amountCents: 10000, date: '2026-11-25', note: '' });
    await removeTransfer(db, t.id);
    expect(await bal(main)).toBe(100000);
    expect(await bal(sav)).toBe(0);
  });

  it('transferência spending→spending NÃO cria despesa', async () => {
    const a = await acc('A', 'spending', 50000);
    const b = await acc('B', 'spending', 10000);
    const t = await addTransfer(db, { fromAccountId: a.id, toAccountId: b.id, amountCents: 5000, date: '2026-11-25', note: '' });
    const txs = await db.transactions.toArray();
    const linked = txs.filter((x) => x.transferId === t.id && !x.deletedAt);
    expect(linked.length).toBe(0);
    expect(await bal(a)).toBe(45000);
    expect(await bal(b)).toBe(15000);
  });
});
