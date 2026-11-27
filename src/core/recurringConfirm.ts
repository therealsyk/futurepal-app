// Pagamentos recorrentes (despesas): a app pergunta se já foi cobrado/pago antes de o pôr nas despesas.
//  • No dia: "Já te cobraram a Netflix (12,99 €)?" → Sim: entra nas despesas nesse dia.
//  • "Ainda não": volta a perguntar no mesmo dia (umas horas depois), 3 dias depois e 1 semana depois.
//  • Ao fim de uma semana sem confirmação: entra na lista na mesma, marcada "Pendente de confirmação", até a pessoa confirmar.
// O estado das perguntas fica neste aparelho (localStorage); o que é confirmado vai para as transações (sincronizadas).
import type { Recurring, Transaction, WalletDB } from '../db/database';
import { stampNew } from '../db/database';
import { advanceDate } from './finance';

export interface AskState { no: number; next: string } // quantas vezes disse "ainda não" e quando voltar a perguntar (ISO)
export interface Ask { key: string; r: Recurring; date: string; no: number }

const HOUR = 3600e3, DAY = 24 * HOUR;
const askKey = (db: WalletDB) => 'wallet.recAsk.' + db.name;
const pendKey = (db: WalletDB) => 'wallet.recPending.' + db.name;
const read = <T,>(k: string, d: T): T => { try { return JSON.parse(localStorage.getItem(k) || '') as T; } catch { return d; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sem storage */ } };

export const loadAsks = (db: WalletDB): Record<string, AskState> => read(askKey(db), {});
export const loadPending = (db: WalletDB): string[] => read(pendKey(db), []);
export const isPendingTx = (db: WalletDB, id: string) => loadPending(db).includes(id);

/** Recorrentes que precisam de confirmação: despesas (as transferências e os rendimentos continuam automáticos). */
export const needsConfirm = (r: Recurring) => r.deletedAt === null && r.type === 'expense' && !r.toAccountId;

/** Perguntas a fazer agora (puro): a ocorrência mais antiga por confirmar de cada recorrente, se já chegou a hora. */
export function asksDue(recs: Recurring[], asks: Record<string, AskState>, today: string, now = Date.now()): Ask[] {
  const out: Ask[] = [];
  for (const r of recs) {
    if (!needsConfirm(r) || r.nextDate > today || (r.endDate && r.nextDate > r.endDate)) continue;
    const key = `${r.id}:${r.nextDate}`, st = asks[key];
    if (st && Date.parse(st.next) > now) continue;
    out.push({ key, r, date: r.nextDate, no: st?.no ?? 0 });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** Quando voltar a perguntar depois do n.º-ésimo "ainda não" (null = já passou uma semana: fica pendente). */
export function nextAskAfterNo(date: string, no: number, now = Date.now()): string | null {
  const day = Date.parse(date + 'T09:00:00');
  if (no === 1) return new Date(Math.max(now + 4 * HOUR, day)).toISOString(); // no mesmo dia, umas horas depois
  if (no === 2) return new Date(Math.max(now + HOUR, day + 3 * DAY)).toISOString(); // 3 dias depois
  if (no === 3) return new Date(Math.max(now + HOUR, day + 7 * DAY)).toISOString(); // 1 semana depois
  return null;
}

async function record(db: WalletDB, r: Recurring, date: string): Promise<Transaction> {
  const tx = stampNew<Transaction>({ date, type: 'expense', categoryId: r.categoryId, description: r.description, amountCents: r.amountCents, currency: r.currency, recurringId: r.id, accountId: r.accountId });
  await db.transactions.add(tx);
  await db.recurrings.update(r.id, { nextDate: advanceDate(date, r.frequency, Number(r.nextDate.slice(8, 10))), updatedAt: new Date().toISOString() });
  return tx;
}
const forget = (db: WalletDB, key: string) => { const a = loadAsks(db); delete a[key]; write(askKey(db), a); };

/** "Sim, já foi": entra nas despesas na data do pagamento. */
export async function confirmPaid(db: WalletDB, r: Recurring, date: string): Promise<void> {
  await record(db, r, date);
  forget(db, `${r.id}:${date}`);
}

/** "Ainda não": pergunta outra vez mais tarde; ao fim de uma semana entra como pendente. Devolve true se ficou pendente. */
export async function notYet(db: WalletDB, r: Recurring, date: string, now = Date.now()): Promise<boolean> {
  const key = `${r.id}:${date}`, a = loadAsks(db), no = (a[key]?.no ?? 0) + 1, next = nextAskAfterNo(date, no, now);
  if (next) { a[key] = { no, next }; write(askKey(db), a); return false; }
  await markPending(db, r, date);
  return true;
}

async function markPending(db: WalletDB, r: Recurring, date: string) {
  const tx = await record(db, r, date);
  write(pendKey(db), [...new Set([...loadPending(db), tx.id])]);
  forget(db, `${r.id}:${date}`);
}

/** No arranque: o que passou uma semana sem confirmação fica pendente (aparece na lista com o aviso). */
export async function sweepPending(db: WalletDB, today: string): Promise<number> {
  let n = 0;
  const limit = new Date(Date.parse(today + 'T12:00:00') - 7 * DAY).toLocaleDateString('sv-SE');
  for (let guard = 0; guard < 24; guard++) {
    const late = (await db.recurrings.toArray()).filter((r) => needsConfirm(r) && r.nextDate <= limit && (!r.endDate || r.nextDate <= r.endDate));
    if (!late.length) break;
    for (const r of late) { await markPending(db, r, r.nextDate); n++; }
  }
  return n;
}

/** Pendente → confirmado (já foi pago). */
export function confirmPending(db: WalletDB, txId: string): void { write(pendKey(db), loadPending(db).filter((x) => x !== txId)); }
/** Pendente que afinal não foi pago: sai da lista. */
export async function dropPending(db: WalletDB, txId: string): Promise<void> {
  const now = new Date().toISOString();
  await db.transactions.update(txId, { deletedAt: now, updatedAt: now });
  confirmPending(db, txId);
}
