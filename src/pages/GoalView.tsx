import { CountMoney } from '../ui/CountMoney';
// Metas: cartão da lista (anel com a percentagem) e página de uma meta, com tudo o que se pode fazer nela.
import { accKindLabel, isEmergencyAcc } from '../core/accKind';
import { ForecastEmpty } from '../ui/ForecastEmpty';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { db } from '../db/app-db';
import type { Account, Goal } from '../db/database';
import { advanceDate, contributeToGoal, removeGoalEntry, withdrawFromGoal } from '../core/finance';
import { todayISO } from '../core/dates';
import { joinDesc, splitDesc } from '../core/debtPlan';
import { removeAccount } from '../core/accounts';
import { parseMoneyToCents } from '../core/money';
import { centsToInput } from '../core/moneyInput';
import { loadSettings } from '../core/settings';
import { appConfirm } from '../ui/confirm';
import { AccountRow, AmountField, DateRow, SwitchRow, TextRow } from '../ui/formFields';
import { fill } from '../ui/AccountPlan';
import { useMissing, FormError } from '../ui/missing';
import { Ic, ICON } from '../ui/fx';
import { GoalRing } from '../ui/GoalRing';
import { PC_MOBILE } from '../core/uiMode';
import { L } from '../i18n/phrases';
import { activeLinks } from '../core/challenges';
import { BottomSheet } from './SimplePages';
import { CALENDAR, GTile } from './Split';
import { ReserveSection } from './DebtBoost';

const I = {
  add: 'M12 5v14M5 12h14', take: 'M5 12h14', edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4', swap: 'M7 7h12l-3-3M17 17H5l3 3',
  flag: 'M6 21V4h11l-2 4 2 4H6', clock: 'M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM12 7v5l3 2',
};

export interface GoalInfo { cur: number; r: number; eta: string; per: number; done: boolean; when: { ok: boolean; short: string; long: string } | null; long: string }

export function GoalCard({ g, acc, icon, info, money, onOpen, i }: { g: Goal; acc?: Account; icon?: string; info: GoalInfo; money: (c: number) => string; onOpen: () => void; i: number }) {
  return (
    <button type="button" className="mv-card gl-card" style={{ '--i': i } as CSSProperties} onClick={onOpen}>
      <GoalRing r={info.r} size={86} debt={acc?.type === 'debt'} />
      <span className="gl-main">
        {acc && <span className={'goal-acc t-' + (isEmergencyAcc(acc) ? 'emergency' : acc.type)}><Ic d={icon!} size={14} />{acc.type === 'debt' ? L('Conta de dívida') : isEmergencyAcc(acc) ? L('Fundo de emergência') : L('Conta de poupança')}</span>}
        <b className="gl-name">{g.name}</b>
        <span className={'gl-amts' + (info.done ? ' done' : '')}>
          <span className="gl-now"><small>{L('Juntaste')}</small><b className={info.cur < 0 ? 'fx-neg' : ''}><CountMoney cents={info.cur} money={money} /></b></span>
          <span className="gl-amt-sep" aria-hidden="true"><i style={{ width: `${Math.round(Math.max(0, Math.min(1, info.r)) * 100)}%` }} /></span>
          <span className="gl-goalv"><small>{L('Objetivo')}</small><b>{money(g.targetCents)}</b></span>
        </span>
        <span className="gl-chips">
          {(() => { const lk = activeLinks(); return lk.has('goal:' + g.id) || (acc && lk.has(acc.type + ':' + acc.id)) ? <em className="gl-ch">🏆 {L('Desafio a decorrer')}</em> : null; })()}
          {info.done ? <em className="ok">{L('Objetivo atingido 🎉')}</em> : info.eta ? <em><Ic d={I.flag} size={13} />{info.eta}</em> : <em className="dim">{L('Ainda não dá para prever')}</em>}
          {g.paused && (!g.paused.until || g.paused.until >= new Date().toISOString().slice(0, 10)) ? <em className="paused"><Ic d="M8 5v14M16 5v14" size={13} />{L('Em pausa')}</em>
            : info.when && <em className={info.when.ok ? 'ok' : 'bad'}><Ic d={I.clock} size={13} />{info.when.ok ? L('A tempo') : L('Atrasada')}</em>}
        </span>
      </span>
      <span className="gl-go"><Ic d={ICON.right} size={18} /></span>
    </button>
  );
}

