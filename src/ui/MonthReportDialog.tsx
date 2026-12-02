// Revisão do mês: aparece no 1.º dia de cada mês com o mês que acabou. Um só painel, com separadores por tema
// (Resumo, Despesas, Próximo mês, Objetivos, Conquistas) e caixas coladas umas às outras, sem espaços no meio.
// Os cálculos vivem em core/monthReport.ts; aqui só se desenha, com animações por tom (confetis, estrelas, bolhas, pirilampos).
import { Children, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as RKeyboardEvent, type MutableRefObject, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { db } from '../db/app-db';
import type { Category } from '../db/database';
import { buildMonthReport, type Achievement, type ActionRec, type Advice, type Alert, type Cheer, type DebtPlanStatus, type Focus, type GoalEvo, type LimitStatus, type Miss, type SavePlan, type Win, type HealthKey, type HealthLevel, type MonthReport, type Opportunity, type RecordItem, type Tier, type Tip, type Tone } from '../core/monthReport';
import { loadPlanInput } from '../core/planningData';
import type { PlanInput } from '../core/planning';
import { formatMoney } from '../core/money';
import { pctDelta } from '../core/compare';
import { loadSettings } from '../core/settings';
import { L } from '../i18n/phrases';
import { CatIcon, catLabel, Ic } from './fx';
import { CountMoney } from './CountMoney';
import { GoalRing } from './GoalRing';
import './month-report.css';
import './month-report-widgets.css';
import './month-report-fixes.css';

const AUTO_MS = 50_000; // fecha sozinho ao fim de ~50 s sem ninguém mexer
const f = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? ''));
const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
/** Destaca num texto o que é importante: valores em dinheiro, percentagens, prazos em meses/dias e nomes entre aspas. */
const MONTHS = 'janeiro|fevereiro|março|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez|january|february|march|april|may|june|july|august|september|october|november|december|feb|apr|aug|sep|oct|dec|enero|febrero|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|ene|janvier|février|fevrier|mars|avril|mai|juin|juillet|août|aout|septembre|octobre|novembre|décembre|decembre';
const HL = new RegExp(String.raw`(?<d>(?:${MONTHS})\.?\s20\d\d)|([+\-−]?\d[\d.,\u00a0\u202f]*\d?\s?\p{Sc}|[+\-−]?\p{Sc}\s?\d[\d.,\u00a0\u202f]*\d|[+\-−▲▼]?\d+(?:[.,]\d+)?\s?%|\d+\s(?:meses|mês|months|month|dias|dia|days|day|mois|jours|jour)|«[^»]+»|“[^”]+”)`, 'giu');
function Em({ children }: { children?: ReactNode }) {
  const out: ReactNode[] = [];
  Children.forEach(children, (ch, i) => {
    if (typeof ch !== 'string') { out.push(ch); return; }
    let last = 0;
    for (const m of ch.matchAll(HL)) { const at = m.index ?? 0; if (at > last) out.push(ch.slice(last, at)); out.push(<strong key={i + '-' + at} className={m.groups?.d ? 'hl dt' : 'hl'}>{m.groups?.d ? <span aria-hidden="true">📅 </span> : null}{m[0]}</strong>); last = at + m[0].length; }
    if (last < ch.length) out.push(ch.slice(last));
  });
  return <>{out}</>;
}
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
interface Act { last: number; hold: boolean }

// ───────────────────────── animação por tom (nunca negativa: confetis, estrelas, bolhas ou pirilampos)
function Particles({ tone }: { tone: Tone }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current, ctx = cv?.getContext('2d');
    if (!cv || !ctx || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    let W = 0, H = 0, id = 0, t0 = 0, started = false;
    const size = () => { W = innerWidth; H = innerHeight; cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
    size(); addEventListener('resize', size);
    const pal = { perfect: ['#14b8a6', '#22c55e', '#ffb02e', '#8b5cf6', '#3b82f6', '#f472b6'], good: ['#ffd666', '#fff1b8', '#5fd4c4'], mid: ['#7dd3fc', '#5fd4c4', '#a5b4fc'], low: ['#ffb86b', '#ffd28a', '#ff9f7a'] }[tone];
    const total = tone === 'perfect' ? 5200 : 7500, emit = tone === 'perfect' ? 2600 : 4500, rnd = (a: number, b: number) => a + Math.random() * (b - a);
    interface P { x: number; y: number; vx: number; vy: number; r: number; rot: number; vr: number; c: string; ph: number; born: number }
    const ps: P[] = [];
    const spawn = (now: number, first = false): P => {
      const c = pal[Math.floor(Math.random() * pal.length)];
      if (tone === 'perfect') return { x: rnd(0, W), y: first ? rnd(-H * 0.5, -10) : rnd(-40, -10), vx: rnd(-0.8, 0.8), vy: rnd(1.6, 3.6), r: rnd(5, 9), rot: rnd(0, 6), vr: rnd(-0.12, 0.12), c, ph: rnd(0, 6), born: now };
      if (tone === 'good') return { x: rnd(0, W), y: rnd(H * 0.5, H + 20), vx: rnd(-0.15, 0.15), vy: rnd(-1.1, -0.4), r: rnd(4, 9), rot: 0, vr: 0, c, ph: rnd(0, 6), born: now };
      if (tone === 'mid') return { x: rnd(0, W), y: H + 20, vx: rnd(-0.2, 0.2), vy: rnd(-0.9, -0.35), r: rnd(6, 16), rot: 0, vr: 0, c, ph: rnd(0, 6), born: now };
      return { x: rnd(0, W), y: rnd(H * 0.3, H), vx: rnd(-0.25, 0.25), vy: rnd(-0.3, 0.15), r: rnd(3, 6), rot: 0, vr: 0, c, ph: rnd(0, 6), born: now };
    };
    const N = tone === 'perfect' ? 130 : tone === 'mid' ? 0 : 34;
    const star = (x: number, y: number, r: number) => { ctx.beginPath(); for (let i = 0; i < 8; i++) { const a = (Math.PI / 4) * i, rr = i % 2 ? r * 0.35 : r; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } ctx.closePath(); ctx.fill(); };
    const step = (now: number) => {
      if (!started) { started = true; t0 = now; for (let i = 0; i < N; i++) ps.push(spawn(now, true)); }
      const el = now - t0, fade = Math.min(1, Math.max(0, (total - el) / 900));
      ctx.clearRect(0, 0, W, H);
      if (tone === 'mid') { // aurora: faixas de luz suave que ondulam devagar
        const tt = el / 1000;
        for (let i = 0; i < 4; i++) {
          const cx = W * (0.14 + 0.24 * i) + Math.sin(tt * 0.45 + i * 1.7) * W * 0.06, hw = W * (0.11 + 0.03 * Math.sin(tt * 0.6 + i));
          const g = ctx.createLinearGradient(cx - hw, 0, cx + hw, 0); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.5, pal[i % pal.length]); g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.globalAlpha = fade * 0.2 * (0.65 + 0.35 * Math.sin(tt * 0.8 + i * 1.3)); ctx.fillStyle = g; ctx.fillRect(cx - hw, 0, hw * 2, H);
        }
        ctx.globalAlpha = 1;
      }
      for (let i = 0; i < ps.length; i++) {
        const p = ps[i], age = (now - p.born) / 1000;
        p.x += p.vx + Math.sin(age * 2 + p.ph) * (tone === 'perfect' ? 0.9 : 0.3); p.y += p.vy; p.rot += p.vr;
        if ((p.y > H + 30 || p.y < -50) && el < emit) ps[i] = spawn(now);
        ctx.globalAlpha = fade * (tone === 'perfect' ? 1 : tone === 'low' ? 0.35 + 0.35 * Math.sin(age * 2 + p.ph) : 0.35 + 0.45 * Math.abs(Math.sin(age * 1.6 + p.ph)));
        ctx.fillStyle = p.c; ctx.strokeStyle = p.c;
        if (tone === 'perfect') { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.scale(1, Math.abs(Math.cos(age * 4 + p.ph)) * 0.8 + 0.2); ctx.fillRect(-p.r, -p.r / 2, p.r * 2, p.r); ctx.restore(); }
        else if (tone === 'good') star(p.x, p.y, p.r);
        else if (tone === 'mid') { ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.3); ctx.stroke(); }
        else { const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 3.2); g.addColorStop(0, p.c); g.addColorStop(1, 'transparent'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 3.2, 0, 6.3); ctx.fill(); }
      }
      ctx.globalAlpha = 1;
      if (el < total) id = requestAnimationFrame(step); else ctx.clearRect(0, 0, W, H);
    };
    const start = setTimeout(() => { id = requestAnimationFrame(step); }, 450); // depois de o cartão entrar
    return () => { clearTimeout(start); cancelAnimationFrame(id); removeEventListener('resize', size); };
  }, [tone]);
  return <canvas ref={ref} className="mrx-fx" aria-hidden="true" />;
}

// ───────────────────────── peças pequenas
/** Número inteiro que sobe até ao valor (sem animação se a pessoa a desligou). */
function useCount(target: number, on: boolean, ms = 900): number {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (!on) { setV(0); return; }
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setV(target); return; }
    const t0 = performance.now(); let id = 0;
    const step = (t: number) => { const k = Math.min(1, (t - t0) / ms); setV(Math.round(target * (1 - Math.pow(1 - k, 3)))); if (k < 1) id = requestAnimationFrame(step); };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [target, on, ms]);
  return v;
}

