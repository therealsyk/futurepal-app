import { allAccounts as readAccounts } from '../core/accounts';
import { joinDesc, splitDesc } from '../core/debtPlan';
import { moneyIn } from '../ui/formFields';
import { L } from '../i18n/phrases';
import { fill } from '../ui/AccountPlan';
import { FormError, useMissing } from '../ui/missing';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { db } from '../db/app-db';
import type { Account, AccountType, Recurring, Transaction, Transfer } from '../db/database';
import { stampNew } from '../db/database';
import { isUnusedPlaceholder, addAccount, updateAccount, removeAccount, accountBalanceCents, netWorthCents, salariesUntil, CURRENCIES, loadTransfers, addTransfer, removeTransfer, suggestedSource, validateTransfer } from '../core/accounts';
import { formatMoney, parseMoneyToCents } from '../core/money';
import { loadSettings } from '../core/settings';
import { PageHead, Seg, Sheet, Toggle, Field, EmptyState, EmptyCreateBtn, Ic, ICON, useAccounts, CategorySelect } from '../ui/fx';
import { DatePicker } from '../ui/DatePicker';
import type { Category } from '../db/database';
import { todayISO } from '../core/dates';
import { FREE_LIMITS, withinFreeLimit } from '../core/plan';

const TYPE_ICON: Record<AccountType, string> = { spending: ICON.wallet, savings: ICON.piggy, debt: ICON.debt };
const TYPE_COLOR: Record<AccountType, string> = { spending: 'var(--accent)', savings: 'var(--teal)', debt: 'var(--amber)' };

interface Draft {
  id: string | null; name: string; description: string; type: AccountType; currency: string; initial: string;
  includeInNetWorth: boolean; isDefault: boolean; showOnHome: boolean;
  recOn: boolean; recAmount: string; recDay: string;
}

const blankDraft = (): Draft => ({
  id: null, name: '', description: '', type: 'spending', currency: 'EUR', initial: '',
  includeInNetWorth: true, isDefault: false, showOnHome: true,
  recOn: false, recAmount: '', recDay: '1',
});

/** Recurring transfer saved with an account (debt/savings): move money from the spending account each month.
 * Implemented as a recurring record (recurrings table) with toAccountId, which the app turns into
 * a real transfer every month (materializeDueRecurrings in core/finance.ts). */