const WALLET_IC = 'M3 7a2 2 0 0 1 2-2h13v4M3 7v11a2 2 0 0 0 2 2h14a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1H5a2 2 0 0 1-2-2zM16 14.5h.01';
const BOLT = 'M13 2 4 14h7l-1 8 9-12h-7z';
const TARGET_IC = 'M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8zM12 12h.01';

/** Dica (não insistente) para quem junta à mão: tirar o dinheiro de uma conta, para ficar separado do que é para gastar. */
function FromAccountTip({ acc, goal, onUse, onHide }: { acc: Account; goal: string; onUse: () => void; onHide: () => void }) {
  return (
    <div className="gtip" role="note">
      <div className="gtip-flow" aria-hidden="true">
        <span className="gtip-node"><Ic d={WALLET_IC} size={17} /><small>{acc.name}</small></span>
        <span className="gtip-path"><i /><i /><i /></span>
        <span className="gtip-node goal"><Ic d={TARGET_IC} size={17} /><small>{goal}</small></span>
      </div>
      <div className="gtip-txt">
        <b>{L('Dica: tira o dinheiro de uma conta')}</b>
        <small>{fill(L('Assim fica separado na {a} e deixa de contar no que tens para gastar. Não o gastas sem querer.'), { a: acc.name })}</small>
      </div>
      <div className="gtip-acts">
        <button type="button" className="gtip-go" onClick={onUse}><Ic d="M20 6 9 17l-5-5" size={15} />{fill(L('Tirar da {a}'), { a: acc.name })}</button>
        <button type="button" className="gtip-no" onClick={onHide}>{L('Agora não')}</button>
      </div>
    </div>
  );
}

/** Juntar ou tirar dinheiro de uma meta.
 *  • Meta com conta (escolhida ao criar): vem já essa conta; mudar pede confirmação. O dinheiro fica reservado nessa conta.
 *  • Meta "à mão": por defeito não sai de conta nenhuma (só fica registado, nada é reservado). Pode ligar-se "Tirar de uma conta". */
