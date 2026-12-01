// Antes da primeira transação: a pessoa cria a conta de onde sai (ou onde entra) o dinheiro.
// É o mesmo fluxo por passos de "Nova conta" (só de gastos), com a explicação do que é uma conta.
import { useEffect, useState } from 'react';
import { listAccounts } from '../core/accounts';
import type { Account } from '../db/database';
import { db } from '../db/app-db';
import { NewAccount } from '../pages/NewAccount';

export function FirstAccount({ onClose, onDone }: { currency?: string; onClose: () => void; onDone: () => void }) {
  const [accs, setAccs] = useState<Account[] | null>(null);
  useEffect(() => { listAccounts(db).then(setAccs).catch(() => setAccs([])); }, []);
  if (!accs) return null;
  return <NewAccount firstAcc initial="spending" accounts={accs} balOf={() => 0} endText={(n) => String(n)} onClose={onClose} onDone={() => onDone()} />;
}
