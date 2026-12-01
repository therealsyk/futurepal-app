import { InviteCard, type InviteInfo } from './InviteCard';
import { answerSplitInvite } from '../core/splitInvite';
import { SPLIT_CHANGED } from '../core/groupLink';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { UserAvatar } from './UserAvatar';
import { AccountSwitcher } from './AccountSwitcher';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth/AuthContext';
import { getSupabase, signOut } from '../auth/supabase';
import { db } from '../db/app-db';
import { activePlan, hasFeature, loadPlan, trialDaysLeft } from '../core/plan';
import { detectSubscriptions, warrantyDaysLeft } from '../core/premium';
import { useIsAdmin } from '../pages/Admin';
import { ADMIN_LOGIN_EVENT, isUnlocked } from '../pages/AdminPhase1';
import { usePlan } from '../pages/Premium';
import { Ic } from './fx';
import { NoteExpand } from './NoteExpand';
import { buildAlerts, dismissNote, loadAlertPrefs, loadNoteState, markRead, NOTES_EVENT, snoozeNote, visibleNote, type PlanAlert } from '../core/planningAlerts';
import { loadPlanInput } from '../core/planningData';
import { boostTips, goalTips } from '../core/debtBoost';
import { accountBalanceCents } from '../core/accounts';
import { formatMoney } from '../core/money';
import { loadSettings } from '../core/settings';
import { useTxSaved } from './TxForm';
import { L } from '../i18n/phrases';
import { catLabel } from './fx';
import { openLogin } from './LoginWindow';
import { asksDue, confirmPaid, confirmPending, loadAsks, loadPending, notYet, type Ask } from '../core/recurringConfirm';
import { createPortal } from 'react-dom';
import { modalOpen, popDuration, usePopSlot } from '../core/popQueue';
import { CHALLENGES_ON, challengeNote, loadChData, loadRuns } from '../core/challenges';
import { emergencyInfo } from '../pages/EmergencyFund';
import { dupPairs } from '../pages/Duplicates';

// Topo do Painel: conta da pessoa (foto, nome, email), campainha de notificações e menu da conta.
const BELL = 'M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10.3 21a1.9 1.9 0 0 0 3.4 0';
const GEAR = 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7 7 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z';
const ITEMS = {
  settings: GEAR,
  plan: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z',
  admin: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4',
  backup: 'M12 3v12M7 10l5 5 5-5M4 19h16',
  out: 'M15 4h4v16h-4M10 16l-4-4 4-4M6 12h10',
  in: 'M9 4H5v16h4M14 16l4-4-4-4M18 12H8',
  swap: 'M16 3l4 4-4 4M20 7H9M8 21l-4-4 4-4M4 17h11',
};