function MoveSheet({ g, take, money, accounts, defAcc, balOf, onClose, onDone }: { g: Goal; take: boolean; money: (c: number) => string; accounts: Account[]; defAcc?: Account; balOf: (a: Account) => number; onClose: () => void; onDone: () => void }) {
  const s0 = loadSettings();
  const pool = accounts.filter((a) => a.type !== 'debt');
  const mainAcc = pool.find((a) => a.isDefault) ?? pool[0];
  const [v, setV] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const [fromAcc, setFromAcc] = useState(!!defAcc), [acc, setAcc] = useState(defAcc?.id ?? mainAcc?.id ?? '');
  const [tipOff, setTipOff] = useState(() => localStorage.getItem('wallet.tipFromAcc') === 'off');
  const [date, setDate] = useState(todayISO()), [desc, setDesc] = useState(''), [repeat, setRepeat] = useState(false);
  const c = Math.abs(parseMoneyToCents(v || '0') ?? 0), missing = useMissing(), left = Math.max(0, g.targetCents - g.currentCents);
  const accId = fromAcc ? acc : '';
  const chosen = pool.find((a) => a.id === accId);
  const miss = missing([['v', L('o valor'), c > 0], ['acc', L('a conta'), !fromAcc || !!accId]]);
  const pickAcc = async (id: string) => {
    if (id === acc) return;
    // a conta da meta foi escolhida ao criá-la: mudar só depois de confirmar
    if (defAcc && acc === defAcc.id && id !== defAcc.id) {
      const to = pool.find((a) => a.id === id)?.name ?? '';
      const ok = await appConfirm(fill(take ? L('"{a}" é a conta que escolheste para esta meta quando a criaste. Queres mesmo devolver o dinheiro para "{b}"?') : L('"{a}" é a conta que escolheste para esta meta quando a criaste. Queres mesmo tirar o dinheiro de "{b}" desta vez?'), { a: defAcc.name, b: to }), { ok: L('Sim, mudar de conta'), danger: false });
      if (!ok) return;
    }
    setAcc(id);
  };
  const hideTip = () => { setTipOff(true); try { localStorage.setItem('wallet.tipFromAcc', 'off'); } catch { /* sem storage */ } };
  const save = async () => {
    if (!miss.check() || busy) return;
    if (take && c > g.currentCents) { setErr(fill(L('Só tens {m} nesta meta.'), { m: money(g.currentCents) })); return; }
    setBusy(true);
    try {
      await (take ? withdrawFromGoal(db, g.id, c) : contributeToGoal(db, g.id, c));
      // o registo fica com a data e (se houver) a conta de onde saiu: aí o dinheiro fica reservado para a meta
      const fresh = await db.goals.get(g.id);
      const list = [...(fresh?.contributions ?? [])];
      if (list.length) { const { accountId: _old, ...last } = list[list.length - 1]; list[list.length - 1] = { ...last, date, ...(accId ? { accountId: accId } : {}), ...(desc.trim() ? { note: desc.trim() } : {}) }; await db.goals.update(g.id, { contributions: list }); } // eslint-disable-line @typescript-eslint/no-unused-vars
      if (!take && repeat) { // repetir todos os meses: fica no plano da meta e a app junta sozinha no mesmo dia de cada mês
        const n = splitDesc(fresh?.notes), day = Number(date.slice(8));
        await db.goals.update(g.id, { notes: joinDesc(n.text, { ...(n.plan ?? { startCents: 0 }), monthlyCents: c, auto: { next: advanceDate(date, 'monthly', day), acc: accId, day } }), updatedAt: new Date().toISOString() });
      }
      onDone();
    } finally { setBusy(false); }
  };
  const quick = take ? [g.currentCents] : [...[1000, 2500, 5000, 10000].filter((x) => x < left), ...(left > 0 ? [left] : [])];
  const accRow = <>
    <AccountRow label={take ? L('Volta para a conta') : L('Sai da conta')} cls={miss.cls('acc')} value={acc} options={pool.map((a) => ({ id: a.id, name: a.name, sub: accKindLabel(a), right: money(balOf(a)), ...(a.id === defAcc?.id ? { tag: L('Conta da meta') } : {}) }))} balance={chosen ? money(balOf(chosen)) : undefined} onChange={(id) => { pickAcc(id).catch(() => {}); }} />
    {defAcc && <div className={'gmv-def' + (acc === defAcc.id ? ' on' : ' off')} key={acc}>
      {acc === defAcc.id ? <><span className="gmv-star"><Ic d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z" size={11} /></span><span>{fill(L('{a} é a conta desta meta'), { a: defAcc.name })}</span></>
        : <><Ic d="M12 8v5M12 16h.01M12 3l9 16H3z" size={13} /><span>{fill(L('Diferente da conta da meta ({a})'), { a: defAcc.name })}</span><button type="button" onClick={() => setAcc(defAcc.id)}>{L('Repor')}</button></>}
    </div>}
  </>;
  return (
    <BottomSheet title={take ? L('Tirar dinheiro') : L('Juntar dinheiro')} onClose={onClose}>
      <div className="acc-form">
        {miss.note}{err && <FormError text={err} />}
        <AmountField value={v} onChange={(x) => { setV(x); setErr(''); }} currency={s0.currency} cls={miss.cls('v')} autoFocus={PC_MOBILE} />
        {quick.length > 0 && <div className="gl-quick">{quick.map((q) => <button key={q} type="button" className={q === c ? 'on' : ''} onClick={() => { setV(centsToInput(q, loadSettings().language)); setErr(''); }}>{take ? `${L('Tudo')} · ${money(q)}` : q === left ? `${L('Tudo o que falta')} · ${money(q)}` : money(q)}</button>)}</div>}
        <div className="tx-rows">
          <TextRow label={L('Descrição')} value={desc} onChange={setDesc} placeholder={take ? fill(L('Tirado da meta {n}'), { n: g.name }) : fill(L('Para a meta {n}'), { n: g.name })} />
          <DateRow label={repeat ? L('A primeira em') : L('Data')} value={date} onChange={setDate} />
          {!take && <SwitchRow icon="M17 2l4 4-4 4M3 11V9a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v2a4 4 0 0 1-4 4H3" label={L('Repetir todos os meses')} sub={repeat ? undefined : L('A app junta sozinha este valor todos os meses')} on={repeat} onChange={setRepeat} />}
        </div>
        <div className={'tx-rows acc-recbox' + (fromAcc ? ' on' : '')}>
          {defAcc ? accRow : <>
            <SwitchRow icon={ICON.wallet} label={take ? L('Devolver a uma conta?') : L('Tirar de uma conta?')} sub={fromAcc ? undefined : take ? L('Desligado: só sai do registo da meta') : L('Desligado: juntas à mão, só fica registado na meta')} on={fromAcc} onChange={setFromAcc} />
            {fromAcc && accRow}
          </>}
        </div>
        {!take && !defAcc && !fromAcc && !tipOff && mainAcc && <FromAccountTip acc={mainAcc} goal={g.name} onUse={() => { setAcc(mainAcc.id); setFromAcc(true); }} onHide={hideTip} />}
        {!take && repeat && c > 0 && <p className="gl-hint gl-hint2 gl-repsum"><Ic d="M17 2l4 4-4 4M3 11V9a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v2a4 4 0 0 1-4 4H3" size={14} /><span><Hl text={fill(L('Todos os meses, no dia {d}, juntas {m} a esta meta.'), { d: String(Number(date.slice(8))), m: money(c) })} /></span></p>}
        <p className="gl-hint gl-hint2 gmv-sum" key={accId || 'hand'}><Ic d={chosen ? WALLET_IC : 'M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20zM12 16v-4M12 8h.01'} size={14} /><span>{take
          ? (chosen ? fill(L('O dinheiro volta a ficar disponível na {a}.'), { a: chosen.name }) : L('Só sai do registo da meta: não mexe em nenhuma conta.'))
          : (chosen ? fill(L('O dinheiro continua na {a}, mas fica reservado para esta meta e deixa de contar no saldo disponível.'), { a: chosen.name }) : L('Juntas à mão: fica só registado na meta. Não sai de nenhuma conta e nada fica reservado.'))}</span></p>
        <button type="button" className="tx-addbtn" disabled={busy} onClick={save}>{take ? L('Tirar dinheiro') : L('Juntar dinheiro')}</button>
      </div>
    </BottomSheet>
  );
}

