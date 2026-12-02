// Widgets extra do Resumo do PC (Personalizar > Adicionar widget): contas, limites do mês e assistente.
import { allAccounts } from '../core/accounts';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { db } from '../db/app-db';
import type { Account, Budget, Category, Transfer } from '../db/database';
import { accountBalanceCents } from '../core/accounts';
import { accKind, accKindLabel } from '../core/accKind';
import { planInfo, splitDesc, type PlanInfo } from '../core/debtPlan';
import { PlanLine, PlanOne } from '../ui/AccountPlan';
import { loadSettings } from '../core/settings';
import { Ic, CatIcon, catLabel } from '../ui/fx';
import { CountMoney } from '../ui/CountMoney';
import { GoalRing } from '../ui/GoalRing';
import { WidgetRow, WidgetTop } from '../ui/WidgetRow';
import { EmptyScene } from '../ui/EmptyScene';
import { EI } from '../ui/emptyIcons';
import { L } from '../i18n/phrases';
import { loadSpend, SpendToday, type SpendInfo } from './PlanDayWeek';
import { loadPlanInput } from '../core/planningData';
import { addDaysISO, project, type PlanEvent } from '../core/planning';
import { emergencyInfo } from './EmergencyFund';
import { loadSims, type SimBuy } from '../core/simBuys';

const live = <T extends { deletedAt: string | null }>(r: T[]) => r.filter((x) => x.deletedAt === null);
const WALLET = 'M3 7h18v12H3zM3 7l3-4h12l3 4M16 13h2';
const ACC_IC: Record<string, string> = { savings: 'M19 7a3 3 0 0 0-3-2H9a6 6 0 0 0-6 6c0 2 1 3.5 2 4.5V19h3v-2h5v2h3v-3a6 6 0 0 0 2-3h2V9h-2z', debt: 'M3 10l9-6 9 6M5 10v9h14v-9M9 19v-5h6v5' };
const LIMIT = 'M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM12 7v5l3 2';
const SPARK = 'M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z';
const SEND = 'M4 12l16-8-6 16-2-7z';

function Head({ icon, title, to, link }: { icon: string; title: string; to: string; link?: string }) {
  return <div className="pco-mhead"><span className="pco-mic"><Ic d={icon} size={18} /></span><h3>{title}</h3>{link && <Link to={to} className="mv-link">{link}</Link>}</div>;
}