type Note = { id: string; text: string; sub?: string; when?: string; amount?: string; boost?: { no: string; goal?: boolean; yes?: string; noLabel?: string; icon?: string }; to: string; kind: 'invite' | 'plan' | 'sub' | 'warranty' | 'tax' | 'alert' | 'ask' | 'challenge' | 'dup'; invite?: InviteInfo; alert?: PlanAlert; ask?: Ask; pend?: { txId: string } };
const NOTE_IC: Record<Note['kind'], string> = {
  challenge: 'M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3',
  dup: 'M8 4h10v12H8zM4 8v12h10',
  invite: 'M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6M19 8v6M22 11h-6', plan: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z',
  sub: 'M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3', warranty: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4', tax: 'M7 3h10v18l-5-3-5 3zM10 8h4M10 12h4', alert: 'M3 17l6-6 4 4 8-8M14 7h7v7', ask: 'M17 2l4 4-4 4M3 11V9a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v2a4 4 0 0 1-4 4H3',
};
const ALERT_IC: Record<PlanAlert['kind'], string> = {
  planning: 'M3 17l6-6 4 4 8-8M14 7h7v7', lowBalance: 'M12 8v5M12 16h.01M12 3l9 16H3z', payment: 'M5 5h14v15H5zM5 10h14M8 3v4M16 3v4', annual: 'M5 5h14v15H5zM5 10h14M8 3v4M16 3v4M12 14v3',
  challenges: 'M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z', budget: 'M12 3a9 9 0 1 0 9 9h-9zM15 3.5V9h5.5A9 9 0 0 0 15 3.5z', goal: 'M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM12 16a4 4 0 1 1 0-8', debt: 'M3 10l9-6 9 6M5 10v9h14v-9', groups: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5',
};
/** Ícone de um aviso: os pagamentos que se repetem usam o ícone de "recorrente" (setas em ciclo), não o de calendário. */
const alertIc = (a: PlanAlert): string => (a.kind === 'payment' && a.p.rec ? NOTE_IC.sub : ALERT_IC[a.kind]);
const fillT = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');
/** Texto de um aviso, na língua da pessoa. Avisos são "a rever", nunca acusações. */
function alertText(a: PlanAlert): string {
  const st = loadSettings(), money = (c: number) => formatMoney(c, st.currency, st.language);
  const day = (iso?: string) => (iso ? new Date(iso + 'T12:00:00').toLocaleDateString(st.language, { day: 'numeric', month: 'short' }) : '');
  const p = a.p, when = p.days === 0 ? L('hoje') : p.days === 1 ? L('amanhã') : fillT(L('em {n} dias'), { n: String(p.days ?? 0) });
  switch (a.id.split(':')[0]) {
    case 'low': return fillT(L('Previsão: o saldo pode ficar em {v} a {d}.'), { v: money(p.cents ?? 0), d: day(p.date) });
    case 'pay': return fillT(p.rec ? L('Pagamento recorrente: {n} ({v}) será cobrado {w}.') : L('{n}: {v} {w}.'), { n: p.name || L('Pagamento'), v: money(p.cents ?? 0), w: when }) + (p.ratio ? ' ' + fillT(L('Se cancelares, poupas {y} por ano.'), { y: money(p.ratio) }) : '');
    case 'trRem': return fillT(L('{w} passam {v} de {a} para {n}. Lembra-te de fazer esta transferência também no teu banco.'), { w: when[0].toUpperCase() + when.slice(1), v: money(p.cents ?? 0), a: p.from || L('a tua conta'), n: p.name ?? '' });
    case 'annual': return fillT(L('Despesa anual: {n} ({v}) {w}.'), { n: p.name ?? '', v: money(p.cents ?? 0), w: when });
    case 'budget': {
      const r = Math.round((p.ratio ?? 0) * 100), n = p.name ?? '';
      if (r > 100) return fillT(L('Passaste o limite de {n}: já vais em {r}%. Tenta não gastar mais nesta categoria este mês.'), { n, r: String(r) });
      if ((p.tier ?? 0) >= 100) return fillT(L('Chegaste ao limite de {n} (100%). A partir daqui, cada despesa passa o que definiste.'), { n });
      return fillT(L('Limite de {n}: já usaste {r}%.'), { n, r: String(r) }) + ((p.tier ?? 0) >= 90 ? ' ' + L('Está quase no fim.') : '');
    }
    case 'budgetFc': return fillT(L('Ao ritmo atual, {n} pode passar o limite este mês.'), { n: p.name ?? '' });
    case 'goalDone': return fillT(L('Meta concluída: {n} 🎉'), { n: p.name ?? '' });
    case 'goalDue': return fillT(L('A data da meta {n} é {w}. Faltam {v}.'), { n: p.name ?? '', w: when, v: money(p.cents ?? 0) });
    case 'debtDone': return fillT(L('Dívida concluída: {n} 🎉'), { n: p.name ?? '' });
    case 'debtEnd': return fillT(L('{n}: está prevista a última prestação.'), { n: p.name ?? '' });
    case 'plan': return fillT(L('Novo mês! Já podes planear {m}: vê se as tuas despesas e metas cabem.'), { m: p.date ? new Date(p.date + 'T12:00:00').toLocaleDateString(st.language, { month: 'long' }) : '' });
    case 'grpOwe': return fillT(L('Tens {v} por pagar em grupos partilhados.'), { v: money(p.cents ?? 0) });
    default: return '';
  }
}

