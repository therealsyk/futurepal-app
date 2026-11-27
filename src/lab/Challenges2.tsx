// LABORATÓRIO (só na preview): Desafios 2.0 — catálogo por temas, medição automática, pausa/recomeço sem castigo e impacto em €.
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { db } from '../db/app-db';
import type { Category, Transaction, Transfer, Account, Goal } from '../db/database';
import { formatMoney } from '../core/money';
import { loadSettings } from '../core/settings';
import { appConfirm } from '../ui/confirm';
import { Ic } from '../ui/fx';
import { L } from '../i18n/phrases';

const T = L; // protótipo: textos só em português até ser aprovado
type Kind = 'noCat' | 'logDaily' | 'save' | 'week52' | 'week52r' | 'check';
type Theme = 'save' | 'spend' | 'org' | 'debt';
interface Def { id: string; theme: Theme; emoji: string; title: string; text: string; kind: Kind; days: number[]; keys?: string[]; amount?: number; steps?: string[] }
const DEFS: Def[] = [
  { id: 'save50', theme: 'save', emoji: '🐷', title: 'Guardar 50 €', text: 'Põe 50 € de lado numa poupança ou meta. Conta sozinho quando transferes.', kind: 'save', days: [14, 30], amount: 5000 },
  { id: 'save200', theme: 'save', emoji: '💰', title: 'Guardar 200 €', text: 'Um empurrão maior para o teu fundo de emergência.', kind: 'save', days: [30, 60], amount: 20000 },
  { id: 'w52', theme: 'save', emoji: '📅', title: '52 semanas', text: 'Na semana 1 guardas 1 €, na 2 guardas 2 €… No fim tens 1378 €.', kind: 'week52', days: [364] },
  { id: 'w52r', theme: 'save', emoji: '🔄', title: '52 semanas ao contrário', text: 'Começa com 52 € quando tens mais energia e vai descendo.', kind: 'week52r', days: [364] },
  { id: 'noDelivery', theme: 'spend', emoji: '🛵', title: 'Sem comida de fora', text: 'Nada de restaurantes nem entregas. Medido pelas tuas despesas.', kind: 'noCat', days: [7, 14, 30], keys: ['catFood'] },
  { id: 'noCoffee', theme: 'spend', emoji: '☕', title: 'Café em casa', text: 'Sem cafés nem pastelarias fora de casa.', kind: 'noCat', days: [7, 14, 30], keys: ['catCoffee'] },
  { id: 'noShop', theme: 'spend', emoji: '🛍️', title: 'Sem compras por impulso', text: 'Sem roupa nem compras não essenciais.', kind: 'noCat', days: [7, 14, 30], keys: ['catShopping', 'catClothes'] },
  { id: 'logDaily', theme: 'org', emoji: '✍️', title: 'Registar todos os dias', text: 'Regista pelo menos um movimento por dia. Ganhas o hábito em pouco tempo.', kind: 'logDaily', days: [7, 14, 30] },
  { id: 'subs', theme: 'org', emoji: '🔍', title: 'Rever subscrições', text: 'Uma lista rápida para cortar o que já não usas.', kind: 'check', days: [7], steps: ['Abrir Recorrentes', 'Marcar o que já não usas', 'Cancelar pelo menos uma', 'Registar quanto poupas por mês'] },
  { id: 'debt10', theme: 'debt', emoji: '⚡', title: 'Pagar 10% a mais', text: 'Este mês, paga 10% a mais numa dívida. Cada euro extra corta juros.', kind: 'check', days: [30], steps: ['Escolher a dívida', 'Ver no simulador quanto ganhas', 'Fazer o pagamento extra', 'Registar o pagamento'] },
];
const THEMES: Array<{ id: Theme; label: string; emoji: string }> = [{ id: 'save', label: 'Poupar', emoji: '🐷' }, { id: 'spend', label: 'Gastar menos', emoji: '✂️' }, { id: 'org', label: 'Organizar', emoji: '🗂️' }, { id: 'debt', label: 'Dívidas', emoji: '⚡' }];

