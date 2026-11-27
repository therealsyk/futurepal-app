import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { createDatabase } from '../db/database';
import { addRecurring, askBeforeRecurringExpenses, materializeDueRecurrings } from './finance';
import { asksDue, confirmPaid, isPendingTx, loadAsks, nextAskAfterNo, notYet, sweepPending, confirmPending } from './recurringConfirm';

const mem = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); }, clear: () => mem.clear(), key: () => null, length: 0 } as Storage;
afterEach(() => { askBeforeRecurringExpenses(false); mem.clear(); });

const netflix = { type: 'expense' as const, categoryId: 'c', description: 'Netflix', amountCents: 1299, currency: 'EUR', frequency: 'monthly' as const, endDate: null, accountId: 'a1' };

describe('pagamentos recorrentes: confirmar antes de entrar nas despesas', () => {
  it('com a confirmação ligada, a despesa não entra sozinha', async () => {
    const db = createDatabase('rc1-' + Date.now());
    askBeforeRecurringExpenses(true);
    await addRecurring(db, { ...netflix, nextDate: '2026-11-05' });
    await materializeDueRecurrings(db, '2026-11-20');
    expect(await db.transactions.count()).toBe(0);
    const recs = await db.recurrings.toArray();
    expect(asksDue(recs, {}, '2026-11-20').map((a) => a.date)).toEqual(['2026-11-05']);
    expect(asksDue(recs, {}, '2026-11-04')).toHaveLength(0); // ainda não chegou o dia
  });
  it('"Sim" põe nas despesas nesse dia e passa para o mês seguinte', async () => {
    const db = createDatabase('rc2-' + Date.now());
    await addRecurring(db, { ...netflix, nextDate: '2026-11-05' }); const [r] = await db.recurrings.toArray();
    await confirmPaid(db, r, '2026-11-05');
    const txs = await db.transactions.toArray();
    expect(txs.map((t) => [t.date, t.amountCents, t.recurringId])).toEqual([['2026-11-05', 1299, r.id]]);
    expect((await db.recurrings.get(r.id))?.nextDate).toBe('2026-12-05');
  });
  it('"Ainda não": no mesmo dia, 3 dias e 1 semana depois; à 4.ª fica pendente na lista', async () => {
    const t0 = Date.parse('2026-11-05T10:00:00');
    expect(Date.parse(nextAskAfterNo('2026-11-05', 1, t0)!)).toBe(t0 + 4 * 3600e3);
    expect(nextAskAfterNo('2026-11-05', 2, t0)!.slice(0, 10)).toBe(new Date(Date.parse('2026-11-08T09:00:00')).toISOString().slice(0, 10));
    expect(nextAskAfterNo('2026-11-05', 3, t0)!.slice(0, 10)).toBe(new Date(Date.parse('2026-11-12T09:00:00')).toISOString().slice(0, 10));
    expect(nextAskAfterNo('2026-11-05', 4, t0)).toBeNull();
    const db = createDatabase('rc3-' + Date.now());
    await addRecurring(db, { ...netflix, nextDate: '2026-11-05' }); const [r] = await db.recurrings.toArray();
    for (let k = 0; k < 3; k++) expect(await notYet(db, r, '2026-11-05', t0)).toBe(false);
    expect(loadAsks(db)[`${r.id}:2026-11-05`].no).toBe(3);
    expect(await notYet(db, r, '2026-11-05', t0)).toBe(true);
    const [tx] = await db.transactions.toArray();
    expect(isPendingTx(db, tx.id)).toBe(true);
    confirmPending(db, tx.id);
    expect(isPendingTx(db, tx.id)).toBe(false);
  });
  it('sem resposta há mais de uma semana: entra como pendente no arranque', async () => {
    const db = createDatabase('rc4-' + Date.now());
    await addRecurring(db, { ...netflix, nextDate: '2026-11-01' });
    expect(await sweepPending(db, '2026-11-20')).toBe(1); // só a de 1/11 (a de 1/12 ainda não chegou)
    expect((await db.recurrings.toArray())[0].nextDate).toBe('2026-12-01');
  });
});
