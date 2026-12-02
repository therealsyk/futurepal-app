import { L } from '../i18n/phrases';
import { activeLinks } from '../core/challenges';
import { moneyIn } from '../ui/formFields';
import { FormError, useMissing } from '../ui/missing';
import { useEffect, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { db } from '../db/app-db';
import type { Category } from '../db/database';
import { activeCategories, setBudget, budgetUsage } from '../core/finance';
import { formatMoney, parseMoneyToCents } from '../core/money';
import { loadSettings } from '../core/settings';
import { FREE_LIMITS, withinFreeLimit } from '../core/plan';
import { commonLimitCats } from '../core/limitDefaults';
import { catLabel, catFitsKind, CategorySelect, CatIcon, Field, PageHead, MonthNav, EmptyState, Ic, ICON, Sheet } from '../ui/fx';

type Usage = { limitCents: number; spentCents: number; remainingCents: number; overBudget: boolean };

export function Budgets() {
  const { t } = useTranslation();
  const settings = loadSettings();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [loaded, setLoaded] = useState(false);
  const [period, setPeriod] = useState<'month' | 'year'>('month'); // no Ano: soma dos limites mensais vs. gasto do ano
  const [cats, setCats] = useState<Category[]>([]);
  const [usage, setUsage] = useState<Record<string, Usage>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  // Novo orçamento: escolher a categoria e o limite
  const [adding, setAdding] = useState(false);
  const [newCat, setNewCat] = useState('');
  const [newAmount, setNewAmount] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  const [aStep, setAStep] = useState<'cat' | 'amt' | 'end'>('cat'); // novo limite por passos
  const [avg, setAvg] = useState<Record<string, number>>({}); // média dos últimos 3 meses por categoria

  const money = (c: number) => formatMoney(c, settings.currency, settings.language);
  const monthNames = t('calendar.monthNames', { returnObjects: true }) as string[];

  const refresh = async () => {
    const active = await activeCategories(db);
    setCats(active);
    const u: Record<string, Usage> = {};
    if (period === 'month') {
      for (const c of active) u[c.id] = await budgetUsage(db, c.id, year, month);
    } else {
      const bs = (await db.budgets.toArray()).filter((b) => b.deletedAt === null && b.year === year);
      const y = `${year}-`;
      const txs = (await db.transactions.where('date').between(`${year}-01-01`, `${year}-12-31`, true, true).toArray())
        .filter((x) => x.deletedAt === null && x.type === 'expense' && x.date.startsWith(y));
      for (const c of active) {
        // um limite por mês (se houver repetidos no mesmo mês conta o mais recente)
        const perMonth = new Map<number, { cents: number; at: string }>();
        for (const b of bs) if (b.categoryId === c.id) { const cur = perMonth.get(b.month); if (!cur || b.updatedAt > cur.at) perMonth.set(b.month, { cents: b.limitCents, at: b.updatedAt }); }
        const limit = [...perMonth.values()].reduce((a, v) => a + v.cents, 0);
        const spent = txs.filter((x) => x.categoryId === c.id).reduce((a, x) => a + x.amountCents, 0);
        u[c.id] = { limitCents: limit, spentCents: spent, remainingCents: limit - spent, overBudget: limit > 0 && spent > limit };
      }
    }
    setUsage(u);
  };
  useEffect(() => { refresh().then(() => setLoaded(true)).catch((e) => setError(String(e))); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [year, month, period]);

  const shift = (d: number) => {
    if (period === 'year') { setYear((y) => y + d); return; }
    let m = month + d, y = year;
    if (m < 1) { m = 12; y -= 1; } else if (m > 12) { m = 1; y += 1; }
    setMonth(m); setYear(y);
  };

  const save = async (id: string) => {
    const cents = parseMoneyToCents(drafts[id] || '');
    if (cents === null || cents <= 0) { setError(t('transactions.amountInvalid')); return; }
    if (!(usage[id]?.limitCents > 0) && !withinFreeLimit('budgets', Object.values(usage).filter((u) => u.limitCents > 0).length)) { setError(t('plus.limitBudgets', { n: FREE_LIMITS.budgets })); return; }
    if (period === 'year') { for (let m = 1; m <= 12; m++) await setBudget(db, id, cents, year, m); }
    else await setBudget(db, id, cents, year, month);
    setError(null); setDrafts((d) => ({ ...d, [id]: '' }));
    await refresh();
  };

  const remove = async (id: string) => {
    const rows = (await db.budgets.toArray()).filter((b) => b.deletedAt === null && b.categoryId === id && b.year === year && (period === 'year' || b.month === month));
    for (const b of rows) await db.budgets.update(b.id, { deletedAt: new Date().toISOString() });
    await refresh();
  };

  // Só aparecem as categorias com orçamento neste mês; as outras adicionam-se com "Adicionar orçamento".
  const list = cats.map((c) => ({ c, u: usage[c.id] ?? { limitCents: 0, spentCents: 0, remainingCents: 0, overBudget: false } }))
    .filter((x) => x.u.limitCents > 0);
  const totalLimit = list.reduce((s, x) => s + x.u.limitCents, 0);
  const totalSpent = list.reduce((s, x) => s + x.u.spentCents, 0);
  const over = list.filter((x) => x.u.spentCents > x.u.limitCents).length;
  const free = cats.filter((c) => catFitsKind(c, 'expense') && !(usage[c.id]?.limitCents > 0));

  const openAdd = () => {
    setNewCat(''); setNewAmount(''); setAddError(null); setAStep('cat'); setAdding(true);
    const from = new Date(year, month - 4, 1), to = new Date(year, month - 1, 1), iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    db.transactions.toArray().then((all) => {
      const m: Record<string, number> = {};
      for (const x of all) if (x.deletedAt === null && x.type === 'expense' && x.date >= iso(from) && x.date < iso(to)) m[x.categoryId] = (m[x.categoryId] ?? 0) + x.amountCents;
      for (const k in m) m[k] = Math.round(m[k] / 3);
      setAvg(m);
    }).catch(() => {});
  };
  const round5 = (c: number) => { const st = c < 5000 ? 100 : 500; return Math.max(st, Math.round(c / st) * st); };
  const toAmt = (c: number) => (c / 100).toFixed(2).replace('.', ',');
  const topFree0 = free.map((c) => ({ c, v: avg[c.id] ?? 0 })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v).slice(0, 8);
  const topFree = topFree0, commonFree = topFree0.length ? [] : commonLimitCats(free);
  const pickCat = (id: string) => { if (id !== newCat || !newAmount) setNewAmount(avg[id] ? toAmt(round5(avg[id])) : ''); setNewCat(id); if (id) setAStep('amt'); };
  const missing = useMissing();
  const miss = missing([['cat', L('a categoria'), !!newCat], ['amount', L('o valor'), (parseMoneyToCents(newAmount) ?? 0) > 0]]);
  const closeAdd = () => { setAdding(false); miss.reset(); };
  const addBudget = async () => {
    const cents = parseMoneyToCents(newAmount);
    setAddError(null);
    if (!miss.check() || cents === null) return;
    if (!withinFreeLimit('budgets', list.length)) { setAddError(t('plus.limitBudgets', { n: FREE_LIMITS.budgets })); return; }
    if (period === 'year') { for (let m = 1; m <= 12; m++) await setBudget(db, newCat, cents, year, m); }
    else await setBudget(db, newCat, cents, year, month);
    setAdding(false);
    await refresh();
  };

  // sem nenhum limite no mês atual: a animação de página vazia chega (sem filtros nem totais a zeros)
  const noLimits = loaded && list.length === 0 && period === 'month' && year === now.getFullYear() && month === now.getMonth() + 1;
  return (
    <div className="fx-page">
      <PageHead title={t('budgets.title')}>
        {!noLimits && <div className="fx-seg" role="group" aria-label={t('panel.period')}>
          <button type="button" className={period === 'month' ? 'on' : ''} aria-pressed={period === 'month'} onClick={() => setPeriod('month')}>{t('panel.periodMonth')}</button>
          <button type="button" className={period === 'year' ? 'on' : ''} aria-pressed={period === 'year'} onClick={() => setPeriod('year')}>{t('panel.periodYear')}</button>
        </div>}
        {!noLimits && <MonthNav label={period === 'month' ? `${monthNames[month - 1]} ${year}` : String(year)} onPrev={() => shift(-1)} onNext={() => shift(1)} />}
        <button type="button" className="fx-btn primary" onClick={openAdd} disabled={free.length === 0} data-testid="budget-add"><Ic d={ICON.plus} size={16} />{t('budgets.addNew')}</button>
      </PageHead>
      {error && <p className="fx-error">{error}</p>}
      {period === 'year' && <p className="fx-muted fx-small" style={{ margin: '0 0 12px' }}>{t('budgets.yearNote', { year })}</p>}

      {!noLimits && <div className="fx-kpis">
        <div className="fx-card fx-kpi"><div className="fx-kpi-label">{t('budgets.totalLimit')}</div><div className="fx-kpi-value"><span>{money(totalLimit)}</span></div></div>
        <div className="fx-card fx-kpi"><div className="fx-kpi-label">{t('budgets.spent')}</div><div className="fx-kpi-value"><span>{money(totalSpent)}</span></div><div className="fx-kpi-sub">{totalLimit > 0 ? `${Math.round((totalSpent / totalLimit) * 100)}%` : '—'}</div></div>
        <div className="fx-card fx-kpi"><div className="fx-kpi-label">{t('budgets.left')}</div><div className="fx-kpi-value"><span className={totalLimit - totalSpent < 0 ? 'fx-neg' : 'fx-pos'}>{money(totalLimit - totalSpent)}</span></div></div>
        <div className="fx-card fx-kpi"><div className="fx-kpi-label">{t('budgets.overCount')}</div><div className="fx-kpi-value"><span className={over ? 'fx-neg' : ''}>{over}</span></div></div>
      </div>}

      {list.length === 0 ? (!loaded ? null :
        <div className="fx-card"><EmptyState icon={ICON.wallet} title={t('budgets.noBudgets')} sub={t('budgets.noBudgetsSub')}
          action={<button type="button" className="fx-btn primary" onClick={openAdd} disabled={free.length === 0}><Ic d={ICON.plus} size={16} />{t('budgets.addNew')}</button>} /></div>
      ) : (
        <div className="fx-budget-grid">
          {list.map(({ c, u }) => {
            const pct = u.limitCents > 0 ? Math.min(100, (u.spentCents / u.limitCents) * 100) : 0;
            return (
              <div className="fx-card fx-budget" key={c.id}>
                <div className="fx-acc-top">
                  <div className="fx-avatar" style={{ background: c.color || 'var(--accent)', color: '#fff' }}>{catLabel(t, c).charAt(0).toUpperCase()}</div>
                  <div className="fx-acc-name"><b>{catLabel(t, c)}</b>{activeLinks().has('budget:' + c.id) && <em className="lm-ch">🏆 {L('Desafio a decorrer')}</em>}
                    <span className={u.overBudget ? 'fx-neg' : ''}>{`${money(u.spentCents)} / ${money(u.limitCents)}`}</span></div>
                  {<button type="button" className="fx-round sm" onClick={() => remove(c.id)} aria-label={t('budgets.delete')}><Ic d={ICON.trash} size={15} /></button>}
                </div>
                <div className="fx-track" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}><i className={u.overBudget ? 'over' : ''} style={{ width: `${pct}%` }} /></div>
                <div className="fx-inline">
                  <input className="fx-input" inputMode="decimal" placeholder={t('budgets.limit')} value={drafts[c.id] ?? ''} onChange={(e) => setDrafts({ ...drafts, [c.id]: moneyIn(e.target.value) })} onKeyDown={(e) => { if (e.key === 'Enter') save(c.id); }} aria-label={`${t('budgets.limit')} ${catLabel(t, c)}`} />
                  <button type="button" className="fx-btn" onClick={() => save(c.id)}>{t('budgets.update')}</button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Sheet open={adding} onClose={closeAdd} title={t('budgets.addNew')}
        footer={<>{aStep !== 'cat' ? <button type="button" className="fx-btn" onClick={() => setAStep(aStep === 'end' ? 'amt' : 'cat')}>{L('Voltar')}</button> : <button type="button" className="fx-btn" onClick={closeAdd}>{t('common.cancel')}</button>}<span style={{ flex: 1 }} />
          {aStep === 'amt' && <button type="button" className="fx-btn primary" onClick={() => { if (miss.checkOnly(['amount'])) setAStep('end'); }}>{L('Continuar')}</button>}
          {aStep === 'end' && <button type="button" className="fx-btn primary" onClick={addBudget} data-testid="budget-save">{L('Guardar limite')}</button>}</>}>
        {miss.note ?? (addError && <FormError text={addError} />)}
        <div className="lmw bdw" key={aStep}>
          <ol className="efw-dots" aria-hidden="true">{(['cat', 'amt', 'end'] as const).map((x) => <li key={x} className={x === aStep ? 'on' : ''} />)}</ol>
          {aStep === 'cat' && <>
            <p className="efw-q c">{L('Em que queres gastar menos?')}<small>{L('Escolhe a categoria ou toca numa sugestão.')}</small></p>
            <Field label={t('transactions.category')} miss={miss.cls('cat')}>
              <CategorySelect cats={free} value={newCat} onChange={pickCat} ariaLabel={t('transactions.category')} />
            </Field>
            {commonFree.length > 0 && <><p className="lmw-sugt"><Ic d="M12 3l1.9 5.8H20l-4.9 3.6 1.9 5.8-5-3.6-5 3.6 1.9-5.8L4 8.8h6.1z" size={13} />{L('Sugestões comuns para começar')}</p><div className="lmw-cats">{commonFree.map(({ c, v }, n) => <button key={c.id} type="button" style={{ '--i': n } as CSSProperties} className={newCat === c.id ? 'on' : ''} onClick={() => { pickCat(c.id); setNewAmount((Math.round(v / 100)).toFixed(2).replace('.', ',')); }}><CatIcon cat={c} size={30} /><b>{catLabel(t, c)}</b><small>~{money(v)}{L('/mês')}</small></button>)}</div></>}
            {topFree.length > 0 && <><p className="lmw-sugt"><Ic d="M12 3l1.9 5.8H20l-4.9 3.6 1.9 5.8-5-3.6-5 3.6 1.9-5.8L4 8.8h6.1z" size={13} />{L('Sugestões, pelo que costumas gastar')}</p><div className="lmw-cats">{topFree.map(({ c, v }, n) => <button key={c.id} type="button" style={{ '--i': n } as CSSProperties} className={newCat === c.id ? 'on' : ''} onClick={() => pickCat(c.id)}><CatIcon cat={c} size={30} /><b>{catLabel(t, c)}</b><small>{money(v)}{L('/mês')}</small></button>)}</div></>}
          </>}
          {aStep === 'amt' && (() => { const c = cats.find((x) => x.id === newCat), v = avg[newCat] ?? 0; return <>
            <div className="lmw-cat"><CatIcon cat={c ?? {}} size={34} /><b>{c ? catLabel(t, c) : '—'}</b><button type="button" onClick={() => setAStep('cat')}>{L('Trocar')}</button></div>
            <p className="efw-q c">{L('Quanto queres gastar, no máximo, por mês?')}{v > 0 && <small>{L('Em média gastas')} <b className="lmw-hl">{money(v)}</b> {L('por mês.')}</small>}</p>
            <Field label={period === 'year' ? t('budgets.monthlyLimitYear', { year }) : t('budgets.monthlyLimit', { month: `${monthNames[month - 1]} ${year}` })} miss={miss.cls('amount')}>
              <input autoFocus className="fx-input big" inputMode="decimal" placeholder="0,00" value={newAmount} onChange={(e) => setNewAmount(moneyIn(e.target.value))} onKeyDown={(e) => { if (e.key === 'Enter' && (parseMoneyToCents(newAmount) ?? 0) > 0) setAStep('end'); }} />
            </Field>
            {v > 0 && <div className="lmw-sug">{([[L('Igual ao normal'), round5(v)], [L('Um pouco menos'), round5(v * 0.9)], [L('Bem menos'), round5(v * 0.75)]] as Array<[string, number]>).filter(([, c2], n, all) => all.findIndex(([, c3]) => c3 === c2) === n).map(([l, c2], n) => <button key={l} type="button" style={{ '--i': n } as CSSProperties} className={(parseMoneyToCents(newAmount) ?? 0) === c2 ? 'on' : ''} onClick={() => setNewAmount(toAmt(c2))}><small>{l}</small><b>{money(c2)}</b></button>)}</div>}
          </>; })()}
          {aStep === 'end' && (() => { const c = cats.find((x) => x.id === newCat), cents = Math.abs(parseMoneyToCents(newAmount) ?? 0); return <>
            <p className="efw-q c">{L('Está tudo certo?')}</p>
            <div className="eff-sum ac lmw-sum"><div className="eff-top"><CatIcon cat={c ?? {}} size={30} /><b>{c ? catLabel(t, c) : '—'}</b><button type="button" onClick={() => setAStep('amt')}><Ic d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" size={13} />{L('Alterar')}</button></div>
              <div className="eff-grid"><span style={{ '--i': 0 } as CSSProperties}><small>{L('Máximo por mês')}</small><b>{money(cents)}</b></span><span style={{ '--i': 1 } as CSSProperties}><small>{period === 'year' ? L('Durante') : L('Mês')}</small><b className="cap">{period === 'year' ? String(year) : `${monthNames[month - 1]} ${year}`}</b></span>{(avg[newCat] ?? 0) > 0 && <span style={{ '--i': 2 } as CSSProperties}><small>{L('Costumas gastar')}</small><b>{money(avg[newCat])}</b></span>}</div></div>
          </>; })()}
        </div>
      </Sheet>
    </div>
  );
}