function useNotifications(): Note[] {
  const { t } = useTranslation();
  const [notes, setNotes] = useState<Note[]>([]);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const on = () => setTick((n) => n + 1);
    for (const ev of [SPLIT_CHANGED, NOTES_EVENT, 'wallet:db-changed']) window.addEventListener(ev, on);
    return () => { for (const ev of [SPLIT_CHANGED, NOTES_EVENT, 'wallet:db-changed']) window.removeEventListener(ev, on); };
  }, []);
  useTxSaved(() => setTick((n) => n + 1));
  useEffect(() => {
    (async () => {
      const out: Note[] = [];
      const plan = loadPlan();
      const left = trialDaysLeft(plan);
      if (plan.plan === 'free' && left > 0 && left <= 3) out.push({ kind: 'plan', id: 'trial', text: t('acct.nTrial', { count: left }), to: '/plus' });
      if (hasFeature('subscriptions')) {
        const txs = (await db.transactions.toArray()).filter((x) => x.deletedAt === null);
        for (const s of detectSubscriptions(txs)) if (s.daysUntil >= 0 && s.daysUntil <= 3) out.push({ kind: 'sub', id: 'sub' + s.key, text: t('acct.nSub', { name: s.name, count: s.daysUntil }), to: '/subscricoes' });
      }
      if (hasFeature('warranties')) {
        for (const w of (await db.warranties.toArray()).filter((x) => x.deletedAt === null)) {
          const d = warrantyDaysLeft(w.purchaseDate, w.months);
          if (d >= 0 && d <= 30) out.push({ kind: 'warranty', id: 'w' + w.id, text: t('acct.nWarranty', { name: w.name, count: d }), to: '/garantias' });
        }
      }
      const m = new Date().getMonth();
      if (m <= 1) out.push({ kind: 'tax', id: 'irs', text: t('acct.nIrs'), to: '/irs' });
      // convites para grupos de divisão de contas (qualquer plano)
      const sb = getSupabase();
      if (sb && (await sb.auth.getSession()).data.session) {
        const { data } = await sb.rpc('my_split_invites');
        for (const i of (data ?? []) as Array<{ id: string; group_name: string; invited_by_name: string }>)
          out.unshift({ kind: 'invite', invite: { id: i.id, by: i.invited_by_name, group: i.group_name }, id: 'inv' + i.id, text: t('acct.nSplitInvite', { name: i.invited_by_name, group: i.group_name }), to: '/grupos' });
      }
      // avisos do Planeamento (mesma projeção; id fixo por acontecimento)
      try {
        const inp = await loadPlanInput(db);
        const cats = await db.categories.toArray();
        for (const a of buildAlerts(inp, loadAlertPrefs(), (id) => { const c = cats.find((x) => x.id === id); return c ? catLabel(t, c) : ''; }, (id) => cats.find((x) => x.id === id)?.nameKey ?? '')) out.push({ kind: 'alert', id: a.id, alert: a, text: alertText(a), to: a.to });
      } catch { /* sem dados: sem avisos */ }
      // dívidas: se o orçamento deixa pagar mais sem aperto, sugere quanto e quanto tempo se ganha (uma vez por mês por dívida)
      try {
        const st1 = loadSettings(), money1 = (c: number) => formatMoney(c, st1.currency, st1.language);
        const [txs, trs, accs, gls, recs] = await Promise.all([db.transactions.toArray(), db.transfers.toArray(), db.accounts.toArray(), db.goals.toArray(), db.recurrings.toArray()]);
        const live = accs.filter((a) => a.deletedAt === null), ym0 = new Date().toISOString().slice(0, 7);
        const yrs = (mo: number) => (mo >= 12 ? fillT(mo >= 24 ? L('{n} anos') : L('{n} ano'), { n: String(Math.floor(mo / 12)) }) + (mo % 12 ? ' ' + fillT(mo % 12 === 1 ? L('e {n} mês') : L('e {n} meses'), { n: String(mo % 12) }) : '') : fillT(mo === 1 ? L('{n} mês') : L('{n} meses'), { n: String(mo) }));
        for (const x of boostTips(txs.filter((t) => t.deletedAt === null), trs.filter((t) => t.deletedAt === null), live, (a) => accountBalanceCents(a, txs, live, 0, trs.filter((t) => t.deletedAt === null)), gls.filter((g) => g.deletedAt === null), recs))
          if (!loadNoteState().dismissed['boost-no:' + x.acc.id]) out.unshift({ kind: 'ask', id: `boost:${x.acc.id}:${ym0}`, to: `/metas?conta=${x.acc.id}`, boost: { no: 'boost-no:' + x.acc.id },
            text: fillT(L('Queres acabar {n} mais cedo?'), { n: x.acc.name }), amount: '+' + money1(x.extra) + '/' + L('mês'), when: fillT(L('{t} mais cedo'), { t: yrs(x.saveMonths) }),
            sub: L('O teu orçamento deixa pagar um pouco mais por mês sem aperto.') + (x.saveInterestCents > 0 ? ' ' + fillT(L('Poupas {j} em juros.'), { j: money1(x.saveInterestCents) }) : '') });
        for (const x of goalTips(txs.filter((t) => t.deletedAt === null), trs.filter((t) => t.deletedAt === null), live, gls.filter((g) => g.deletedAt === null), recs))
          if (!loadNoteState().dismissed['boost-no:' + x.goal.id]) out.unshift({ kind: 'ask', id: `gboost:${x.goal.id}:${ym0}`, to: `/metas`, boost: { no: 'boost-no:' + x.goal.id, goal: true },
            text: fillT(L('Queres chegar a {n} mais cedo?'), { n: x.goal.name }), amount: '+' + money1(x.extra) + '/' + L('mês'), when: fillT(L('{t} mais cedo'), { t: yrs(x.saveMonths) }),
            sub: L('O teu orçamento deixa juntar um pouco mais por mês sem aperto.') });
      } catch { /* sem dados */ }
      // pagamentos recorrentes: "já te cobraram?" (no dia e quando voltar a hora) e os que ficaram pendentes
      try {
        const st0 = loadSettings(), money = (c: number) => formatMoney(c, st0.currency, st0.language), day = (iso: string) => new Date(iso + 'T12:00:00').toLocaleDateString(st0.language, { day: 'numeric', month: 'short' });
        const today0 = new Date().toLocaleDateString('sv-SE');
        for (const a of asksDue(await db.recurrings.toArray(), loadAsks(db), today0)) out.unshift({ kind: 'ask', ask: a, id: `ask:${a.key}:${a.no}`, to: '/transacoes',
          text: fillT(L('Já te cobraram {n}?'), { n: a.r.description || L('o pagamento') }), amount: money(a.r.amountCents),
          when: a.date === today0 ? L('Hoje') : day(a.date),
          sub: L('Confirma se já saiu da conta ou se já pagaste.') });
        const pend = loadPending(db);
        if (pend.length) for (const tx of (await db.transactions.bulkGet(pend))) if (tx && !tx.deletedAt) out.unshift({ kind: 'ask', pend: { txId: tx.id }, id: `pend:${tx.id}`, to: '/transacoes',
          text: fillT(L('{n} ({v}) está pendente de confirmação.'), { n: tx.description || L('Pagamento'), v: money(tx.amountCents) }), sub: fillT(L('Entrou nas despesas a {d}, mas ainda não confirmaste que foi pago.'), { d: day(tx.date) }) });
      } catch { /* sem dados */ }
      // fundo de emergência: pergunta uma vez por mês enquanto não houver meta e a reserva cobrir menos de 3 meses
      try {
        if (loadAlertPrefs().on.goal && !loadNoteState().dismissed['boost-no:emergency']) {
          const ef = await emergencyInfo(), st3 = loadSettings(), m3 = (c: number) => formatMoney(c, st3.currency, st3.language);
          if (!ef.hasGoal && ef.essential > 0 && !/[#/]contas\?tab=emergency/.test(window.location.hash)) {
            const c = ef.covered, mo = c >= 1 ? `${c.toFixed(1).replace('.', ',').replace(',0', '')} ${c.toFixed(1) === '1.0' ? L('mês') : L('meses')}` : `${Math.round(c * 30)} ${L('dias')}`;
            const cover = c <= 0 ? L('Ainda sem reserva') : c < 1 && Math.round(c * 30) < 1 ? L('Cobre menos de 1 dia') : `${L('Cobre')} ${mo}`;
            out.unshift({ kind: 'ask', id: `ef:${new Date().toISOString().slice(0, 7)}`, to: '/contas?tab=emergency&novo=sugerido', boost: { no: 'boost-no:emergency', icon: '🛡️', yes: L('Criar o meu fundo'), noLabel: L('Não quero') },
              text: ef.covered >= 3 ? L('Já tens dinheiro para um fundo de emergência') : L('Cria o teu fundo de emergência'), amount: ef.covered >= 3 ? m3(Math.round(ef.covered * ef.essential)) : `${L('Ideal')}: ${m3(ef.essential * 3)}`, when: cover,
              sub: ef.covered >= 3 ? L('Marcá-lo como fundo de emergência ajuda a não o gastar noutras coisas e a saberes sempre quanto tens para imprevistos.') : L('Uma reserva para imprevistos: 3 meses das tuas despesas essenciais, guardados à parte.') });
          }
        }
      } catch { /* sem dados */ }
      // possíveis repetidos: um aviso (volta a aparecer se surgirem pares novos)
      try {
        const ids = await dupPairs();
        if (ids.length) out.unshift({ kind: 'dup', id: `dup:${ids.length}:${ids[0]}`, to: '/transacoes?rever=1', text: ids.length === 1 ? L('Encontrámos 1 possível movimento repetido. Toca para rever.') : fillT(L('Encontrámos {n} possíveis movimentos repetidos. Toca para rever.'), { n: String(ids.length) }) });
      } catch { /* sem dados */ }
      // desafios: no máximo um aviso de cada vez e um novo a cada 3 dias (quase a cumprir, cumprido, mimo a acabar…)
      try {
        if (CHALLENGES_ON && loadAlertPrefs().on.challenges) {
          const st2 = loadSettings(), ns = loadNoteState();
          const n = challengeNote(loadRuns(), await loadChData(), new Date().toLocaleDateString('sv-SE'), (id) => !!(ns.read[id] || ns.dismissed[id]), fillT, L, (c) => formatMoney(c, st2.currency, st2.language));
          if (n) out.push({ kind: 'challenge', id: n.id, to: '/desafios', text: `${n.emoji} ${n.title} ${n.sub}` });
        }
      } catch { /* sem dados */ }
      const st = loadNoteState(), today = new Date().toLocaleDateString('sv-SE');
      setNotes(out.filter((n) => visibleNote(n.id, st, today))); // lidas ficam (sem aura) até limpar
    })().catch(() => {});
  }, [t, tick]);
  return notes;
}