const LEVEL_TONE: Record<HealthLevel, string> = { great: 'pos', good: 'pos', fair: 'mid', warn: 'mid', low: 'bad' };
const levelLabel = (l: HealthLevel) => ({ great: L('Excelente'), good: L('Boa'), fair: L('Razoável'), warn: L('Precisa de atenção'), low: L('Frágil') })[l];
const partLabel = (k: HealthKey) => ({ save: L('Poupança'), control: L('Controlo de gastos'), balance: L('Equilíbrio do mês'), debt: L('Dívidas') })[k];
const TONE_EMOJI: Record<Tone, string> = { perfect: '🏆', good: '🌟', mid: '🙂', low: '🌱' };
const quotes = (t: Tone): string[] => ({
  perfect: [L('Cada decisão tua contou. Estás a construir um futuro sólido!'), L('Disciplina e constância: é assim que se chega longe. Orgulha-te!'), L('Um mês assim mostra o que consegues. Continua com este ritmo!')],
  good: [L('Pequenos passos todos os dias fazem grandes resultados.'), L('Estás no caminho certo. Mais um mês e ainda melhor!'), L('O que fazes hoje com o teu dinheiro paga o teu amanhã.')],
  mid: [L('Um mês assim também ensina. O próximo pode ser ainda melhor!'), L('Não tens de ser perfeito, só constante. Tu consegues!'), L('Cada mês é uma nova oportunidade de fazer um pouco melhor.')],
  low: [L('Todos temos meses difíceis. O importante é continuares a cuidar do teu dinheiro.'), L('Recomeçar faz parte do caminho. Um passo pequeno já é um grande começo.'), L('Estás aqui a olhar para os números, e isso já é coragem. Vais conseguir!')],
})[t];

function Ring({ value, go, tone }: { value: number | null; go: boolean; tone: string }) {
  const R = 52, C = 2 * Math.PI * R, n = useCount(value ?? 0, go && value !== null);
  return (
    <div className={'mrx-ring ' + tone} role="img" aria-label={value === null ? '—' : String(value)}>
      <svg viewBox="0 0 128 128" aria-hidden="true">
        <circle className="trk" cx="64" cy="64" r={R} />
        <circle className="val" cx="64" cy="64" r={R} strokeDasharray={C} strokeDashoffset={go && value !== null ? C * (1 - value / 100) : C} />
      </svg>
      <div><b>{value === null ? '—' : n}</b><small>/100</small></div>
    </div>
  );
}

const TIER_NAME = (t: Tier) => ['', L('Bronze'), L('Prata'), L('Ouro'), L('Platina')][t];
const ACH: Record<Achievement['id'], { emoji: string; title: () => string; how: () => string }> = {
  log: { emoji: '✍️', title: () => L('Registo em dia'), how: () => L('Regista em 20 dias do mês') },
  less: { emoji: '📉', title: () => L('Gastaste menos'), how: () => L('Gasta menos do que no mês anterior') },
  limits: { emoji: '🎯', title: () => L('Dentro dos limites'), how: () => L('Cumpre todos os limites do mês') },
  save: { emoji: '🐷', title: () => L('Poupança feita'), how: () => L('Transfere algum valor para uma poupança') },
  left: { emoji: '💪', title: () => L('Sobrou dinheiro'), how: () => L('Gasta menos de 80% do que recebes') },
  debt: { emoji: '🔻', title: () => L('Dívida a descer'), how: () => L('Paga a dívida e vê o total a baixar') },
  goals: { emoji: '🚀', title: () => L('Objetivos em movimento'), how: () => L('Põe dinheiro num objetivo') },
  safe: { emoji: '🛡️', title: () => L('Mês protegido'), how: () => L('Fecha o mês no verde e sem sustos') },
  grow: { emoji: '📈', title: () => L('Evolução financeira'), how: () => L('Mantém ou melhora a tua saúde financeira') },
};

function Timer({ act, onExpire }: { act: MutableRefObject<Act>; onExpire: () => void }) {
  const [p, setP] = useState(0), exp = useRef(onExpire);
  exp.current = onExpire;
  useEffect(() => {
    const id = setInterval(() => {
      const a = act.current, now = Date.now();
      if (a.hold) a.last = now; // enquanto a pessoa está com o rato/dedo no cartão, o relógio fica parado
      const el = now - a.last;
      setP(Math.min(1, el / AUTO_MS));
      if (el >= AUTO_MS) { clearInterval(id); exp.current(); }
    }, 250);
    return () => clearInterval(id);
  }, [act]);
  return <i className="mrx-time" aria-hidden="true"><b style={{ transform: `scaleX(${1 - p})` }} /></i>;
}

// ───────────────────────── texto dos avisos, do conselho e das ideias (sempre com os números reais)
function texts(money: (c: number) => string, cat: (id?: string) => string) {
  const alert = (a: Alert) => {
    switch (a.kind) {
      case 'oneoff': return f(L('Gasto pontual de {c}: {t}'), { c: money(a.cents ?? 0), t: a.text || cat(a.catId) });
      case 'rise': return f(L('{c} subiu {v} acima da tua média'), { c: cat(a.catId), v: a.pct != null ? a.pct + '%' : money(a.cents ?? 0) });
      case 'budget': return f(L('{c} passou o limite em {v}'), { c: cat(a.catId), v: money(a.cents ?? 0) });
      case 'subNew': return f(L('Subscrição nova detetada: {t} ({c} por mês)'), { t: a.text ?? '', c: money(a.cents ?? 0) });
      case 'deficit': return f(L('Gastaste mais {v} do que recebeste'), { v: money(a.cents ?? 0) });
      case 'planMiss': return a.cents ? f(L('Faltaram {v} para cumprires o plano de «{n}» este mês'), { v: money(a.cents), n: a.text ?? '' }) : f(L('O plano de «{n}» não está a chegar a tempo: revê o valor por mês'), { n: a.text ?? '' });
    }
  };
  const opp = (o: Opportunity) => {
    switch (o.kind) {
      case 'idle': return f(L('Sobraram {c} parados: numa poupança rendem mais'), { c: money(o.cents) });
      case 'catBack': return f(L('Voltar à média em {c} poupava {v}'), { c: cat(o.catId), v: money(o.cents) });
      case 'subs': return f(L('{n} subscrições custam {v} por ano'), { n: o.count ?? 0, v: money(o.cents) });
      default: return '';
    }
  };
  const advice = (a: Advice) => {
    switch (a.kind) {
      case 'start': return L('Ainda há pouco registado neste mês. Regista rendimentos e despesas para receberes uma análise a sério.');
      case 'deficit': return a.catId
        ? f(L('Gastaste {v} a mais do que recebeste. {c} foi onde mais subiste: define um limite para ela.'), { v: money(a.cents), c: cat(a.catId) })
        : f(L('Gastaste {v} a mais do que recebeste. Define limites nas categorias onde mais gastas.'), { v: money(a.cents) });
      case 'debt': return a.months ? f(L('Sobrou dinheiro este mês. Se puseres {x} em «{d}», acabas de a pagar cerca de {n} meses mais cedo.'), { x: money(a.cents), d: a.name ?? '', n: a.months })
        : f(L('Sobrou dinheiro este mês. Podes pôr {x} em «{d}» para pagar menos juros.'), { x: money(a.cents), d: a.name ?? '' });
      case 'save': return f(L('Poupaste {r}% do que recebeste. Passar {x} do que sobrou para uma poupança subia a taxa para {n}%.'), { r: Math.round((a.rate ?? 0) * 100), x: money(a.cents), n: Math.round((a.newRate ?? 0) * 100) });
      case 'category': return f(L('{c} foi onde mais saíste da tua média (+{x}). Um limite mensal ajuda a manter o ritmo.'), { c: cat(a.catId), x: money(a.cents) });
      case 'keep': return a.goal ? f(L('Mês equilibrado. Mantém o ritmo: o objetivo «{g}» fica mais perto a cada mês.'), { g: a.goal }) : L('Mês equilibrado. Mantém o ritmo e, se sobrar algo, põe-no a trabalhar numa poupança.');
    }
  };
  const tip = (t: Tip) => {
    switch (t.kind) {
      case 'deficit': return L('Gastaste mais do que recebeste: começa por cortar no que não é essencial.');
      case 'cat': return f(L('Reduzir {c} em {v} leva-te de volta à tua média.'), { c: cat(t.catId), v: money(t.cents ?? 0) });
      case 'save': return f(L('Tenta pôr {v} de lado logo que recebes: é 5% do teu rendimento.'), { v: money(t.cents ?? 0) });
      case 'limit': return f(L('Define ou ajusta um limite para {c}: ajuda-te a travar a tempo.'), { c: cat(t.catId) });
      case 'subs': return f(L('Revê as {n} subscrições: custam {v} por ano. Cancela as que já não usas.'), { n: t.count ?? 0, v: money(t.cents ?? 0) });
      case 'debt': return f(L('Faz um pagamento, mesmo pequeno, a «{d}»: cada passo conta.'), { d: t.name ?? '' });
      case 'log': return L('Regista as despesas todos os dias: assim a análise fica mais certa.');
      case 'plan': return t.cents ? f(L('Faltaram {v} para o plano de «{n}»: tenta recuperar no mês que vem.'), { v: money(t.cents), n: t.name ?? '' }) : f(L('O plano de «{n}» não está a chegar a tempo: revê o valor por mês.'), { n: t.name ?? '' });
    }
  };
  return { alert, opp, advice, tip };
}

// ───────────────────────── o pop-up
type View = 'home' | 'evo' | 'goals' | 'limits' | 'save' | 'debt' | 'cats' | 'ins' | 'win';
const FULL: Array<[Exclude<View, 'home'>, string, () => string]> = [['evo', '📈', () => L('Evolução')], ['goals', '🎯', () => L('Metas')], ['limits', '🚦', () => L('Limites')], ['save', '🐷', () => L('Poupanças')], ['debt', '💳', () => L('Dívidas')], ['cats', '🛒', () => L('Categorias')], ['ins', '💡', () => L('Insights')], ['win', '🏅', () => L('Conquistas')]];
/** Só aparecem os separadores que têm algo a mostrar (sem dívidas, limites, metas… não há páginas vazias). Sugestões: só se gastou mais do que poupou. */
function showTab(r: MonthReport, id: string): boolean {
  switch (id) {
    case 'goals': return r.goals.length > 0;
    case 'limits': return r.plans.limits.length > 0;
    case 'save': return r.plans.saves.length > 0 || r.core.saved > 0;
    case 'debt': return r.plans.debts.length > 0;
    case 'ins': return r.net < 0 || (r.core.rate !== null && r.core.rate < 0.1);
    default: return true;
  }
}

