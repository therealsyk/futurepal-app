import type { Account, Goal } from '../db/database';

/** Dinheiro reservado em metas, por conta: continua na conta, mas está guardado para a meta e não conta no saldo disponível.
 *  Usa a conta de cada registo; sem ela, a primeira conta escolhida na meta.
 *  Metas ligadas a contas debt/savings NÃO reservam: o dinheiro já saiu da conta de origem
 *  (pagou a dívida ou entrou na poupança), reservá-lo de novo seria contar duas vezes. */
export function reservedByAccount(goals: Goal[], accounts: Account[] = []): Map<string, number> {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const m = new Map<string, number>();
  for (const g of goals) {
    if (g.deletedAt) continue;
    for (const c of g.contributions ?? []) {
      const acc = c.accountId ?? g.accountIds?.[0];
      if (!acc) continue;
      const a = byId.get(acc);
      if (a && (a.type === 'debt' || a.type === 'savings')) continue;
      m.set(acc, (m.get(acc) ?? 0) + c.cents);
    }
  }
  for (const [k, v] of m) if (v <= 0) m.delete(k);
  return m;
}