export function AccountsWidget({ money }: { money: (c: number) => string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [rows, setRows] = useState<Array<{ a: Account; bal: number }>>([]), [ready, setReady] = useState(false);
  useEffect(() => {
    (async () => {
      const accs = live(await allAccounts(db)), txs = live(await db.transactions.toArray());
      const trs = live(await db.transfers.toArray()) as Transfer[], sals = live(await db.salaries.toArray());
      const n = new Date();
      const sal = sals.filter((x) => x.year * 100 + x.month <= n.getFullYear() * 100 + n.getMonth() + 1).reduce((a, x) => a + x.amountCents, 0);
      setRows(accs.map((a) => ({ a, bal: accountBalanceCents(a, txs, accs, sal, trs) }))); setReady(true);
    })().catch(() => {});
  }, []);
  return (
    <section className="mv-card pco-w">
      <Head icon={WALLET} title={t('pco.accounts')} to="/contas" link={t('blk.seeAll')} />
      {rows.length > 0 && (() => { const tot = rows.filter((x) => x.a.type !== 'debt').reduce((a, x) => a + x.bal, 0); return <WidgetTop label={L('Dinheiro nas contas')} value={<CountMoney cents={tot} money={money} />} tone={tot < 0 ? 'fx-neg' : 'fx-pos'} />; })()}
      <div className="pco-wlist">
        {ready && rows.length === 0 && <EmptyScene icon={EI.wallet} around={[EI.card, EI.bank, EI.coins]} title={L('Onde está o teu dinheiro?')} text={L('Junta as tuas contas e vê o saldo de cada uma.')} action={{ label: L('Criar conta'), onClick: () => navigate('/contas') }} />}
        {rows.map(({ a, bal }, i) => <WidgetRow key={a.id} i={i} to="/contas" title={a.name} sub={accKindLabel(a)} value={<CountMoney cents={a.type === 'debt' ? -Math.abs(bal) : bal} money={money} />} tone={a.type === 'debt' || bal < 0 ? 'fx-neg' : 'fx-pos'} pic={<span className={'wr-ic acx t-' + accKind(a)}><Ic d={ACC_IC[a.type] ?? WALLET} size={22} /></span>} />)}
      </div>
    </section>
  );
}

export function LimitsWidget({ money, y, m, allShown }: { money: (c: number) => string; y: number; m: number; allShown?: boolean }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [rows, setRows] = useState<Array<{ b: Budget; c?: Category; spent: number }>>([]), [ready, setReady] = useState(false);
  useEffect(() => {
    (async () => {
      const [bs, cs, txs] = [live(await db.budgets.toArray()), live(await db.categories.toArray()), live(await db.transactions.toArray())];
      const pref = `${y}-${String(m + 1).padStart(2, '0')}`;
      setRows(bs.filter((b) => b.year === y && b.month === m + 1).map((b) => ({
        b, c: cs.find((c) => c.id === b.categoryId),
        spent: txs.filter((x) => x.type === 'expense' && x.categoryId === b.categoryId && x.date.startsWith(pref)).reduce((a, x) => a + x.amountCents, 0),
      })).sort((p, q) => q.spent / q.b.limitCents - p.spent / p.b.limitCents)); setReady(true);
    })().catch(() => {});
  }, [y, m]);
  const tot = rows.reduce((a, x) => a + x.b.limitCents, 0), used = rows.reduce((a, x) => a + x.spent, 0), free = tot - used;
  const toneOf = (r: number) => (r > 1 ? 'over' : r > 0.85 ? 'warn' : '');
  return (
    <section className="mv-card pco-w">
      <Head icon={LIMIT} title={L('Limites do mês')} to="/orcamentos" link={rows.length && !allShown ? t('blk.seeAll') : undefined} />
      {rows.length === 0 ? (!ready ? null : <EmptyScene icon={EI.gauge} around={[EI.cart, EI.food, EI.car]} color="var(--amber, #ffb02e)" title={L('Sem limites este mês')} text={L('Põe um teto numa categoria e vê quanto ainda podes gastar.')} action={{ label: L('Novo limite'), onClick: () => navigate('/orcamentos') }} />)
        : <WidgetTop label={free >= 0 ? L('Ainda podes gastar') : L('Passaste os limites em')} value={<CountMoney cents={Math.abs(free)} money={money} />} tone={free < 0 ? 'fx-neg' : 'fx-pos'} ratio={tot > 0 ? used / tot : 0} barTone={toneOf(tot > 0 ? used / tot : 0)} />}
      <div className="pco-wlist">
        {rows.map(({ b, c, spent }, i) => {
          const r = b.limitCents > 0 ? spent / b.limitCents : 0, left = b.limitCents - spent, tn = toneOf(r);
          return <WidgetRow key={b.id} i={i} to="/orcamentos" title={c ? catLabel(t, c) : '—'} sub={<small className={'wr-ofs' + (tn ? ' t-' + tn : '')}><b>{money(spent)}</b> {L('de')} <b>{money(b.limitCents)}</b></small>}
            value={<span className="wr-cap"><small>{left < 0 ? L('Passaste') : L('Podes gastar')}</small><CountMoney cents={Math.abs(left)} money={money} /></span>} tone={left < 0 ? 'fx-neg' : tn === 'warn' ? 'lm-warn' : 'fx-pos'}
            pic={<GoalRing r={Math.min(1, r)} size={58} tone={tn}><CatIcon cat={c ?? {}} size={34} /></GoalRing>} />;
        })}
      </div>
    </section>
  );
}

export function AssistantWidget() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const go = (text: string) => navigate('/assistente?q=' + encodeURIComponent(text));
  const ex = [t('assistant.ex1'), t('assistant.ex2'), t('assistant.ex3')];
  return (
    <section className="mv-card pco-w pco-ai">
      <Head icon={SPARK} title={t('assistant.title')} to="/assistente" link={L('Abrir')} />
      <p className="fx-muted pco-ai-sub">{L('Pergunta qualquer coisa sobre o teu dinheiro.')}</p>
      <div className="pco-ai-ex">{ex.map((e) => <button key={e} type="button" onClick={() => go(e)}>{e}</button>)}</div>
      <form className="pco-ai-in" onSubmit={(e) => { e.preventDefault(); if (q.trim()) go(q.trim()); }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('assistant.placeholder')} />
        <button type="submit" aria-label={t('assistant.send')} disabled={!q.trim()}><Ic d={SEND} size={16} /></button>
      </form>
    </section>
  );
}

type PlanRow = { a: Account; p: PlanInfo };
/** Contas de poupança e de dívida, com o progresso de cada uma. */
export function usePlans(): PlanRow[] | null {
  const [rows, setRows] = useState<PlanRow[] | null>(null);
  useEffect(() => {
    (async () => {
      const accs = live(await allAccounts(db)), txs = live(await db.transactions.toArray()), goals = live(await db.goals.toArray());
      const trs = live(await db.transfers.toArray()) as Transfer[], n = new Date();
      const sal = live(await db.salaries.toArray()).filter((x) => x.year * 100 + x.month <= n.getFullYear() * 100 + n.getMonth() + 1).reduce((a, x) => a + x.amountCents, 0);
      setRows(accs.filter((a) => a.type !== 'spending').map((a) => ({ a, p: planInfo(a, accountBalanceCents(a, txs, accs, sal, trs), trs, goals.find((g) => g.id === splitDesc(a.description).plan?.goalId), n) }))
        .sort((x, y) => Number(x.p.total === 0) - Number(y.p.total === 0)));
    })().catch(() => {});
  }, []);
  return rows;
}