export function MonthReportDialog({ y, m, onClose }: { y: number; m: number; onClose: () => void }) {
  const { t } = useTranslation();
  const st = loadSettings(), money = (c: number) => formatMoney(c, st.currency, st.language), lang = st.language;
  const [inp, setInp] = useState<PlanInput | null>(null), [cats, setCats] = useState<Category[]>([]);
  const [go, setGo] = useState(false), [out, setOut] = useState(false), [view, setView] = useState<View>('home'), [sel, setSel] = useState<string | null>(null), [burst, setBurst] = useState(0);
  const act = useRef<Act>({ last: Date.now(), hold: false }), card = useRef<HTMLElement>(null), tabsRef = useRef<HTMLElement>(null);
  // a barra de temas desliza sozinha (sem barra de scroll) para deixar o tema aberto ao centro
  useEffect(() => { const nav = tabsRef.current, on = nav?.querySelector<HTMLElement>('button.on'); if (nav && on) nav.scrollTo({ left: on.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2, behavior: 'smooth' }); }, [view]);
  useEffect(() => { loadPlanInput(db, undefined, false).then(setInp).catch(() => {}); db.categories.toArray().then(setCats).catch(() => {}); }, []);
  const r = useMemo(() => (inp ? buildMonthReport(inp, y, m) : null), [inp, y, m]);
  useEffect(() => { setGo(false); const id = setTimeout(() => setGo(true), 160); return () => clearTimeout(id); }, [view, !!r]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { card.current?.focus({ preventScroll: true }); }, []);

  const close = () => { if (out) return; setOut(true); setTimeout(onClose, 380); };
  const poke = () => { act.current.last = Date.now(); };
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { if (view !== 'home') { setView('home'); setSel(null); } else close(); } else poke(); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const catOf = (id?: string) => cats.find((c) => c.id === id);
  const catName = (id?: string) => { const c = catOf(id); return c ? catLabel(t, c) : '—'; };
  const mName = (yy: number, mm: number, long = true) => new Date(yy, mm, 1).toLocaleDateString(lang, { month: long ? 'long' : 'short' });
  const keyName = (k: string, withYear = false) => mName(Number(k.slice(0, 4)), Number(k.slice(5)) - 1) + (withYear ? ' ' + k.slice(0, 4) : '');
  const to = (path: string) => { window.location.hash = '#' + path; close(); };
  const tone: Tone = r?.tone ?? 'mid';
  const title = f(L('{m} correu bem'), { m: cap(mName(y, m)) });
  const heading = !r || r.empty ? `${L('Como correu')} ${cap(mName(y, m))}` : tone === 'perfect' ? f(L('{m}: um mês perfeito!'), { m: cap(mName(y, m)) }) : tone === 'good' ? title : tone === 'mid' ? f(L('{m} correu assim-assim'), { m: cap(mName(y, m)) }) : f(L('{m} foi um mês desafiante'), { m: cap(mName(y, m)) });
  const quote = r ? quotes(tone)[(y * 12 + m) % 3] : '';
  const tx = texts(money, catName);
  const full = FULL.filter(([id]) => !r || showTab(r, id));
  const fIdx = full.findIndex((x) => x[0] === view), nextFull = view !== 'home' && fIdx >= 0 && fIdx < full.length - 1 ? full[fIdx + 1] : null;
  const goView = (v: View) => { setView(v); setSel(null); poke(); };
  const onTabKey = (e: RKeyboardEvent) => {
    const i = full.findIndex((x) => x[0] === view), d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (d && i >= 0) { e.preventDefault(); goView(full[(i + d + full.length) % full.length][0]); }
  };

  const handlers = {
    onPointerMove: poke, onPointerDown: poke, onWheel: poke, onScroll: poke, onKeyDown: poke,
    onPointerEnter: (e: React.PointerEvent) => { if (e.pointerType === 'mouse') act.current.hold = true; poke(); },
    onPointerLeave: (e: React.PointerEvent) => { if (e.pointerType === 'mouse') { act.current.hold = false; poke(); } },
    onTouchStart: () => { act.current.hold = true; poke(); }, onTouchEnd: () => { act.current.hold = false; poke(); },
  };
  const vp: ViewProps | null = r ? { r, tx, money, go, sel, setSel: (v) => { setSel(v); poke(); }, catName, catOf, keyName, lang, to, y, m, setView: goView } : null;

  return createPortal(
    <div className={'mrx-back' + (out ? ' out' : '')} onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <section ref={card} tabIndex={-1} className={'mrx-card tone-' + tone + (view === 'home' ? ' is-home' : ' is-full')} role="dialog" aria-modal="true" aria-label={heading} {...handlers}>
        <header className="mrx-head">
          <button type="button" className="mrx-emo" onClick={() => { setBurst((b) => b + 1); poke(); }} aria-label={L('Repetir a animação')} title={L('Repetir a animação')}>{TONE_EMOJI[tone]}</button>
          <div className="mrx-tt"><small>{L('Revisão do mês')}</small><h2>{heading}</h2>{r && !r.empty && <p>{quote}</p>}</div>
          <button type="button" className="mrx-x" onClick={close} aria-label={L('Fechar')}><Ic d="M6 6l12 12M18 6 6 18" size={16} /></button>
        </header>
        {view !== 'home' && <nav ref={tabsRef} className="mrx-tabs" role="tablist" aria-label={L('Temas da revisão')} onKeyDown={onTabKey}>
          <button type="button" className="mrx-home" onClick={() => goView('home')} aria-label={L('Voltar ao resumo')}><Ic d="M15 18l-6-6 6-6" size={15} /><b>{L('Resumo')}</b></button>
          {full.map(([id, emo, lb]) => <button key={id} type="button" role="tab" id={'mrx-t-' + id} aria-selected={view === id} aria-controls="mrx-panel" tabIndex={view === id ? 0 : -1} className={view === id ? 'on' : ''} onClick={() => goView(id)}><span aria-hidden="true">{emo}</span><b>{lb()}</b></button>)}
        </nav>}
        <div className="mrx-view" id="mrx-panel" role={view === 'home' ? undefined : 'tabpanel'} key={view + (r ? 'r' : 'l')}>
          {!vp || !r ? <div className="mrx-load" aria-busy="true"><i /><i /><i /></div>
            : r.empty ? <div className="mrx-empty"><span aria-hidden="true">🌱</span><b>{L('Sem movimentos neste mês')}</b><p>{L('Regista rendimentos e despesas para receberes a tua análise financeira.')}</p></div>
              : view === 'home' ? <Home {...vp} /> : view === 'evo' ? <Evolution {...vp} /> : view === 'goals' ? <GoalsTab {...vp} /> : view === 'limits' ? <LimitsTab {...vp} /> : view === 'save' ? <SavingsTab {...vp} /> : view === 'debt' ? <DebtsTab {...vp} /> : view === 'cats' ? <CategoriesTab {...vp} /> : view === 'ins' ? <InsightsTab {...vp} /> : <WinsTab {...vp} />}
        </div>
        <footer className="mrx-foot">
          {view === 'home' && r && !r.empty ? <button type="button" className="mrx-go" onClick={() => goView('evo')}><span className="mrx-go-spark" aria-hidden="true">✨</span><span>{L('Ver resumo completo')}</span><span className="mrx-go-arr"><Ic d="M5 12h14M13 6l6 6-6 6" size={16} /></span></button>
            : nextFull ? <button type="button" className="mrx-go" onClick={() => goView(nextFull[0])}><span className="mrx-go-spark" aria-hidden="true">{nextFull[1]}</span><span>{f(L('Seguinte: {t}'), { t: nextFull[2]() })}</span><span className="mrx-go-arr"><Ic d="M5 12h14M13 6l6 6-6 6" size={16} /></span></button>
            : <button type="button" className="mrx-go" onClick={close}><span className="mrx-go-spark" aria-hidden="true">✨</span><span>{L('Boa! Vamos a este mês')}</span><span className="mrx-go-arr"><Ic d="M5 12h14M13 6l6 6-6 6" size={16} /></span></button>}
        </footer>
        {!out && <Timer act={act} onExpire={close} />}
      </section>
      {r && !r.empty && <Particles key={tone + burst} tone={tone} />}
    </div>, document.body);
}

type Texts = ReturnType<typeof texts>;
interface ViewProps { r: MonthReport; tx: Texts; money: (c: number) => string; go: boolean; sel: string | null; setSel: (v: string | null) => void; catName: (id?: string) => string; catOf: (id?: string) => Category | undefined; keyName: (k: string, y?: boolean) => string; lang: string; to: (p: string) => void; y: number; m: number; setView: (v: View) => void }

// ───────────────────────── peças dos widgets
/** Um widget: caixa própria (cantos, brilho e entrada animada), com título e uma linha a explicar o que é. */
function W({ i = 0, span = 4, cls, title, what, children }: { i?: number; span?: number; cls?: string; title?: ReactNode; what?: ReactNode; children: ReactNode }) {
  return <section className={'mrx-w' + (cls ? ' ' + cls : '')} style={{ '--i': i, '--span': span } as CSSProperties}>{title && <h3>{title}</h3>}{what && <p className="mrx-what"><Em>{what}</Em></p>}{children}</section>;
}
/** Etiqueta de estado: verde = bem, âmbar = atenção, vermelho = falhou. */
function Badge({ tone, children }: { tone: 'ok' | 'mid' | 'bad' | 'info'; children: ReactNode }) { return <em className={'mrx-st ' + tone}><Em>{children}</Em></em>; }
/** Variação face ao mês anterior (para gastos, descer é bom). */
function Delta({ pct, cents, good, money }: { pct?: number | null; cents?: number; good: boolean; money: (c: number) => string }) {
  const v = pct ?? null;
  if (v === 0 || (v === null && (cents === undefined || cents === 0))) return null; // sem variação: não aparece
  const up = (v ?? cents ?? 0) > 0, small = v !== null && Math.abs(v) < 5;
  return <em className={'mrx-dl ' + (small ? 'mid' : good ? 'ok' : 'bad')}>{up ? '▲' : '▼'} {v !== null ? Math.abs(v) + '%' : money(Math.abs(cents ?? 0))}</em>;
}
const ringTone = (ratio: number) => (ratio >= 1 ? 'done' : ratio >= 0.5 ? 'warn' : 'over');