interface Run { id: string; def: string; start: string; days: number; paused: string | null; pausedDays: number; ticks: number[]; ended?: 'done' | 'quit'; endedAt?: string }
const KEY = 'lab.challenges';
const loadRuns = (): Run[] => { try { return JSON.parse(localStorage.getItem(KEY) || '[]') as Run[]; } catch { return []; } };
const saveRuns = (r: Run[]) => { try { localStorage.setItem(KEY, JSON.stringify(r)); } catch { /* */ } };
const iso = (d: Date) => d.toLocaleDateString('sv-SE');
const addDays = (s: string, n: number) => { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return iso(d); };
const diff = (a: string, b: string) => Math.round((Date.parse(b + 'T12:00:00') - Date.parse(a + 'T12:00:00')) / 864e5);

interface Data { txs: Transaction[]; cats: Category[]; trs: Transfer[]; accs: Account[]; goals: Goal[] }
/** Mede um desafio: dias contados, progresso 0–1, e quanto se poupou (estimado). */
function measure(r: Run, def: Def, d: Data, today: string) {
  const elapsed = Math.max(0, Math.min(r.days, diff(r.start, r.endedAt ?? r.paused ?? today) + 1 - r.pausedDays));
  const end = addDays(r.start, r.days - 1 + r.pausedDays);
  const live = d.txs.filter((t) => t.deletedAt === null && t.date >= r.start && t.date <= (r.endedAt ?? today));
  if (def.kind === 'noCat') {
    const ids = new Set(d.cats.filter((c) => def.keys!.includes(c.nameKey ?? '')).map((c) => c.id));
    const slips = live.filter((t) => t.type === 'expense' && ids.has(t.categoryId));
    const slipDays = new Set(slips.map((t) => t.date)).size;
    const before = d.txs.filter((t) => t.deletedAt === null && t.type === 'expense' && ids.has(t.categoryId) && t.date < r.start && t.date >= addDays(r.start, -60)).reduce((a, t) => a + t.amountCents, 0) / 60;
    const shields = Math.floor(elapsed / 7), used = Math.min(shields, slipDays), clean = Math.max(0, elapsed - slipDays + used);
    return { shields, used, done: clean, of: r.days, ratio: clean / r.days, saved: Math.max(0, Math.round(before * elapsed - slips.reduce((a, t) => a + t.amountCents, 0))), note: slipDays ? (used ? `${used} ${used === 1 ? T('deslize apagado por um escudo') : T('deslizes apagados por escudos')} 🛡️` : `${slipDays} ${slipDays === 1 ? T('deslize') : T('deslizes')} · ${T('sem problema, continua')}`) : T('Sem deslizes até agora'), end };
  }
  if (def.kind === 'logDaily') {
    const days = new Set(live.map((t) => t.date)).size;
    return { done: Math.min(days, r.days), of: r.days, ratio: Math.min(1, days / r.days), saved: 0, note: `${days} ${T('de')} ${r.days} ${T('dias com registos')}`, end };
  }
  if (def.kind === 'save') {
    const sav = new Set(d.accs.filter((a) => a.type === 'savings').map((a) => a.id));
    const put = d.trs.filter((t) => t.deletedAt === null && t.date >= r.start && sav.has(t.toAccountId) && !sav.has(t.fromAccountId)).reduce((a, t) => a + t.amountCents, 0)
      + d.goals.reduce((a, g) => a + (g.contributions ?? []).filter((c) => c.date >= r.start).reduce((x, c) => x + Math.max(0, c.cents), 0), 0);
    return { done: Math.min(put, def.amount!), of: def.amount!, ratio: Math.min(1, put / def.amount!), saved: put, note: '', end, money: true };
  }
  if (def.kind === 'week52' || def.kind === 'week52r') {
    const total = r.ticks.reduce((a, w) => a + (def.kind === 'week52' ? w : 53 - w) * 100, 0);
    return { done: r.ticks.length, of: 52, ratio: r.ticks.length / 52, saved: total, note: '', end };
  }
  return { done: r.ticks.length, of: def.steps!.length, ratio: r.ticks.length / def.steps!.length, saved: 0, note: '', end };
}