const PLAN_IC = 'M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM8 13l3 3 5-6';
/** Todas as poupanças e dívidas: barra de progresso e data em que devem terminar. */
export function PlansWidget({ rows, money }: { rows: PlanRow[] | null; money: (c: number) => string }) {
  const navigate = useNavigate();
  const { t } = useTranslation();
  return (
    <section className="mv-card pco-w">
      <Head icon={PLAN_IC} title={L('Poupanças e dívidas')} to="/contas" link={t('blk.seeAll')} />
      <div className="pco-wlist">
        {rows && rows.length === 0 && <EmptyScene icon={EI.piggy} around={[EI.flag, EI.home, EI.coins]} color="var(--pos, #5ee0a0)" title={L('Poupanças e dívidas à vista')} text={L('Cria uma conta de poupança ou de dívida para a acompanhares aqui.')} action={{ label: L('Nova poupança'), onClick: () => navigate('/contas') }} />}
        {rows?.map(({ a, p }, i) => <PlanLine key={a.id} i={i} a={a} p={p} money={money} lang={loadSettings().language} />)}
      </div>
    </section>
  );
}
/** Uma só poupança ou dívida. */
export function PlanWidget({ row, money }: { row: PlanRow | undefined; money: (c: number) => string }) {
  return (
    <section className="mv-card pco-w">
      <Head icon={PLAN_IC} title={row?.a.name ?? L('Conta')} to="/contas" link={L('Abrir')} />
      {row ? <PlanOne a={row.a} p={row.p} money={money} lang={loadSettings().language} /> : <EmptyScene icon={EI.search} around={[EI.piggy, EI.bank, EI.card]} title={L('Esta conta já não existe.')} text={L('Podes tirar este widget em Personalizar.')} />}
    </section>
  );
}


const TODAY_IC = 'M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM15 9l-2 5-5 2 2-5z';
/** Hoje podes gastar: o mesmo anel do Planeamento › Dia. */
export function TodayWidget() {
  const [d, setD] = useState<SpendInfo | null | undefined>(undefined);
  useEffect(() => { const go = () => { loadSpend().then(setD).catch(() => setD(null)); }; go(); window.addEventListener('wallet:tx-saved', go); return () => window.removeEventListener('wallet:tx-saved', go); }, []);
  return (
    <section className="mv-card pco-w pco-today-w">
      <Head icon={TODAY_IC} title={L('Hoje podes gastar')} to="/planeamento?v=semana" link={L('Ver a semana')} />
      {d ? <SpendToday d={d} /> : d === null ? <EmptyScene icon={EI.sun} around={[EI.cup, EI.cart, EI.cal]} color="var(--amber, #ffb02e)" title={L('Quanto podes gastar hoje?')} text={L('Regista o teu rendimento para saberes quanto podes gastar por dia.')} /> : null}
    </section>
  );
}

const CAL_IC = 'M5 5h14v15H5zM5 10h14M8 3v4M16 3v4';
const KIND_EMO: Record<string, string> = { recurring: '🔁', salary: '💶', debt: '💳', goal: '🏁', annual: '📅', group: '👥', income: '💶' };
/** Próximos pagamentos (30 dias): o que vai sair e entrar, pela mesma previsão do Planeamento e do Calendário. */
export function UpcomingWidget({ money }: { money: (c: number) => string }) {
  const navigate = useNavigate();
  const [evs, setEvs] = useState<PlanEvent[] | null>(null);
  useEffect(() => { (async () => { const inp = await loadPlanInput(db); const p = project(inp, inp.today, addDaysISO(inp.today, 30)); setEvs(p.events.filter((e) => e.date > inp.today && e.certainty === 'scheduled').sort((a, b) => a.date.localeCompare(b.date))); })().catch(() => setEvs([])); }, []);
  const lang = loadSettings().language, out = (evs ?? []).filter((e) => e.cents < 0).reduce((a, e) => a - e.cents, 0);
  return (
    <section className="mv-card pco-w">
      <Head icon={CAL_IC} title={L('Próximos pagamentos')} to="/calendario" link={L('Calendário')} />
      {evs && evs.length === 0 ? <EmptyScene icon={EI.cal} around={[EI.repeat, EI.bell, EI.check]} title={L('Caminho livre')} text={L('Nada marcado para os próximos 30 dias.')} action={{ label: L('Recorrentes'), onClick: () => navigate('/subscricoes'), icon: EI.repeat }} />
        : evs && <><WidgetTop label={L('Vai sair nos próximos 30 dias')} value={<CountMoney cents={out} money={money} />} tone="fx-neg" ratio={0} />
          <div className="pco-wlist">{evs.slice(0, 8).map((e, i) => <WidgetRow key={e.id} i={i} to="/calendario" title={e.label} sub={<small>{new Date(e.date + 'T12:00:00').toLocaleDateString(lang, { weekday: 'short', day: 'numeric', month: 'short' })}</small>}
            value={<b>{e.cents < 0 ? '−' : '+'}{money(Math.abs(e.cents))}</b>} tone={e.cents < 0 ? 'fx-neg' : 'fx-pos'} pic={<span className="pco-evemo">{KIND_EMO[e.kind] ?? '•'}</span>} />)}</div></>}
    </section>
  );
}