/** Campainha com o número de avisos e o painel (PC e telemóvel). */
export function NotificationBell() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const auth = useAuth();
  const notes = useNotifications();
  const st = loadNoteState();
  const unread = notes.filter((n) => !st.read[n.id]).length;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [noteErr, setNoteErr] = useState<string | null>(null);
  const answer = async (id: string, accept: boolean) => { setBusy(id); setNoteErr(await answerSplitInvite(auth.user, id, accept)); setBusy(null); };
  const go = (to: string, id?: string) => { if (id) markRead([id]); setOpen(false); navigate(to); };
  // só uma janela de cada vez: abrir as notificações fecha o menu da conta, e vice-versa
  useEffect(() => { if (open) window.dispatchEvent(new CustomEvent('wallet:pop', { detail: 'bell' })); }, [open]);
  useEffect(() => { const on = (e: Event) => { if ((e as CustomEvent).detail !== 'bell') setOpen(false); }; window.addEventListener('wallet:pop', on); return () => window.removeEventListener('wallet:pop', on); }, []);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);
  return (
    <div className="nt" ref={ref}>
      <button type="button" className={'ab-bell' + (unread ? ' has' : '')} onClick={() => setOpen(!open)} aria-label={t('acct.notifications')} aria-expanded={open}>
        <Ic d={BELL} size={20} />
        {unread > 0 && <i className="ab-dot">{unread > 9 ? '9+' : unread}</i>}
      </button>
      {open && (
        <div className="ab-pop ab-pop-bell" role="dialog" aria-label={t('acct.notifications')}>
          <header className="nt-head"><span className="nt-bell"><Ic d={BELL} size={18} /></span><h4>{t('acct.notifications')}</h4>{unread > 0 && <em>{unread}</em>}
            <span className="nt-acts">{unread > 0 && <button type="button" className="nt-readall" onClick={() => markRead(notes.map((n) => n.id))}><Ic d="M2 12l5 5L18 6M12 17l1 1L22 9" size={14} /><span className="nt-ra-l">{L('Marcar todas como lidas')}</span><span className="nt-ra-s">{L('Marcar lidas')}</span></button>}</span></header>
          {noteErr && <p className="fx-error">{noteErr}</p>}
          {notes.length === 0 ? <div className="nt-empty"><span><Ic d={BELL} size={26} /></span><p>{t('acct.noNotes')}</p></div> : <div className="nt-list">{notes.map((n) => n.invite ? (
            <InviteCard key={n.id} inv={n.invite} busy={busy === n.invite.id} onAnswer={(a) => answer(n.invite!.id, a)} />
          ) : (
            n.kind === 'ask' ? <AskCard key={n.id} n={n} onDone={() => markRead([n.id])} /> : <div key={n.id} className={'nt-item' + (st.read[n.id] ? ' read' : ' unread')}>
              <button type="button" className={'nt-card ' + n.kind + (n.alert ? ' p' + n.alert.priority : '')} onClick={() => go(n.to, n.id)}><span className="nt-ic"><Ic d={n.alert ? alertIc(n.alert) : NOTE_IC[n.kind]} size={18} /></span><span className="nt-body">{n.text}</span><Ic d="M9 6l6 6-6 6" size={16} /></button>
            </div>
          ))}</div>}
          {notes.some((n) => !n.invite) && <div className="nt-foot">
            <button type="button" className="nt-clear" onClick={() => notes.filter((n) => !n.invite).forEach((n) => dismissNote(n.id))}><Ic d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" size={16} />{L('Limpar notificações')}</button>
          </div>}
        </div>
      )}
    </div>
  );
}