async function saveAccountRecurrence(draft: Draft) {
  const acc = draft.id ? await db.accounts.get(draft.id) : null;
  if (!acc) return;
  const allAccounts = await readAccounts(db);
  const src = suggestedSource(allAccounts, acc.id);
  const amount = parseMoneyToCents(draft.recAmount || '0') ?? 0;
  const day = Math.min(31, Math.max(1, parseInt(draft.recDay || '1', 10) || 1));
  const rows = await db.recurrings.where('toAccountId').equals(acc.id).toArray();
  const existing = rows.filter((r: Recurring) => r.deletedAt === null && r.amountCents > 0)[0] ?? null;
  if (!draft.recOn || !src || amount <= 0) {
    if (existing) { await db.recurrings.delete(existing.id); return; }
    return;
  }
  const now = new Date();
  let next = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  if (next < todayISO()) {
    const m = now.getMonth() + 1;
    next = `${now.getFullYear()}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
  const input = { type: 'expense' as const, categoryId: '', description: draft.description || acc.name, amountCents: amount, currency: acc.currency, frequency: 'monthly' as const, nextDate: next, endDate: null, accountId: src.id, toAccountId: acc.id };
  if (existing) await db.recurrings.update(existing.id, { ...input, updatedAt: new Date().toISOString() });
  else await db.recurrings.add(stampNew<Recurring>(input));
}

export function Accounts() {
  const { t } = useTranslation();
  const settings = loadSettings();
  const { accounts: allAccounts, refresh } = useAccounts();
  const [txs, setTxs] = useState<Transaction[]>([]);
  const [salaryCents, setSalaryCents] = useState(0);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [recurrings, setRecurrings] = useState<Recurring[]>([]);
  const [tdraft, setTdraft] = useState<{ from: string; to: string; amount: string; date: string; note: string; abate: boolean; categoryId: string } | null>(null);
  const [cats, setCats] = useState<Category[]>([]);
  const [terror, setTerror] = useState<string | null>(null);
  const [tab, setTab] = useState<AccountType>('spending');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setTxs((await db.transactions.toArray()).filter((x) => x.deletedAt === null));
    const now = new Date();
    setSalaryCents(salariesUntil(await db.salaries.toArray(), now.getFullYear(), now.getMonth() + 1));
    setTransfers(await loadTransfers(db));
    setRecurrings((await db.recurrings.toArray()).filter((r) => r.deletedAt === null));
    setCats((await db.categories.toArray()).filter((c) => c.deletedAt === null).sort((a, b) => a.order - b.order));
    await refresh();
  };
  useEffect(() => { load().catch(() => {}); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  // sem conta criada pela pessoa, a lista fica vazia (aparece o convite a criar) em vez da conta automática
  const accounts = useMemo(() => allAccounts.filter((a) => !isUnusedPlaceholder(a, txs.length > 0 || transfers.length > 0)), [allAccounts, txs, transfers]);
  const money = (c: number, cur = settings.currency) => formatMoney(c, cur, settings.language);
  const bal = (a: Account) => accountBalanceCents(a, txs, accounts, salaryCents, transfers);

  const totals = useMemo(() => {
    const sum = (type: AccountType) => accounts.filter((a) => a.type === type).reduce((s, a) => s + bal(a), 0);
    return { net: netWorthCents(accounts, txs, salaryCents, transfers), spending: sum('spending'), savings: sum('savings'), debt: sum('debt') };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accounts, txs, salaryCents, transfers]);

  const shown = accounts.filter((a) => a.type === tab);

  const missing = useMissing();
  const missingT = useMissing();
  const openNew = () => { setError(null); setDraft({ ...blankDraft(), type: tab, currency: settings.currency }); };
  const openEdit = (a: Account) => {
    setError(null);
    const rec = recurrings.find((r) => r.deletedAt === null && r.toAccountId === a.id);
    setDraft({ id: a.id, name: a.name, description: splitDesc(a.description).text, type: a.type, currency: a.currency, initial: (a.initialBalanceCents / 100).toString().replace('.', ','), includeInNetWorth: a.includeInNetWorth, isDefault: a.isDefault, showOnHome: a.showOnHome, recOn: !!rec, recAmount: rec ? (rec.amountCents / 100).toString().replace('.', ',') : '', recDay: String(rec?.nextDate?.slice(8) ?? '1') });
  };

  const miss = missing([['name', L('o nome'), !!draft?.name.trim()]]);
  const missT = missingT([['amount', L('o valor'), (parseMoneyToCents(tdraft?.amount ?? '') ?? 0) > 0]]);
  const closeDraft = () => { setDraft(null); miss.reset(); };
  const closeT = () => { setTdraft(null); missT.reset(); };
  const save = async () => {
    if (!draft) return;
    setError(null);
    if (!miss.check()) return;
    const initial = draft.initial.trim() === '' ? 0 : parseMoneyToCents(draft.initial.replace('-', ''));
    if (initial === null) { setError(t('accounts.balanceInvalid')); return; }
    const sign = draft.initial.trim().startsWith('-') ? -1 : 1;
    const payload = { name: draft.name, description: joinDesc(draft.description, splitDesc(accounts.find((a) => a.id === draft.id)?.description).plan), type: draft.type, currency: draft.currency, initialBalanceCents: sign * initial, includeInNetWorth: draft.includeInNetWorth, isDefault: draft.isDefault, showOnHome: draft.showOnHome };
    if (draft.id) await updateAccount(db, draft.id, payload);
    else {
      if (!withinFreeLimit('accounts', accounts.length)) { setError(t('plus.limitAccounts', { n: FREE_LIMITS.accounts })); return; }
      await addAccount(db, payload);
    }
    if (draft.type !== 'spending') await saveAccountRecurrence(draft);
    setDraft(null);
    await load();
  };

  const today = () => todayISO();
  const openTransfer = (to?: Account) => {
    setTerror(null);
    const target = to ?? accounts.find((a) => a.type === 'debt') ?? accounts[1] ?? accounts[0];
    const src = target ? suggestedSource(accounts, target.id) : accounts[0];
    setTdraft({ from: src?.id ?? '', to: target?.id ?? '', amount: '', date: today(), note: '', abate: target?.type === 'debt' && !!to, categoryId: '' });
  };
  const saveTransfer = async () => {
    if (!tdraft) return;
    setTerror(null);
    if (!missT.check()) return;
    const cents = parseMoneyToCents(tdraft.amount);
    const input = { fromAccountId: tdraft.from, toAccountId: tdraft.to, amountCents: cents ?? 0, date: tdraft.date, note: tdraft.note, categoryId: tdraft.categoryId || null };
    const err = validateTransfer(input, accounts);
    if (err) { setTerror(t('accounts.err_' + err)); return; }
    await addTransfer(db, input);
    setTdraft(null);
    await load();
  };
  const delTransfer = async (id: string) => { await removeTransfer(db, id); await load(); };
  const nameOf = (id: string) => accounts.find((a) => a.id === id)?.name ?? '—';
  const tTarget = tdraft ? accounts.find((a) => a.id === tdraft.to) : undefined;
  const tFrom = tdraft ? accounts.find((a) => a.id === tdraft.from) : undefined;

  const remove = async () => {
    if (!draft?.id) return;
    await removeAccount(db, draft.id);
    setDraft(null);
    await load();
  };

  return (
    <div className="fx-page">
      <PageHead title={t('accounts.title')}>
        {accounts.length > 1 && <button type="button" className="fx-btn" onClick={() => openTransfer()}><Ic d={ICON.repeat} size={16} />{t('accounts.transfer')}</button>}
        <button type="button" className="fx-btn primary" onClick={openNew}><Ic d={ICON.plus} size={16} />{t('accounts.create')}</button>
      </PageHead>

      <div className="fx-kpis">
        <div className="fx-card fx-kpi">
          <div className="fx-kpi-label">{t('accounts.netWorth')}</div>
          <div className="fx-kpi-value"><span className={totals.net < 0 ? 'fx-neg' : ''}>{money(totals.net)}</span></div>
          <div className="fx-kpi-sub">{t('accounts.netWorthHint')}</div>
        </div>
        {(['spending', 'savings', 'debt'] as AccountType[]).map((ty) => (
          <div className="fx-card fx-kpi" key={ty}>
            <div className="fx-kpi-label">{t('accounts.type_' + ty)}</div>
            <div className="fx-kpi-row">
              <div className="fx-kpi-ic" style={{ background: TYPE_COLOR[ty] }}><Ic d={TYPE_ICON[ty]} size={22} /></div>
              <div>
                <div className="fx-kpi-value"><span>{money(totals[ty])}</span></div>
                <div className="fx-kpi-sub">{t('accounts.count', { count: accounts.filter((a) => a.type === ty).length })}</div>
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="fx-toolbar">
        <Seg<AccountType> value={tab} onChange={setTab} label={t('accounts.title')}
          options={[{ id: 'spending', label: t('accounts.type_spending') }, { id: 'savings', label: t('accounts.type_savings') }, { id: 'debt', label: t('accounts.type_debt') }]} />
      </div>

      {shown.length === 0 ? (
        <div className="fx-card">
          <EmptyState icon={TYPE_ICON[tab]} title={t('accounts.emptyTitle')} sub={t('accounts.emptySub')}
            action={<EmptyCreateBtn label={t('accounts.create')} onClick={openNew} />} />
        </div>
      ) : (
        <div className="fx-acc-grid">
          {shown.map((a) => (
            <div className="fx-card fx-acc" key={a.id}>
              <div className="fx-acc-top">
                <div className="fx-acc-ic" style={{ background: TYPE_COLOR[a.type] }}><Ic d={TYPE_ICON[a.type]} size={20} /></div>
                <div className="fx-acc-name">
                  <b>{a.name}</b>
                  <span>{splitDesc(a.description).text || a.currency}</span>
                </div>
                <button type="button" className="fx-round" onClick={() => openEdit(a)} aria-label={t('common.edit')}><Ic d={ICON.edit} size={16} /></button>
              </div>
              <div className={'fx-big' + (bal(a) < 0 ? ' fx-neg' : '')}>{money(bal(a), a.currency)}</div>
              <div className="fx-acc-tags">
                {a.isDefault && <span className="fx-tag">{t('accounts.default')}</span>}
                {a.includeInNetWorth && <span className="fx-tag">{t('accounts.inNetWorth')}</span>}
                {a.showOnHome && <span className="fx-tag">{t('accounts.onHome')}</span>}
              </div>
              {a.type === 'debt' && bal(a) > 0 && accounts.length > 1 && (
                <button type="button" className="fx-btn primary fx-abate" onClick={() => openTransfer(a)}><Ic d={ICON.debt} size={16} />{t('accounts.abate')}</button>
              )}
            </div>
          ))}
          <button type="button" className="fx-acc-add" onClick={openNew}><Ic d={ICON.plus} size={22} /><span>{t('accounts.create')}</span></button>
        </div>
      )}

      {transfers.length > 0 && (
        <div className="fx-card fx-transfers">
          <h3 className="fx-h3">{t('accounts.transfers')}</h3>
          {transfers.slice(0, 12).map((tr) => {
            const to = accounts.find((a) => a.id === tr.toAccountId);
            return (
              <div className="fx-tr-row" key={tr.id}>
                <span className="fx-tr-date">{tr.date}</span>
                <span className="fx-tr-names">{nameOf(tr.fromAccountId)} → {nameOf(tr.toAccountId)}{to?.type === 'debt' ? ' · ' + t('accounts.abateTag') : ''}{tr.note ? ' · ' + tr.note : ''}</span>
                <b>{money(tr.amountCents, to?.currency)}</b>
                <button type="button" className="fx-round" onClick={() => delTransfer(tr.id)} aria-label={t('common.delete')}><Ic d={ICON.trash} size={15} /></button>
              </div>
            );
          })}
        </div>
      )}

      <Sheet open={tdraft !== null} onClose={closeT} title={tdraft?.abate ? t('accounts.abateTitle') : t('accounts.transferTitle')}
        footer={
          <>
            <span style={{ flex: 1 }} />
            <button type="button" className="fx-btn" onClick={closeT}>{t('common.cancel')}</button>
            <button type="button" className="fx-btn primary" onClick={saveTransfer}>{tdraft?.abate ? t('accounts.abate') : t('accounts.transfer')}</button>
          </>
        }>
        {tdraft && (
          <>
            {missT.note ?? (terror && <FormError text={terror} />)}
            {tdraft.abate && <p className="fx-hint">{t('accounts.abateHint')}</p>}
            <div className="fx-two">
              <Field label={t('accounts.from')}>
                <select className="fx-input" value={tdraft.from} onChange={(e) => setTdraft({ ...tdraft, from: e.target.value })}>
                  {accounts.filter((a) => !tdraft.abate || a.type !== 'debt').map((a) => <option key={a.id} value={a.id}>{a.name} · {money(bal(a), a.currency)}</option>)}
                </select>
              </Field>
              <Field label={t('accounts.to')}>
                <select className="fx-input" value={tdraft.to} disabled={tdraft.abate} onChange={(e) => setTdraft({ ...tdraft, to: e.target.value })}>
                  {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} · {money(bal(a), a.currency)}</option>)}
                </select>
              </Field>
            </div>
            {tFrom && tTarget && tFrom.currency !== tTarget.currency && <p className="fx-error">{t('accounts.err_currency')}</p>}
            <div className="fx-two">
              <Field label={t('accounts.amount')} miss={missT.cls('amount')}>
                <input className="fx-input big" autoFocus inputMode="decimal" value={tdraft.amount} placeholder="0,00" onChange={(e) => setTdraft({ ...tdraft, amount: moneyIn(e.target.value) })} />
              </Field>
              <Field label={t('accounts.date')}>
                <DatePicker value={tdraft.date} onChange={(v) => setTdraft({ ...tdraft, date: v })} />
              </Field>
            </div>
            <Field label={t('accounts.category')}>
              <CategorySelect cats={cats} value={tdraft.categoryId} onChange={(v) => setTdraft({ ...tdraft, categoryId: v })} emptyLabel={t('accounts.noCategory')} />
            </Field>
            <Field label={t('accounts.note')}>
              <input className="fx-input" value={tdraft.note} placeholder={t('accounts.notePlaceholder')} onChange={(e) => setTdraft({ ...tdraft, note: e.target.value })} />
            </Field>
            {(tTarget?.type === 'debt' || tTarget?.type === 'savings') && <p className="fx-hint">{tTarget.type === 'debt' ? t('accounts.abateExpenseHint') : L('É só uma transferência: não conta como gasto.')}</p>}
          </>
        )}
      </Sheet>

      <Sheet open={draft !== null} onClose={closeDraft} title={draft?.id ? t('accounts.edit') : t('accounts.add_' + (draft?.type ?? 'spending'))}
        footer={
          <>
            {draft?.id && accounts.length > 1 && <button type="button" className="fx-btn danger" onClick={remove}><Ic d={ICON.trash} size={16} />{t('common.delete')}</button>}
            <span style={{ flex: 1 }} />
            <button type="button" className="fx-btn" onClick={closeDraft}>{t('common.cancel')}</button>
            <button type="button" className="fx-btn primary" onClick={save}>{draft?.id ? t('common.save') : t('accounts.create')}</button>
          </>
        }>
        {draft && (
          <>
            {miss.note ?? (error && <FormError text={error} />)}
            <Field label={t('accounts.name')} miss={miss.cls('name')}>
              <input className="fx-input big" autoFocus value={draft.name} placeholder={t('accounts.namePlaceholder')} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            </Field>
            <Field label={t('accounts.description')}>
              <input className="fx-input" value={draft.description} placeholder={t('accounts.descriptionPlaceholder')} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
            </Field>
            <div className="fx-two">
              <Field label={t('accounts.type')}>
                <select className="fx-input" value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value as AccountType })}>
                  {(['spending', 'savings', 'debt'] as AccountType[]).map((ty) => <option key={ty} value={ty}>{t('accounts.type_' + ty)}</option>)}
                </select>
              </Field>
              <Field label={t('accounts.currency')}>
                <select className="fx-input" value={draft.currency} onChange={(e) => setDraft({ ...draft, currency: e.target.value })}>
                  {CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.code} · {c.name}</option>)}
                </select>
              </Field>
            </div>
            <Field label={t('accounts.initialBalance')}>
              <input className="fx-input big" inputMode="decimal" value={draft.initial} placeholder="0" onChange={(e) => setDraft({ ...draft, initial: moneyIn(e.target.value, true) })} />
            </Field>
            <Toggle on={draft.includeInNetWorth} onChange={(v) => setDraft({ ...draft, includeInNetWorth: v })} label={t('accounts.includeNetWorth')} hint={t('accounts.includeNetWorthHint')} />
            <Toggle on={draft.isDefault} onChange={(v) => setDraft({ ...draft, isDefault: v })} label={t('accounts.defaultAccount')} hint={t('accounts.defaultAccountHint')} />
            <Toggle on={draft.showOnHome} onChange={(v) => setDraft({ ...draft, showOnHome: v })} label={t('accounts.showHome')} hint={t('accounts.showHomeHint')} />
            {draft.type !== 'spending' && (
              <>
                <h3 className="fx-h3" style={{ marginTop: 14 }}>{t('accounts.recTransfer')}</h3>
                <Toggle on={draft.recOn} onChange={(v) => setDraft({ ...draft, recOn: v })} label={t('accounts.recTransfer')} hint={fill(L('Todos os meses entra {m} da conta principal para {n}.'), { m: '', n: draft.name || L('esta conta') })} />
                {draft.recOn && (
                  <div className="fx-two">
                    <Field label={t('accounts.amount')}>
                      <input className="fx-input big" inputMode="decimal" value={draft.recAmount} placeholder="0,00" onChange={(e) => setDraft({ ...draft, recAmount: moneyIn(e.target.value) })} />
                    </Field>
                    <Field label={t('accounts.recDay')}>
                      <input className="fx-input" type="number" min={1} max={31} value={draft.recDay} onChange={(e) => setDraft({ ...draft, recDay: e.target.value })} />
                    </Field>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </Sheet>
    </div>
  );
}