const SHIELD = 'M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z';
/** Fundo de emergência: quantos meses de despesas essenciais tens de lado, e o caminho até aos 3 meses. */
export function EmergencyWidget({ money }: { money: (c: number) => string }) {
  const navigate = useNavigate();
  const [info, setInfo] = useState<{ covered: number; essential: number; hasGoal: boolean } | null>(null);
  useEffect(() => { emergencyInfo().then(setInfo).catch(() => {}); }, []);
  const c = info?.covered ?? 0, months = c >= 1 ? `${c.toFixed(1).replace('.', ',').replace(',0', '')} ${c.toFixed(1) === '1.0' ? L('mês') : L('meses')}` : `${Math.round(c * 30)} ${L('dias')}`;
  return (
    <section className="mv-card pco-w">
      <Head icon={SHIELD} title={L('Fundo de emergência')} to={info?.hasGoal ? "/contas?tab=emergency" : "/contas?tab=emergency&novo=1"} link={info?.hasGoal ? L('Ver') : L('Criar')} />
      {info && (info.essential <= 0 ? <EmptyScene icon={EI.shield} around={[EI.heart, EI.tool, EI.home]} color="#7cc4ff" title={L('A tua almofada de segurança')} text={L('Com o histórico de despesas calculamos o teu fundo de emergência.')} action={{ label: L('Criar fundo'), onClick: () => navigate('/contas?tab=emergency&novo=1') }} />
        : <><WidgetTop label={L('Hoje estás protegido durante')} value={<span>{months}</span>} tone={c >= 3 ? 'fx-pos' : c >= 1 ? 'lm-warn' : 'fx-neg'} ratio={Math.min(1, c / 3)} barTone={c >= 3 ? '' : 'warn'} />
          <p className="pco-efnote">{L('O ideal são 3 meses')}: <b>{money(info.essential * 3)}</b> · {L('despesas essenciais por mês')}: <b>{money(info.essential)}</b></p></>)}
    </section>
  );
}

const BAG = 'M6 7h12l-1 13H7zM9 7a3 3 0 0 1 6 0';
/** Compras simuladas no Planeamento: o que estás a pensar comprar e quanto pesa no mês. */
export function SimsWidget({ money }: { money: (c: number) => string }) {
  const navigate = useNavigate();
  const [sims] = useState<SimBuy[]>(loadSims);
  const lang = loadSettings().language, total = sims.reduce((a, s) => a + (s.inst && s.months > 0 ? Math.round(s.cents / s.months) : s.cents), 0);
  return (
    <section className="mv-card pco-w">
      <Head icon={BAG} title={L('Compras simuladas')} to="/planeamento" link={sims.length ? L('Ver todas') : L('Simular')} />
      {sims.length === 0 ? <EmptyScene icon={EI.bag} around={[EI.phone, EI.plane, EI.gift]} color="#b79cff" title={L('Cabe no teu mês?')} text={L('Pensas comprar alguma coisa? Simula no Planeamento e vê se cabe no mês.')} action={{ label: L('Simular compra'), onClick: () => navigate('/planeamento') }} />
        : <><WidgetTop label={L('Se comprares tudo, este mês pesa')} value={<CountMoney cents={total} money={money} />} tone="fx-neg" ratio={0} />
          <div className="pco-wlist">{sims.slice(0, 6).map((s, i) => <WidgetRow key={s.id} i={i} to="/planeamento" title={s.name || L('Compra')} sub={<small>{s.inst && s.months > 1 ? `${s.months}× ${money(Math.round(s.cents / s.months))}` : new Date(s.date + 'T12:00:00').toLocaleDateString(lang, { day: 'numeric', month: 'short' })}</small>}
            value={<b>{money(s.cents)}</b>} tone="" pic={<span className="pco-evemo">🛍️</span>} />)}</div></>}
    </section>
  );
}
