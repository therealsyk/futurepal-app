import { Ic } from '../ui/fx';
import { accKindLabel } from '../core/accKind';
import { useNavigate } from 'react-router-dom';
// Nova meta: os mesmos grupos da conta de poupança — sobre a meta, como juntar, quanto e quando (com o automático por baixo do valor por mês).
import { useState, type CSSProperties, type ReactNode } from 'react';
import { db } from '../db/app-db';
import type { Account, Goal } from '../db/database';
import { addGoal, addRecurring, materializeDueRecurrings, materializeGoalAuto } from '../core/finance';
import { joinDesc, splitDesc, type DebtPlan } from '../core/debtPlan';
import { parseMoneyToCents } from '../core/money';
import { todayISO } from '../core/dates';
import { milestone } from '../core/onboarding';
import { loadSettings } from '../core/settings';
import { DatePicker } from '../ui/DatePicker';
import { Seg } from '../ui/fx';
import { AccountRow, AmountField, DateRow, FI, SwitchRow, TextRow, moneyIn } from '../ui/formFields';
import { centsToInput } from '../core/moneyInput';
import { useMissing } from '../ui/missing';
import { PC_MOBILE } from '../core/uiMode';
import { L } from '../i18n/phrases';
import { fill } from '../ui/AccountPlan';
import { BottomSheet } from './SimplePages';
import { queueSavingsTip } from '../ui/RealSavingsTip';
import { Hl } from './GoalView';
import { useIsMobile } from '../ui/useIsMobile';
import { HowCards, DplCard, HandNudge } from './NewAccount';
import { addTransfer } from '../core/accounts';

const show = (c: number) => (c > 0 ? centsToInput(c, loadSettings().language) : '');
const cents = (v: string) => Math.abs(parseMoneyToCents(v || '0') ?? 0);
const AUTO_IC = 'M17 2l4 4-4 4M3 11V9a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v2a4 4 0 0 1-4 4H3';