/** Rosca com várias fatias (para onde foi o rendimento). */
function Donut({ segs, go, size = 150, children }: { segs: Array<{ v: number; c: string }>; go: boolean; size?: number; children?: ReactNode }) {
  const R = 52, C = 2 * Math.PI * R, tot = sum(segs.map((s) => s.v)) || 1;
  let off = 0;
  return (
    <div className="mrx-donut" style={{ width: size, height: size }}>
      <svg viewBox="0 0 128 128" aria-hidden="true"><circle className="trk" cx="64" cy="64" r={R} />
        {segs.map((s, i) => { const len = (s.v / tot) * C, el = <circle key={i} className="seg" cx="64" cy="64" r={R} stroke={s.c} style={{ transitionDelay: i * 120 + 200 + 'ms' }} strokeDasharray={`${go ? Math.max(0, len - 2.5) : 0} ${C}`} strokeDashoffset={-off} />; off += len; return el; })}
      </svg>
      <div className="in">{children}</div>
    </div>
  );
}
/** Linha que se desenha sozinha (resultado líquido dos últimos meses). */
function Spark({ vals, go, tone }: { vals: number[]; go: boolean; tone: string }) {
  if (vals.length < 2) return null;
  const mn = Math.min(...vals, 0), mx = Math.max(...vals, 1), W2 = 200, H2 = 46, pts = vals.map((v, i) => [(i / (vals.length - 1)) * W2, H2 - 4 - ((v - mn) / (mx - mn || 1)) * (H2 - 8)]);
  const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' '), last = pts[pts.length - 1];
  return <svg className={'mrx-spark ' + tone} viewBox={`0 0 ${W2} ${H2}`} preserveAspectRatio="none" aria-hidden="true" style={{ clipPath: go ? 'inset(-6px -6px -6px -6px)' : 'inset(-6px 100% -6px -6px)' }}><path d={d} /><path className="dot" d={`M${last[0]} ${last[1]}h0.01`} style={{ opacity: go ? 1 : 0 }} /></svg>;
}

// ───────────────────────── ecrã inicial: o resumo do mês
function Home({ r, tx, money, go, catName, catOf, keyName, setView }: ViewProps) {
  const c = r.core, pv = r.prev, prevName = pv ? keyName(pv.key) : '', pct = (a: number, b: number) => { const d = pctDelta(a, b); return d === null ? null : Math.round(d * 100); };
  const pl = r.plans, comp = pl.total ? pl.met / pl.total : null, up = r.net >= 0;
  const incPct = pv ? pct(c.income, pv.income) : null, spPct = pv ? pct(c.spent, pv.spent) : null;
  const top = r.catRank[0], sv = r.topSaved, rate = c.rate ?? 0, prevRate = pv?.rate ?? r.avg3?.rate ?? null;
  const good: Array<{ e: string; t: string; k: string }> = [], cheerText = (x: Cheer) => ({
    goalDone: f(L('Parabéns! Alcançaste o objetivo «{n}»! 🎉'), { n: x.name ?? '' }), debtDone: f(L('Dívida «{n}» totalmente paga! Que conquista! 🎊'), { n: x.name ?? '' }), limitsOk: f(L('Respeitaste todos os {n} limites do mês. 👏'), { n: x.cents ?? 0 }),
    plansOk: f(L('Cumpriste todos os {n} compromissos do mês. 🏆'), { n: x.cents ?? 0 }), rate: f(L('Poupaste {p}% do que recebeste: excelente!'), { p: x.pct ?? 0 }), record: f(L('Novo recorde: {v} postos de lado num mês! 🥇'), { v: money(x.cents ?? 0) }), noDeficit: L('Fechaste o mês no verde. Bom trabalho!'),
  })[x.kind];
  for (const x of r.cheers) good.push({ e: x.kind === 'debtDone' ? '🎊' : x.kind === 'goalDone' ? '🎉' : x.kind === 'record' ? '🥇' : '🏆', t: cheerText(x), k: 'c' + x.kind + (x.name ?? '') });
  if (!good.length) for (const x of r.wins.slice(0, 3)) good.push({ e: '✅', t: winText(x, tx, money), k: 'w' + x.kind });
  const det: Array<{ k: string; ok: boolean; g: string; n: string; v: string }> = [
    ...r.goals.filter((x) => x.metPlan !== null).map((x) => ({ k: 'g' + x.id, ok: !!x.metPlan, g: '🎯 ' + L('Meta'), n: x.name, v: f(L('{a} de {b}'), { a: money(x.added), b: money(x.planned) }) })),
    ...pl.limits.map((x) => ({ k: 'l' + x.catId, ok: x.status !== 'over', g: '🚦 ' + L('Limite'), n: catName(x.catId), v: f(L('{a} de {b}'), { a: money(x.spent), b: money(x.limit) }) })),
    ...pl.saves.filter((x) => x.met !== null).map((x) => ({ k: 's' + x.id, ok: !!x.met, g: '🐷 ' + L('Poupança'), n: x.name, v: f(L('{a} de {b}'), { a: money(x.added), b: money(x.planned) }) })),
    ...pl.debts.filter((x) => x.met !== null).map((x) => ({ k: 'd' + x.id, ok: !!x.met, g: '💳 ' + L('Dívida'), n: x.name, v: f(L('{a} de {b}'), { a: money(x.paid), b: money(x.planned) }) })),
  ];
  const misses = pl.misses.slice(0, 3), why = r.focus.filter((x) => x.kind === 'deficit' || x.kind === 'spendHigh' || x.kind === 'oneoff').slice(0, misses.length >= 3 ? 1 : 2);
  const missText = (x: Miss) => x.kind === 'limit' ? f(L('Limite de {c} ultrapassado em {v} (+{p}%)'), { c: catName(x.catId), v: money(x.cents), p: x.pct ?? 0 })
    : x.kind === 'goal' ? (x.cents > 0 ? f(L('Meta «{n}»: faltaram {v} este mês'), { n: x.name ?? '', v: money(x.cents) }) : f(L('Meta «{n}»: está a atrasar-se'), { n: x.name ?? '' }))
      : x.kind === 'save' ? f(L('Poupança «{n}»: faltaram {v} do plano'), { n: x.name ?? '', v: money(x.cents) }) : f(L('Dívida «{n}»: faltaram {v} da prestação'), { n: x.name ?? '', v: money(x.cents) });
  return (
    <div className="mrx-wgrid">
      <W i={0} span={7} cls={'mrx-net ' + (up ? 'up' : 'down')} title={L('Resultado líquido do mês')} what={L('O que sobrou depois de gastares: receitas menos despesas.')}>
        <div className="mrx-net-v"><b>{up ? '' : '−'}<CountMoney cents={Math.abs(r.net)} money={money} /></b>
          {r.netPct !== null ? (r.netPct === 0 ? null : <Badge tone={Math.abs(r.netPct) < 5 ? 'mid' : r.netPct > 0 ? 'ok' : 'bad'}>{r.netPct >= 0 ? '▲ +' : '▼ '}{r.netPct}% {L('vs')} {prevName}</Badge>) : r.prevNet !== null ? r.net === r.prevNet ? null : <Badge tone={r.net > r.prevNet ? 'ok' : 'bad'}>{r.net >= r.prevNet ? '▲ +' : '▼ −'}{money(Math.abs(r.net - r.prevNet))} {L('vs')} {prevName}</Badge> : null}</div>
        <p className="mrx-net-s"><Em>{f(L('Recebeste {a} e gastaste {b}.'), { a: money(c.income), b: money(c.spent) })}</Em></p>
        <Spark vals={r.trend.map((t) => t.net)} go={go} tone={up ? 'up' : 'down'} />
      </W>
      <W i={1} span={5} cls="mrx-comp" title={L('Cumpriste o que tinhas previsto?')} what={L('Metas, limites, poupanças e prestações que definiste.')}>
        {comp === null ? <div className="mrx-comp-b ok"><span className="mrx-comp-ok" aria-hidden="true">🏆</span><div><b className="lv pos">{L('Tudo o que foi previsto foi cumprido! 🎉')}</b><p><Em>{L('Não ficou nada por cumprir este mês.')}</Em></p></div></div>
          : <div className="mrx-comp-b"><GoalRing r={go ? comp : 0} size={96} tone={ringTone(comp)}><b>{pl.met}/{pl.total}</b><small>{L('cumpridos')}</small></GoalRing>
            <div><b className={'lv ' + (comp >= 1 ? 'pos' : comp >= 0.5 ? 'mid' : 'bad')}>{comp >= 1 ? L('Tudo cumprido! 🎉') : comp >= 0.5 ? L('Quase lá') : L('Ficou por cumprir')}</b>
              <p><Em>{comp >= 1 ? L('Estás a cumprir tudo o que definiste. Excelente!') : f(L('{n} por cumprir este mês. Vê abaixo o que aconteceu.'), { n: pl.total - pl.met })}</Em></p></div></div>}
        {det.length > 0 && <ul className="mrx-cdet">{det.slice(0, 6).map((x, i) => <li key={x.k} className={x.ok ? 'ok' : 'bad'} style={{ '--i': i } as CSSProperties}><i aria-hidden="true">{x.ok ? '✓' : '✗'}</i><span className="n"><small>{x.g}</small><b>{x.n}</b></span><em>{x.v}</em></li>)}</ul>}
        {det.length > 6 && <small className="mrx-cmore">+{det.length - 6} {L('mais')}</small>}
      </W>
      <W i={2} span={2} cls="mrx-k" title={<><span aria-hidden="true">💰</span> {L('Recebido')}</>}><b className="mrx-kv pos"><CountMoney cents={c.income} money={money} /></b><Delta pct={incPct} good={(incPct ?? 0) >= 0} money={money} /></W>
      <W i={3} span={2} cls="mrx-k" title={<><span aria-hidden="true">🛍️</span> {L('Gasto')}</>}><b className="mrx-kv"><CountMoney cents={c.spent} money={money} /></b><Delta pct={spPct} good={(spPct ?? 0) <= 0} money={money} /></W>
      <W i={4} span={2} cls="mrx-k" title={<><span aria-hidden="true">🐷</span> {L('Poupado')}</>}><b className={'mrx-kv' + (c.saved > 0 ? ' pos' : '')}><CountMoney cents={Math.max(0, c.saved)} money={money} /></b>{c.debtPaid > 0 && <small>+ {money(c.debtPaid)} {L('em dívidas')}</small>}</W>
      <W i={5} span={2} cls="mrx-k ring" title={<><span aria-hidden="true">📈</span> {L('Taxa de poupança')}</>}>
        <div className="mrx-kr"><GoalRing r={go ? Math.min(1, rate / 0.2) : 0} size={58} tone={rate >= 0.2 ? 'done' : rate >= 0.1 ? 'warn' : 'over'}><b>{c.rate === null ? '—' : Math.round(rate * 100) + '%'}</b></GoalRing>
          {prevRate !== null && c.rate !== null && <small>{rate >= prevRate ? '▲' : '▼'} {L('vs')} {Math.round(prevRate * 100)}%</small>}</div></W>
      <W i={6} span={2} cls="mrx-k cat" title={<><span aria-hidden="true">🔥</span> {L('Mais gastaste em')}</>}>
        {top ? <><div className="mrx-kc"><CatIcon cat={catOf(top.catId) ?? {}} size={28} /><b>{catName(top.catId)}</b></div><small>{money(top.cents)} · {Math.round(top.share * 100)}%</small></> : <small>—</small>}</W>
      <W i={7} span={2} cls="mrx-k cat" title={<><span aria-hidden="true">🌿</span> {L('Mais poupaste em')}</>}>
        {sv ? <><div className="mrx-kc"><CatIcon cat={catOf(sv.catId) ?? {}} size={28} /><b>{catName(sv.catId)}</b></div><small className="pos">−{money(sv.cents)} {L('vs')} {prevName}</small></> : <small>{L('Sem grandes cortes este mês')}</small>}</W>
      <W i={8} span={6} cls="mrx-cheer" title={r.cheers.length ? L('Parabéns!') : L('O que correu bem')}>
        {good.length ? <ul className="mrx-lines">{good.map((x, i) => <li key={x.k} style={{ '--i': i } as CSSProperties}><i aria-hidden="true">{x.e}</i><span><Em>{x.t}</Em></span></li>)}</ul> : <p className="mrx-note">{L('Este mês foi de ajustes. O próximo pode ser o teu melhor!')}</p>}
      </W>
      <W i={9} span={6} cls={'mrx-warn' + (misses.length || why.length ? '' : ' fine')} title={misses.length || why.length ? L('O que precisa de atenção') : L('Tudo no caminho certo')}>
        {misses.length || why.length ? <ul className="mrx-lines">{misses.map((x, i) => <li key={'m' + i} style={{ '--i': i } as CSSProperties}><i aria-hidden="true">{x.kind === 'limit' ? '🚦' : x.kind === 'debt' ? '💳' : x.kind === 'save' ? '🐷' : '🎯'}</i><span><Em>{missText(x)}</Em></span></li>)}
          {why.map((x, i) => <li key={'f' + i} style={{ '--i': i + misses.length } as CSSProperties}><i aria-hidden="true">⚠️</i><span><Em>{focusText(x, tx, money, catName)}</Em></span></li>)}</ul>
          : <p className="mrx-note">{L('Não há nada a corrigir: não falhaste nenhum compromisso.')}</p>}
        {(misses.length > 0 || why.length > 0) && showTab(r, 'ins') && <button type="button" className="mrx-link" onClick={() => setView('ins')}>{L('Ver como melhorar')}<Ic d="M5 12h14M13 6l6 6-6 6" size={13} /></button>}
      </W>
    </div>
  );
}