const REFRESH = () => { window.dispatchEvent(new Event(NOTES_EVENT)); window.dispatchEvent(new Event('wallet:tx-saved')); };
/** Resposta a "já te cobraram?" / pendente. */
async function answer(n: Note, yes: boolean) {
  if (n.ask) { if (yes) await confirmPaid(db, n.ask.r, n.ask.date); else await notYet(db, n.ask.r, n.ask.date); }
  else if (n.pend) { if (yes) confirmPending(db, n.pend.txId); else snoozeNote(n.id, 1); }
  REFRESH();
}
/** Cartão de pergunta: texto, explicação curta e dois botões grandes. */
function AskCard({ n, onDone, toast }: { n: Note; onDone?: () => void; toast?: boolean }) {
  const [busy, setBusy] = useState(false), navigate = useNavigate();
  if (n.boost) { // sugestão para pagar/juntar mais: ver, não quero (não volta a perguntar para esta conta/meta) ou mais tarde (7 dias)
    const b = n.boost, fin = (fn: () => void) => { fn(); REFRESH(); onDone?.(); };
    const icon = b.icon ? <span className="nt-ask-emo">{b.icon}</span> : <Ic d="M13 2 4 14h7l-1 8 9-12h-7z" size={18} />;
    const body = (<>
      <span className="nt-ask-meta"><em className="nt-ask-amt">{n.amount}</em>{n.when && <em className="nt-ask-when"><Ic d={b.icon ? 'M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z' : 'M13 2 4 14h7l-1 8 9-12h-7z'} size={12} />{n.when}</em>}</span>
      {n.sub && <small>{n.sub}</small>}
      <div className="nt-ask-btns nt-boost-btns">
        <button type="button" className="yes" onClick={() => fin(() => { dismissNote(n.id); navigate(n.to); })}><Ic d="M5 12h14M13 6l6 6-6 6" size={15} />{b.yes ?? (b.goal ? L('Ver a meta') : L('Ver sugestões'))}</button>
        <button type="button" className="no" onClick={() => fin(() => { dismissNote(n.id); dismissNote(b.no); })}>{b.noLabel ?? (b.goal ? L('Não quero juntar mais') : L('Não quero aumentar'))}</button>
      </div>
      <button type="button" className="nt-boost-later" onClick={() => fin(() => snoozeNote(n.id, 7))}>{L('Talvez mais tarde')}</button>
    </>);
    if (!toast) return <NoteExpand className="nt-boost" icon={icon} title={n.text} chip={n.when ?? n.amount}><div className="nt-ask-body">{body}</div></NoteExpand>;
    return (
      <div className="nt-ask nt-boost in-toast">
        <span className="nt-ask-ic">{icon}</span>
        <div className="nt-ask-body"><b>{n.text}</b>{body}</div>
      </div>
    );
  }
  const go = async (yes: boolean) => { setBusy(true); try { await answer(n, yes); onDone?.(); } finally { setBusy(false); } };
  const icon = <Ic d={n.pend ? 'M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM12 7v5l3 2' : NOTE_IC.ask} size={18} />;
  const body = (<>
    {(n.amount || n.when) && <span className="nt-ask-meta">{n.amount && <em className="nt-ask-amt">{n.amount}</em>}{n.when && <em className="nt-ask-when"><Ic d="M5 5h14v15H5zM5 10h14M8 3v4M16 3v4" size={12} />{n.when}</em>}</span>}
    {n.sub && <small>{n.sub}</small>}
    <div className="nt-ask-btns">
      <button type="button" className="yes" disabled={busy} onClick={() => { go(true).catch(() => {}); }}><Ic d="M20 6 9 17l-5-5" size={15} />{n.pend ? L('Já paguei') : L('Sim, já foi')}</button>
      <button type="button" className="no" disabled={busy} onClick={() => { go(false).catch(() => {}); }}>{n.pend ? L('Lembrar amanhã') : L('Ainda não')}</button>
    </div>
  </>);
  if (!toast) return <NoteExpand className={n.pend ? 'pend' : ''} icon={icon} title={n.text} chip={n.amount}><div className="nt-ask-body">{body}</div></NoteExpand>;
  return (
    <div className={'nt-ask in-toast' + (n.pend ? ' pend' : '')}>
      <span className="nt-ask-ic">{icon}</span>
      <div className="nt-ask-body"><b>{n.text}</b>{body}</div>
    </div>
  );
}

