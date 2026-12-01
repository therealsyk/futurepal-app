import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import { createDatabase } from '../db/database';
import type { WalletDB, Transaction } from '../db/database';
import { ensureDefaultCategories } from './finance';
import { applyRuleToPast } from './catRules';

let db: WalletDB, exp: string, exp2: string, inc: string;
const tx = (o: Partial<Transaction> & { id: string }): Transaction => ({ createdAt: '', updatedAt: '', deletedAt: null, date: '2026-01-10', type: 'expense', categoryId: exp2, description: 'Internet', amountCents: 100, currency: 'EUR', ...o });
beforeEach(async () => {
  db = createDatabase('cr-' + Math.random().toString(36).slice(2));
  await ensureDefaultCategories(db);
  const cats = (await db.categories.toArray()).filter((c) => c.deletedAt === null);
  inc = cats.find((c) => c.group === 'income')!.id;
  const ex = cats.filter((c) => c.group !== 'income');
  exp = ex[0].id; exp2 = ex[1].id;
});

describe('applyRuleToPast', () => {
  it('atualiza movimentos antigos (sem acentos/maiúsculas) e devolve a contagem', async () => {
    await db.transactions.bulkAdd([tx({ id: 'a' }), tx({ id: 'b', description: 'Pagamento INTERNET MEO' }), tx({ id: 'c', description: 'Café' }), tx({ id: 'd', categoryId: exp })]);
    expect(await applyRuleToPast(db, ['internet'], exp)).toBe(2);
    const all = await db.transactions.toArray();
    expect(all.find((t) => t.id === 'a')!.categoryId).toBe(exp);
    expect(all.find((t) => t.id === 'a')!.updatedAt).not.toBe('');
    expect(all.find((t) => t.id === 'c')!.categoryId).toBe(exp2);
  });
  it('ignora transferências, salários, apagados, tipo incompatível e palavras curtas', async () => {
    await db.transactions.bulkAdd([tx({ id: 'tr-1' }), tx({ id: 'x', transferId: 't1' }), tx({ id: 'sal-1' }), tx({ id: 'del', deletedAt: 'z' }), tx({ id: 'inc', type: 'income', categoryId: inc })]);
    expect(await applyRuleToPast(db, ['internet'], exp)).toBe(0);
    expect(await applyRuleToPast(db, ['in'], exp)).toBe(0);
    await db.transactions.add(tx({ id: 'ok' }));
    expect(await applyRuleToPast(db, ['internet'], inc)).toBe(0); // categoria de rendimento só para rendimentos
    expect((await db.transactions.get('inc'))!.categoryId).toBe(inc);
  });
  it('rendimentos vão para categorias de rendimento', async () => {
    const other = (await db.categories.toArray()).find((c) => c.group === 'income' && c.id !== inc);
    await db.transactions.bulkAdd([tx({ id: 'i1', type: 'income', categoryId: inc, description: 'Bonus' }), tx({ id: 'e1', description: 'Bonus' })]);
    if (other) { expect(await applyRuleToPast(db, ['bonus'], other.id)).toBe(1); expect((await db.transactions.get('e1'))!.categoryId).toBe(exp2); }
  });
});