function winText(x: Win, tx: Texts, money: (c: number) => string): string {
  void tx;
  switch (x.kind) {
    case 'rate': return f(L('Poupaste {p}% do rendimento'), { p: x.pct ?? 0 });
    case 'spendLow': return f(L('Gastaste {v} menos do que o habitual'), { v: money(x.cents ?? 0) });
    case 'limitsOk': return L('Todos os limites respeitados');
    case 'goalMoved': return f(L('{v} postos em objetivos (ex.: «{n}»)'), { v: money(x.cents ?? 0), n: x.name ?? '' });
    case 'debtDown': return f(L('As dívidas desceram {v}'), { v: money(x.cents ?? 0) });
    case 'plansOk': return L('Todos os compromissos cumpridos');
    case 'netUp': return f(L('O resultado líquido subiu {v} face ao mês anterior'), { v: money(x.cents ?? 0) });
  }
}
function focusText(x: Focus, tx: Texts, money: (c: number) => string, catName: (id?: string) => string): string {
  switch (x.kind) {
    case 'deficit': return f(L('Gastaste mais {v} do que recebeste'), { v: money(x.cents ?? 0) });
    case 'limitOver': return f(L('Limite de {c} ultrapassado em {v} (+{p}%)'), { c: catName(x.catId), v: money(x.cents ?? 0), p: x.pct ?? 0 });
    case 'planMiss': return x.cents ? f(L('Meta «{n}»: faltaram {v} este mês'), { n: x.name ?? '', v: money(x.cents) }) : f(L('Meta «{n}»: está a atrasar-se'), { n: x.name ?? '' });
    case 'spendHigh': return f(L('Gastos {v} acima do habitual'), { v: money(x.cents ?? 0) });
    case 'oneoff': return f(L('Gasto pontual de {c}: {t}'), { c: money(x.cents ?? 0), t: x.name ?? '' });
    case 'rateLow': return f(L('Taxa de poupança baixa: {p}%'), { p: x.pct ?? 0 });
    case 'noEmergency': return L('Ainda não tens fundo de emergência');
    case 'subs': return f(L('{n} subscrições custam {v} por ano'), { n: x.name ?? '', v: money(x.cents ?? 0) });
  }
  void tx;
}

// ───────────────────────── resumo completo: evolução
function Evolution({ r, money, go, keyName, lang }: ViewProps) {
  const [hov, setHov] = useState<number | null>(null);
  const tr = r.trend, mx = Math.max(1, ...tr.map((t) => Math.max(t.income, t.spent))), cur = tr.length - 1, sel = hov ?? cur, s0 = tr[sel], av = r.avg3, h = r.core.health;
  const row = (label: string, now: number, avg: number | undefined, goodUp: boolean, fmt: (n: number) => string) => {
    const d = avg && avg > 0 ? Math.round(((now - avg) / avg) * 100) : null;
    return <li><span>{label}</span><b>{fmt(now)}</b>{avg !== undefined && <small>{L('média')} {fmt(avg)}</small>}{d !== null && d !== 0 && <em className={'mrx-dl ' + (Math.abs(d) < 5 ? 'mid' : (d >= 0) === goodUp ? 'ok' : 'bad')}>{d >= 0 ? '▲' : '▼'} {Math.abs(d)}%</em>}</li>;
  };
  return (
    <div className="mrx-wgrid">
      <W i={0} span={8} title={L('Últimos 6 meses')} what={L('Passa o rato (ou toca) numa coluna para ver os valores desse mês.')}>
        <div className="mrx-read"><b>{cap(keyName(s0.key))}</b><span className="g">{L('Recebido')} {money(s0.income)}</span><span className="v">{L('Gasto')} {money(s0.spent)}</span><span className={s0.net >= 0 ? 'g' : 'r'}>{L('Líquido')} {s0.net < 0 ? '−' : ''}{money(Math.abs(s0.net))}</span></div>
        <svg className="mrx-bars" viewBox="0 0 360 150" role="img" aria-label={L('Últimos 6 meses')}>
          {[0.25, 0.5, 0.75, 1].map((q) => <line key={q} x1="0" x2="360" y1={130 - q * 110} y2={130 - q * 110} />)}
          {tr.map((t, i) => { const x0 = i * 60 + 8, hi = (t.income / mx) * 110, hs = (t.spent / mx) * 110; return (
            <g key={t.key} className={i === sel ? 'on' : ''} onMouseEnter={() => setHov(i)} onMouseLeave={() => setHov(null)} onClick={() => setHov(i)}>
              <rect className="hit" x={i * 60} y="0" width="60" height="150" />
              <rect className="in" x={x0} y={130 - hi} width="19" height={hi} rx="4" style={{ transform: `scaleY(${go ? 1 : 0})`, transitionDelay: i * 70 + 'ms' }} />
              <rect className="out" x={x0 + 22} y={130 - hs} width="19" height={hs} rx="4" style={{ transform: `scaleY(${go ? 1 : 0})`, transitionDelay: i * 70 + 40 + 'ms' }} />
              <text x={x0 + 21} y="146">{new Date(Number(t.key.slice(0, 4)), Number(t.key.slice(5)) - 1, 1).toLocaleDateString(lang, { month: 'short' })}</text>
            </g>); })}
        </svg>
        <div className="mrx-leg"><span className="in">{L('Recebido')}</span><span className="out">{L('Gasto')}</span></div>
      </W>
      <W i={1} span={4} title={L('Comparado com a tua média')} what={av ? f(L('Os últimos {n} meses anteriores.'), { n: av.n }) : L('Precisas de mais um mês para comparar.')}>
        <ul className="mrx-cmp">
          {row(L('Recebido'), r.core.income, av?.income, true, money)}
          {row(L('Gasto'), r.core.spent, av?.spent, false, money)}
          {row(L('Poupado'), Math.max(0, r.core.saved), av?.saved, true, money)}
          {r.core.rate !== null && row(L('Taxa de poupança'), Math.round(r.core.rate * 100), av?.rate != null ? Math.round(av.rate * 100) : undefined, true, (n) => n + '%')}
        </ul>
      </W>
      <W i={2} span={6} cls="mrx-health" title={L('Saúde financeira')} what={L('Uma nota de 0 a 100 que junta poupança, controlo de gastos, equilíbrio do mês e dívidas.')}>
        <div className="mrx-hl"><Ring value={h.score} go={go} tone={h.level ? LEVEL_TONE[h.level] : 'neu'} /><div><b className={'lv ' + (h.level ? LEVEL_TONE[h.level] : '')}>{h.level ? levelLabel(h.level) : L('Ainda sem dados suficientes')}</b></div></div>
        <ul className="mrx-parts">{h.parts.map((q) => <li key={q.key}><div><span>{partLabel(q.key)}</span><em>{q.score}/{q.max}</em></div><i><b style={{ width: go ? Math.round((q.score / q.max) * 100) + '%' : '0%' }} className={q.score / q.max >= 0.7 ? 'g' : q.score / q.max >= 0.4 ? 'm' : 'r'} /></i></li>)}</ul>
      </W>
      <W i={3} span={6} title={L('Taxa de poupança ao longo do tempo')} what={L('Quanto do que recebeste ficou de lado em cada mês.')}>
        <Spark vals={tr.map((t) => (t.rate ?? 0) * 100)} go={go} tone="up" />
        <div className="mrx-rates">{tr.map((t, i) => <span key={t.key} className={i === cur ? 'on' : ''}><small>{new Date(Number(t.key.slice(0, 4)), Number(t.key.slice(5)) - 1, 1).toLocaleDateString(lang, { month: 'short' })}</small><b>{t.rate === null ? '—' : Math.round(t.rate * 100) + '%'}</b></span>)}</div>
      </W>
    </div>
  );
}