// ── Progressão: pontos vêm do que se cumpre de facto (nada é guardado à parte, não há como "dessincronizar")
const LEVELS = [
  { at: 0, emoji: '🌱', name: 'Semente', gift: 'Desafios de 7 e 14 dias' },
  { at: 150, emoji: '🌿', name: 'Rebento', gift: 'Desafios de 30 dias e "Guardar 200 €"' },
  { at: 400, emoji: '🌳', name: 'Árvore', gift: 'Mimos maiores: 25% do que poupaste' },
  { at: 800, emoji: '🌲', name: 'Floresta', gift: 'Desafios de 1 ano: "52 semanas"' },
  { at: 1500, emoji: '🏔️', name: 'Lenda', gift: 'Mimos de 30% e o título de Lenda no perfil' },
];
const levelOf = (xp: number) => { let i = 0; LEVELS.forEach((l, n) => { if (xp >= l.at) i = n; }); return i; };
const treatPct = (lv: number) => (lv >= 4 ? 30 : lv >= 2 ? 25 : 20);
/** O que fica bloqueado até um nível: desafios longos e os de 1 ano. */
const needLevel = (d: Def, days: number) => (d.kind === 'week52' || d.kind === 'week52r' ? 3 : d.id === 'save200' || days >= 30 ? 1 : 0);
const TREAT_DAYS = 14;
interface Treat { run: string; emoji: string; title: string; cents: number; used: number; until: string; cat?: string }

