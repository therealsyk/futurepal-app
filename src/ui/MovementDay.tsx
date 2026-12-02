// Movimentos de um dia (despesas/rendimentos, reservas para metas e transferências): a mesma lista na página
// Movimentos e na página de um dia do calendário.
import { useTranslation } from 'react-i18next';
import type { Account, Category, Transaction, Transfer } from '../db/database';
import { db } from '../db/app-db';
import { removeGoalEntry } from '../core/finance';
import { loadSettings } from '../core/settings';
import { confirmPending, isPendingTx } from '../core/recurringConfirm';
import { NOTES_EVENT } from '../core/planningAlerts';
import { L } from '../i18n/phrases';
import { appConfirm } from './confirm';
import { catLabel, CatIcon, Ic, ICON } from './fx';
import { openTxForm } from './TxForm';

export interface GoalMove { key: string; name: string; cents: number; acc?: string; note?: string; goalId: string; idx: number; date: string }
export interface DayMoves { txs: Transaction[]; trs: Transfer[]; gls: GoalMove[] }

const fill = (x: string, v: Record<string, string>) => x.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');

export function MovementDay({ day, g, cats, accounts, money, openRow, setOpenRow, remove, removeTr, refresh, editGoal, head = true }: {
  day: string; g: DayMoves; cats: Category[]; accounts: Account[]; money: (cents: number) => string;
  openRow: string | null; setOpenRow: (v: string | null) => void;
  remove: (id: string) => unknown; removeTr: (id: string) => unknown; refresh: () => Promise<unknown>;
  editGoal: (c: { goalId: string; idx: number; cents: number; date: string; name: string }) => void; head?: boolean;
}) {
  const { t } = useTranslation();
  const settings = loadSettings();
  const nameOf = (id: string) => accounts.find((a) => a.id === id)?.name ?? '?';
  return (
    <div className="sh-day">
      {head && <div className="sh-dayhead"><b>{new Date(day).toLocaleDateString(settings.language, { weekday: 'short', day: 'numeric', month: 'short' })}</b></div>}
      {g.txs.filter((x) => !x.transferId).map((x) => { const c = cats.find((k) => k.id === x.categoryId); return (
        <div key={x.id} className={'txs-line gl-tx' + (openRow === x.id ? ' show' : '')}>
          <button type="button" className="sh-tx txs-row" onClick={() => setOpenRow(openRow === x.id ? null : x.id)}>
            <CatIcon cat={c ?? {}} size={36} />
            <span className="sh-tx-main"><b>{x.description || (c ? catLabel(t, c) : '')}</b><small>{c ? catLabel(t, c) : ''}</small>{isPendingTx(db, x.id) && <em className="txs-pend"><Ic d="M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM12 7v5l3 2" size={12} />{L('Pendente de confirmação')}</em>}</span>
            <b className={x.type === 'income' ? 'fx-pos' : 'fx-neg'}>{x.type === 'income' ? '+' : '−'}{money(x.amountCents)}</b>
          </button>
          {isPendingTx(db, x.id) && <button type="button" className="txs-pconf" onClick={() => { confirmPending(db, x.id); window.dispatchEvent(new Event(NOTES_EVENT)); refresh().catch(() => {}); }}><Ic d="M20 6 9 17l-5-5" size={13} />{L('Já paguei')}</button>}
          {!x.transferId && <button type="button" className="gl-x txs-del txs-edit" onClick={() => { if (x.id.startsWith('sal-')) { window.location.hash = '#/salarios'; return; } openTxForm({ type: x.type, editId: x.id, amountCents: x.amountCents, description: x.description, date: x.date, categoryId: x.categoryId, accountId: x.accountId, groupId: x.groupId ?? undefined }); setOpenRow(null); }} aria-label={L('Editar')}><Ic d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" size={16} /></button>}
          <button type="button" className="gl-x gl-trash txs-del" onClick={async () => { if (await appConfirm(fill(L('Apagar "{d}" de {m}?'), { d: x.description || L('este movimento'), m: money(x.amountCents) }), { danger: true, ok: L('Apagar'), icon: 'trash' })) { remove(x.id); setOpenRow(null); } }} aria-label={L('Apagar')}><Ic d={ICON.trash2} size={16} /></button>
        </div>
      ); })}
      {g.gls.map((x) => (
        <div key={x.key} className="sh-tx txs-goal txs-line">
          <span className={'gl-txic goal' + (x.cents < 0 ? ' out' : '')}><Ic d={x.cents < 0 ? ICON.takeOut : 'M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8zM12 13a1 1 0 1 1 0-2 1 1 0 0 1 0 2z'} size={17} /></span>
          <span className="sh-tx-main"><b>{x.note || (x.cents >= 0 ? fill(L('Reservado para a meta {n}'), { n: x.name }) : fill(L('Tirado da meta {n}'), { n: x.name }))}</b><small>{x.cents >= 0 ? `${x.acc ? nameOf(x.acc) : L('Conta')} → ${x.name}` : `${x.name} → ${x.acc ? nameOf(x.acc) : L('Conta')}`}</small></span>
          <b className="txs-goalv">{x.cents >= 0 ? '' : '−'}{money(Math.abs(x.cents))}</b>
          <button type="button" className="gl-x txs-del txs-edit" onClick={() => editGoal({ goalId: x.goalId, idx: x.idx, cents: x.cents, date: x.date, name: x.name })} aria-label={L('Editar')}><Ic d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" size={16} /></button>
          <button type="button" className="gl-x gl-trash txs-del" onClick={async () => { if (await appConfirm(fill(L('Apagar esta reserva de {m}? O valor volta a estar disponível.'), { m: money(Math.abs(x.cents)) }), { danger: true, ok: L('Apagar'), icon: 'trash' })) { await removeGoalEntry(db, x.goalId, x.idx); await refresh(); } }} aria-label={L('Apagar')}><Ic d={ICON.trash2} size={16} /></button>
        </div>
      ))}
      {g.trs.map((tr) => (
        <div key={tr.id} className={'sh-tx txs-tr gl-tx' + (openRow === 'tr' + tr.id ? ' show' : '')}>
          <button type="button" className="sh-tx-link" onClick={() => setOpenRow(openRow === 'tr' + tr.id ? null : 'tr' + tr.id)}>
            {(() => { const to = accounts.find((x) => x.id === tr.toAccountId), isDebt = to?.type === 'debt'; return <><span className={'gl-txic ' + (isDebt ? 'debt' : 'in')}><Ic d={isDebt ? ICON.payIn : ICON.coins} size={17} /></span>
            <span className="sh-tx-main"><b>{tr.note || (isDebt ? L('Pagamento da dívida') : to?.type === 'savings' ? L('Transferência para a poupança') : L('Transferência entre contas'))}</b><small>{`${nameOf(tr.fromAccountId)} → ${nameOf(tr.toAccountId)}`}</small></span></>; })()}
          </button>
          <b className={accounts.find((a) => a.id === tr.toAccountId)?.type === 'debt' ? 'fx-neg' : 'txs-move'}>−{money(tr.amountCents)}</b>
          <button type="button" className="gl-x txs-del txs-edit" onClick={() => { openTxForm({ type: 'expense', toAccount: tr.toAccountId, accountId: tr.fromAccountId, amountCents: tr.amountCents, description: tr.note, date: tr.date, editTransferId: tr.id }); setOpenRow(null); }} aria-label={L('Editar')}><Ic d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" size={16} /></button>
          <button type="button" className="gl-x gl-trash txs-del" onClick={async () => { if (await appConfirm(fill(L('Apagar a transferência de {m}? O dinheiro volta para a conta de onde saiu.'), { m: money(tr.amountCents) }), { danger: true, ok: L('Apagar'), icon: 'trash' })) { removeTr(tr.id); setOpenRow(null); } }} aria-label={L('Apagar')}><Ic d={ICON.trash2} size={16} /></button>
        </div>
      ))}
    </div>
  );
}