// ───────────────────────── metas
function GoalsTab({ r, money, go, keyName, to }: ViewProps) {
  const gs = r.goals, done = gs.filter((g) => g.status === 'done'), run = gs.filter((g) => g.status !== 'done');
  const card = (g: GoalEvo, i: number) => {
    const tone = g.status === 'done' ? 'done' : g.status === 'late' ? 'over' : g.paused ? '' : g.status === 'idle' ? 'warn' : '';
    const badge = g.status === 'done' ? <Badge tone="ok">{L('Cumprida')} 🎉</Badge> : g.paused ? <Badge tone="info">{L('Em pausa')}</Badge> : g.status === 'late' ? <Badge tone="bad">{L('Atrasada')}</Badge> : g.status === 'idle' ? <Badge tone="mid">{L('Parada')}</Badge> : <Badge tone="ok">{L('No ritmo')}</Badge>;
    return (
      <W key={g.id} i={i + 1} span={gs.length > 1 ? 6 : 12} cls={'mrx-goalw named ' + g.status} title={g.name}>
        <div className="mrx-gw"><GoalRing r={go ? g.pct : 0} size={92} tone={tone}><b>{g.status === 'done' ? '✓' : Math.round(g.pct * 100) + '%'}</b></GoalRing>
          <div className="mrx-gwi">{badge}
            <p className="n"><Em>{g.status === 'done' ? f(L('Parabéns! Chegaste aos {v}.'), { v: money(g.target) }) : f(L('Faltam {v} de {t}'), { v: money(g.left), t: money(g.target) })}</Em></p>
            <p className="s"><Em>{g.planned > 0 ? f(L('Juntaste {a} de {b} planeados'), { a: money(g.added), b: money(g.planned) }) : g.added > 0 ? f(L('+{c} este mês'), { c: money(g.added) }) : L('Nada adicionado este mês')}</Em></p>
            {g.status !== 'done' && !g.paused && g.etaKey && <p className="s"><Em>{f(L('A este ritmo chegas lá em {d}'), { d: keyName(g.etaKey, true) })}{g.onTrack !== null ? (g.onTrack ? ' · ' + L('a tempo') : ' · ' + L('depois da data pretendida')) : ''}</Em></p>}
          </div></div>
        {g.accel && <div className="mrx-room"><span aria-hidden="true">🚀</span><p><Em>{f(L('Tens margem: juntando mais {v} por mês chegas {n} meses mais cedo.'), { v: money(g.accel.extra), n: g.accel.monthsSaved })}</Em></p><button type="button" onClick={() => to('/metas')}>{L('Ver metas')}</button></div>}
        {g.status === 'late' && g.need ? <div className="mrx-room bad"><span aria-hidden="true">⚠️</span><p><Em>{f(L('Para chegar a tempo precisas de juntar {v} por mês.'), { v: money(g.need) })}</Em></p></div> : null}
      </W>
    );
  };
  if (!gs.length) return <div className="mrx-wgrid"><W i={0} span={12} title={L('Metas')} what={L('Como cada meta avançou e se chega a tempo.')}><p className="mrx-note">{L('Sem objetivos ativos. Cria um para veres aqui como avança.')}</p><div className="mrx-acts"><button type="button" onClick={() => to('/metas')}>{L('Criar uma meta')}<Ic d="M5 12h14M13 6l6 6-6 6" size={13} /></button></div></W></div>;
  return (
    <div className="mrx-wgrid">
      {done.length > 0 && <W i={0} span={12} cls="mrx-hail" title={L('Metas cumpridas')}><p className="mrx-hail-t"><Em>{done.length === 1 ? f(L('Parabéns! Concluíste «{n}»! 🎉'), { n: done[0].name }) : f(L('Parabéns! Concluíste {n} metas este mês! 🎉'), { n: done.length })}</Em></p></W>}
      {done.map((g, i) => card(g, i))}
      {run.length > 0 && <h4 className="mrx-sec">{L('Em curso')}</h4>}
      {run.map((g, i) => card(g, i + done.length))}
    </div>
  );
}

// ───────────────────────── limites
function LimitsTab({ r, money, go, catName, catOf, to }: ViewProps) {
  const ls = r.plans.limits, ok = ls.filter((l) => l.status !== 'over'), over = ls.filter((l) => l.status === 'over');
  const card = (l: LimitStatus, i: number) => (
    <W key={l.catId} i={i + 1} span={4} cls={'mrx-lim ' + l.status}>
      <div className="mrx-lw"><GoalRing r={go ? Math.min(1, l.pct) : 0} size={78} tone={l.status === 'over' ? 'over' : l.status === 'near' ? 'warn' : 'done'}><b>{Math.round(l.pct * 100)}%</b></GoalRing>
        <div><div className="ci"><CatIcon cat={catOf(l.catId) ?? {}} size={24} /><b>{catName(l.catId)}</b></div><p><Em>{f(L('{a} de {b}'), { a: money(l.spent), b: money(l.limit) })}</Em></p></div></div>
      {l.status === 'over' ? <Badge tone="bad">{f(L('Ultrapassado: +{v} (+{p}%)'), { v: money(l.excess), p: Math.round(l.excessPct * 100) })}</Badge> : l.status === 'near' ? <Badge tone="mid">{L('Quase no limite')}</Badge> : <Badge tone="ok">{f(L('Respeitado: sobram {v}'), { v: money(l.limit - l.spent) })}</Badge>}
    </W>
  );
  if (!ls.length) return <div className="mrx-wgrid"><W i={0} span={12} title={L('Limites do mês')} what={L('O que gastaste em cada categoria face ao limite que definiste.')}><p className="mrx-note">{L('Ainda não definiste limites para este mês. Um limite ajuda-te a travar a tempo.')}</p><div className="mrx-acts"><button type="button" onClick={() => to('/orcamentos')}>{L('Definir limites')}<Ic d="M5 12h14M13 6l6 6-6 6" size={13} /></button></div></W></div>;
  return (
    <div className="mrx-wgrid">
      <W i={0} span={12} cls={'mrx-lsum ' + (over.length === 0 ? 'ok' : ok.length >= ls.length / 2 ? 'mid' : 'bad')} title={L('Limites do mês')} what={L('O que gastaste em cada categoria face ao limite que definiste.')}>
        <div className="mrx-lsum-b"><p className="mrx-lsum-t"><Em>{f(L('Respeitaste {a} de {b} limites.'), { a: ok.length, b: ls.length })}</Em></p>
          <div className={'mrx-box ' + (over.length === 0 ? 'ok' : ok.length >= ls.length / 2 ? 'mid' : 'bad')}>{over.length === 0 ? L('Todos os limites respeitados 👏') : f(L('{c} ultrapassado(s)'), { c: over.length })}</div></div>
        <span className="mrx-bar"><i style={{ width: go ? Math.round((ok.length / ls.length) * 100) + '%' : '0%' }} /></span>
      </W>
      {over.length > 0 && <h4 className="mrx-sec bad">{L('Ultrapassados')}</h4>}{over.map((l, i) => card(l, i))}
      {ok.length > 0 && <h4 className="mrx-sec ok">{L('Respeitados')}</h4>}{ok.map((l, i) => card(l, i + over.length))}
    </div>
  );
}

