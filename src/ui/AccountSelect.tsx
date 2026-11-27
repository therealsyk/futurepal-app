// Escolher conta, igual à caixa das categorias: grupos (Gastos, Poupança, Dívidas) e o saldo de cada conta.
import { useEffect, useRef, useState } from 'react';
import { db } from '../db/app-db';
import type { Account } from '../db/database';
import { accountBalanceCents, salariesUntil } from '../core/accounts';
import { formatMoney } from '../core/money';
import { loadSettings } from '../core/settings';
import { Ic, ICON, Popover } from './fx';
import { L } from '../i18n/phrases';
import { accKind } from '../core/accKind';

const GROUPS: Array<{ id: string; label: string; color: string; types: string[] }> = [
  { id: 'spend', label: 'Gastos', color: 'var(--mv)', types: ['spending'] },
  { id: 'save', label: 'Poupança', color: 'var(--pos, #5ee0a0)', types: ['savings'] },
  { id: 'ef', label: 'Fundo de emergência', color: '#f5a524', types: ['emergency'] },
  { id: 'debt', label: 'Dívidas', color: 'var(--red, #ff5d6c)', types: ['debt'] },
];

export function AccountSelect({ accounts, value, onChange, emptyLabel, className = 'fx-input' }: { accounts: Account[]; value: string; onChange: (v: string) => void; emptyLabel: string; className?: string }) {
  const [open, setOpen] = useState(false), [bals, setBals] = useState<Record<string, number>>({});
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    Promise.all([db.transactions.toArray(), db.transfers.toArray(), db.salaries.toArray()]).then(([txs, trs, sals]) => {
      const n = new Date(), sal = salariesUntil(sals, n.getFullYear(), n.getMonth() + 1), lt = txs.filter((x) => x.deletedAt === null), ltr = trs.filter((x) => x.deletedAt === null);
      setBals(Object.fromEntries(accounts.map((a) => [a.id, accountBalanceCents(a, lt, accounts, sal, ltr)])));
    }).catch(() => {});
  }, [open, accounts]);
  const st = loadSettings(), money = (c: number) => formatMoney(c, st.currency, st.language);
  const cur = accounts.find((a) => a.id === value)?.name ?? emptyLabel;
  const other = accounts.filter((a) => !GROUPS.some((g) => g.types.includes(accKind(a))));
  const groups = [...GROUPS.map((g) => ({ ...g, items: accounts.filter((a) => g.types.includes(accKind(a))) })), { id: 'other', label: 'Outras', color: 'var(--muted)', types: [], items: other }].filter((g) => g.items.length);
  const pick = (v: string) => { onChange(v); setOpen(false); btn.current?.focus(); };
  return (<>
    <button ref={btn} type="button" className={className + ' fx-selectbtn'} aria-haspopup="listbox" aria-expanded={open} aria-label={`${L('Conta')}: ${cur}`} onClick={() => setOpen(!open)}>
      <span>{cur}</span><Ic d={ICON.down} size={14} />
    </button>
    <Popover anchor={btn} open={open} onClose={() => setOpen(false)} minWidth={260}>
      <div className="fx-pop-list acs-list" role="listbox" aria-label={L('Conta')}>
        <button type="button" role="option" aria-selected={value === ''} className={value === '' ? 'on' : ''} onClick={() => pick('')}>{emptyLabel}</button>
        {groups.map((g) => (
          <div key={g.id} role="group" className="fx-pop-sec" style={{ ['--g' as string]: g.color }} aria-label={L(g.label)}>
            <div className="fx-pop-group"><i aria-hidden="true" />{L(g.label)}</div>
            {g.items.map((a) => <button key={a.id} type="button" role="option" aria-selected={a.id === value} className={'acs-opt' + (a.id === value ? ' on' : '')} onClick={() => pick(a.id)}>
              <span>{a.name}</span>{bals[a.id] !== undefined && <em className={a.type === 'debt' || bals[a.id] < 0 ? 'neg' : 'pos'}>{money(a.type === 'debt' ? -Math.abs(bals[a.id]) : bals[a.id])}</em>}
            </button>)}
          </div>
        ))}
      </div>
    </Popover>
  </>);
}