/** Realça valores (€) e datas ("março de 2028") num texto. */
export function Hl({ text }: { text: string }) {
  const re = /([-−]?\d[\d\s.,]*\d\s?€|€\s?\d[\d.,]*|[-−]?\d+\s?€|\b\p{L}+ de \d{4}\b|\b\p{Lu}\p{Ll}+ \d{4}\b)/gu;
  const out: ReactNode[] = []; let last = 0, m: RegExpExecArray | null, k = 0;
  while ((m = re.exec(text))) { if (m.index > last) out.push(text.slice(last, m.index)); out.push(<b key={k++} className="hl">{m[0]}</b>); last = m.index + m[0].length; }
  if (last < text.length) out.push(text.slice(last));
  return <>{out}</>;
}

/** Confirmação bonita para apagar (fundo desfocado). */
export function DeleteGoalModal({ name, account, onCancel, onConfirm }: { name: string; account?: string; onCancel: () => void; onConfirm: () => void }) {
  return createPortal(<div className="spi-back gdel-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
    <section className="spi-card gdel-card" role="dialog" aria-modal="true" aria-label={L('Apagar meta')}>
      <span className="gdel-ic"><Ic d={ICON.trash} size={26} /></span>
      <h2>{fill(L('Apagar a meta "{n}"?'), { n: name })}</h2>
      {account ? <p className="gdel-warn"><Ic d="M12 8v5M12 16h.01M12 3l9 16H3z" size={16} /><span>{fill(L('Esta meta pertence à conta "{a}". A conta também vai ser apagada.'), { a: account })}</span></p>
        : <p>{L('A meta desaparece da lista e o dinheiro reservado volta a ficar disponível.')}</p>}
      <div className="gdel-acts"><button type="button" className="gl-act" onClick={onCancel}>{L('Cancelar')}</button><button type="button" className="gl-act danger" onClick={onConfirm}><Ic d={ICON.trash} size={16} />{L('Sim, apagar')}</button></div>
    </section></div>, document.body);
}

const durTxt = (n: number) => (n >= 12 && n % 12 === 0 ? (n === 12 ? L('1 ano') : fill(L('{n} anos'), { n: String(n / 12) })) : n >= 12 ? fill(L('{a} anos e {m} meses'), { a: String(Math.floor(n / 12)), m: String(n % 12) }) : n === 1 ? L('1 mês') : fill(L('{n} meses'), { n: String(n) }));
const planTag = (n: number) => (n === 1 ? L('Em 1 mês') : n === 12 ? L('Em 1 ano') : n === 24 ? L('Em 2 anos') : fill(L('Em {d} meses'), { d: String(n) }));