// ───────────────────────── poupanças
function SavingsTab({ r, money, go, keyName, y, m }: ViewProps) {
  const sp = r.split, tot = sp.spent + sp.saved + sp.debt + sp.left, pl = r.plans;
  const when = (months: number | null) => (months === null ? '' : keyName(`${new Date(y, m + months, 1).getFullYear()}-${String(new Date(y, m + months, 1).getMonth() + 1).padStart(2, '0')}`, true));
  const legend: Array<[string, string, number]> = [[L('Gasto'), '#8b7cf6', sp.spent], [L('Poupado'), '#22c55e', sp.saved], [L('Dívidas'), '#d9a24b', sp.debt], [L('Sobrou'), '#5fd4c4', sp.left]];
  const moved = sp.saved + sp.debt, ico = { save: '🐷', goal: '🎯', debt: '💳' };
  return (
    <div className="mrx-wgrid">
      <W i={0} span={5} title={L('Para onde foi o rendimento')} what={L('Como se repartiu o que recebeste este mês.')}>
        <div className="mrx-split"><Donut go={go} size={150} segs={legend.map(([, c, v]) => ({ v, c }))}><b>{tot > 0 ? Math.round(((sp.saved + sp.debt) / tot) * 100) + '%' : '—'}</b><small>{L('de lado')}</small></Donut>
          <ul>{legend.map(([l, c, v]) => <li key={l}><i style={{ background: c }} /><span>{l}</span><b>{money(v)}</b></li>)}</ul></div>
      </W>
      <W i={1} span={7} title={L('Para onde foi o dinheiro posto de lado')} what={moved > 0 ? f(L('Passaste {v} para poupanças e dívidas.'), { v: money(moved) }) : L('Este mês não passaste dinheiro para poupanças nem dívidas.')}>
        {r.dest.length ? <ul className="mrx-dest">{r.dest.map((d, i) => <li key={d.kind + d.name} style={{ '--i': i } as CSSProperties}><i aria-hidden="true">{ico[d.kind]}</i><span>{d.name}<small>{d.kind === 'save' ? L('Poupança') : d.kind === 'goal' ? L('Meta') : L('Dívida')}</small></span><b>{money(d.cents)}</b></li>)}</ul> : <p className="mrx-note">{L('Nada passou para poupanças, metas ou dívidas.')}</p>}
      </W>
      <W i={2} span={12} title={L('Planos de poupança')} what={L('Se pusseste de lado o valor planeado e quando chegas ao objetivo.')}>
        {pl.saves.length ? <div className="mrx-rows">{pl.saves.map((x: SavePlan) => (
          <div key={x.id} className="mrx-row2"><GoalRing r={go ? x.ratio : 0} size={64} tone={x.ratio >= 1 ? 'done' : ''}><b>{Math.round(x.ratio * 100)}%</b></GoalRing>
            <div><b>{x.name}</b><p><Em>{x.target > 0 ? f(L('{a} de {b}'), { a: money(x.balance), b: money(x.target) }) : money(x.balance)}</Em></p>
              <div className="bs">{x.met !== null && <Badge tone={x.met ? 'ok' : 'bad'}>{x.met ? f(L('Pusseste {a} de {b} planeados'), { a: money(x.added), b: money(x.planned) }) : f(L('Faltaram {v} do plano mensal'), { v: money(x.planned - x.added) })}</Badge>}
                {x.deadline && x.onTime !== null && <Badge tone={x.onTime ? 'ok' : 'bad'}>{x.onTime ? L('A tempo para a data pretendida') : L('Depois da data pretendida')}</Badge>}</div>
              {x.etaMonths !== null && x.etaMonths > 0 && <small><Em>{f(L('A este ritmo chegas lá em {d}'), { d: when(x.etaMonths) })}</Em></small>}</div></div>))}</div>
          : <p className="mrx-note">{L('Ainda não tens planos de poupança com valor por mês.')}</p>}
      </W>
    </div>
  );
}

// ───────────────────────── dívidas
function DebtsTab({ r, money, go, keyName, to, y, m }: ViewProps) {
  const ds = r.plans.debts, paid = sum(ds.map((d) => d.paid)), left = sum(ds.map((d) => d.left)), red = sum(ds.map((d) => d.reduced));
  const when = (months: number | null) => (months === null ? '' : keyName(`${new Date(y, m + months, 1).getFullYear()}-${String(new Date(y, m + months, 1).getMonth() + 1).padStart(2, '0')}`, true));
  if (!ds.length) return <div className="mrx-wgrid"><W i={0} span={12} title={L('Dívidas')} what={L('Se pagaste a prestação planeada e se há folga para acabar mais cedo.')}><p className="mrx-note">{L('Não tens dívidas registadas. Sem dívidas, mais dinheiro para ti!')}</p></W></div>;
  return (
    <div className="mrx-wgrid">
      <W i={0} span={4} cls="mrx-k" title={<><span aria-hidden="true">💸</span> {L('Pago este mês')}</>}><b className="mrx-kv pos"><CountMoney cents={paid} money={money} /></b><small>{L('em prestações e abates')}</small></W>
      <W i={1} span={4} cls="mrx-k" title={<><span aria-hidden="true">📉</span> {L('Dívida a descer')}</>}><b className={'mrx-kv' + (red > 0 ? ' pos' : '')}><CountMoney cents={red} money={money} /></b><small>{L('menos do que no mês anterior')}</small></W>
      <W i={2} span={4} cls="mrx-k" title={<><span aria-hidden="true">🧱</span> {L('Ainda falta pagar')}</>}><b className="mrx-kv"><CountMoney cents={left} money={money} /></b><small>{L('no total das dívidas')}</small></W>
      {ds.map((d: DebtPlanStatus, i) => (
        <W key={d.id} i={i + 3} span={ds.length > 1 ? 6 : 12} cls={'mrx-debt named' + (d.paidOff ? ' done' : '')} title={d.name}>
          <div className="mrx-gw"><GoalRing r={go ? d.ratio : 0} size={88} tone={d.paidOff ? 'done' : 'debt'}><b>{d.paidOff ? '✓' : Math.round(d.ratio * 100) + '%'}</b></GoalRing>
            <div className="mrx-gwi">
              {d.paidOff ? <Badge tone="ok">{L('Paga na totalidade')} 🎊</Badge> : d.met !== null ? <Badge tone={d.met ? 'ok' : 'bad'}>{d.met ? L('Prestação cumprida') : L('Prestação em falta')}</Badge> : null}
              <p className="n"><Em>{d.paidOff ? L('Parabéns! Esta dívida ficou paga.') : f(L('Faltam {v}'), { v: money(d.left) })}</Em></p>
              <p className="s"><Em>{L('Saldo')}: {money(d.prevLeft)} → <b>{money(d.left)}</b>{d.reduced > 0 && <em className="mrx-dl ok"> ▼ {money(d.reduced)}</em>}</Em></p>
            </div></div>
          {d.planned > 0 && <div className="mrx-vs"><div><small>{L('Planeado')}</small><span className="mrx-bar"><i style={{ width: '100%' }} /></span><b>{money(d.planned)}</b></div><div><small>{L('Pago')}</small><span className={'mrx-bar ' + (d.met ? 'ok' : 'bad')}><i style={{ width: go ? Math.min(100, Math.round((d.paid / d.planned) * 100)) + '%' : '0%' }} /></span><b>{money(d.paid)}</b></div></div>}
          {d.months !== null && d.months > 0 && !d.paidOff && <div className="mrx-end"><span>{L('Data final prevista')}</span><b><span aria-hidden="true">📅</span> {when(d.months)}</b>{d.deadline && d.onTime !== null && <Badge tone={d.onTime ? 'ok' : 'bad'}>{d.onTime ? L('a tempo') : L('depois da data pretendida')}</Badge>}</div>}
          {d.extra > 0 && <div className="mrx-room"><span aria-hidden="true">💡</span><p><Em>{d.monthsSaved ? f(L('Tens folga: pagando mais {v} por mês acabas {n} meses mais cedo.'), { v: money(d.extra), n: d.monthsSaved }) : f(L('Tens folga para pagar mais {v} por mês.'), { v: money(d.extra) })}</Em></p><button type="button" onClick={() => to('/contas?tab=debt')}>{L('Ver dívidas')}</button></div>}
        </W>
      ))}
    </div>
  );
}

// ───────────────────────── categorias
function CategoriesTab({ r, money, go, catName, catOf, keyName, sel, setSel }: ViewProps) {
  const rk = r.catRank, mx = Math.max(1, ...rk.map((x) => x.cents)), prevName = r.prev ? keyName(r.prev.key) : '', cut = sum(r.cats.over.map((x) => x.diff));
  return (
    <div className="mrx-wgrid">
      <W i={0} span={7} title={L('Ranking de despesas')} what={prevName ? f(L('Onde gastaste mais, comparado com {m}.'), { m: prevName }) : L('Onde gastaste mais este mês.')}>
        {rk.length ? <ul className="mrx-rank">{rk.map((x, i) => { const id = 'k' + x.catId; return (
          <li key={x.catId} className={(x.over ? 'over' : '') + (x.pct !== null && x.delta < 0 ? ' less' : '') + (sel === id ? ' open' : '')} style={{ '--i': i } as CSSProperties}>
            <button type="button" onClick={() => setSel(sel === id ? null : id)} aria-expanded={sel === id}>
              <span className="pos">{i + 1}</span><CatIcon cat={catOf(x.catId) ?? {}} size={30} />
              <span className="n"><b>{catName(x.catId)}</b><small><Em>{money(x.cents)} · {Math.round(x.share * 100)}% {L('do total')}</Em></small>{x.prev > 0 && x.delta !== 0 && <small className={'dd ' + (x.delta < 0 ? 'ok' : 'bad')}><Em>{x.delta < 0 ? f(L('−{v} vs mês anterior'), { v: money(-x.delta) }) : f(L('+{v} vs mês anterior'), { v: money(x.delta) })}</Em></small>}</span>
              <span className="tr" aria-hidden="true"><i style={{ width: go ? Math.round((x.cents / mx) * 100) + '%' : '0%' }} /></span>
              {x.pct === null ? <em className="mrx-dl info">{L('novo')}</em> : x.pct === 0 ? null : <em className={'mrx-dl ' + (Math.abs(x.pct) < 5 ? 'mid' : x.delta <= 0 ? 'ok' : 'bad')}>{x.delta <= 0 ? '▼' : '▲'} {Math.abs(x.pct)}%</em>}
              {x.over && <span className="mrx-above">{L('acima da média')}</span>}
            </button>
            {sel === id && <p className="mrx-more"><Em>{x.prev > 0 ? f(x.delta > 0 ? L('Gastaste mais {v} do que no mês anterior.') : L('Gastaste menos {v} do que no mês anterior.'), { v: money(Math.abs(x.delta)) }) : L('Categoria sem gastos no mês anterior.')}{x.avg > 0 ? ' ' + f(L('A tua média é {v}.'), { v: money(x.avg) }) : ''}</Em></p>}
          </li>); })}</ul> : <p className="mrx-note">{L('Sem despesas neste mês.')}</p>}
      </W>
      <W i={1} span={5} cls="mrx-cut" title={L('Onde podes reduzir')} what={L('Categorias acima da tua média habitual.')}>
        {r.cats.over.length ? <><ul className="mrx-lines">{r.cats.over.map((x, i) => <li key={x.catId} style={{ '--i': i } as CSSProperties}><i aria-hidden="true"><CatIcon cat={catOf(x.catId) ?? {}} size={26} /></i><span><b>{catName(x.catId)}</b> · <Em>{f(L('{v} acima da média'), { v: money(x.diff) })}</Em></span></li>)}</ul>
          <p className="mrx-room"><span aria-hidden="true">💡</span><span><Em>{f(L('Voltar à média nestas categorias poupava {v}.'), { v: money(cut) })}</Em></span></p></>
          : <p className="mrx-note">{L('Sem grandes diferenças face à tua média. Estás a manter o ritmo.')}</p>}
        {r.topSaved && <div className="mrx-room ok"><span aria-hidden="true">🌿</span><span><Em>{f(L('Boa! Em {c} gastaste menos {v} do que no mês anterior.'), { c: catName(r.topSaved.catId), v: money(r.topSaved.cents) })}</Em></span></div>}
      </W>
    </div>
  );
}