/** Aviso que desliza do topo quando chega uma notificação nova; fica uns segundos (mais, se precisar de resposta) e volta a subir.
 *  Parar o rato/dedo em cima segura-o. Cada notificação aparece assim uma vez por sessão (as perguntas, cada vez que voltam). */
export function NoteToasts() {
  const notes = useNotifications(), navigate = useNavigate();
  const [cur, setCur] = useState<Note | null>(null), [leaving, setLeaving] = useState(false), [hold, setHold] = useState(false);
  const seen = useRef<Set<string>>(new Set((() => { try { return JSON.parse(sessionStorage.getItem('wallet.toasted') || '[]') as string[]; } catch { return []; } })()));
  // um de cada vez: o próximo aviso só aparece quando é a vez dele na fila dos pop-ups (e depois de o anterior sair)
  const st0 = loadNoteState(), next = cur ? null : notes.find((n) => !n.invite && !st0.read[n.id] && !seen.current.has(n.id)) ?? null;
  const turn = usePopSlot('notes', !!cur || !!next, next?.kind === 'ask' || next?.alert?.priority === 1 ? 2 : 4);
  useEffect(() => {
    if (cur || !next || !turn) return;
    const id = setTimeout(() => { seen.current.add(next.id); try { sessionStorage.setItem('wallet.toasted', JSON.stringify([...seen.current])); } catch { /* */ } setLeaving(false); setCur(next); }, 900);
    return () => clearTimeout(id);
  }, [next?.id, cur, turn]); // eslint-disable-line react-hooks/exhaustive-deps
  // Admin > Testes: mostra já um aviso de exemplo
  useEffect(() => { const on = (e: Event) => { setLeaving(false); setHold(false); setCur((e as CustomEvent<Note>).detail); }; window.addEventListener('wallet:test-toast', on); return () => window.removeEventListener('wallet:test-toast', on); }, []);
  // tempo no ecrã conforme o tipo: perguntas e sugestões mais tempo, avisos simples o tempo de os ler
  const ms = !cur ? 0 : popDuration(cur.kind === 'ask' ? (cur.boost ? 'boost' : 'ask') : cur.alert ? (cur.alert.priority === 1 ? 'alert1' : cur.alert.priority === 2 ? 'alert2' : 'alert3') : cur.kind === 'challenge' ? 'challenge' : 'info', cur.text + ' ' + (cur.sub ?? ''));
  useEffect(() => {
    if (!cur || hold) return;
    const id = setTimeout(() => setLeaving(true), ms);
    return () => clearTimeout(id);
  }, [cur, hold, ms]);
  useEffect(() => { if (!leaving) return; const id = setTimeout(() => setCur(null), 380); return () => clearTimeout(id); }, [leaving]);
  // abriu-se uma janela (guia, formulário…): o aviso sai para não ficar por cima; continua no sino
  useEffect(() => { if (!cur || leaving) return; const id = setInterval(() => { if (modalOpen()) setLeaving(true); }, 700); return () => clearInterval(id); }, [cur, leaving]);
  if (!cur) return null;
  const close = () => setLeaving(true);
  return createPortal(
    <div className={'ntt' + (leaving ? ' out' : '') + (hold ? ' hold' : '')} role="status" aria-live="polite" onMouseEnter={() => setHold(true)} onMouseLeave={() => setHold(false)} onTouchStart={() => setHold(true)} style={{ '--ms': ms + 'ms' } as CSSProperties}>
      {cur.kind === 'ask' ? <AskCard n={cur} toast onDone={() => { markRead([cur.id]); close(); }} />
        : <button type="button" className="ntt-main" onClick={() => { markRead([cur.id]); close(); navigate(cur.to); }}>
          <span className="ntt-ic"><Ic d={cur.alert ? alertIc(cur.alert) : NOTE_IC[cur.kind]} size={18} /></span><span className="ntt-txt">{cur.text}</span><Ic d="M9 6l6 6-6 6" size={16} />
        </button>}
      <button type="button" className="ntt-x" onClick={close} aria-label={L('Fechar')}><Ic d="M6 6l12 12M18 6 6 18" size={14} /></button>
      <i className="ntt-bar" aria-hidden="true" />
    </div>, document.body);
}