export function NewGoal({ edit, presetEnd, prefill, current = 0, accounts, balOf, money, onClose, onDone }: { edit?: Goal; presetEnd?: string; prefill?: { name: string; target: number; monthly: number; end: string }; current?: number; accounts: Account[]; balOf: (a: Account) => number; money: (c: number) => string; onClose: () => void; onDone: () => void }) {
  const s = loadSettings();
  const was = splitDesc(edit?.notes), wasM = was.plan?.monthlyCents ?? 0;
  const [target, setTarget] = useState(show(edit?.targetCents ?? prefill?.target ?? 0)), [name, setName] = useState(edit?.name ?? prefill?.name ?? ''), [notes, setNotes] = useState(was.text);
  const [hasMonthly, setHasMonthly] = useState(wasM > 0 || (prefill?.monthly ?? 0) > 0), [monthly, setMonthly] = useState(show(wasM || prefill?.monthly || 0));
  const [hasEnd, setHasEnd] = useState(!!presetEnd || !!edit?.targetDate || !!prefill?.end), [end, setEnd] = useState(presetEnd ?? edit?.targetDate?.slice(0, 10) ?? prefill?.end ?? '');
  const [how, setHow] = useState<'hand' | 'accounts'>(edit?.accountIds?.length ? 'accounts' : 'hand'), [accs, setAccs] = useState<string[]>(edit?.accountIds ?? []);
  // automático todos os meses: à mão = a app regista sozinha; com conta = transferência de outra conta (ou reserva sozinha, se não houver outra)
  const [auto, setAuto] = useState(!!was.plan?.auto), [from, setFrom] = useState(''), [date, setDate] = useState(was.plan?.auto?.next ?? todayISO());
  const [busy, setBusy] = useState(false);
  const mob = useIsMobile(), [step, setStep] = useState<1 | 2>(1), twoStep = mob && !edit; // telemóvel: 2 passos
  const navigate = useNavigate();
  const [skipSugg, setSkipSugg] = useState(false);
  const [gStep, setGStep] = useState<'what' | 'amt' | 'when' | 'how' | 'xfer'>(prefill && prefill.target > 0 && prefill.name ? 'amt' : 'what'), [handAsk, setHandAsk] = useState(false), [initAmt, setInitAmt] = useState(''); // nova meta por passos
  // pelo nome ou pela descrição: parece uma poupança ou o abate de uma dívida?
  const txt = (name + ' ' + notes).toLowerCase();
  const sugg: 'debt' | 'save' | null = /d[ií]vida|empr[ée]stimo|cr[ée]dito|abater|presta[cç]|hipoteca|cart[aã]o de cr|\bdebt\b|\bloan\b|mortgage|deuda|pr[eé]stamo|dette|cr[eé]dit/.test(txt) ? 'debt'
    : /poupan[cç]|poupar|fundo de emerg|emerg[eê]ncia|reserva|p[eé]-de-meia|aforro|\bsavings?\b|emergency fund|ahorro|[eé]pargne/.test(txt) ? 'save' : null;
  const efLike = /fundo de emerg|emerg[eê]ncia|emergency|urgence/.test(txt);
  const pool = accounts.filter((a) => a.type !== 'debt'), byAcc = how === 'accounts';
  const sources = pool.filter((a) => !accs.includes(a.id)), src = sources.some((a) => a.id === from) ? from : sources.find((a) => a.isDefault)?.id ?? sources[0]?.id ?? '';
  const m = hasMonthly ? cents(monthly) : 0, autoOn = hasMonthly && auto && m > 0;
  const xferAmt = cents(initAmt) > 0 ? cents(initAmt) : m, wantsRec = byAcc && !edit && sources.length > 0 && auto;
  const viaTransfer = wantsRec && xferAmt > 0; // nova meta com contas: o automático é uma transferência recorrente de outra conta (pergunta-se sempre)
  const srcAcc = accounts.find((a) => a.id === src), into = accounts.find((a) => a.id === accs[0]);
  const missing = useMissing();
  const miss = missing([['amount', L('o valor'), cents(target) > 0], ['name', L('o nome'), !!name.trim()], ['monthly', L('quanto juntar por mês'), !hasMonthly || m > 0], ['end', L('a data limite'), !hasEnd || !!end],
    ['accs', L('as contas'), !byAcc || accs.length > 0], ['from', L('a conta de onde sai o dinheiro'), !viaTransfer || !!src], ['xamt', L('quanto transferes de cada vez'), !wantsRec || xferAmt > 0]]);
  const planOf = (): DebtPlan | null => {
    if (!m) return null;
    const base: DebtPlan = { ...(was.plan ?? {}), monthlyCents: m, startCents: 0 };
    delete base.auto;
    // registo automático (sem transferência): fica no plano da meta e a app junta sozinha no mesmo dia de cada mês
    return autoOn && !viaTransfer ? { ...base, auto: { next: date, acc: byAcc ? accs[0] ?? '' : '', day: Number(date.slice(8)) } } : base;
  };
  const create = async () => {
    if (!miss.check() || busy) return;
    setBusy(true);
    try {
      if (edit) {
        const toHand = !byAcc && !!edit.accountIds?.length; // deixou de usar contas: o que já tinha fica na meta
        await db.goals.update(edit.id, { name: name.trim(), targetCents: cents(target), targetDate: hasEnd && end ? end : null, notes: joinDesc(notes, planOf()), accountIds: byAcc ? accs : [], ...(toHand ? { currentCents: Math.max(0, current) } : {}), updatedAt: new Date().toISOString() });
        await materializeGoalAuto(db, todayISO());
        onDone();
        return;
      }
      milestone('goal');
      const g = await addGoal(db, name.trim(), cents(target), todayISO(), hasEnd && end ? end : null);
      await db.goals.update(g.id, { notes: joinDesc(notes, planOf()) || undefined, accountIds: byAcc ? accs : undefined });
      if (viaTransfer) {
        await addRecurring(db, { type: 'expense', categoryId: '', description: name.trim(), amountCents: xferAmt, currency: s.currency, frequency: 'monthly', nextDate: date, endDate: hasEnd && end >= date ? end : null, accountId: src, toAccountId: accs[0] });
        await materializeDueRecurrings(db, todayISO());
      } else if (autoOn) await materializeGoalAuto(db, todayISO());
      if (byAcc && accs[0] && src && cents(initAmt) > 0 && !viaTransfer) await addTransfer(db, { fromAccountId: src, toAccountId: accs[0], amountCents: cents(initAmt), date: date || todayISO(), note: name.trim(), categoryId: null });
      queueSavingsTip('goal');
      onDone();
    } finally { setBusy(false); }
  };
  const sec = (_t: string, _i: string, body: ReactNode) => <div className="nac-grp">{body}</div>; // sem títulos de secção, como em "Nova transação"
  const autoText = !autoOn && !viaTransfer ? '' : viaTransfer
    ? fill(L('Todos os meses, a partir de {d}, passam {m} de {a} para {n}.'), { d: new Date(date + 'T12:00:00').toLocaleDateString(s.language, { day: 'numeric', month: 'long' }), m: money(xferAmt), a: srcAcc?.name ?? '', n: into?.name ?? '' })
    : fill(L('Todos os meses, no dia {d}, juntas {m} a esta meta.'), { d: String(Number(date.slice(8))), m: money(m) }) + (byAcc && into ? ' ' + fill(L('Fica reservado na {a}.'), { a: into.name }) : '');
  const G_KINDS: Array<[string, string]> = [['🏖️', L('Férias')], ['🚗', L('Carro')], ['🏠', L('Casa')], ['🎁', L('Presente')], ['🎓', L('Estudos')], ['📱', L('Tecnologia')]];
  const months = hasEnd && end ? Math.max(1, (new Date(end + 'T12:00:00').getFullYear() - new Date().getFullYear()) * 12 + new Date(end + 'T12:00:00').getMonth() - new Date().getMonth()) : 0;
  const need = months && cents(target) > 0 ? Math.ceil(cents(target) / months / 100) * 100 : 0;
  const sugBox = !edit && sugg && !skipSugg && <div className={'gsug ' + sugg}>
    <div className="gsug-head"><span className="gsug-ic"><Ic d={sugg === 'debt' ? 'M3 10l9-6 9 6M5 10v9h14v-9' : 'M19 7h-1V5a3 3 0 0 0-6 0v2H5v13h14zM14 5a1 1 0 0 1 2 0v2h-2z'} size={20} /></span>
      <div><b>{sugg === 'debt' ? L('Parece que queres abater uma dívida') : efLike ? L('Parece que queres um fundo de emergência') : L('Parece que queres juntar uma poupança')}</b><small>{sugg === 'debt' ? L('Uma conta de dívida faz o mesmo acompanhamento, e mais:') : L('Uma conta de poupança faz o mesmo acompanhamento, e mais:')}</small></div></div>
    <ul>{(sugg === 'debt' ? [L('Mostra quanto deves e quando acabas, com juros'), L('Sugere como acabar mais depressa'), L('As prestações saem sozinhas da tua conta')] : [L('O saldo da conta é o teu progresso, sem registos à mão'), L('Pode receber uma transferência automática todos os meses'), L('Conta para o teu património')]).map((x) => <li key={x}><Ic d="M20 6 9 17l-5-5" size={14} />{x}</li>)}</ul>
    <div className="gsug-acts"><button type="button" className="gsug-go" onClick={() => { onClose(); navigate(efLike ? '/contas?tab=emergency&novo=1' : `/contas?tab=${sugg === 'debt' ? 'debt' : 'savings'}&nova=1&nome=${encodeURIComponent(name.trim())}${cents(target) > 0 ? '&valor=' + cents(target) : ''}`); }}>{sugg === 'debt' ? L('Criar conta de dívida') : efLike ? L('Criar fundo de emergência') : L('Criar conta de poupança')}<Ic d="M5 12h14M13 6l6 6-6 6" size={15} /></button>
      <button type="button" className="gsug-no" onClick={() => setSkipSugg(true)}>{L('Continuar como meta')}</button></div>
  </div>;
  const back = (to: typeof gStep) => <button type="button" className="efw-back" onClick={() => setGStep(to)}><Ic d="M15 18l-6-6 6-6" size={14} />{L('Voltar')}</button>;
  const goNext = (label = L('Continuar')) => <>{label}<Ic d="M5 12h14M13 6l6 6-6 6" size={16} /></>;
  const gWizard = !edit && <div className={'gw' + (gStep === 'xfer' ? ' wzx' : '')} key={gStep}>
    <ol className="efw-dots k-goal" aria-hidden="true">{(['what', 'amt', 'when', 'how', ...(byAcc ? ['xfer'] : [])] as string[]).map((x) => <li key={x} className={x === gStep ? 'on' : ''} />)}</ol>
    {gStep === 'what' && <>
      <p className="efw-q">{L('Para que queres juntar dinheiro?')}<small>{L('Escolhe uma ideia ou escreve a tua.')}</small></p>
      <div className="svw-kinds">{G_KINDS.map(([e, l], i) => <button key={l} type="button" style={{ '--i': i } as CSSProperties} className={name === l ? 'on' : ''} onClick={() => setName(l)}><span>{e}</span>{l}</button>)}</div>
      <div className={'svw-in' + miss.cls('name')}><input value={name} onChange={(e) => setName(e.target.value)} placeholder={L('O que queres juntar? Ex.: Férias, carro')} aria-label={L('O que queres juntar?')} /><button type="button" onClick={() => { if (miss.checkOnly(['name'])) setGStep('amt'); }}>{L('Continuar')}<Ic d="M5 12h14M13 6l6 6-6 6" size={15} /></button></div>
      {sugBox}
    </>}
    {gStep === 'amt' && <>
      <p className="efw-q c">{fill(L('Quanto queres juntar para {n}?'), { n: name.trim() || L('esta meta') })}<small>{L('O valor total que queres ter no fim.')}</small></p>
      <AmountField bare value={target} onChange={setTarget} currency={s.currency} label={L('Quanto queres juntar')} cls={miss.cls('amount')} autoFocus />
      <button type="button" className="tx-addbtn" onClick={() => { if (miss.checkOnly(['amount'])) setGStep('when'); }}>{goNext()}</button>
      {back('what')}
    </>}
    {gStep === 'when' && <>
      <p className="efw-q c">{L('Até quando e quanto por mês?')}<small>{L('Os dois são opcionais. Se não souberes, deixa desligado.')}</small></p>
      <div className="dpl k-goal">
        <DplCard i={0} ic={FI.month} title={L('Juntar um valor certo por mês?')} sub={L('Se não, vais juntando quando puderes')} on={hasMonthly} onToggle={setHasMonthly}>
          <div className={'dpl-in' + miss.cls('monthly')}><span>{s.currency}</span><input className="tx-val" inputMode="decimal" value={monthly} placeholder={L('Ex.: 500')} onChange={(e) => setMonthly(moneyIn(e.target.value))} /><em>{L('por mês')}</em></div>
        </DplCard>
        <DplCard i={1} ic={FI.date} title={L('Tem data limite?')} sub={L('Ex.: quero ter o dinheiro até ao verão')} on={hasEnd} onToggle={setHasEnd}>
          <div className={'tx-rows' + miss.cls('end')}><DateRow label={L('Data limite')} value={end} onChange={setEnd} /></div>
        </DplCard>
      </div>
      {need > 0 && <button type="button" className={'gw-need' + (hasMonthly && m === need ? ' on' : '')} onClick={() => { setHasMonthly(true); setMonthly(show(need)); }}><Ic d="M12 3v18M5 10l7-7 7 7" size={15} /><span>{fill(L('Para chegar lá a tempo, junta {m} por mês durante {n} meses.'), { m: money(need), n: String(months) })}</span><b>{hasMonthly && m === need ? '✓' : L('Usar')}</b></button>}
      <button type="button" className="tx-addbtn" onClick={() => { if (miss.checkOnly(['end', 'monthly'])) setGStep('how'); }}>{goNext()}</button>
      {back('amt')}
    </>}
    {gStep === 'how' && <>
      <div className="eff-sum ac"><div className="eff-top"><span className="ic">🎯</span><b>{name}</b><button type="button" onClick={() => setGStep('what')}><Ic d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" size={13} />{L('Alterar')}</button></div>
        <div className="eff-grid">{([[L('Objetivo'), money(cents(target))], ...(m > 0 ? [[L('Por mês'), money(m)]] : []), ...(hasEnd && end ? [[L('Até'), new Date(end + 'T12:00:00').toLocaleDateString(s.language, { month: 'short', year: 'numeric' })]] : [])] as Array<[string, string]>).map(([k, v], i) => <span key={k} style={{ '--i': i } as CSSProperties}><small>{k}</small><b>{v}</b></span>)}</div></div>
      <p className="efw-q c">{L('Como queres juntar?')}</p>
      <HowCards value={how} onChange={(v) => { setHow(v); if (v === 'accounts') { if (!accs.length && pool.length) setAccs([(pool.find((a) => a.type === 'savings') ?? pool[0]).id]); setGStep('xfer'); } else if (pool.length > 0) setHandAsk(true); }} options={[
        { id: 'hand', icon: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4', title: L('Registar à mão'), text: L('Vais dizendo à app quanto juntaste. O dinheiro não sai de nenhuma conta e nada fica reservado.') },
        { id: 'accounts', icon: 'M7 7h12l-3-3M17 17H5l3 3', title: L('Transferir de outra conta'), text: L('O dinheiro da meta fica guardado numa conta tua (reservado). Podes transferir já um valor e repetir todos os meses.') },
      ]} />
      <button type="button" className="tx-addbtn" disabled={busy} onClick={() => { if (byAcc) { if (!accs.length && pool.length) setAccs([(pool.find((x) => x.type === 'savings') ?? pool[0]).id]); setGStep('xfer'); } else create(); }}>{byAcc ? goNext() : <>{L('Criar meta')} 🎯</>}</button>
      {back('when')}
    </>}
    {gStep === 'xfer' && <>
      <p className="efw-q c">{L('Em que conta fica guardado o dinheiro da meta?')}<small>{L('Fica reservado nessa conta e deixa de contar como disponível.')}</small></p>
      <div className={'tx-rows' + miss.cls('accs')}><AccountRow label={L('Conta da meta')} value={accs[0] ?? (pool.find((a) => a.type === 'savings') ?? pool[0])?.id ?? ''} options={pool.map((a) => ({ id: a.id, name: a.name, sub: accKindLabel(a), right: money(balOf(a)) }))} balance={(() => { const a = pool.find((x) => x.id === (accs[0] ?? (pool.find((y) => y.type === 'savings') ?? pool[0])?.id)); return a ? money(balOf(a)) : undefined; })()} onChange={(id) => setAccs([id])} /></div>
      {sources.length > 0 && <>
        <p className="efw-q c">{L('De que conta vem o dinheiro?')}</p>
        <div className="tx-rows"><AccountRow label={L('Da conta')} cls={miss.cls('from')} value={src} options={sources.map((a) => ({ id: a.id, name: a.name, sub: accKindLabel(a), right: money(balOf(a)) }))} balance={srcAcc && money(balOf(srcAcc))} onChange={setFrom} /></div>
        <p className="hw-q">{auto ? L('Quanto transferes de cada vez?') : L('Queres já transferir algum valor?')}<small>{L('Se ainda não, deixa a 0.')}</small></p>
        <AmountField bare value={initAmt} onChange={setInitAmt} currency={s.currency} />
        <div className="tx-rows">
          <SwitchRow icon={AUTO_IC} label={auto ? L('Sim, todos os meses') : L('Repetir todos os meses?')} sub={auto ? undefined : L('A transferência passa a repetir-se sozinha')} on={auto} onChange={setAuto} />
          <DateRow label={auto ? L('A primeira em') : L('Data')} value={date} onChange={setDate} />
        </div>
      </>}
      {autoText && <p className="acc-recsum"><Ic d={AUTO_IC} size={15} /><span><Hl text={autoText} /></span></p>}
      <button type="button" className="tx-addbtn" disabled={busy} onClick={() => { if (!accs.length && pool.length) setAccs([(pool.find((a) => a.type === 'savings') ?? pool[0]).id]); create(); }}>{L('Criar meta')} 🎯</button>
      {back('how')}
    </>}
    <HandNudge goal open={handAsk} onKeep={() => setHandAsk(false)} onSwitch={() => { setHandAsk(false); setHow('accounts'); setGStep('xfer'); }} />
  </div>;
  // ── Alterar meta: cartão com o progresso, valor grande e opções em cartões (como em "Alterar limite")
  const tgtC = cents(target), haveC = Math.max(0, current), pctG = tgtC > 0 ? Math.min(100, Math.round((haveC / tgtC) * 100)) : 0, missingC = Math.max(0, tgtC - haveC), doneG = tgtC > 0 && haveC >= tgtC;
  const [renaming, setRenaming] = useState(false), [nameBefore, setNameBefore] = useState('');
  const editLayout = edit && <>
    {!byAcc && <div className={'lim-hero goal' + (doneG ? ' done' : '')}>
      <div className="lim-hero-top"><span className="gl-eic" aria-hidden="true">🎯</span><span className="lim-t"><small>{L('Meta')}</small>{renaming
        ? <span className="gl-rename"><input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && name.trim()) setRenaming(false); if (e.key === 'Escape') { setName(nameBefore); setRenaming(false); } }} maxLength={60} aria-label={L('Nome da meta')} placeholder={L('Ex.: Férias, carro')} /><button type="button" className="ok" disabled={!name.trim()} onClick={() => setRenaming(false)} aria-label={L('Confirmar nome')}><Ic d="M20 6 9 17l-5-5" size={15} /></button></span>
        : <span className="gl-name"><b>{name || edit.name}</b><button type="button" className="pen" onClick={() => { setNameBefore(name); setRenaming(true); }} aria-label={L('Editar nome')}><Ic d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" size={14} /></button></span>}</span><em>{doneG ? L('Concluída') : fill(L('{p}% feito'), { p: String(pctG) })}</em></div>
      <div className="lim-bar" aria-hidden="true"><i style={{ width: pctG + '%' }} /></div>
      <div className="lim-nums"><div className="good"><small>{L('Já juntaste')}</small><b>{money(haveC)}</b></div><div className={doneG ? 'good' : 'warn'}><small>{doneG ? L('Objetivo cumprido') : L('Ainda falta')}</small><b>{doneG ? '✓' : money(missingC)}</b></div></div>
    </div>}
    {byAcc && <div className="lim-mini"><span className="gl-eic" aria-hidden="true">🎯</span><b>{name || edit.name}</b><em>{money(haveC)} / {money(tgtC)}</em></div>}
    <p className="hw-q lim-q">{L('Quanto queres juntar?')}<small>{L('O valor total que queres ter no fim.')}</small></p>
    <AmountField bare value={target} onChange={setTarget} currency={s.currency} cls={miss.cls('amount')} />
    <div className="dpl k-goal">
      <DplCard i={0} ic={FI.month} title={L('Juntar um valor certo por mês?')} sub={L('Se não, vais juntando quando puderes')} on={hasMonthly} onToggle={setHasMonthly}>
        <div className={'dpl-in' + miss.cls('monthly')}><span>{s.currency}</span><input className="tx-val" inputMode="decimal" value={monthly} placeholder={L('Ex.: 500')} onChange={(e) => setMonthly(moneyIn(e.target.value))} /><em>{L('por mês')}</em></div>
        {m > 0 && <div className="tx-rows"><SwitchRow icon={AUTO_IC} label={L('Registar sozinho todos os meses?')} sub={auto ? undefined : L('A app junta sozinha este valor todos os meses')} on={auto} onChange={setAuto} />{auto && <DateRow label={was.plan?.auto ? L('Próxima em') : L('A primeira em')} value={date} onChange={setDate} />}</div>}
      </DplCard>
      <DplCard i={1} ic={FI.date} title={L('Tem data limite?')} sub={L('Ex.: quero ter o dinheiro até ao verão')} on={hasEnd} onToggle={setHasEnd}>
        <div className={'tx-rows' + miss.cls('end')}><DateRow label={L('Data limite')} value={end} onChange={setEnd} /></div>
      </DplCard>
      <DplCard i={2} ic="M3 7a2 2 0 0 1 2-2h13v4M3 7v11a2 2 0 0 0 2 2h14a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1H5a2 2 0 0 1-2-2zM16 14.5h.01" title={L('Reservar o dinheiro numa conta?')} sub={byAcc ? L('O dinheiro sai do saldo disponível da conta e fica reservado para esta meta') : L('Se não, registas à mão quanto juntaste')} on={byAcc} onToggle={(v) => setHow(v ? 'accounts' : 'hand')}>
        <p className="dpl-hint"><Ic d="M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20zM12 16v-4M12 8h.01" size={14} />{L('Liga a conta de onde sai o dinheiro. O valor fica reservado e deixa de contar como disponível.')}</p>
        <div className={'tx-rows' + miss.cls('accs')}>{pool.map((a) => <SwitchRow key={a.id} icon="M3 7h18v12H3zM3 7l3-4h12l3 4M16 13h2" label={a.name} sub={<b className={balOf(a) < 0 ? 'fx-neg' : 'fx-pos'}>{money(balOf(a))}</b>} on={accs.includes(a.id)} onChange={(v) => setAccs(v ? [...accs, a.id] : accs.filter((x) => x !== a.id))} />)}</div>
      </DplCard>
    </div>
    {autoText && <p className="acc-recsum"><Ic d={AUTO_IC} size={15} /><span><Hl text={autoText} /></span></p>}
    <button type="button" className="tx-addbtn" disabled={busy} onClick={create}>{L('Guardar')}</button>
  </>;
  return (
    <BottomSheet title={edit ? L('Alterar meta') : L('Nova meta')} onClose={onClose} onBack={edit || gStep === 'what' ? undefined : () => setGStep(gStep === 'xfer' ? 'how' : gStep === 'how' ? 'when' : gStep === 'when' ? 'amt' : 'what')}>
      <div className="acc-form">
        {miss.note}
        {gWizard}
        {editLayout}
        {!edit && <>
        {(!twoStep || step === 1) && <AmountField value={target} onChange={setTarget} currency={s.currency} label={L('Quanto queres juntar')} cls={miss.cls('amount')} autoFocus={PC_MOBILE} />}
        {(!twoStep || step === 1) && sec(L('Sobre a meta'), FI.target, <div className="tx-rows">
          <TextRow icon={FI.target} label={L('O que queres juntar?')} value={name} onChange={setName} placeholder={L('Ex.: Férias, carro')} cls={miss.cls('name')} />
          <TextRow label={L('Descrição')} value={notes} onChange={setNotes} />
        </div>)}
        {(!twoStep || step === 1) && !edit && sugg && !skipSugg && <div className={'gsug ' + sugg}>
          <div className="gsug-head"><span className="gsug-ic"><Ic d={sugg === 'debt' ? 'M3 10l9-6 9 6M5 10v9h14v-9' : 'M19 7h-1V5a3 3 0 0 0-6 0v2H5v13h14zM14 5a1 1 0 0 1 2 0v2h-2z'} size={20} /></span>
            <div><b>{sugg === 'debt' ? L('Parece que queres abater uma dívida') : efLike ? L('Parece que queres um fundo de emergência') : L('Parece que queres juntar uma poupança')}</b><small>{sugg === 'debt' ? L('Uma conta de dívida faz o mesmo acompanhamento, e mais:') : L('Uma conta de poupança faz o mesmo acompanhamento, e mais:')}</small></div></div>
          <ul>{(sugg === 'debt' ? [L('Mostra quanto deves e quando acabas, com juros'), L('Sugere como acabar mais depressa'), L('As prestações saem sozinhas da tua conta')] : [L('O saldo da conta é o teu progresso, sem registos à mão'), L('Pode receber uma transferência automática todos os meses'), L('Conta para o teu património')]).map((x) => <li key={x}><Ic d="M20 6 9 17l-5-5" size={14} />{x}</li>)}</ul>
          <div className="gsug-acts"><button type="button" className="gsug-go" onClick={() => { onClose(); navigate(efLike ? '/contas?tab=emergency&novo=1' : `/contas?tab=${sugg === 'debt' ? 'debt' : 'savings'}&nova=1&nome=${encodeURIComponent(name.trim())}${cents(target) > 0 ? '&valor=' + cents(target) : ''}`); }}>{sugg === 'debt' ? L('Criar conta de dívida') : efLike ? L('Criar fundo de emergência') : L('Criar conta de poupança')}<Ic d="M5 12h14M13 6l6 6-6 6" size={15} /></button>
            <button type="button" className="gsug-no" onClick={() => setSkipSugg(true)}>{L('Continuar como meta')}</button></div>
        </div>}
        {(!twoStep || step === 1) && <>
        {sec(L('Quanto e quando'), FI.month, <>
          <div className={'tx-rows acc-recbox' + (autoOn ? ' on' : '')}>
            <SwitchRow icon={FI.month} cls={miss.cls('monthly')} label={hasMonthly ? L('Juntar por mês') : L('Juntar um valor certo por mês?')} sub={hasMonthly ? undefined : L('Se não, vais juntando quando puderes')} on={hasMonthly} onChange={setHasMonthly}>
              <input className="tx-val" inputMode="decimal" value={monthly} placeholder={L('Ex.: 500')} onChange={(e) => setMonthly(moneyIn(e.target.value))} /></SwitchRow>
            {hasMonthly && <div className="nac-sub">
              <SwitchRow icon={AUTO_IC} label={byAcc && !edit && sources.length > 0 ? L('Transferir sozinho todos os meses?') : L('Registar sozinho todos os meses?')} sub={auto ? undefined : byAcc && !edit && sources.length > 0 ? L('Passa sozinho de outra conta para a da meta') : L('A app junta sozinha este valor todos os meses')} on={auto} onChange={setAuto} />
              {auto && <>
                {viaTransfer && <AccountRow label={L('Da conta')} cls={miss.cls('from')} value={src} options={sources.map((a) => ({ id: a.id, name: a.name, sub: accKindLabel(a), right: money(balOf(a)) }))} balance={srcAcc && money(balOf(srcAcc))} onChange={setFrom} />}
                <DateRow label={edit && was.plan?.auto ? L('Próxima em') : L('A primeira em')} value={date} onChange={setDate} />
              </>}
            </div>}
            <SwitchRow icon={FI.date} cls={miss.cls('end')} label={hasEnd ? L('Data limite') : L('Tem data limite?')} sub={hasEnd ? undefined : L('Ex.: quero ter o dinheiro até ao verão')} on={hasEnd} onChange={setHasEnd}><DatePicker value={end} onChange={setEnd} className="fx-input tx-val" /></SwitchRow>
          </div>
          {autoText && <p className="acc-recsum"><Ic d={AUTO_IC} size={15} /><span><Hl text={autoText} /></span></p>}
        </>)}
        </>}
        {!twoStep && <>
        {sec(L('Como queres juntar?'), 'M7 7h12l-3-3M17 17H5l3 3', <>
          <div className="tx-seg"><Seg value={how} onChange={setHow} label={L('Como queres juntar?')} options={[{ id: 'hand', label: L('Registar à mão') }, { id: 'accounts', label: L('Numa conta minha') }]} /></div>
          <p className="gl-hint gl-hint2 nac-hint" key={how}><Ic d="M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20zM12 16v-4M12 8h.01" size={14} />{how === 'hand' ? L('Vais dizendo à app quanto juntaste. Não mexe em nenhuma conta.') : L('Escolhe uma das tuas contas: o dinheiro da meta fica guardado lá (reservado) e só conta o que juntares a partir de agora.')}</p>
          {byAcc && <div className={'tx-rows' + miss.cls('accs')}>
            {pool.map((a) => <SwitchRow key={a.id} icon="M3 7h18v12H3zM3 7l3-4h12l3 4M16 13h2" label={a.name} sub={<b className={balOf(a) < 0 ? 'fx-neg' : 'fx-pos'}>{money(balOf(a))}</b>} on={accs.includes(a.id)} onChange={(v) => setAccs(v ? [...accs, a.id] : accs.filter((x) => x !== a.id))} />)}
          </div>}
        </>)}
        <button type="button" className="tx-addbtn" disabled={busy} onClick={create}>{edit ? L('Guardar') : L('Criar meta')}</button>
        </>}
        {twoStep && step === 1 && <button type="button" className="tx-addbtn hw-next" onClick={() => { if (miss.check()) setStep(2); }}>{L('Continuar')}<Ic d="M5 12h14M13 6l6 6-6 6" size={17} /></button>}
        {twoStep && step === 2 && <>
          <p className="hw-q">{L('Como queres juntar?')}</p>
          <HowCards value={how} onChange={setHow} options={[
            { id: 'hand', icon: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4', title: L('Registar à mão'), text: L('Vais dizendo à app quanto juntaste. O dinheiro não sai de nenhuma conta e nada fica reservado.') },
            { id: 'accounts', icon: 'M3 7a2 2 0 0 1 2-2h13v4M3 7v11a2 2 0 0 0 2 2h14a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1H5a2 2 0 0 1-2-2zM16 14.5h.01', title: L('Numa conta minha'), text: L('Escolhes uma das tuas contas: o dinheiro da meta fica lá guardado (reservado) e deixa de contar como disponível.') },
          ]} />
          {byAcc && <div className={'tx-rows' + miss.cls('accs')}>
            {pool.map((a) => <SwitchRow key={a.id} icon="M3 7h18v12H3zM3 7l3-4h12l3 4M16 13h2" label={a.name} sub={<b className={balOf(a) < 0 ? 'fx-neg' : 'fx-pos'}>{money(balOf(a))}</b>} on={accs.includes(a.id)} onChange={(v) => setAccs(v ? [...accs, a.id] : accs.filter((x) => x !== a.id))} />)}
          </div>}
          <button type="button" className="tx-addbtn" disabled={busy} onClick={create}>{L('Criar meta')}</button>
          <button type="button" className="hw-back" onClick={() => setStep(1)}><Ic d="M19 12H5M11 18l-6-6 6-6" size={15} />{L('Voltar ao passo 1')}</button>
        </>}
        </>}

      </div>
    </BottomSheet>
  );
}