// ───────────────────────── insights e ações
function InsightsTab({ r, tx, money, go, catName, keyName, to }: ViewProps) {
  const prep = r.prep;
  const actText = (a: ActionRec): { e: string; t: string; d: string; to: string } => {
    switch (a.kind) {
      case 'limit': return a.catId ? { e: '🚦', t: f(L('Definir um limite para {c}'), { c: catName(a.catId) }), d: a.cents ? f(L('Sugestão: {v} por mês. Só tens de confirmar.'), { v: money(a.cents) }) : L('Trava os gastos antes de passares o valor.'), to: `/orcamentos?novo=1&cat=${encodeURIComponent(a.catId)}${a.cents ? '&valor=' + a.cents : ''}` } : { e: '🚦', t: L('Definir um limite'), d: L('Trava os gastos antes de passares o valor.'), to: '/orcamentos' };
      case 'goal': { const end = new Date(r.y, r.m + 13, 0); const q = a.cents ? `&nome=${encodeURIComponent(L('Meta do ano'))}&valor=${a.cents}&mensal=${a.monthly ?? 0}&data=${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}` : ''; return { e: '🎯', t: L('Criar uma nova meta'), d: a.cents ? f(L('Sugestão: juntar {v} por mês durante um ano. Só tens de confirmar.'), { v: money(a.monthly ?? 0) }) : L('Dá um objetivo concreto ao teu dinheiro.'), to: `/metas?nova=1${q}` }; }
      case 'emergency': return { e: '🛟', t: L('Criar o fundo de emergência'), d: L('3 meses de despesas guardados para imprevistos.'), to: '/contas?tab=emergency&novo=sugerido' };
      case 'debt': return { e: '💳', t: a.cents ? f(L('Pagar mais {v} a «{n}»'), { v: money(a.cents), n: a.name ?? '' }) : L('Abater uma dívida'), d: a.accId && a.cents ? L('A transferência fica pronta: só tens de confirmar.') : L('Acabas de pagar mais cedo e poupas em juros.'), to: a.accId ? `/transacoes?nova=1&para=${a.accId}${a.cents ? '&valor=' + a.cents : ''}&desc=${encodeURIComponent(L('Abate de dívida'))}` : '/contas?tab=debt' };
      case 'save': return { e: '🐷', t: a.cents ? f(L('Pôr {v} de lado'), { v: money(a.cents) }) : L('Pôr dinheiro de lado'), d: a.accId ? L('A transferência fica pronta: só tens de confirmar.') : L('Cria a conta de poupança e começa já.'), to: a.accId ? `/transacoes?nova=1&para=${a.accId}${a.cents ? '&valor=' + a.cents : ''}&desc=${encodeURIComponent(L('Poupança'))}` : `/contas?tab=savings&nova=1&nome=${encodeURIComponent(L('Poupanças'))}` };
      case 'subs': return { e: '🔁', t: L('Rever as subscrições'), d: a.cents ? f(L('Custam {v} por ano. Cancela as que já não usas.'), { v: money(a.cents) }) : L('Cancela as que já não usas.'), to: '/subscricoes' };
    }
  };
  return (
    <div className="mrx-wgrid">
      <W i={0} span={6} cls="mrx-cheer" title={<><span aria-hidden="true">✅</span> {L('O que correu bem')}</>}>
        {r.wins.length ? <ul className="mrx-lines">{r.wins.map((x, i) => <li key={x.kind} style={{ '--i': i } as CSSProperties}><i aria-hidden="true">✅</i><span><Em>{winText(x, tx, money)}</Em></span></li>)}</ul> : <p className="mrx-note">{L('Este mês foi de ajustes. O próximo pode ser o teu melhor!')}</p>}
      </W>
      <W i={1} span={6} cls="mrx-warn" title={<><span aria-hidden="true">⚠️</span> {L('O que pode melhorar')}</>}>
        {r.focus.length ? <ul className="mrx-lines">{r.focus.slice(0, 5).map((x, i) => <li key={x.kind} className={i === 0 ? 'first' : ''} style={{ '--i': i } as CSSProperties}><i aria-hidden="true">{i === 0 ? '🔥' : '•'}</i><span><Em>{focusText(x, tx, money, catName)}</Em></span></li>)}</ul> : <p className="mrx-note">{L('Não há nada a corrigir. Continua assim!')}</p>}
      </W>
      <W i={2} span={12} title={L('Ações recomendadas')} what={L('Passos concretos, ligados às funções da app. Toca para avançar.')}>
        {r.actions.length ? <div className="mrx-actions">{r.actions.map((a, i) => { const x = actText(a); return <button key={a.kind + (a.catId ?? '')} type="button" style={{ '--i': i } as CSSProperties} onClick={() => to(x.to)}><i aria-hidden="true">{x.e}</i><span><b>{x.t}</b><small><Em>{x.d}</Em></small></span><Ic d="M5 12h14M13 6l6 6-6 6" size={16} /></button>; })}</div> : <p className="mrx-note">{L('Estás com tudo em dia. Mantém o ritmo!')}</p>}
      </W>
      {prep && prep.enough && <W i={3} span={12} cls="mrx-prepw" title={f(L('Preparar {m}'), { m: keyName(prep.key) })} what={L('O que já está marcado para o mês que vem e quanto poderá sobrar. É uma estimativa.')}>
        <div className="mrx-pr"><span><small>{L('Rendimento esperado')}</small><b>{money(prep.incomeCents)}</b></span><span><small>{L('Contas fixas e prestações')}</small><b>−{money(prep.fixed + prep.reserve + prep.debts)}</b></span><span><small>{L('Dia a dia estimado')}</small><b>−{money(prep.daily)}</b></span>
          <span className={prep.available >= 0 ? 'ok' : 'bad'}><small>{prep.available >= 0 ? L('Pode sobrar') : L('Pode faltar')}</small><b><CountMoney cents={Math.abs(prep.available)} money={money} /></b></span></div>
        <p className="mrx-foot-note">{L('Previsão com o que já está marcado e a tua média: não é um valor confirmado.')}</p>
      </W>}
      <p className={'mrx-closing'}>{go ? quotes(r.tone)[(r.y * 12 + r.m) % 3] : ''}</p>
    </div>
  );
}

// ───────────────────────── conquistas e recordes
function WinsTab({ r, money, sel, setSel, keyName }: ViewProps) {
  const won = r.achievements.filter((a) => a.ok).length, recs = r.records;
  const rec = (k: RecordItem['kind']) => recs?.find((x) => x.kind === k);
  const recDefs: Array<[RecordItem['kind'], string, string]> = [['saved', '🏦', L('Melhor mês de poupança')], ['rate', '📊', L('Maior taxa de poupança')], ['spend', '🧘', L('Menores despesas')], ['debt', '⛓️', L('Maior pagamento de dívida')]];
  const a = r.achievements.find((x) => 'a' + x.id === sel);
  const detail = (() => {
    if (!a) return L('Toca numa medalha para ver como se ganha e como subir de nível.');
    const nx = a.nextIn === null ? L('Nível máximo: és Platina nesta conquista!') : a.tier === 0 ? ACH[a.id].how() : a.nextIn === 1 ? f(L('Mais 1 mês seguido para {t}'), { t: TIER_NAME((a.tier + 1) as Tier) }) : f(L('Mais {n} meses seguidos para {t}'), { n: a.nextIn, t: TIER_NAME(a.tier >= 3 ? 4 : ((a.tier + 1) as Tier)) });
    return `${ACH[a.id].title()}: ${a.ok ? f(L('{n} meses seguidos'), { n: a.streak }) + ' · ' + TIER_NAME(a.tier) : ACH[a.id].how()}. ${a.ok ? nx : ''}`;
  })();
  return (
    <div className="mrx-wgrid">
      <W i={0} span={8} cls="mrx-win" title={<>{L('Conquistas do mês')}<small>{f(L('{a} de {b} conquistas'), { a: won, b: r.achievements.length })}</small></>} what={L('Medalhas por bons hábitos. Sobem de nível com meses seguidos, não com dinheiro.')}>
        <div className="mrx-badges">{r.achievements.map((x, i) => <Medal key={x.id} a={x} i={i} on={sel === 'a' + x.id} pick={() => setSel(sel === 'a' + x.id ? null : 'a' + x.id)} />)}</div>
        <p className="mrx-more lg">{detail}</p>
      </W>
      <W i={1} span={4} cls="mrx-recs" title={L('Recordes pessoais')} what={L('Os teus melhores meses de sempre.')}>
        {!recs?.length ? <p className="mrx-note">{L('Precisas de pelo menos 2 meses com movimentos para veres recordes.')}</p> : <ul>
          {recDefs.map(([k, emo, lb]) => { const x = rec(k); return x ? (
            <li key={k} className={x.isNow ? 'new' : ''}><span aria-hidden="true">{emo}</span><span className="n"><small>{lb}</small><b>{k === 'rate' ? Math.round((x.rate ?? 0) * 100) + '%' : money(x.cents)}</b></span>
              <em>{x.isNow ? L('Novo recorde!') : cap(keyName(x.key))}</em></li>
          ) : null; })}
        </ul>}
      </W>
    </div>
  );
}

function Medal({ a, i, on, pick }: { a: Achievement; i: number; on: boolean; pick: () => void }) {
  return (
    <button type="button" className={'mrx-medal t' + a.tier + (a.ok ? ' ok' : '') + (on ? ' on' : '')} style={{ '--i': i } as CSSProperties} onClick={pick} aria-pressed={on}>
      <span className="e" aria-hidden="true">{a.ok ? ACH[a.id].emoji : '🔒'}</span>
      <b>{ACH[a.id].title()}</b>
      {a.tier > 0 ? <i className="tier">{TIER_NAME(a.tier)}</i> : <i className="tier lock">{L('Por ganhar')}</i>}
    </button>
  );
}