export function AccountBar() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const auth = useAuth();
  const isAdmin = useIsAdmin();
  const { plan } = usePlan();
  const [open, setOpen] = useState<null | 'menu'>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(null); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const meta = (auth.user?.user_metadata ?? {}) as { name?: string; full_name?: string };
  const email = auth.user?.email ?? '';
  const name = meta.full_name || meta.name || (email ? email.split('@')[0] : t('acct.guest'));
  const masked = email ? '•••••@' + email.split('@')[1] : t('settings2.localMode');
  const [switcher, setSwitcher] = useState(false);
  const go = (to: string) => { setOpen(null); navigate(to); };
  useEffect(() => { if (open) window.dispatchEvent(new CustomEvent('wallet:pop', { detail: 'acct' })); }, [open]);
  useEffect(() => { const on = (e: Event) => { if ((e as CustomEvent).detail !== 'acct') setOpen(null); }; window.addEventListener('wallet:pop', on); return () => window.removeEventListener('wallet:pop', on); }, []);
  const planName = t('plus.plan_' + activePlan());

  return (
    <div className="ab" ref={ref}>
      <AccountSwitcher open={switcher} onClose={() => setSwitcher(false)} />
      <button type="button" className="ab-chip" onClick={() => setOpen(open === 'menu' ? null : 'menu')} aria-haspopup="menu" aria-expanded={open === 'menu'}>
        <UserAvatar user={auth.user} name={name} />
        <span className="ab-who"><small className="ab-hello">{t('acct.hello')}</small><b className="ab-full">{name}</b><b className="ab-first">{name.split(' ')[0]}!</b><small className="ab-mail">{masked}</small></span>
      </button>
      <NotificationBell />

      {open === 'menu' && (
        <div className="ab-pop" role="menu">
          <div className="ab-head">
            <UserAvatar user={auth.user} name={name} />
            <div><b>{name}</b><small>{email || t('settings2.localMode')}</small></div>
            {auth.user && <span className={'ab-plan' + (plan === 'free' ? '' : ' paid')}>{planName}</span>}
          </div>
          {/* Sem conta: "Entrar ou criar conta" é a primeira opção */}
          {!auth.user && <button type="button" role="menuitem" className="ab-item accent" onClick={() => { setOpen(null); openLogin(); }}><Ic d={ITEMS.in} />{t('acct.signIn')}</button>}
          {auth.user && <button type="button" role="menuitem" className="ab-item accent" onClick={() => go('/plus')}><Ic d={ITEMS.plan} />{plan === 'free' ? t('acct.upgrade') : t('acct.myPlan')}</button>}
          <button type="button" role="menuitem" className="ab-item" onClick={() => go('/definicoes?tab=data')}><Ic d={ITEMS.backup} />{t('acct.backup')}</button>
          {isAdmin && <button type="button" role="menuitem" className="ab-item" onClick={() => { setOpen(null); if (isUnlocked()) navigate('/admin'); else window.dispatchEvent(new Event(ADMIN_LOGIN_EVENT)); }}><Ic d={ITEMS.admin} />{t('admin.title')}</button>}
          {auth.configured && auth.user && <button type="button" role="menuitem" className="ab-item" onClick={() => { setOpen(null); setSwitcher(true); }} data-testid="switch-account"><Ic d={ITEMS.swap} />{t('switcher.menu')}</button>}
          <hr />
          {auth.user && <button type="button" role="menuitem" className="ab-item danger" onClick={async () => { setOpen(null); await signOut().catch(() => {}); }}><Ic d={ITEMS.out} />{t('acct.signOut')}</button>}
        </div>
      )}
    </div>
  );
}
