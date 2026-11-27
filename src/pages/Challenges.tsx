// Desafios: nível e recompensas no topo, desafios a decorrer e o catálogo por temas. Tudo medido sozinho.
import { useEffect, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { formatMoney } from '../core/money';
import { loadSettings } from '../core/settings';
import { appConfirm } from '../ui/confirm';
import { Ic, PageHead } from '../ui/fx';
import { L } from '../i18n/phrases';
import { guiding } from '../ui/Guide';
import { ChallengeBuilder } from './ChallengeBuilder';
import { runChallengeActions, type ChActions } from '../core/challengeLinks';
import { db } from '../db/app-db';
import { useTranslation } from 'react-i18next';
import { catLabel } from '../ui/fx';
import {
  CH_DEFS, CH_EVENT, CH_LEVELS, CH_THEMES, addDays, dayDiff, defOf, isoDay, loadChData, loadRuns, measure, needLevel, progress, saveRuns, treatPct, winPoints,
  type ChCustom, type ChData, type ChLink, type ChDef, type ChPhaseState, type ChProgress, type ChRun, type ChTheme,
} from '../core/challenges';

const INTRO = 'wallet.chIntro', SEEN = 'wallet.chPhaseSeen.';
const fill = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');

/** Caminho das fases de um desafio à medida: feitas ✓, a atual a pulsar e as próximas fechadas. */
function PhasePath({ r, ph, money, lang, today }: { r: ChRun; ph: ChPhaseState; money: (c: number) => string; lang: string; today: string }) {
  const c = r.custom!, n = c.phases.length, cur = c.phases[Math.min(ph.i, n - 1)], all = ph.passed >= n;
  const daysLeft = Math.max(0, dayDiff(today, ph.end) + 1), ratio = c.mode === 'save' ? Math.min(1, ph.spent / Math.max(1, ph.cap)) : ph.cap > 0 ? Math.min(1, ph.spent / ph.cap) : ph.spent > 0 ? 1 : 0;
  return (<div className="chl-path">
    <ol className="nodes">{c.phases.map((p, i) => <li key={i} className={i < ph.passed ? 'done' : i === ph.i && !all ? 'now' : 'next'} style={{ '--i': i } as CSSProperties} title={`${L('Fase')} ${i + 1} · ${L(p.name)}`}><span>{i < ph.passed ? '✓' : i === ph.i && !all ? p.emoji : '🔒'}</span></li>)}</ol>
    {!all && <div className={'chl-phase' + (ph.over ? ' over' : '')}>
      <div className="h"><b>{L('Fase')} {ph.i + 1} · {cur.emoji} {L(cur.name)}</b><small>{ph.attempt > 0 && `${L('tentativa')} ${ph.attempt + 1} · `}{daysLeft === 1 ? L('último dia') : `${daysLeft} ${L('dias')}`}</small></div>
      <div className={'chl-bar' + (c.mode === 'reduce' ? ' spend' : '')}><i style={{ width: `${Math.max(3, Math.round(ratio * 100))}%` }} /></div>
      <small className="m">{c.mode === 'reduce'
        ? (ph.over ? <>{L('Passaste o limite desta fase. Ela recomeça a')} {new Date(ph.end + 'T12:00:00').toLocaleDateString(lang, { day: 'numeric', month: 'short' })}, {L('sem castigo')} 💪</>
          : <>{L('Gastaste')} <b>{money(ph.spent)}</b> {L('de')} {money(ph.cap)} · {L('ainda podes')} <b className="ok">{money(Math.max(0, ph.cap - ph.spent))}</b></>)
        : <>{L('Já juntaste')} <b>{money(ph.spent)}</b> {L('de')} {money(ph.cap)} · {L('faltam')} <b className="ok">{money(Math.max(0, ph.cap - ph.spent))}</b></>}</small>
    </div>}
  </div>);
}

/** Festa de fase concluída: confetes, pontos e o que vem a seguir. */
function LinkChip({ l }: { l: ChLink }) {
  const navigate = useNavigate();
  const to = ({ goal: '/metas', budget: '/orcamentos', savings: '/contas', debt: '/contas' } as const)[l.kind];
  const ic = l.kind === 'goal' ? '🏁' : l.kind === 'budget' ? '🎯' : l.kind === 'savings' ? '🐷' : '💳';
  const what = l.kind === 'goal' ? L('Meta') : l.kind === 'budget' ? L('Limite') : l.kind === 'savings' ? L('Conta poupança') : L('Dívida');
  return <button type="button" className="chl-link" onClick={() => navigate(to)}>{ic} <span>{what}:</span> <b>{l.name}</b><Ic d="M5 12h14M13 6l6 6-6 6" size={12} /></button>;
}

function PhaseParty({ emoji, title, sub, pts, list, onClose }: { emoji: string; title: string; sub: string; pts: number; list?: string[]; onClose: () => void }) {
  useEffect(() => { const id = setTimeout(onClose, 7000); return () => clearTimeout(id); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (<div className="chl-party" role="dialog" aria-label={title} onClick={onClose}>
    <div className="conf" aria-hidden="true">{Array.from({ length: 24 }, (_, i) => <i key={i} style={{ '--i': i } as CSSProperties} />)}</div>
    <div className="card"><span className="emo">{emoji}</span><b>{title}</b>{pts > 0 && <em>+{pts} {L('pontos')}</em>}<p>{sub}</p>{list && list.length > 0 && <ul className="made">{list.map((x, i) => <li key={x} style={{ '--i': i } as CSSProperties}>✓ {x}</li>)}</ul>}<button type="button" onClick={onClose}>{L('Boa!')} 🎉</button></div>
  </div>);
}
/** Explicação curta (3 passos) na primeira vez que se abre a página. Passa sozinha de passo em passo; tocar num passo salta para ele. */
function ChIntro({ onClose }: { onClose: () => void }) {
  const STEPS = [
    { emo: '🎯', t: L('Escolhe um desafio'), d: L('Pequeno e à tua medida: uma semana sem comida de fora, guardar 50 €…') },
    { emo: '📈', t: L('A app mede sozinha'), d: L('Vê os teus movimentos e mostra o progresso. Se escorregares, os escudos 🛡️ apagam o deslize.') },
    { emo: '🎁', t: L('Ganha recompensas'), d: L('Pontos para subir de nível, desafios novos e mimos: uma parte do que poupaste para gastar sem culpa.') },
  ];
  const [i, setI] = useState(0);
  useEffect(() => { if (i >= STEPS.length - 1) return; const id = setTimeout(() => setI(i + 1), 3800); return () => clearTimeout(id); }, [i]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section className="mv-card chl-introcard" role="note">
      <header><b>{L('Como funcionam os desafios')}</b><button type="button" onClick={onClose} aria-label={L('Fechar')}><Ic d="M6 6l12 12M18 6 6 18" size={14} /></button></header>
      <ol>{STEPS.map((x, n) => <li key={n} className={n === i ? 'on' : n < i ? 'past' : ''} style={{ '--i': n } as CSSProperties}><button type="button" onClick={() => setI(n)}><span className="emo">{x.emo}</span><span className="num">{n + 1}</span><b>{x.t}</b><small>{x.d}</small></button></li>)}</ol>
      <button type="button" className="chl-introgo" onClick={onClose}>{i < STEPS.length - 1 ? L('Já percebi') : L('Vamos a isso')} 🚀</button>
    </section>
  );
}

const useMoney = () => { const st = loadSettings(); return (c: number) => formatMoney(c, st.currency, st.language); };

/** Dados e corridas, sempre atualizados (registar um movimento ou mudar um desafio recalcula tudo). */
function useChallenges() {
  const [runs, setRuns] = useState<ChRun[]>(loadRuns), [data, setData] = useState<ChData | null>(null);
  useEffect(() => {
    const go = () => { loadChData().then(setData).catch(() => {}); };
    const re = () => setRuns(loadRuns());
    go(); window.addEventListener('wallet:tx-saved', go); window.addEventListener(CH_EVENT, re);
    return () => { window.removeEventListener('wallet:tx-saved', go); window.removeEventListener(CH_EVENT, re); };
  }, []);
  const upd = (r: ChRun[]) => { setRuns(r); saveRuns(r); };
  return { runs, data, upd };
}

function Progress({ p, money }: { p: ChProgress; money: (c: number) => string }) {
  const cur = CH_LEVELS[p.level], next = CH_LEVELS[p.level + 1];
  const ratio = next ? (p.xp - cur.at) / (next.at - cur.at) : 1;
  const [road, setRoad] = useState(false);
  return (
    <section className="mv-card chl-prog">
      <div className="chl-prog-top">
        <span className="chl-prog-lv" key={p.level}>{cur.emoji}</span>
        <div className="chl-prog-t"><small>{L('Nível')} {p.level + 1}</small><b>{L(cur.name)}</b>
          <div className="chl-prog-bar"><i style={{ width: `${Math.max(3, Math.round(ratio * 100))}%` }} /></div>
          <small>{next ? <>{next.at - p.xp} {L('pontos para')} {next.emoji} {L(next.name)} · {L(next.gift)}</> : L('Chegaste ao topo. Os mimos ficam nos 30%.')}</small></div>
        <span className="chl-prog-xp"><b>{p.xp}</b><small>{L('pontos')}</small></span>
      </div>
      <div className="chl-prog-chips">
        <span><em>🛡️</em>{p.shields} {p.shields === 1 ? L('escudo ativo') : L('escudos ativos')}</span>
        <span><em>🎁</em>{L('Mimos de')} {treatPct(p.level)}%</span>
        {p.saved > 0 && <span className="pos"><em>💚</em>{L('Já poupaste')} {money(p.saved)}</span>}
        <button type="button" onClick={() => setRoad(!road)} aria-expanded={road}>{road ? L('Esconder o caminho') : L('Ver o caminho')}<Ic d={road ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'} size={13} /></button>
      </div>
      {road && <ol className="chl-road">{CH_LEVELS.map((l, i) => <li key={l.name} className={i < p.level ? 'past' : i === p.level ? 'now' : ''} style={{ '--i': i } as CSSProperties}><span>{i <= p.level ? l.emoji : '🔒'}</span><b>{L(l.name)}</b><small>{L(l.gift)}</small><em>{l.at} {L('pts')}</em></li>)}</ol>}
      {p.treats.length > 0 && <div className="chl-treats">{p.treats.map((x, i) => { const left = Math.max(0, x.cents - x.used); return (
        <div key={x.run} className={'chl-treat' + (left === 0 ? ' gone' : '')} style={{ '--i': i } as CSSProperties}>
          <span className="emo">🎁</span>
          <div><b>{left > 0 ? <>{L('Podes gastar')} {money(left)} {L('em')} {L(x.what)}</> : L('Mimo aproveitado!')}</b>
            <small>{left > 0 ? <>{L('Sem culpa e sem sair do plano: é uma parte do que poupaste no desafio')} {x.emoji} · {L('até')} {new Date(x.until + 'T12:00:00').toLocaleDateString(loadSettings().language, { day: 'numeric', month: 'short' })}</> : L('Usaste o mimo todo. Bom proveito! 🎉')}</small>
            <div className="chl-bar sm"><i style={{ width: `${Math.round((x.used / Math.max(1, x.cents)) * 100)}%` }} /></div></div>
        </div>); })}</div>}
    </section>
  );
}

export default function Challenges() {
  const { t } = useTranslation();
  const { runs, data, upd } = useChallenges();
  const [theme, setTheme] = useState<ChTheme>('spend'), [pick, setPick] = useState<ChDef | null>(null), [len, setLen] = useState(7), [burst, setBurst] = useState<string | null>(null);
  const st = loadSettings(), money = useMoney(), today = isoDay(new Date());
  const active = runs.filter((r) => !r.ended);
  const p = data ? progress(runs, data, today) : null, lv = p?.level ?? 0;
  const [pickLink, setPickLink] = useState('new');
  const start = async (d: ChDef, days: number) => {
    let link: ChLink | undefined, made: string[] = [];
    const opt = linkOptions(d).find((o) => o.key === pickLink);
    if (opt) link = opt.link;
    else if (d.kind === 'save') ({ link, made } = await runChallengeActions({ goal: { name: L(d.title), target: d.amount!, end: addDays(today, days - 1) } }, undefined, today, money, L));
    else if (d.kind === 'noCat') { // se já há limite nalguma destas categorias, o desafio fica ligado a ele
      const n = new Date(), ids = new Set((data?.cats ?? []).filter((c) => d.keys!.includes(c.nameKey ?? '')).map((c) => c.id));
      const b = (await db.budgets.toArray()).find((x) => x.deletedAt === null && ids.has(x.categoryId) && x.year === n.getFullYear() && x.month === n.getMonth() + 1);
      const c = b && data?.cats.find((x) => x.id === b.categoryId); if (b && c) link = { kind: 'budget', id: b.categoryId, name: catLabel(t, c) };
    }
    const r: ChRun = { id: Math.random().toString(36).slice(2, 9), def: d.id, start: today, startedAt: new Date().toISOString(), days, paused: null, pausedDays: 0, ticks: [], link, made };
    upd([r, ...runs]); setPick(null); setPickLink('new'); setBurst(r.id); setTimeout(() => setBurst(null), 1400);
    if (made.length) setParty({ emoji: d.emoji, pts: 0, title: L('Desafio começado!'), sub: L('A app também tratou disto por ti:'), list: made });
  };
  /** O que se pode ligar a um desafio do catálogo. */
  const linkOptions = (d: ChDef): Array<{ key: string; link: ChLink; label: string }> => {
    if (!data) return [];
    if (d.kind === 'save') return [...data.goals.filter((g) => g.currentCents < g.targetCents).map((g) => ({ key: 'goal:' + g.id, link: { kind: 'goal' as const, id: g.id, name: g.name }, label: `🏁 ${g.name}` })),
      ...data.accs.filter((a) => a.type === 'savings').map((a) => ({ key: 'savings:' + a.id, link: { kind: 'savings' as const, id: a.id, name: a.name }, label: `🐷 ${a.name}` }))];
    if (d.id === 'debt10') return data.accs.filter((a) => a.type === 'debt').map((a) => ({ key: 'debt:' + a.id, link: { kind: 'debt' as const, id: a.id, name: a.name }, label: `💳 ${a.name}` }));
    return [];
  };
  const togglePause = (r: ChRun) => upd(runs.map((x) => x.id !== r.id ? x : x.paused ? { ...x, pausedDays: x.pausedDays + dayDiff(x.paused, today), paused: null } : { ...x, paused: today }));
  const tick = (r: ChRun, n: number) => upd(runs.map((x) => x.id !== r.id ? x : { ...x, ticks: x.ticks.includes(n) ? x.ticks.filter((t) => t !== n) : [...x.ticks, n] }));
  const done = runs.filter((r) => r.ended === 'done').length;
  const [builder, setBuilder] = useState(false), [party, setParty] = useState<{ emoji: string; title: string; sub: string; pts: number; list?: string[] } | null>(null);
  const startCustom = async (c0: ChCustom, days: number, actions: ChActions, link0?: ChLink) => {
    const { link, made } = await runChallengeActions(actions, link0, today, money, L);
    const c: ChCustom = { ...c0, link, made };
    const r: ChRun = { id: Math.random().toString(36).slice(2, 9), def: 'custom', start: today, startedAt: new Date().toISOString(), days, paused: null, pausedDays: 0, ticks: [], custom: c };
    upd([r, ...loadRuns()]); setBuilder(false); setBurst(r.id); setTimeout(() => setBurst(null), 1400); try { localStorage.setItem(SEEN + r.id, '0'); } catch { /* */ }
    setParty({ emoji: c.emoji, pts: 0, title: L('Desafio começado!'), sub: made.length ? L('A app também tratou disto por ti:') : link ? fill(L('Ligado a {x}. Tudo o que fizeres lá conta para o desafio.'), { x: link.name }) : L('Boa sorte! Vais ver o progresso aqui.'), list: made });
  };
  // passou de fase desde a última visita? festa (uma vez por fase)
  useEffect(() => {
    if (!data || party) return;
    for (const r of runs.filter((x) => x.custom && !x.ended)) {
      const m = measure(r, defOf(r)!, data, today), seen = Number(localStorage.getItem(SEEN + r.id) ?? '0');
      if (m.ph && m.ph.passed > seen) {
        try { localStorage.setItem(SEEN + r.id, String(m.ph.passed)); } catch { /* */ }
        const c = r.custom!, k = m.ph.passed, done = k >= c.phases.length;
        setParty({ emoji: done ? '🏆' : c.phases[k - 1].emoji, pts: 40, title: done ? fill(L('Cumpriste o desafio {n}!'), { n: c.label }) : fill(L('Fase {n} concluída!'), { n: String(k) }),
          sub: done ? L('Todas as fases cumpridas. Vem receber os teus pontos e o mimo.') : fill(L('Desbloqueaste a fase {p}. Continua assim!'), { p: `${c.phases[k].emoji} ${L(c.phases[k].name)}` }) });
        break;
      }
    }
  }, [data, runs]); // eslint-disable-line react-hooks/exhaustive-deps
  const [intro, setIntro] = useState(() => { try { if (guiding()) { localStorage.setItem(INTRO, '1'); return false; } return !localStorage.getItem(INTRO); } catch { return false; } });
  const closeIntro = () => { setIntro(false); try { localStorage.setItem(INTRO, '1'); } catch { /* */ } };

  return (
    <div className="fx-page chl-page">
      <PageHead title={L('Desafios')} />
      {intro && <ChIntro onClose={closeIntro} />}
      {!intro && <p className="chl-intro">{L('Pequenos desafios que se medem sozinhos. Ganhas pontos, sobes de nível e desbloqueias recompensas. Podes pausar ou recomeçar quando quiseres, sem castigo.')}</p>}
      {p && <Progress p={p} money={money} />}

      {active.length > 0 && <><h3 className="chl-h">{L('A decorrer')}</h3><div className="chl-active">{active.map((r, i) => {
        const d = defOf(r)!, m = data ? measure(r, d, data, today) : null;
        const won = !!m && m.ratio >= 1, sh = m ? (m.shields ?? 0) - (m.used ?? 0) : 0;
        return (
          <article key={r.id} className={'mv-card chl-run' + (r.paused ? ' paused' : '') + (won ? ' won' : '') + (burst === r.id ? ' burst' : '')} style={{ '--i': i } as CSSProperties}>
            <div className="chl-run-top"><span className="chl-run-emo">{won ? '🎉' : d.emoji}</span>
              <div><b>{r.custom ? d.title : L(d.title)}</b><small>{r.paused ? L('Em pausa') : won ? L('Conseguiste!') : `${L('Até')} ${new Date((m?.end ?? today) + 'T12:00:00').toLocaleDateString(st.language, { day: 'numeric', month: 'short' })}`}</small></div>
              {sh > 0 && <span className="chl-run-shield" title={L('Escudo: apaga um deslize')}>🛡️×{sh}</span>}
              {m && m.saved > 0 && <span className="chl-run-saved">+{money(m.saved)}</span>}</div>
            {(r.custom?.link ?? r.link) && <LinkChip l={(r.custom?.link ?? r.link)!} />}
            {r.custom && m?.ph && <PhasePath r={r} ph={m.ph} money={money} lang={st.language} today={today} />}
            {!r.custom && m && <div className="chl-bar"><i style={{ width: `${Math.round(m.ratio * 100)}%` }} /></div>}
            {!r.custom && m && <p className="chl-run-meta">{m.money ? `${money(m.done)} ${L('de')} ${money(m.of)}` : `${m.done} ${L('de')} ${m.of}`}
              {d.kind === 'noCat' && <> · {m.slips ? (m.used ? `${m.used} ${m.used === 1 ? L('deslize apagado por um escudo') : L('deslizes apagados por escudos')} 🛡️` : `${m.slips} ${m.slips === 1 ? L('deslize') : L('deslizes')} · ${L('sem problema, continua')}`) : L('Sem deslizes até agora')}</>}
              {d.kind === 'logDaily' && <> {L('dias com registos')}</>}</p>}
            {(d.kind === 'week52' || d.kind === 'week52r') && <div className="chl-weeks">{Array.from({ length: 52 }, (_, w) => w + 1).map((w) => <button key={w} type="button" className={r.ticks.includes(w) ? 'on' : ''} title={`${L('Semana')} ${w}: ${money((d.kind === 'week52' ? w : 53 - w) * 100)}`} onClick={() => tick(r, w)}>{d.kind === 'week52' ? w : 53 - w}</button>)}</div>}
            {d.kind === 'check' && <div className="chl-steps">{d.steps!.map((s, n) => <button key={s} type="button" className={r.ticks.includes(n) ? 'on' : ''} onClick={() => tick(r, n)}><span>{r.ticks.includes(n) ? '✓' : n + 1}</span>{L(s)}</button>)}</div>}
            <div className="chl-run-acts">
              {won && <button type="button" className="win" onClick={() => upd(runs.map((x) => x.id === r.id ? { ...x, ended: 'done', endedAt: today } : x))}>🏆 {L('Receber')} +{winPoints(d, r.days)} {L('pontos')}</button>}
              {!won && <button type="button" onClick={() => togglePause(r)}>{r.paused ? <><Ic d="M8 5v14l11-7z" size={13} />{L('Retomar')}</> : <><Ic d="M8 5v14M16 5v14" size={13} />{L('Pausar')}</>}</button>}
              {!won && <button type="button" onClick={() => upd(runs.map((x) => x.id === r.id ? { ...x, start: today, startedAt: new Date().toISOString(), paused: null, pausedDays: 0, ticks: d.kind === 'week52' || d.kind === 'week52r' ? x.ticks : [] } : x))}><Ic d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5" size={13} />{L('Recomeçar')}</button>}
              {!won && <button type="button" className="quiet" onClick={async () => { if (await appConfirm(L('Terminar este desafio? Não perdes nada do que já poupaste.'), { ok: L('Terminar') })) upd(runs.map((x) => x.id === r.id ? { ...x, ended: 'quit', endedAt: today } : x)); }}>{L('Terminar')}</button>}
            </div>
          </article>
        );
      })}</div></>}

      <h3 className="chl-h">{active.length ? L('Começar outro') : L('Escolhe um desafio')}{done > 0 && <small>{done} {done === 1 ? L('cumprido') : L('cumpridos')} 🏅</small>}</h3>
      <button type="button" className="chl-make" onClick={() => setBuilder(true)}><span className="ic">✨</span><span className="t"><b>{L('Criar desafio à medida')}</b><small>{L('Diz o que queres reduzir ou juntar e a app monta um plano em fases para ti.')}</small></span><span className="go">{L('Criar')}<Ic d="M12 5v14M5 12h14" size={14} /></span></button>
      <div className="chl-themes" role="tablist">{CH_THEMES.map((t) => <button key={t.id} type="button" role="tab" aria-selected={theme === t.id} className={theme === t.id ? 'on' : ''} onClick={() => setTheme(t.id)}><span>{t.emoji}</span>{L(t.label)}</button>)}</div>
      <div className="chl-grid" key={theme}>{CH_DEFS.filter((x) => x.theme === theme).map((x, i) => { const need = needLevel(x, x.days[0]), lock = need > lv; return (
        <button key={x.id} type="button" className={'chl-def' + (lock ? ' locked' : '')} style={{ '--i': i } as CSSProperties} aria-disabled={lock} onClick={() => { if (lock) return; setPick(x); setLen(x.days[0]); setPickLink(x.id === 'debt10' ? (linkOptions(x)[0]?.key ?? 'new') : 'new'); }}>
          {lock && <span className="chl-def-lock">🔒 {L('Nível')} {need + 1} · {CH_LEVELS[need].emoji} {L(CH_LEVELS[need].name)}</span>}
          <span className="chl-def-emo">{x.emoji}</span><b>{L(x.title)}</b><small>{L(x.text)}</small>
          <span className="chl-def-go">{x.days.length > 1 ? `${x.days.join(' · ')} ${L('dias')}` : x.days[0] >= 300 ? L('1 ano') : `${x.days[0]} ${L('dias')}`}<Ic d="M5 12h14M13 6l6 6-6 6" size={13} /></span>
        </button>); })}</div>
      {builder && <ChallengeBuilder data={data} onClose={() => setBuilder(false)} onStart={startCustom} />}
      {party && <PhaseParty {...party} onClose={() => setParty(null)} />}

      {pick && <div className="chl-pick" role="dialog" aria-label={L(pick.title)} onClick={(e) => { if (e.target === e.currentTarget) setPick(null); }}>
        <div className="chl-pick-card"><span className="chl-pick-emo">{pick.emoji}</span><b>{L(pick.title)}</b><p>{L(pick.text)}</p>
          {pick.days.length > 1 && <div className="chl-pick-len">{pick.days.map((n) => { const lock = needLevel(pick, n) > lv; return <button key={n} type="button" disabled={lock} title={lock ? `${L('Desbloqueia no nível')} ${needLevel(pick, n) + 1}` : undefined} className={(len === n ? 'on' : '') + (lock ? ' locked' : '')} onClick={() => setLen(n)}>{lock && '🔒 '}{n} {L('dias')}</button>; })}</div>}
          {(pick.kind === 'save' || pick.id === 'debt10') && <div className="chl-pick-link"><small>{pick.kind === 'save' ? L('Onde vais juntar?') : L('Que dívida?')}</small>
            <div>{pick.kind === 'save' && <button type="button" className={pickLink === 'new' ? 'on' : ''} onClick={() => setPickLink('new')}>✨ {L('Criar meta nova')}</button>}
              {linkOptions(pick).map((o) => <button key={o.key} type="button" className={pickLink === o.key ? 'on' : ''} onClick={() => setPickLink(o.key)}>{o.label}</button>)}
              {pick.id === 'debt10' && !linkOptions(pick).length && <span className="none">{L('Ainda não tens dívidas registadas. Podes criar uma num desafio à medida.')}</span>}</div></div>}
          <p className="chl-pick-win">{L('Ao cumprir ganhas')} <b>+{winPoints(pick, len)} {L('pontos')}</b>{pick.kind === 'noCat' && <> {L('e um mimo de')} <b>{treatPct(lv)}%</b> {L('do que poupares, para gastar sem culpa')} 🎁</>}</p>
          <button type="button" className="chl-go" onClick={() => start(pick, len)}>{L('Começar desafio')} 🚀</button>
          <button type="button" className="chl-cancel" onClick={() => setPick(null)}>{L('Agora não')}</button>
        </div>
      </div>}
    </div>
  );
}

/** Linha compacta nas Metas: nível e desafios a decorrer; leva à página Desafios. */
export function ChallengesRow() {
  const { runs, data } = useChallenges(), navigate = useNavigate();
  const p = data ? progress(runs, data, isoDay(new Date())) : null;
  if (!p) return null;
  const lvl = CH_LEVELS[p.level];
  return (
    <button type="button" className="crl-row chl-row" onClick={() => navigate('/desafios')}>
      <span className="ic">{p.active ? '🏆' : lvl.emoji}</span>
      <span className="t"><b>{L('Desafios')}</b><small>{L('Nível')} {p.level + 1} · {L(lvl.name)} · {p.active ? `${p.active} ${p.active === 1 ? L('desafio a decorrer') : L('desafios a decorrer')}` : L('pequenos desafios que dão pontos e mimos')}</small></span>
      <span className="go">{p.active ? L('Ver') : L('Começar')}<Ic d="M5 12h14M13 6l6 6-6 6" size={14} /></span>
    </button>
  );
}
