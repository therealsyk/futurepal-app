// Criar um desafio à medida: 3 passos curtos (o quê → quanto → o plano). Liga-se ao que já existe na app
// (limite, meta, conta poupança, dívida) ou cria-o — o desafio é um complemento do que a pessoa já usa, não um sistema à parte.
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { db } from '../db/app-db';
import type { Budget } from '../db/database';
import { formatMoney, parseMoneyToCents } from '../core/money';
import { loadSettings } from '../core/settings';
import { accountBalanceCents } from '../core/accounts';
import { splitDesc } from '../core/debtPlan';
import { CatIcon, catLabel, Ic } from '../ui/fx';
import { L } from '../i18n/phrases';
import { BottomSheet } from './SimplePages';
import { addDays, isoDay, matchTx, normTxt, reducePlan, savePlan, spendSummary, type ChCustom, type ChData, type ChLink } from '../core/challenges';
import type { ChActions } from '../core/challengeLinks';

type Mode = 'reduce' | 'save' | 'debt';
const CUTS = [25, 50, 75, 100];
const EXTRAS = [10, 25, 50, 100];
const LENS = [{ n: 4, days: 7, label: '4 semanas' }, { n: 4, days: 14, label: '8 semanas' }, { n: 6, days: 14, label: '12 semanas' }];
const FIXED = ['catRent', 'catBills', 'catElectricity', 'catWater', 'catInternet', 'catTelephone', 'catInsurance', 'catCarInsurance', 'catEducation', 'catLoan'];
const fill = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');

/** Sugestões do "Em quê?": onde mais gastas (lojas que se repetem e categorias), com o valor por mês. As fixas ficam de fora. */
function useSuggestions(data: ChData | null, today: string) {
  return useMemo(() => {
    if (!data) return [];
    const from = addDays(today, -90);
    const fixedIds = new Set(data.cats.filter((c) => FIXED.includes(c.nameKey ?? '')).map((c) => c.id));
    const ex = data.txs.filter((t) => t.type === 'expense' && !t.transferId && t.date >= from && !fixedIds.has(t.categoryId));
    const by = new Map<string, { label: string; v: number; n: number }>();
    for (const t of ex) { const k = normTxt(t.description).split(' ').slice(0, 2).join(' '); if (k.length < 3) continue; const x = by.get(k) ?? { label: t.description.split(' ').slice(0, 3).join(' '), v: 0, n: 0 }; x.v += t.amountCents; x.n++; by.set(k, x); }
    const shops = [...by.values()].filter((x) => x.n >= 2).sort((a, b) => b.v - a.v).slice(0, 4).map((x) => ({ kind: 'words' as const, key: x.label, label: x.label, monthly: Math.round(x.v / 3) }));
    const cv = new Map<string, number>(); for (const t of ex) cv.set(t.categoryId, (cv.get(t.categoryId) ?? 0) + t.amountCents);
    const cats = [...cv].map(([id, v]) => ({ c: data.cats.find((x) => x.id === id), v })).filter((x) => x.c).sort((a, b) => b.v - a.v).slice(0, 4)
      .map((x) => ({ kind: 'cat' as const, key: x.c!.id, label: '', monthly: Math.round(x.v / 3), cat: x.c! }));
    return [...shops, ...cats];
  }, [data, today]);
}