/** Confirmação animada ao escolher uma sugestão: antes → depois, com o prazo a encurtar. */
function PlanConfirm({ m, n, base, nowM, eta, money, onNo, onYes }: { m: number; n: number; base: number; nowM: number; eta: string; money: (c: number) => string; onNo: () => void; onYes: () => void }) {
  const [go, setGo] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setGo(true), 350);
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onNo(); };
    document.addEventListener('keydown', k);
    return () => { clearTimeout(t); document.removeEventListener('keydown', k); };
  }, [onNo]);
  const end = new Date(); end.setMonth(end.getMonth() + n);
  const lang = loadSettings().language, newD = end.toLocaleDateString(lang, { month: 'long', year: 'numeric' });
  const oldD = nowM > 0 ? (() => { const d = new Date(); d.setMonth(d.getMonth() + nowM); return d.toLocaleDateString(lang, { month: 'long', year: 'numeric' }); })() : eta;
  const early = nowM - n, span = Math.max(nowM, n, 1);
  return createPortal(<div className="spi-back pcf-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onNo(); }}>
    <section className="spi-card pcf-card" role="alertdialog" aria-modal="true" aria-label={fill(L('Juntar {m} por mês?'), { m: money(m) })}>
      <span className="pcf-ic"><i /><i /><Ic d={BOLT} size={34} /></span>
      <h2>{fill(L('Juntar {m} por mês?'), { m: money(m) })}</h2>
      <div className="pcf-rows">
        <div className="pcf-row" style={{ '--i': 0 } as CSSProperties}><small>{L('Por mês')}</small>
          <span className="pcf-ba"><span className="pcf-b">{base > 0 ? money(base) : '—'}</span><Ic d={ICON.right} size={16} /><b className="pcf-a"><CountMoney cents={m} money={money} /></b></span></div>
        <div className="pcf-row" style={{ '--i': 1 } as CSSProperties}><small>{L('Chegas a')}</small>
          <span className="pcf-ba"><span className="pcf-b">{oldD || '—'}</span><Ic d={ICON.right} size={16} /><b className="pcf-a">{newD}</b></span></div>
        <div className="pcf-row good" style={{ '--i': 2 } as CSSProperties}><small>{L('Tempo ganho')}</small>
          <span className="pcf-ba"><b className="pcf-a">{early > 0 ? fill(L('{t} mais cedo'), { t: durTxt(early) }) : nowM > 0 ? L('Sem diferença') : durTxt(n)}</b></span></div>
      </div>
      <div className="pcf-bars" aria-hidden="true">
        {nowM > 0 && <div><small>{L('Agora')}</small><span><i className="old" style={{ width: `${(nowM / span) * 100}%` }} /></span></div>}
        <div><small>{L('Novo prazo')}</small><span><i className="new" style={{ width: go ? `${(n / span) * 100}%` : nowM > 0 ? `${(nowM / span) * 100}%` : '0%' }} /></span></div>
      </div>
      <div className="pcf-acts"><button type="button" className="pcf-yes" onClick={onYes} autoFocus><Ic d="M20 6 9 17l-5-5" size={18} />{L('Sim, passar a juntar')}</button><button type="button" className="pcf-no" onClick={onNo}>{L('Agora não')}</button></div>
    </section></div>, document.body);
}