function Progress({ xp, treats, money, shields }: { xp: number; treats: Treat[]; money: (c: number) => string; shields: number }) {
  const lv = levelOf(xp), cur = LEVELS[lv], next = LEVELS[lv + 1];
  const ratio = next ? (xp - cur.at) / (next.at - cur.at) : 1;
  const [road, setRoad] = useState(false);
  return (
    <div className="lab-prog">
      <div className="lab-prog-top">
        <span className="lab-prog-lv" key={lv}>{cur.emoji}</span>
        <div className="lab-prog-t"><small>{T('Nível')} {lv + 1}</small><b>{T(cur.name)}</b>
          <div className="lab-prog-bar"><i style={{ width: `${Math.max(3, Math.round(ratio * 100))}%` }} /></div>
          <small>{next ? <>{next.at - xp} {T('pontos para')} {next.emoji} {T(next.name)} · {T(next.gift)}</> : T('Chegaste ao topo. Os mimos ficam nos 30%.')}</small></div>
        <span className="lab-prog-xp"><b>{xp}</b><small>{T('pontos')}</small></span>
      </div>
      <div className="lab-prog-chips">
        <span><em>🛡️</em>{shields} {shields === 1 ? T('escudo ativo') : T('escudos ativos')}</span>
        <span><em>🎁</em>{T('Mimos de')} {treatPct(lv)}%</span>
        <button type="button" onClick={() => setRoad(!road)} aria-expanded={road}>{road ? T('Esconder o caminho') : T('Ver o caminho')}<Ic d={road ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'} size={13} /></button>
      </div>
      {road && <ol className="lab-road">{LEVELS.map((l, i) => <li key={l.name} className={i < lv ? 'past' : i === lv ? 'now' : ''} style={{ '--i': i } as CSSProperties}><span>{i <= lv ? l.emoji : '🔒'}</span><b>{T(l.name)}</b><small>{T(l.gift)}</small><em>{l.at} {T('pts')}</em></li>)}</ol>}
      {treats.length > 0 && <div className="lab-treats">{treats.map((x, i) => { const left = Math.max(0, x.cents - x.used); return (
        <div key={x.run} className={'lab-treat' + (left === 0 ? ' gone' : '')} style={{ '--i': i } as CSSProperties}>
          <span className="emo">🎁</span>
          <div><b>{left > 0 ? <>{T('Podes gastar')} {money(left)} {T('em')} {T(x.title)}</> : T('Mimo aproveitado!')}</b>
            <small>{left > 0 ? <>{T('Sem culpa e sem sair do plano: é uma parte do que poupaste no desafio')} {x.emoji} · {T('até')} {new Date(x.until + 'T12:00:00').toLocaleDateString(loadSettings().language, { day: 'numeric', month: 'short' })}</> : T('Usaste o mimo todo. Bom proveito! 🎉')}</small>
            <div className="lab-bar sm"><i style={{ width: `${Math.round((x.used / Math.max(1, x.cents)) * 100)}%` }} /></div></div>
        </div>); })}</div>}
    </div>
  );
}

export function Challenges2() {
  const [runs, setRuns] = useState<Run[]>(loadRuns), [theme, setTheme] = useState<Theme>('spend'), [data, setData] = useState<Data | null>(null);
  const [pick, setPick] = useState<Def | null>(null), [len, setLen] = useState(7), [burst, setBurst] = useState<string | null>(null);
  useEffect(() => {
    const go = () => { Promise.all([db.transactions.toArray(), db.categories.toArray(), db.transfers.toArray(), db.accounts.toArray(), db.goals.toArray()]).then(([txs, cats, trs, accs, goals]) => setData({ txs, cats, trs, accs, goals })).catch(() => {}); };
    go(); window.addEventListener('wallet:tx-saved', go); return () => window.removeEventListener('wallet:tx-saved', go);
  }, []);
  const upd = (r: Run[]) => { setRuns(r); saveRuns(r); };
  const st = loadSettings(), money = (c: number) => formatMoney(c, st.currency, st.language), today = iso(new Date());
  const active = runs.filter((r) => !r.ended);
  const def = (id: string) => DEFS.find((x) => x.id === id)!;
  const start = (d: Def, days: number) => { const r: Run = { id: Math.random().toString(36).slice(2, 9), def: d.id, start: today, days, paused: null, pausedDays: 0, ticks: [] }; upd([r, ...runs]); setPick(null); setBurst(r.id); setTimeout(() => setBurst(null), 1400); };
  const togglePause = (r: Run) => upd(runs.map((x) => x.id !== r.id ? x : x.paused ? { ...x, pausedDays: x.pausedDays + diff(x.paused, today), paused: null } : { ...x, paused: today }));
  const tick = (r: Run, n: number) => upd(runs.map((x) => x.id !== r.id ? x : { ...x, ticks: x.ticks.includes(n) ? x.ticks.filter((t) => t !== n) : [...x.ticks, n] }));
  const prog = useMemo(() => {
    if (!data) return { xp: 0, treats: [] as Treat[], shields: 0 };
    let xp = 0, shields = 0; const treats: Treat[] = [];
    for (const r of runs) {
      const d = def(r.def), m = measure(r, d, data, today) as ReturnType<typeof measure> & { shields?: number; used?: number };
      // 10 pontos por dia cumprido (máx. 30 por semana nos de 1 ano), 1 ponto por cada euro guardado, 20 por passo da lista; +50 ao terminar
      xp += d.kind === 'save' ? Math.round(m.done / 100) : d.kind === 'check' ? m.done * 20 : d.kind.startsWith('week52') ? m.done * 30 : m.done * 10;
      if (r.ended === 'done' || m.ratio >= 1) xp += 50;
      if (!r.ended) shields += Math.max(0, (m.shields ?? 0) - (m.used ?? 0));
      if (r.ended === 'done' && d.kind === 'noCat' && m.saved > 0 && r.endedAt && diff(r.endedAt, today) <= TREAT_DAYS) {
        const ids = new Set(data.cats.filter((c) => d.keys!.includes(c.nameKey ?? '')).map((c) => c.id));
        const used = data.txs.filter((t) => t.deletedAt === null && t.type === 'expense' && ids.has(t.categoryId) && t.date > r.endedAt!).reduce((a, t) => a + t.amountCents, 0);
        treats.push({ run: r.id, emoji: d.emoji, title: d.title.replace(/^Sem /, '').replace('Café em casa', 'cafés'), cents: 0, used, until: addDays(r.endedAt, TREAT_DAYS), saved: m.saved } as Treat & { saved: number });
      }
    }
    const pct = treatPct(levelOf(xp));
    for (const x of treats as Array<Treat & { saved: number }>) { x.cents = Math.round((x.saved * pct) / 100 / 100) * 100; x.used = Math.min(x.used, x.cents); }
    return { xp, treats: treats.filter((x) => x.cents > 0), shields };
  }, [runs, data]); // eslint-disable-line react-hooks/exhaustive-deps
  const lv = levelOf(prog.xp);
  // exemplo para ver o sistema a funcionar (só no laboratório)
  const demo = () => {
    const ago = (n: number) => addDays(today, -n);
    upd([
      { id: 'ex1', def: 'noDelivery', start: ago(14), days: 14, paused: null, pausedDays: 0, ticks: [], ended: 'done', endedAt: ago(1) },
      { id: 'ex2', def: 'logDaily', start: ago(40), days: 30, paused: null, pausedDays: 0, ticks: [], ended: 'done', endedAt: ago(10) },
      { id: 'ex3', def: 'subs', start: ago(30), days: 7, paused: null, pausedDays: 0, ticks: [0, 1, 2, 3], ended: 'done', endedAt: ago(25) },
      { id: 'ex4', def: 'noCoffee', start: ago(9), days: 14, paused: null, pausedDays: 0, ticks: [] },
      ...runs.filter((x) => !x.id.startsWith('ex')),
    ]);
  };
  const totalSaved = useMemo(() => (data ? runs.reduce((a, r) => a + measure(r, def(r.def), data, today).saved, 0) : 0), [runs, data]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <section className="lab-card lab-ch">
      <header className="lab-ch-head"><span className="lab-ch-ic">🏆</span><div><h3>{T('Desafios')}</h3><small>{T('Pequenos desafios que se medem sozinhos. Podes pausar ou recomeçar quando quiseres, sem castigo.')}</small></div>
        {totalSaved > 0 && <span className="lab-ch-total"><small>{T('Já poupaste')}</small><b>{money(totalSaved)}</b></span>}</header>

      <Progress xp={prog.xp} treats={prog.treats} money={money} shields={prog.shields} />
      <p className="lab-note lab-ch-demo">{T('Protótipo:')} <button type="button" onClick={demo}>{T('ver com 3 desafios cumpridos')}</button>{runs.some((x) => x.id.startsWith('ex')) && <button type="button" onClick={() => upd(runs.filter((x) => !x.id.startsWith('ex')))}>{T('limpar exemplo')}</button>}</p>

      {active.length > 0 && <div className="lab-ch-active">{active.map((r, i) => {
        const d = def(r.def), m = data ? measure(r, d, data, today) : null;
        const won = m && m.ratio >= 1;
        return (
          <article key={r.id} className={'lab-run' + (r.paused ? ' paused' : '') + (won ? ' won' : '') + (burst === r.id ? ' burst' : '')} style={{ '--i': i } as CSSProperties}>
            <div className="lab-run-top"><span className="lab-run-emo">{won ? '🎉' : d.emoji}</span>
              <div><b>{T(d.title)}</b><small>{r.paused ? T('Em pausa') : won ? T('Conseguiste!') : `${T('Até')} ${new Date((m?.end ?? today) + 'T12:00:00').toLocaleDateString(st.language, { day: 'numeric', month: 'short' })}`}</small></div>
              {m && 'shields' in m && (m.shields as number) - (m.used as number) > 0 && <span className="lab-run-shield" title={T('Escudo: apaga um deslize')}>🛡️×{(m.shields as number) - (m.used as number)}</span>}{m && m.saved > 0 && <span className="lab-run-saved">+{money(m.saved)}</span>}</div>
            {m && <div className="lab-bar"><i style={{ width: `${Math.round(m.ratio * 100)}%` }} /></div>}
            {m && <p className="lab-run-meta">{m.money ? `${money(m.done)} ${T('de')} ${money(m.of)}` : `${m.done} ${T('de')} ${m.of}`}{m.note && <> · {m.note}</>}</p>}
            {(d.kind === 'week52' || d.kind === 'week52r') && <div className="lab-weeks">{Array.from({ length: 52 }, (_, w) => w + 1).map((w) => <button key={w} type="button" className={r.ticks.includes(w) ? 'on' : ''} title={`${T('Semana')} ${w}: ${money((d.kind === 'week52' ? w : 53 - w) * 100)}`} onClick={() => tick(r, w)}>{d.kind === 'week52' ? w : 53 - w}</button>)}</div>}
            {d.kind === 'check' && <div className="lab-steps">{d.steps!.map((s, n) => <button key={s} type="button" className={r.ticks.includes(n) ? 'on' : ''} onClick={() => tick(r, n)}><span>{r.ticks.includes(n) ? '✓' : n + 1}</span>{T(s)}</button>)}</div>}
            <div className="lab-run-acts">
              {!won && <button type="button" onClick={() => togglePause(r)}>{r.paused ? <><Ic d="M8 5v14l11-7z" size={13} />{T('Retomar')}</> : <><Ic d="M8 5v14M16 5v14" size={13} />{T('Pausar')}</>}</button>}
              <button type="button" onClick={() => upd(runs.map((x) => x.id === r.id ? { ...x, start: today, paused: null, pausedDays: 0, ticks: d.kind === 'week52' || d.kind === 'week52r' ? x.ticks : [] } : x))}><Ic d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5" size={13} />{T('Recomeçar')}</button>
              <button type="button" className="quiet" onClick={async () => { if (won || await appConfirm(T('Terminar este desafio? Não perdes nada do que já poupaste.'), { ok: T('Terminar') })) upd(runs.map((x) => x.id === r.id ? { ...x, ended: won ? 'done' : 'quit', endedAt: today } : x)); }}>{won ? T('Arquivar') : T('Terminar')}</button>
            </div>
          </article>
        );
      })}</div>}

      <div className="lab-ch-themes" role="tablist">{THEMES.map((t) => <button key={t.id} type="button" role="tab" aria-selected={theme === t.id} className={theme === t.id ? 'on' : ''} onClick={() => setTheme(t.id)}><span>{t.emoji}</span>{T(t.label)}</button>)}</div>
      <div className="lab-ch-grid" key={theme}>{DEFS.filter((x) => x.theme === theme).map((x, i) => (
        <button key={x.id} type="button" className={'lab-def' + (needLevel(x, x.days[0]) > lv ? ' locked' : '')} style={{ '--i': i } as CSSProperties} onClick={() => { if (needLevel(x, x.days[0]) > lv) return; setPick(x); setLen(x.days[0]); }}>
          {needLevel(x, x.days[0]) > lv && <span className="lab-def-lock">🔒 {T('Nível')} {needLevel(x, x.days[0]) + 1} · {LEVELS[needLevel(x, x.days[0])].emoji} {T(LEVELS[needLevel(x, x.days[0])].name)}</span>}
          <span className="lab-def-emo">{x.emoji}</span><b>{T(x.title)}</b><small>{T(x.text)}</small>
          <span className="lab-def-go">{x.days.length > 1 ? `${x.days.join(' · ')} ${T('dias')}` : x.days[0] >= 300 ? T('1 ano') : `${x.days[0]} ${T('dias')}`}<Ic d="M5 12h14M13 6l6 6-6 6" size={13} /></span>
        </button>
      ))}</div>

      {pick && <div className="lab-pick" role="dialog" aria-label={T(pick.title)}>
        <div className="lab-pick-card"><span className="lab-pick-emo">{pick.emoji}</span><b>{T(pick.title)}</b><p>{T(pick.text)}</p>
          {pick.days.length > 1 && <div className="lab-pick-len">{pick.days.map((n) => { const lock = needLevel(pick, n) > lv; return <button key={n} type="button" disabled={lock} title={lock ? `${T('Desbloqueia no nível')} ${needLevel(pick, n) + 1}` : undefined} className={(len === n ? 'on' : '') + (lock ? ' locked' : '')} onClick={() => setLen(n)}>{lock && '🔒 '}{n} {T('dias')}</button>; })}</div>}
          <p className="lab-pick-win">{T('Ao cumprir ganhas')} <b>+{pick.kind === 'save' ? Math.round(pick.amount! / 100) + 50 : pick.kind === 'check' ? pick.steps!.length * 20 + 50 : len * 10 + 50} {T('pontos')}</b>{pick.kind === 'noCat' && <> {T('e um mimo de')} <b>{treatPct(lv)}%</b> {T('do que poupares, para gastar sem culpa')} 🎁</>}</p>
          <button type="button" className="lab-go" onClick={() => start(pick, len)}>{T('Começar desafio')} 🚀</button>
          <button type="button" className="lab-cancel" onClick={() => setPick(null)}>{T('Agora não')}</button>
        </div>
      </div>}
    </section>
  );
}