export function ChallengeBuilder({ data, onClose, onStart }: { data: ChData | null; onClose: () => void; onStart: (c: ChCustom, days: number, actions: ChActions, link?: ChLink) => void }) {
  const { t } = useTranslation();
  const st = loadSettings(), money = (c: number) => formatMoney(c, st.currency, st.language), today = isoDay(new Date());
  const [step, setStep] = useState(0), [mode, setMode] = useState<Mode>('reduce');
  const [words, setWords] = useState(''), [cat, setCat] = useState(''), [manual, setManual] = useState('');
  const [cut, setCut] = useState(50), [len, setLen] = useState(0), [goal, setGoal] = useState(''), [what, setWhat] = useState('');
  const [extra, setExtra] = useState(25), [dName, setDName] = useState(''), [dOwed, setDOwed] = useState(''), [dMonthly, setDMonthly] = useState('');
  const [linkKey, setLinkKey] = useState(''), [budgets, setBudgets] = useState<Budget[]>([]);
  const [doBudget, setDoBudget] = useState(true), [doGoal, setDoGoal] = useState(true), [doSav, setDoSav] = useState<boolean | null>(null);
  useEffect(() => { const n = new Date(); db.budgets.toArray().then((b) => setBudgets(b.filter((x) => x.deletedAt === null && x.year === n.getFullYear() && x.month === n.getMonth() + 1))).catch(() => {}); }, []);
  const sugg = useSuggestions(data, today);

  // o que já existe e pode ser ligado, conforme o tipo de desafio
  const live = (data?.accs ?? []);
  const balOf = (id: string) => { const a = live.find((x) => x.id === id); return a && data ? accountBalanceCents(a, data.txs, data.accs, 0, data.trs) : 0; };
  const options: Array<{ key: string; link: ChLink; emoji: string; sub: string }> = mode === 'reduce'
    ? budgets.map((b) => { const c = data?.cats.find((x) => x.id === b.categoryId); return c ? { key: 'budget:' + b.categoryId, link: { kind: 'budget' as const, id: b.categoryId, name: catLabel(t, c) }, emoji: '🎯', sub: `${L('Limite')} ${money(b.limitCents)}/${L('mês')}` } : null; }).filter(Boolean) as Array<{ key: string; link: ChLink; emoji: string; sub: string }>
    : mode === 'save'
      ? [...(data?.goals ?? []).filter((g) => g.currentCents < g.targetCents).map((g) => ({ key: 'goal:' + g.id, link: { kind: 'goal' as const, id: g.id, name: g.name }, emoji: '🏁', sub: `${L('Meta')} · ${money(g.targetCents)}` })),
        ...live.filter((a) => a.type === 'savings').map((a) => ({ key: 'savings:' + a.id, link: { kind: 'savings' as const, id: a.id, name: a.name }, emoji: '🐷', sub: `${L('Conta poupança')} · ${money(balOf(a.id))}` }))]
      : live.filter((a) => a.type === 'debt').map((a) => ({ key: 'debt:' + a.id, link: { kind: 'debt' as const, id: a.id, name: a.name }, emoji: '💳', sub: `${L('Deves')} ${money(balOf(a.id))}` }));
  const linked = options.find((o) => o.key === linkKey)?.link;
  useEffect(() => { setLinkKey(''); }, [mode]);
  useEffect(() => { if (linked?.kind === 'budget') { setCat(linked.id); setWords(''); } if (linked?.kind === 'goal') { const g = data?.goals.find((x) => x.id === linked.id); if (g) setGoal(String((g.targetCents - g.currentCents) / 100)); } }, [linkKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // gastar menos
  const catObj = data?.cats.find((c) => c.id === cat);
  const sum = useMemo(() => (data && (words.trim().length >= 3 || cat) ? spendSummary({ words: cat ? undefined : words, cat: cat || undefined }, data.txs, today) : null), [data, words, cat, today]);
  const base = sum && sum.monthly > 0 ? sum.monthly : parseMoneyToCents(manual) ?? 0;
  const label = cat && catObj ? catLabel(t, catObj) : words.trim();
  const savedMonth = Math.round(base * (cut / 100));
  // categoria onde o limite fica: a escolhida, ou aquela onde estes gastos costumam cair
  const limCat = useMemo(() => {
    if (cat) return cat;
    if (!data || words.trim().length < 3) return '';
    const n = new Map<string, number>(); for (const x of data.txs.filter((x) => matchTx({ words }, x))) n.set(x.categoryId, (n.get(x.categoryId) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  }, [cat, words, data]);
  const limCatObj = data?.cats.find((c) => c.id === limCat);
  const catMonthly = limCat && data ? spendSummary({ cat: limCat }, data.txs, today).monthly : 0;
  const curBudget = budgets.find((b) => b.categoryId === limCat);
  const newLimit = Math.max(0, Math.round(((cat ? base - savedMonth : catMonthly - savedMonth)) / 100) * 100);

  // juntar
  const goalC = parseMoneyToCents(goal) ?? 0;
  const hasSavings = live.some((a) => a.type === 'savings');
  const wantSav = doSav ?? !hasSavings;

  // dívida
  const dAcc = linked?.kind === 'debt' ? live.find((a) => a.id === linked.id) : undefined;
  const owed = dAcc ? balOf(dAcc.id) : parseMoneyToCents(dOwed) ?? 0;
  const monthly = dAcc ? splitDesc(dAcc.description).plan?.monthlyCents ?? 0 : parseMoneyToCents(dMonthly) ?? 0;
  const extraC = Math.round((monthly * extra) / 100 / 100) * 100;
  const mBefore = monthly > 0 ? Math.ceil(owed / monthly) : 0, mAfter = monthly + extraC > 0 ? Math.ceil(owed / (monthly + extraC)) : 0;

  const L0 = LENS[len], totalDays = L0.n * L0.days;
  const debtGoal = Math.min(owed, Math.round(((monthly + extraC) * totalDays) / 30.4 / 100) * 100);
  const phases = mode === 'reduce' ? reducePlan(base, cut / 100, L0.n, L0.days) : savePlan(mode === 'save' ? goalC : debtGoal, L0.n, L0.days);
  const maxM = Math.max(1, ...(sum?.months.map((m) => m.v) ?? [1]));
  const can1 = mode === 'reduce' ? !!label && base > 0 : mode === 'save' ? goalC >= 1000 : (!!dAcc || (!!dName.trim() && owed > 0)) && monthly > 0;
  useEffect(() => { if (cat && !linked) setWords(''); }, [cat]); // eslint-disable-line react-hooks/exhaustive-deps
  const steps = [L('O quê'), L('Quanto'), L('O teu plano')];
  const end = addDays(today, totalDays - 1);
  const endTxt = new Date(end + 'T12:00:00').toLocaleDateString(st.language, { day: 'numeric', month: 'short' });

  // o que a app vai fazer por ti (visível e com interruptor, nada escondido)
  const goalName = what.trim() || (goalC ? fill(L('Juntar {v}'), { v: money(goalC) }) : '');
  const actions: ChActions = {};
  if (mode === 'reduce' && doBudget && limCat && limCatObj && (!curBudget || newLimit < curBudget.limitCents)) actions.budget = { cat: limCat, catName: catLabel(t, limCatObj), limit: newLimit, from: today, to: end };
  if (mode === 'save' && !linked && doGoal) actions.goal = { name: goalName, target: goalC, end };
  if (mode === 'save' && !linked && wantSav) actions.savings = { name: what.trim() || L('Poupança') };
  if (mode === 'debt' && !dAcc) actions.debt = { name: dName.trim(), owed, monthly };

  const start = () => {
    const c: ChCustom = mode === 'reduce'
      ? { mode, label: fill(L('Menos {x}'), { x: label }), emoji: '🎯', words: cat ? undefined : words.trim(), cat: cat || undefined, base, target: Math.max(0, base - savedMonth), phases }
      : mode === 'save'
        ? { mode, label: linked ? fill(L('Juntar para {x}'), { x: linked.name }) : what.trim() ? fill(L('Juntar para {x}'), { x: what.trim() }) : fill(L('Juntar {v}'), { v: money(goalC) }), emoji: '🐷', base: 0, target: goalC, phases }
        : { mode, label: fill(L('Abater {x} mais depressa'), { x: dAcc?.name ?? dName.trim() }), emoji: '⚡', base: monthly, target: debtGoal, phases };
    onStart(c, totalDays, actions, linked ?? (mode === 'reduce' && curBudget && limCatObj ? { kind: 'budget', id: limCat, name: catLabel(t, limCatObj) } : undefined));
  };

  const Toggle = ({ on, set, children }: { on: boolean; set: (v: boolean) => void; children: ReactNode }) => (
    <button type="button" className={'cbd-do' + (on ? ' on' : '')} aria-pressed={on} onClick={() => set(!on)}><span className="sw" aria-hidden="true"><i /></span><span className="tx">{children}</span></button>);

  return (
    <BottomSheet title={L('Desafio à medida')} onClose={onClose}>
      <div className="cbd">
        <ol className="cbd-steps">{steps.map((s, i) => <li key={s} className={i === step ? 'on' : i < step ? 'done' : ''}><span>{i < step ? '✓' : i + 1}</span>{s}</li>)}</ol>

        {step === 0 && <div className="cbd-pane" key="s0">
          <p className="cbd-q">{L('O que queres fazer?')}</p>
          <div className="cbd-modes three">
            <button type="button" className={mode === 'reduce' ? 'on' : ''} onClick={() => setMode('reduce')}><span>✂️</span><b>{L('Gastar menos em algo')}</b><small>{L('Ex.: Uber Eats, cafés, compras online')}</small></button>
            <button type="button" className={mode === 'save' ? 'on' : ''} onClick={() => setMode('save')}><span>🐷</span><b>{L('Juntar um valor')}</b><small>{L('Ex.: 300 € para as férias')}</small></button>
            <button type="button" className={mode === 'debt' ? 'on' : ''} onClick={() => setMode('debt')}><span>⚡</span><b>{L('Pagar uma dívida mais depressa')}</b><small>{L('Ex.: cartão de crédito, empréstimo')}</small></button>
          </div>

          <p className="cbd-q">{L('Está ligado a algo que já tens?')}</p>
          <div className="cbd-links">
            <button type="button" className={!linkKey ? 'on' : ''} onClick={() => { setLinkKey(''); if (mode === 'reduce') setCat(''); }}><span>✨</span><b>{mode === 'debt' ? L('Não, é uma dívida nova') : L('Não, é novo')}</b><small>{mode === 'reduce' ? L('Criamos um limite para ti') : mode === 'save' ? L('Criamos a meta para ti') : L('Criamos a conta de dívida')}</small></button>
            {options.map((o, i) => <button key={o.key} type="button" style={{ '--i': i } as CSSProperties} className={linkKey === o.key ? 'on' : ''} onClick={() => setLinkKey(o.key)}><span>{o.emoji}</span><b>{o.link.name}</b><small>{o.sub}</small></button>)}
          </div>
          {!options.length && <small className="cbd-note">{mode === 'reduce' ? L('Ainda não tens limites. Não faz mal: criamos um.') : mode === 'save' ? L('Ainda não tens metas nem contas poupança. Criamos o que for preciso.') : L('Ainda não tens dívidas registadas. Diz-nos qual é.')}</small>}

          {mode === 'reduce' && <>
            {linked?.kind !== 'budget' && <>
              <p className="cbd-q">{L('Em quê?')}</p>
              <input className="cbd-in" value={words} onChange={(e) => { setWords(e.target.value); setCat(''); }} placeholder={L('Escreve, por exemplo: uber eats')} aria-label={L('Em quê?')} />
              {sugg.length > 0 && <div className="cbd-chips">{sugg.map((x, i) => <button key={x.kind + x.key} type="button" style={{ '--i': i } as CSSProperties} className={(x.kind === 'cat' ? cat === x.key : !cat && normTxt(words) === normTxt(x.key)) ? 'on' : ''}
                onClick={() => (x.kind === 'cat' ? setCat(x.key) : (setCat(''), setWords(x.key)))}>{x.kind === 'cat' && <CatIcon cat={x.cat} size={20} />}<b>{x.kind === 'cat' ? catLabel(t, x.cat) : x.label}</b><small>{money(x.monthly)}/{L('mês')}</small></button>)}</div>}
            </>}
            {sum && (sum.monthly > 0 ? <div className="cbd-sum" key={label}>
              <div className="cbd-sum-t"><small>{L('Hoje gastas em média')}</small><b>{money(sum.monthly)}<em>/{L('mês')}</em></b><small>{sum.times} {L('vezes por mês')} · {L('cerca de')} {money(sum.avgTicket)} {L('de cada vez')}</small></div>
              <div className="cbd-bars" aria-hidden="true">{sum.months.map((m, i) => <span key={m.k} style={{ '--h': m.v / maxM, '--i': i } as CSSProperties}><i /><em>{m.d.toLocaleDateString(st.language, { month: 'short' }).replace('.', '')}</em></span>)}</div>
              <p className="cbd-year">{L('Num ano são')} <b>{money(sum.monthly * 12)}</b> 😮</p>
            </div> : <div className="cbd-sum none">
              <p>{L('Ainda não encontrámos gastos com isto. Diz-nos mais ou menos quanto gastas por mês:')}</p>
              <input className="cbd-in" inputMode="decimal" value={manual} onChange={(e) => setManual(e.target.value)} placeholder="60" aria-label={L('Quanto gastas por mês')} />
            </div>)}
          </>}

          {mode === 'save' && <>
            <p className="cbd-q">{linked?.kind === 'goal' ? L('Quanto falta juntar?') : L('Quanto queres juntar?')}</p>
            <input className="cbd-in big" inputMode="decimal" value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="300" aria-label={L('Quanto queres juntar?')} />
            {!linked && <><p className="cbd-q">{L('Para quê?')} <small>({L('opcional')})</small></p>
              <input className="cbd-in" value={what} onChange={(e) => setWhat(e.target.value)} placeholder={L('Ex.: férias, telemóvel novo')} aria-label={L('Para quê?')} /></>}
          </>}

          {mode === 'debt' && (dAcc ? <div className="cbd-win debt"><span>💳</span><div><b>{L('Deves')} {money(owed)}</b><small>{monthly > 0 ? `${L('Pagas')} ${money(monthly)}/${L('mês')} · ${L('acabas daqui a')} ${mBefore} ${L('meses')}` : L('Esta dívida não tem prestação definida. Define-a em Contas.')}</small></div></div> : <>
            <p className="cbd-q">{L('Que dívida é?')}</p>
            <input className="cbd-in" value={dName} onChange={(e) => setDName(e.target.value)} placeholder={L('Ex.: cartão de crédito')} aria-label={L('Que dívida é?')} />
            <div className="cbd-two">
              <label><small>{L('Quanto deves')}</small><input className="cbd-in" inputMode="decimal" value={dOwed} onChange={(e) => setDOwed(e.target.value)} placeholder="1500" /></label>
              <label><small>{L('Quanto pagas por mês')}</small><input className="cbd-in" inputMode="decimal" value={dMonthly} onChange={(e) => setDMonthly(e.target.value)} placeholder="100" /></label>
            </div>
          </>)}
          <button type="button" className="cbd-go" disabled={!can1} onClick={() => setStep(1)}>{L('Continuar')}<Ic d="M5 12h14M13 6l6 6-6 6" size={15} /></button>
        </div>}

        {step === 1 && <div className="cbd-pane" key="s1">
          {mode === 'reduce' && <>
            <p className="cbd-q">{L('Quanto queres reduzir?')}</p>
            <div className="cbd-cuts">{CUTS.map((c) => <button key={c} type="button" className={cut === c ? 'on' : ''} onClick={() => setCut(c)}><b>{c === 100 ? L('Cortar tudo') : `−${c}%`}</b><small>{money(Math.round(base * (1 - c / 100)))}/{L('mês')}</small></button>)}</div>
            <div className="cbd-win" key={cut}><span>💚</span><div><b>{L('Poupas')} {money(savedMonth)}/{L('mês')}</b><small>{L('São')} {money(savedMonth * 12)} {L('num ano')}</small></div></div>
          </>}
          {mode === 'debt' && <>
            <p className="cbd-q">{L('Quanto queres pagar a mais por mês?')}</p>
            <div className="cbd-cuts">{EXTRAS.map((x) => <button key={x} type="button" className={extra === x ? 'on' : ''} onClick={() => setExtra(x)}><b>+{x}%</b><small>+{money(Math.round((monthly * x) / 100 / 100) * 100)}</small></button>)}</div>
            <div className="cbd-win" key={extra}><span>🚀</span><div><b>{mBefore - mAfter > 0 ? fill(L('Acabas {n} meses mais cedo'), { n: String(mBefore - mAfter) }) : L('Pagas mais depressa')}</b><small>{L('Pagas')} {money(monthly + extraC)}/{L('mês')} · {L('acabas daqui a')} {mAfter} {L('meses')}</small></div></div>
          </>}
          <p className="cbd-q">{L('Em quanto tempo?')}</p>
          <div className="cbd-cuts lens">{LENS.map((x, i) => <button key={x.label} type="button" className={len === i ? 'on' : ''} onClick={() => setLen(i)}><b>{L(x.label)}</b><small>{x.n} {L('fases')}</small></button>)}</div>
          {mode === 'save' && <div className="cbd-win" key={len}><span>📅</span><div><b>{money(Math.ceil(goalC / (totalDays / 7) / 100) * 100)} {L('por semana')}</b><small>{L('Para chegares a')} {money(goalC)}</small></div></div>}
          <div className="cbd-nav"><button type="button" className="cbd-back" onClick={() => setStep(0)}>{L('Voltar')}</button><button type="button" className="cbd-go" onClick={() => setStep(2)}>{L('Ver o plano')}<Ic d="M5 12h14M13 6l6 6-6 6" size={15} /></button></div>
        </div>}

        {step === 2 && <div className="cbd-pane" key="s2">
          <p className="cbd-q">{L('O teu plano, fase a fase')}</p>
          <ol className="cbd-plan">{phases.map((p, i) => <li key={i} style={{ '--i': i } as CSSProperties}>
            <span className="node">{p.emoji}</span>
            <div><b>{L('Fase')} {i + 1} · {L(p.name)}</b><small>{mode === 'reduce' ? <>{p.cap === 0 ? L('Zero gastos') : <>{L('Máximo')} <b>{money(p.cap)}</b></>} {L('em')} {p.days === 7 ? L('1 semana') : `${p.days / 7} ${L('semanas')}`}</> : mode === 'save' ? <>{L('Chegar a')} <b>{money(p.cap)}</b></> : <>{L('Ter pago')} <b>{money(p.cap)}</b></>}</small></div>
            <em>+40</em>
          </li>)}</ol>

          <p className="cbd-q">{L('A app trata disto por ti')}</p>
          <div className="cbd-dos">
            {linked && <div className="cbd-linked">🔗 {L('Ligado a')} <b>{linked.name}</b> · {mode === 'reduce' ? L('o desafio usa este limite') : mode === 'debt' ? L('cada pagamento para esta dívida conta') : L('o que juntares aqui conta para o desafio')}</div>}
            {mode === 'reduce' && limCatObj && (!curBudget || newLimit < curBudget.limitCents) && <Toggle on={doBudget} set={setDoBudget}>{curBudget ? <>{L('Baixar o limite de')} <b>{catLabel(t, limCatObj)}</b> {L('de')} {money(curBudget.limitCents)} {L('para')} <b>{money(newLimit)}/{L('mês')}</b></> : <>{L('Criar um limite de')} <b>{money(newLimit)}/{L('mês')}</b> {L('em')} <b>{catLabel(t, limCatObj)}</b></>}<small>{L('Fica nos meses do desafio e avisamos-te quando chegares perto. Podes mudá-lo nos Limites quando quiseres.')}</small></Toggle>}
            {mode === 'reduce' && curBudget && newLimit >= curBudget.limitCents && !linked && <div className="cbd-linked">🔗 {L('Usa o teu limite de')} <b>{limCatObj ? catLabel(t, limCatObj) : ''}</b> ({money(curBudget.limitCents)}/{L('mês')})</div>}
            {mode === 'save' && !linked && <Toggle on={doGoal} set={setDoGoal}>{L('Criar a meta')} <b>"{goalName}"</b> {L('de')} <b>{money(goalC)}</b> {L('até')} {endTxt}<small>{L('Aparece nas tuas Metas, com a previsão de quando lá chegas.')}</small></Toggle>}
            {mode === 'save' && !linked && <Toggle on={wantSav} set={(v) => setDoSav(v)}>{L('Criar uma conta poupança')} <b>"{what.trim() || L('Poupança')}"</b><small>{L('Para separares o dinheiro. Cada transferência para lá conta sozinha.')}</small></Toggle>}
            {mode === 'debt' && !dAcc && <div className="cbd-linked">✓ {L('Criamos a conta de dívida')} <b>"{dName.trim()}"</b> · {money(owed)} · {money(monthly)}/{L('mês')}</div>}
            {mode === 'debt' && <small className="cbd-note">{L('Para contar, regista os pagamentos como transferência para a conta da dívida.')}</small>}
          </div>
          <p className="cbd-rules">🛡️ {mode === 'reduce' ? L('Se passares o limite de uma fase, ela repete-se. Sem castigo: tentas outra vez.') : mode === 'debt' ? L('Cada pagamento para a dívida conta sozinho.') : L('Cada transferência para uma poupança ou meta conta sozinha.')} 🎁 {L('No fim ganhas pontos extra e um mimo.')}</p>
          <div className="cbd-nav"><button type="button" className="cbd-back" onClick={() => setStep(1)}>{L('Voltar')}</button><button type="button" className="cbd-go big" onClick={start}>{L('Começar o desafio')} 🚀</button></div>
        </div>}
      </div>
    </BottomSheet>
  );
}