export function GoalView({ g, acc, info, extra, accounts, valueOf, money, date, onBack, onEdit, reload, onNew }: {
  onNew?: () => void; extra?: ReactNode; g: Goal; acc?: Account; info: GoalInfo; accounts: Account[]; valueOf: (a: Account) => number; money: (c: number) => string; date: (iso: string) => string; onBack: () => void; onEdit: () => void; reload: () => void;
}) {
  const [move, setMove] = useState<'' | 'add' | 'take'>(''), nav = useNavigate();
  const optsRef = useRef<HTMLDivElement>(null), [optIdx, setOptIdx] = useState(0);
  const [gtab, setGtab] = useState<'tips' | 'fc'>('tips'); // caixa única: Sugestões | Previsão
  const debt = acc?.type === 'debt', linked = accounts.filter((a) => g.accountIds?.includes(a.id)), hand = !acc; // metas próprias: junta-se sempre aqui (a conta escolhida é só de onde sai o dinheiro)
  const left = Math.max(0, g.targetCents - info.cur), note = splitDesc(g.notes), monthly = note.plan?.monthlyCents ?? 0;
  const base = monthly > 0 ? monthly : Math.max(0, info.per), nowM = base > 0 ? Math.ceil(left / base) : 0;
  // 3 a 4 sugestões sempre distintas e crescentes, em valores redondos: ritmos +10/25/50/100% ou prazos 24/12/6/3 meses
  const plans = (() => {
    const cap = Math.max(100, Math.ceil(left / 100) * 100), r100 = (x: number) => Math.min(cap, Math.max(100, Math.ceil(x / 100) * 100));
    const raw = (base > 0 ? [1.1, 1.25, 1.5, 2].map((r) => base * r) : [24, 12, 6, 3].map((n) => left / n)).map(r100);
    const ms = [...new Set(raw.filter((x) => x > base))].sort((a, b) => a - b);
    for (let x = (ms[ms.length - 1] ?? Math.max(base, 0)) + 100; ms.length < 3; x += 100) ms.push(x); // completa com passos intermédios
    return ms.slice(0, 4).map((x) => ({ n: Math.max(1, Math.ceil(left / x)), m: x }));
  })();
  const [ask, setAsk] = useState<{ m: number; n: number } | null>(null);
  const setPlan = (m: number, n: number) => setAsk({ m, n });
  const savePlan = async (m: number) => {
    setAsk(null);
    await db.goals.update(g.id, { notes: joinDesc(note.text, { ...(note.plan ?? {}), monthlyCents: m, startCents: 0 }), updatedAt: new Date().toISOString() });
    reload();
  };
  const stopAuto = async () => {
    if (!note.plan || !(await appConfirm(L('Deixar de juntar sozinho todos os meses?'), { ok: L('Parar'), danger: false }))) return;
    const { auto: _a, ...rest } = note.plan; // eslint-disable-line @typescript-eslint/no-unused-vars
    await db.goals.update(g.id, { notes: joinDesc(note.text, rest), updatedAt: new Date().toISOString() }); reload();
  };
  const [askDel, setAskDel] = useState(false);
  const del = async () => {
    const now = new Date().toISOString();
    if (acc) { // meta de uma conta: apaga também a conta (e as transferências automáticas para ela)
      for (const x of await db.recurrings.toArray()) if (x.toAccountId === acc.id && x.deletedAt === null) await db.recurrings.update(x.id, { deletedAt: now, updatedAt: now });
      await removeAccount(db, acc.id);
      if (g.id.startsWith('acc:')) { onBack(); reload(); return; }
    }
    await db.goals.update(g.id, { deletedAt: now, updatedAt: now });
    onBack(); reload();
  };
  const delEntry = async (idx: number, c: number) => {
    if (!(await appConfirm(fill(L('Apagar este registo de {m}?'), { m: money(Math.abs(c)) }), { danger: true }))) return;
    await removeGoalEntry(db, g.id, idx); reload();
  };
  const showTips = !acc && left > 0, showFc = !debt && g.targetCents > 0 && !info.done;
  const fcInner = (<>
        <div className="gfc-head"><span className="gfc-ic"><Ic d="M3 17l6-6 4 4 8-8M14 7h7v7" size={18} /></span><h2>{L('Previsão')}</h2>{info.when && <em className={'gfc-pill ' + (info.when.ok ? 'ok' : 'bad')}><Ic d={info.when.ok ? 'M20 6 9 17l-5-5' : 'M12 8v5M12 16h.01M12 3l9 16H3z'} size={12} />{info.when.ok ? L('A tempo') : L('Atrasada')}</em>}</div>
        {!info.eta ? <ForecastEmpty has={info.cur > 0} onAdd={() => setMove('add')} /> : <>
        <div className="gfc-line" style={{ '--p': `${Math.round(info.r * 100)}%` } as CSSProperties}>
          <span className="gfc-dot a"><small>{L('Hoje')}</small></span><span className="gfc-bar"><i /></span><span className="gfc-dot b"><small>{info.eta}</small></span>
        </div>
        <p className="gfc-txt"><Hl text={info.long} /></p></>}
        {info.when && !info.when.ok && <p className="gfc-warn"><Ic d="M12 8v5M12 16h.01M12 3l9 16H3z" size={14} /><span><Hl text={info.when.long} /></span></p>}
  </>);
  return (
    <div className="fx-page mv sh gl-page">
      <header className="mv-head"><button type="button" className="mv-sq" onClick={onBack} aria-label={L('Voltar')}><Ic d={ICON.left} size={20} /></button><h1 className="sh-title">{g.name}</h1></header>
      <section className="mv-hero sh-hero gl-hero">
        <GoalRing r={info.r} size={176} debt={debt}><b>{Math.round(info.r * 100)}%</b><small>{info.done ? '🎉' : L('completo')}</small></GoalRing>
        <div className="gl-sum">
          <div className="gl-have"><small>{debt ? L('Já pagaste') : L('Já tens')}</small><b className={info.cur < 0 ? 'fx-neg' : 'fx-pos'}>{money(info.cur)}</b><small>{L('de')} {money(g.targetCents)}</small></div>
          {!acc && linked.length > 0 && <div className="gl-accs">{linked.map((a2) => <span key={a2.id} className="gl-note gl-acc"><Ic d={ICON.wallet} size={14} /><span>{a2.name}</span><b className={valueOf(a2) < 0 ? 'fx-neg' : 'fx-pos'}>{money(valueOf(a2))}</b></span>)}</div>}
          {hand && note.plan?.auto && monthly > 0 && <p className="gl-note gl-auto"><Ic d="M17 2l4 4-4 4M3 11V9a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v2a4 4 0 0 1-4 4H3" size={14} /><span>{fill(L('Juntas {m} todos os meses · próxima a {d}'), { m: money(monthly), d: new Date(note.plan.auto.next + 'T12:00:00').toLocaleDateString(loadSettings().language, { day: 'numeric', month: 'short' }) })}</span><button type="button" onClick={stopAuto}>{L('Parar')}</button></p>}
          {note.text && <p className="gl-note" title={L('Notas')}><Ic d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4" size={14} /><span>{note.text}</span></p>}
          <div className="gl-acts">
            {hand ? <>
              <button type="button" className="gl-act main" onClick={() => setMove('add')}><Ic d={I.add} size={18} />{L('Juntar')}</button>
              <button type="button" className="gl-act" disabled={g.currentCents <= 0} onClick={() => setMove('take')}><Ic d={I.take} size={18} />{L('Tirar')}</button>
            </> : linked[0] && <Link className="gl-act main" to={`/transacoes?nova=1&para=${linked[0].id}&desc=${encodeURIComponent(fill(L('Para a meta {n}'), { n: g.name }))}`}><Ic d={I.swap} size={18} />{debt ? L('Abater') : L('Juntar')}</Link>}
            {acc ? <Link className="gl-act" to={'/contas' + (acc.type === 'debt' || acc.type === 'savings' ? `?tab=${isEmergencyAcc(acc) ? 'emergency' : acc.type}` : '')}><Ic d={ICON.wallet} size={18} />{L('Ver conta')}</Link> : <button type="button" className="gl-act" onClick={onEdit}><Ic d={I.edit} size={18} />{L('Alterar')}</button>}
          </div>
        </div>
      </section>
      <div className={'gx-tiles even' + (g.targetDate ? '' : ' n3')}>
        <GTile d="M12 19V5M5 12l7-7 7 7" tone={left > 0 ? 'neg' : 'pos'} label={debt ? L('Falta pagar') : L('Falta')} value={money(left)} />
        <GTile d={CALENDAR} label={L('Por mês')} value={info.per > 0 ? money(info.per) : '—'} />
        {info.done ? <GTile d={I.flag} tone="pos" label={debt ? L('Dívida paga') : L('Conseguiste!')} value={debt ? '🎉' : L('Meta atingida 🎉')} />
          : <GTile d={I.flag} label={debt ? L('Acabas em') : L('Chegas lá em')} value={info.eta || '—'} />}
        {g.targetDate && <GTile d={I.clock} label={L('Data limite')} value={date(g.targetDate)} />}
      </div>
      {!debt && g.targetCents > 0 && (info.done ? <section className="mv-card gl-sec gfc done">
        <span className="gfc-cheer" aria-hidden="true"><i /><i /><b>🏆</b></span>
        <div className="gfc-done-tx"><h2>{L('Conseguiste!')}</h2><p>{L('Chegaste ao objetivo. Que tal começar o próximo?')}</p></div>
        {onNew && <button type="button" className="gfc-next" onClick={onNew}><Ic d="M12 5v14M5 12h14" size={16} />{L('Começar a próxima meta')}</button>}
      </section> : (!showTips && <section className="mv-card gl-sec gfc">
        {fcInner}
      </section>))}
      {extra}
      {!acc && left > 0 && <section className="mv-card gl-sec dbx dbx-tips gsg">
        {showFc && <div className="sh-seg dbx-seg" role="tablist" style={{ '--n': 2, '--i': gtab === 'tips' ? 0 : 1 } as CSSProperties}>
          <button type="button" role="tab" aria-selected={gtab === 'tips'} className={gtab === 'tips' ? 'on' : ''} onClick={() => setGtab('tips')}><Ic d={BOLT} size={14} />{L('Sugestões')}</button>
          <button type="button" role="tab" aria-selected={gtab === 'fc'} className={gtab === 'fc' ? 'on' : ''} onClick={() => setGtab('fc')}><Ic d="M3 17l6-6 4 4 8-8M14 7h7v7" size={14} />{L('Previsão')}</button>
        </div>}
        {showFc && gtab === 'fc' ? <div className="gfc gfc-in">{fcInner}</div> : <>
        <header className="dbx-head"><span className="dbx-hic"><Ic d={BOLT} size={20} /></span><div><h2>{L('Chegar mais cedo')}</h2><small>{g.targetDate ? fill(L('Meta para {d}'), { d: date(g.targetDate) }) : L('Sugestões feitas para esta meta')}</small></div></header>
        <div className="dbx-pick">
          <span className="dbx-pick-ic" aria-hidden="true"><Ic d="M12 19V5M5 12l7-7 7 7" size={16} /></span>
          <div><b>{L('Escolhe quanto queres juntar a mais por mês')}</b>
            <small><Ic d="M9 11V6a2 2 0 1 1 4 0v5M13 10V8a2 2 0 1 1 4 0v4M17 11a2 2 0 1 1 4 0v3a7 7 0 0 1-7 7h-1a7 7 0 0 1-6-3l-2.5-4a1.8 1.8 0 0 1 3-2L9 14" size={12} />{L('Toca numa opção para ver o que muda')}</small></div>
          <span className="dbx-swipe" aria-hidden="true">{L('Desliza')}<Ic d="M5 12h14M13 6l6 6-6 6" size={13} /></span>
        </div>
        <div className="dbx-opts" ref={optsRef} onScroll={(e) => { const el = e.currentTarget, w = (el.firstElementChild as HTMLElement | null)?.offsetWidth ?? 1; setOptIdx(Math.round(el.scrollLeft / (w + 10))); }}>{plans.map((p, i) => {
          const on = monthly === p.m, end = new Date(); end.setMonth(end.getMonth() + p.n);
          const early = nowM - p.n, extraC = Math.max(0, p.m - base), span = Math.max(24, nowM);
          return (
            <button key={p.m} type="button" className={on ? 'on' : ''} style={{ '--i': i } as CSSProperties} onClick={() => setPlan(p.m, p.n)} aria-pressed={on}>
              <span className="dbx-otag">{planTag(p.n)}</span>
              <b className="dbx-oplus">{base > 0 && extraC > 0 ? '+' : ''}{money(base > 0 ? extraC : p.m)}<i>/{L('mês')}</i></b>
              <small>{fill(L('Passas a juntar {m}/mês'), { m: money(p.m) })}</small>
              <span className="dbx-otime" aria-hidden="true"><i style={{ width: `${(p.n / span) * 100}%` }} /></span>
              <span className="dbx-oend">{L('Chegas a')} <strong>{end.toLocaleDateString(loadSettings().language, { month: 'long', year: 'numeric' })}</strong></span>
              {base > 0 && early > 0 && <em>{fill(L('{t} mais cedo'), { t: durTxt(early) })}</em>}
            </button>
          );
        })}</div>
        <div className="dbx-dots" role="tablist" aria-label={L('Sugestões')}>{plans.map((p, i) => <button key={p.m} type="button" role="tab" aria-selected={optIdx === i} aria-label={planTag(p.n)} className={optIdx === i ? 'on' : ''} onClick={() => { const el = optsRef.current, c = el?.children[i] as HTMLElement | undefined; if (el && c) el.scrollTo({ left: c.offsetLeft - el.offsetLeft, behavior: 'smooth' }); }} />)}</div>
      </>}
      </section>}
      {!debt && <ReserveSection goal={g} accounts={accounts} money={money} lang={loadSettings().language} short={4} onAdd={() => (hand ? setMove('add') : nav(`/transacoes?nova=1&para=${linked[0]?.id ?? ''}&desc=${encodeURIComponent(fill(L('Para a meta {n}'), { n: g.name }))}`))} onDelete={delEntry} />}
      {<div className="gx-end gl-end"><button type="button" className="gx-rm" onClick={() => setAskDel(true)}><Ic d={ICON.trash} size={18} />{L('Apagar meta')}</button></div>}
      {move && <MoveSheet g={g} take={move === 'take'} money={money} accounts={accounts} defAcc={linked[0]} balOf={valueOf} onClose={() => setMove('')} onDone={() => { setMove(''); reload(); }} />}
      {ask && <PlanConfirm m={ask.m} n={ask.n} base={base} nowM={nowM} eta={info.eta} money={money} onNo={() => setAsk(null)} onYes={() => { savePlan(ask.m).catch(() => {}); }} />}
      {askDel && <DeleteGoalModal name={g.name} account={acc?.name} onCancel={() => setAskDel(false)} onConfirm={() => { setAskDel(false); del(); }} />}
    </div>
  );
}
