// Desafios: catálogo, medição automática, progressão (pontos, níveis, escudos, mimos) e avisos ocasionais.
// Os pontos e as recompensas calculam-se SEMPRE a partir do que a pessoa fez (movimentos, transferências, metas):
// não há contador guardado à parte, por isso nunca fica dessincronizado. Só as corridas (que desafio, quando começou) ficam guardadas.
import { allAccounts } from './accounts';
import { currentDbName, db } from '../db/app-db';
import type { Account, Category, Goal, Transaction, Transfer } from '../db/database';
import { NOTES_EVENT } from './planningAlerts';

/** Desafios escondidos por agora (página, menu, avisos, selos, guia). Pôr true para voltarem — nada se perde. */
export const CHALLENGES_ON = false;

export type ChKind = 'noCat' | 'logDaily' | 'save' | 'week52' | 'week52r' | 'check' | 'custom';
export type ChTheme = 'save' | 'spend' | 'org' | 'debt';
export interface ChDef { id: string; theme: ChTheme; emoji: string; title: string; text: string; kind: ChKind; days: number[]; keys?: string[]; amount?: number; steps?: string[]; treat?: string }
export const CH_DEFS: ChDef[] = [
  { id: 'save50', theme: 'save', emoji: '🐷', title: 'Guardar 50 €', text: 'Põe 50 € de lado numa poupança ou meta. Conta sozinho quando transferes.', kind: 'save', days: [14, 30], amount: 5000 },
  { id: 'save200', theme: 'save', emoji: '💰', title: 'Guardar 200 €', text: 'Um empurrão maior para o teu fundo de emergência.', kind: 'save', days: [30, 60], amount: 20000 },
  { id: 'w52', theme: 'save', emoji: '📅', title: '52 semanas', text: 'Na semana 1 guardas 1 €, na 2 guardas 2 €… No fim tens 1378 €.', kind: 'week52', days: [364] },
  { id: 'w52r', theme: 'save', emoji: '🔄', title: '52 semanas ao contrário', text: 'Começa com 52 € quando tens mais energia e vai descendo.', kind: 'week52r', days: [364] },
  { id: 'noDelivery', theme: 'spend', emoji: '🛵', title: 'Sem comida de fora', text: 'Nada de restaurantes nem entregas. Medido pelas tuas despesas.', kind: 'noCat', days: [7, 14, 30], keys: ['catFood'], treat: 'comida de fora' },
  { id: 'noCoffee', theme: 'spend', emoji: '☕', title: 'Café em casa', text: 'Sem cafés nem pastelarias fora de casa.', kind: 'noCat', days: [7, 14, 30], keys: ['catCoffee'], treat: 'cafés' },
  { id: 'noShop', theme: 'spend', emoji: '🛍️', title: 'Sem compras por impulso', text: 'Sem roupa nem compras não essenciais.', kind: 'noCat', days: [7, 14, 30], keys: ['catShopping', 'catClothes'], treat: 'compras' },
  { id: 'logDaily', theme: 'org', emoji: '✍️', title: 'Registar todos os dias', text: 'Regista pelo menos um movimento por dia. Ganhas o hábito em pouco tempo.', kind: 'logDaily', days: [7, 14, 30] },
  { id: 'subs', theme: 'org', emoji: '🔍', title: 'Rever subscrições', text: 'Uma lista rápida para cortar o que já não usas.', kind: 'check', days: [7], steps: ['Abrir Recorrentes', 'Marcar o que já não usas', 'Cancelar pelo menos uma', 'Registar quanto poupas por mês'] },
  { id: 'debt10', theme: 'debt', emoji: '⚡', title: 'Pagar 10% a mais', text: 'Este mês, paga 10% a mais numa dívida. Cada euro extra corta juros.', kind: 'check', days: [30], steps: ['Escolher a dívida', 'Ver no simulador quanto ganhas', 'Fazer o pagamento extra', 'Registar o pagamento'] },
];
export const CH_THEMES: Array<{ id: ChTheme; label: string; emoji: string }> = [{ id: 'save', label: 'Poupar', emoji: '🐷' }, { id: 'spend', label: 'Gastar menos', emoji: '✂️' }, { id: 'org', label: 'Organizar', emoji: '🗂️' }, { id: 'debt', label: 'Dívidas', emoji: '⚡' }];
export const chDef = (id: string) => CH_DEFS.find((x) => x.id === id);

// ── desafios à medida: a pessoa diz o que quer reduzir ou juntar e a app monta um plano em fases
export interface ChPhase { name: string; emoji: string; days: number; cap: number } // reduce: máximo a gastar na fase · save: valor acumulado a atingir
/** A que coisa da app o desafio está ligado: limite (id = categoria), meta, conta poupança ou conta de dívida. */
export interface ChLink { kind: 'budget' | 'goal' | 'savings' | 'debt'; id: string; name: string }
export interface ChCustom { mode: 'reduce' | 'save' | 'debt'; link?: ChLink; made?: string[]; label: string; emoji: string; words?: string; cat?: string; base: number; target: number; phases: ChPhase[] }
const PHASE_NAMES: Array<[string, string]> = [['Aquecimento', '🔥'], ['Ganhar ritmo', '⚡'], ['Quase lá', '🚀'], ['Novo hábito', '👑'], ['Mestre', '💎'], ['Lenda', '🏆']];
/** O desafio (catálogo ou à medida) de uma corrida. */
export function defOf(r: ChRun): ChDef | undefined {
  if (!r.custom) return chDef(r.def);
  const c = r.custom;
  return { id: 'custom', theme: c.mode === 'save' ? 'save' : c.mode === 'debt' ? 'debt' : 'spend', emoji: c.emoji, title: c.label, text: '', kind: 'custom', days: [r.days], steps: c.phases.map((p) => p.name), amount: c.target };
}
export const normTxt = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
/** Movimentos que contam para um desafio de reduzir (pela palavra na descrição e/ou pela categoria). */
export function matchTx(c: Pick<ChCustom, 'words' | 'cat'>, t: Transaction): boolean {
  if (t.type !== 'expense' || t.transferId) return false;
  if (c.cat && t.categoryId === c.cat) return true;
  const w = c.words ? normTxt(c.words) : '';
  return !!w && normTxt(t.description).includes(w);
}
/** Quanto se gasta por mês nisto (média dos últimos 90 dias), quantas vezes, e os últimos 6 meses (para o gráfico). */
export function spendSummary(c: Pick<ChCustom, 'words' | 'cat'>, txs: Transaction[], today: string) {
  const hit = txs.filter((t) => matchTx(c, t));
  const from = addDays(today, -90), last = hit.filter((t) => t.date >= from && t.date <= today);
  const monthly = Math.round(last.reduce((a, t) => a + t.amountCents, 0) / 3), times = Math.round((last.length / 3) * 10) / 10;
  const now = new Date(today + 'T12:00:00');
  const months = Array.from({ length: 6 }, (_, i) => { const d = new Date(now.getFullYear(), now.getMonth() - 5 + i, 1), k = isoDay(d).slice(0, 7); return { k, d, v: hit.filter((t) => t.date.startsWith(k)).reduce((a, t) => a + t.amountCents, 0) }; });
  const avgTicket = last.length ? Math.round(last.reduce((a, t) => a + t.amountCents, 0) / last.length) : 0;
  return { monthly, times, months, avgTicket, count: hit.length };
}
/** Plano para reduzir: n fases que descem do que gastas hoje até ao objetivo (em €/fase, arredondado a 1 €). */
export function reducePlan(baseMonthly: number, cut: number, n: number, days: number): ChPhase[] {
  const perPhase = (baseMonthly * days) / 30.4;
  return Array.from({ length: n }, (_, i) => ({ name: PHASE_NAMES[i][0], emoji: PHASE_NAMES[i][1], days, cap: Math.max(0, Math.round((perPhase * (1 - (cut * (i + 1)) / n)) / 100) * 100) }));
}
/** Plano para juntar: n marcos iguais até ao total. */
export function savePlan(total: number, n: number, days: number): ChPhase[] {
  return Array.from({ length: n }, (_, i) => ({ name: PHASE_NAMES[i][0], emoji: PHASE_NAMES[i][1], days, cap: Math.round((total * (i + 1)) / n) }));
}
export interface ChPhaseState { i: number; start: string; end: string; spent: number; cap: number; attempt: number; passed: number; over: boolean }
/** Quanto se pôs de lado / pagou desde o início: na meta, conta poupança ou dívida ligada (sem ligação: qualquer poupança ou meta). */
export function putInto(link: ChLink | undefined, d: ChData, from: string, to: string): number {
  const inWin = (x: string) => x >= from && x <= to;
  if (link?.kind === 'goal') {
    const g = d.goals.find((x) => x.id === link.id); if (!g) return 0;
    const accs = new Set(g.accountIds ?? []);
    return (g.contributions ?? []).filter((x) => inWin(x.date) && !(x.accountId && accs.has(x.accountId))).reduce((a, x) => a + Math.max(0, x.cents), 0)
      + d.trs.filter((t) => inWin(t.date) && accs.has(t.toAccountId) && !accs.has(t.fromAccountId)).reduce((a, t) => a + t.amountCents, 0);
  }
  if (link?.kind === 'savings' || link?.kind === 'debt') return d.trs.filter((t) => inWin(t.date) && t.toAccountId === link.id && t.fromAccountId !== link.id).reduce((a, t) => a + t.amountCents, 0);
  const sav = new Set(d.accs.filter((a) => a.type === 'savings').map((a) => a.id));
  return d.trs.filter((t) => inWin(t.date) && sav.has(t.toAccountId) && !sav.has(t.fromAccountId)).reduce((a, t) => a + t.amountCents, 0)
    + d.goals.reduce((a, g) => a + (g.contributions ?? []).filter((x) => inWin(x.date)).reduce((y, x) => y + Math.max(0, x.cents), 0), 0);
}
/** O que está ligado a desafios a decorrer ("goal:id", "budget:catId", "savings:id", "debt:id"). */
export function activeLinks(runs: ChRun[] = loadRuns()): Map<string, ChRun> {
  const m = new Map<string, ChRun>();
  if (!CHALLENGES_ON) return m;
  for (const r of runs) { const l = r.custom?.link ?? r.link; if (l && !r.ended) m.set(`${l.kind}:${l.id}`, r); }
  return m;
}
/** Percorre as fases no tempo: passa-se de fase quando se fica dentro do limite; se não, a fase repete-se (sem castigo). */
function measureCustom(r: ChRun, c: ChCustom, d: ChData, today: string): ChMeasure & { ph: ChPhaseState } {
  const stop = r.endedAt ?? today, n = c.phases.length;
  if (c.mode === 'save' || c.mode === 'debt') {
    const put = putInto(c.link, d, r.start, stop);
    const passed = c.phases.filter((p) => put >= p.cap).length, i = Math.min(passed, n - 1);
    const end = addDays(r.start, c.phases.reduce((a, p) => a + p.days, 0) - 1), pEnd = addDays(r.start, c.phases.slice(0, i + 1).reduce((a, p) => a + p.days, 0) - 1);
    return { done: passed, of: n, ratio: passed >= n ? 1 : Math.min(0.99, put / Math.max(1, c.target)), saved: put, end, left: Math.max(0, dayDiff(today, end) + 1), money: false,
      ph: { i, start: r.start, end: pEnd, spent: put, cap: c.phases[i].cap, attempt: 0, passed, over: false } };
  }
  const hit = d.txs.filter((t) => matchTx(c, t) && t.date >= r.start && t.date <= stop && afterStart(r, t));
  const sum = (a: string, b: string) => hit.filter((t) => t.date >= a && t.date <= b).reduce((x, t) => x + t.amountCents, 0);
  let t0 = r.start, i = 0, attempt = 0, cur: ChPhaseState | null = null;
  while (i < n) {
    const p = c.phases[i], pe = addDays(t0, p.days - 1), spent = sum(t0, pe < stop ? pe : stop);
    if (pe >= stop) { cur = { i, start: t0, end: pe, spent, cap: p.cap, attempt, passed: i, over: spent > p.cap }; break; }
    if (spent <= p.cap) { i++; attempt = 0; } else attempt++;
    t0 = addDays(pe, 1);
    if (attempt > 60) break; // segurança
  }
  const total = hit.reduce((a, t) => a + t.amountCents, 0), elapsed = Math.max(1, dayDiff(r.start, stop) + 1);
  const saved = Math.max(0, Math.round((c.base * elapsed) / 30.4 - total));
  if (!cur) { const last = c.phases[n - 1]; cur = { i: n - 1, start: t0, end: addDays(t0, -1), spent: 0, cap: last.cap, attempt: 0, passed: n, over: false }; }
  const rest = c.phases.slice(cur.i + 1).reduce((a, p) => a + p.days, 0), end = addDays(cur.end, rest);
  const part = cur.passed >= n ? 0 : cur.over ? 0 : Math.min(1, (dayDiff(cur.start, today) + 1) / c.phases[cur.i].days);
  return { done: cur.passed, of: n, ratio: cur.passed >= n ? 1 : Math.min(0.99, (cur.passed + part * 0.9) / n), saved, end, left: Math.max(0, dayDiff(today, end) + 1), ph: cur };
}

// ── corridas (o que a pessoa começou), guardadas por conta
export interface ChRun { id: string; def: string; start: string; days: number; paused: string | null; pausedDays: number; ticks: number[]; ended?: 'done' | 'quit'; endedAt?: string; custom?: ChCustom; startedAt?: string; link?: ChLink; made?: string[] }
export const CH_EVENT = 'wallet:challenges';
const key = () => `wallet.challenges.${currentDbName()}`;
export const loadRuns = (): ChRun[] => { try { return (JSON.parse(localStorage.getItem(key()) || '[]') as ChRun[]).filter((r) => defOf(r)); } catch { return []; } };
export const saveRuns = (r: ChRun[]) => { try { localStorage.setItem(key(), JSON.stringify(r)); } catch { /* sem storage */ } window.dispatchEvent(new Event(CH_EVENT)); window.dispatchEvent(new Event(NOTES_EVENT)); };

const afterStart = (r: ChRun, t: Transaction) => !(r.startedAt && t.date === r.start && t.createdAt < r.startedAt);
export const isoDay = (d: Date) => d.toLocaleDateString('sv-SE');
export const addDays = (s: string, n: number) => { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return isoDay(d); };
export const dayDiff = (a: string, b: string) => Math.round((Date.parse(b + 'T12:00:00') - Date.parse(a + 'T12:00:00')) / 864e5);

export interface ChData { txs: Transaction[]; cats: Category[]; trs: Transfer[]; accs: Account[]; goals: Goal[] }
export async function loadChData(): Promise<ChData> {
  const [txs, cats, trs, accs, goals] = await Promise.all([db.transactions.toArray(), db.categories.toArray(), db.transfers.toArray(), allAccounts(db), db.goals.toArray()]);
  return { txs: txs.filter((t) => t.deletedAt === null), cats: cats.filter((c) => c.deletedAt === null), trs: trs.filter((t) => t.deletedAt === null), accs: accs.filter((a) => a.deletedAt === null), goals: goals.filter((g) => g.deletedAt === null) };
}

export interface ChMeasure { ph?: ChPhaseState; done: number; of: number; ratio: number; saved: number; end: string; money?: boolean; slips?: number; shields?: number; used?: number; left: number }
/** Mede um desafio: quanto já cumpriu (0–1), quanto se poupou (estimado) e os escudos. Um desafio terminado mede-se só até ao dia em que acabou. */
export function measure(r: ChRun, def: ChDef, d: ChData, today: string): ChMeasure & { ph?: ChPhaseState } {
  if (r.custom) return measureCustom(r, r.custom, d, today);
  const stop = r.endedAt ?? today;
  const elapsed = Math.max(0, Math.min(r.days, dayDiff(r.start, r.endedAt ?? r.paused ?? today) + 1 - r.pausedDays));
  const end = addDays(r.start, r.days - 1 + r.pausedDays + (r.paused ? dayDiff(r.paused, today) : 0));
  const left = Math.max(0, dayDiff(today, end) + 1);
  const live = d.txs.filter((t) => t.date >= r.start && t.date <= stop && afterStart(r, t));
  if (def.kind === 'noCat') {
    const ids = new Set(d.cats.filter((c) => def.keys!.includes(c.nameKey ?? '')).map((c) => c.id));
    const slips = live.filter((t) => t.type === 'expense' && ids.has(t.categoryId));
    const slipDays = new Set(slips.map((t) => t.date)).size;
    const before = d.txs.filter((t) => t.type === 'expense' && ids.has(t.categoryId) && t.date < r.start && t.date >= addDays(r.start, -60)).reduce((a, t) => a + t.amountCents, 0) / 60;
    // a cada 7 dias ganhas um escudo, que apaga um deslize
    const shields = Math.floor(elapsed / 7), used = Math.min(shields, slipDays), clean = Math.max(0, elapsed - slipDays + used);
    return { done: clean, of: r.days, ratio: clean / r.days, saved: Math.max(0, Math.round(before * elapsed - slips.reduce((a, t) => a + t.amountCents, 0))), end, left, slips: slipDays, shields, used };
  }
  if (def.kind === 'logDaily') {
    const days = new Set(live.map((t) => t.date)).size;
    return { done: Math.min(days, r.days), of: r.days, ratio: Math.min(1, days / r.days), saved: 0, end, left };
  }
  if (def.kind === 'save') {
    const put = putInto(r.link, d, r.start, stop);
    return { done: Math.min(put, def.amount!), of: def.amount!, ratio: Math.min(1, put / def.amount!), saved: put, end, left, money: true };
  }
  if (def.kind === 'week52' || def.kind === 'week52r') {
    const total = r.ticks.reduce((a, w) => a + (def.kind === 'week52' ? w : 53 - w) * 100, 0);
    return { done: r.ticks.length, of: 52, ratio: r.ticks.length / 52, saved: total, end, left };
  }
  return { done: r.ticks.length, of: def.steps!.length, ratio: r.ticks.length / def.steps!.length, saved: 0, end, left };
}

// ── progressão
export const CH_LEVELS = [
  { at: 0, emoji: '🌱', name: 'Semente', gift: 'Desafios de 7 e 14 dias' },
  { at: 150, emoji: '🌿', name: 'Rebento', gift: 'Desafios de 30 dias e "Guardar 200 €"' },
  { at: 400, emoji: '🌳', name: 'Árvore', gift: 'Mimos maiores: 25% do que poupaste' },
  { at: 800, emoji: '🌲', name: 'Floresta', gift: 'Desafios de 1 ano: "52 semanas"' },
  { at: 1500, emoji: '🏔️', name: 'Lenda', gift: 'Mimos de 30% do que poupaste' },
];
export const levelOf = (xp: number) => { let i = 0; CH_LEVELS.forEach((l, n) => { if (xp >= l.at) i = n; }); return i; };
export const treatPct = (lv: number) => (lv >= 4 ? 30 : lv >= 2 ? 25 : 20);
/** Nível (índice) a partir do qual um desafio/duração fica disponível. */
export const needLevel = (d: ChDef, days: number) => (d.kind === 'week52' || d.kind === 'week52r' ? 3 : d.id === 'save200' || days >= 30 ? 1 : 0);
/** Pontos que um desafio dá ao ser cumprido (inclui o bónus de +50). */
export const winPoints = (d: ChDef, days: number) => (d.kind === 'custom' ? (d.steps?.length ?? 0) * 40 + 50 : d.kind === 'save' ? Math.round(d.amount! / 100) : d.kind === 'check' ? d.steps!.length * 20 : d.kind.startsWith('week52') ? 52 * 30 : days * 10) + 50;
export const TREAT_DAYS = 14;
export interface ChTreat { run: string; emoji: string; what: string; cents: number; used: number; until: string }
export interface ChProgress { xp: number; level: number; shields: number; treats: ChTreat[]; saved: number; active: number }

export function progress(runs: ChRun[], d: ChData, today: string): ChProgress {
  let xp = 0, shields = 0, saved = 0;
  const raw: Array<ChTreat & { savedC: number }> = [];
  for (const r of runs) {
    const def = defOf(r); if (!def) continue;
    const m = measure(r, def, d, today);
    // 10 pontos por dia cumprido, 30 por semana nos de 1 ano, 1 por cada euro guardado, 20 por passo da lista; +50 ao cumprir
    xp += def.kind === 'custom' ? m.done * 40 + (m.ratio >= 1 ? 50 : 0) : def.kind === 'save' ? Math.round(m.done / 100) : def.kind === 'check' ? m.done * 20 : def.kind.startsWith('week52') ? m.done * 30 : m.done * 10;
    if (r.ended === 'done' || m.ratio >= 1) xp += 50;
    saved += m.saved;
    if (!r.ended) shields += Math.max(0, (m.shields ?? 0) - (m.used ?? 0));
    if (r.ended === 'done' && (def.kind === 'noCat' || r.custom?.mode === 'reduce') && m.saved > 0 && r.endedAt && dayDiff(r.endedAt, today) <= TREAT_DAYS) {
      const ids = new Set(d.cats.filter((c) => (def.keys ?? []).includes(c.nameKey ?? '')).map((c) => c.id));
      const used = d.txs.filter((t) => t.type === 'expense' && (r.custom ? matchTx(r.custom, t) : ids.has(t.categoryId)) && t.date > r.endedAt!).reduce((a, t) => a + t.amountCents, 0);
      raw.push({ run: r.id, emoji: def.emoji, what: def.treat ?? def.title, cents: 0, used, until: addDays(r.endedAt, TREAT_DAYS), savedC: m.saved });
    }
  }
  const level = levelOf(xp), pct = treatPct(level);
  const treats = raw.map(({ savedC, ...x }) => { const cents = Math.round((savedC * pct) / 100 / 100) * 100; return { ...x, cents, used: Math.min(x.used, cents) }; }).filter((x) => x.cents > 0);
  return { xp, level, shields, treats, saved, active: runs.filter((r) => !r.ended).length };
}

// ── avisos ocasionais: no máximo um aviso de desafios de cada vez e um novo a cada 3 dias (os importantes primeiro)
export interface ChNote { id: string; emoji: string; title: string; sub: string }
const NOTE_KEY = () => `wallet.chNote.${currentDbName()}`;
export function challengeNote(runs: ChRun[], d: ChData, today: string, seen: (id: string) => boolean, fill: (s: string, v: Record<string, string>) => string, L: (s: string) => string, money: (c: number) => string): ChNote | null {
  let cand: ChNote[] = [];
  for (const r of runs.filter((x) => !x.ended)) {
    const def = defOf(r); if (!def) continue;
    const m = measure(r, def, d, today), name = r.custom ? def.title : L(def.title);
    if (r.custom && m.ph && m.ph.passed > 0 && m.ratio < 1) cand.push({ id: `ch-phase:${r.id}:${m.ph.passed}`, emoji: r.custom.phases[m.ph.passed - 1].emoji, title: fill(L('Fase {n} concluída em {d}!'), { n: String(m.ph.passed), d: name }), sub: fill(L('Desbloqueaste a fase {p}. Vem ver o teu plano.'), { p: L(r.custom.phases[Math.min(m.ph.passed, r.custom.phases.length - 1)].name) }) });
    if (m.ratio >= 1) cand.push({ id: `ch-won:${r.id}`, emoji: '🎉', title: fill(L('Cumpriste o desafio {n}!'), { n: name }), sub: fill(L('Vem buscar os teus {p} pontos.'), { p: String(winPoints(def, r.days)) }) });
    else if (r.paused && dayDiff(r.paused, today) >= 5) cand.push({ id: `ch-paused:${r.id}:${r.paused}`, emoji: '⏸️', title: fill(L('Queres retomar {n}?'), { n: name }), sub: L('Está em pausa há uns dias. Continuas de onde ficaste, sem perder nada.') });
    else if (!r.paused && m.left <= 2 && m.ratio >= 0.7) cand.push({ id: `ch-near:${r.id}`, emoji: '🏁', title: m.left <= 1 ? fill(L('Último dia de {n}!'), { n: name }) : fill(L('Faltam {d} dias para cumprires {n}'), { d: String(m.left), n: name }), sub: L('Estás quase. Aguenta só mais um bocadinho.') });
    else if (!r.paused && m.ratio >= 0.5 && r.days >= 7) cand.push({ id: `ch-half:${r.id}`, emoji: '💪', title: fill(L('Já vais a meio de {n}'), { n: name }), sub: m.saved > 0 ? fill(L('Já poupaste {v} com este desafio.'), { v: money(m.saved) }) : L('Continua assim!') });
  }
  const p = progress(runs, d, today);
  for (const x of p.treats) { const dl = dayDiff(today, x.until); if (x.cents - x.used > 0 && dl <= 3 && dl >= 0) cand.push({ id: `ch-treat:${x.run}`, emoji: '🎁', title: fill(L('O teu mimo de {v} acaba em breve'), { v: money(x.cents - x.used) }), sub: fill(L('Podes gastá-lo em {w} sem sair do plano.'), { w: L(x.what) }) }); }
  // sugestão: só quem já usa a app, sem desafios há 3 semanas, no máximo uma por mês
  const lastAny = runs.reduce((a, r) => (r.start > a ? r.start : a), '');
  if (!runs.some((r) => !r.ended) && d.txs.length >= 20 && (!lastAny || dayDiff(lastAny, today) >= 21)) {
    const from = addDays(today, -30), spent = (keys: string[]) => { const ids = new Set(d.cats.filter((c) => keys.includes(c.nameKey ?? '')).map((c) => c.id)); return d.txs.filter((t) => t.type === 'expense' && ids.has(t.categoryId) && t.date >= from).reduce((a, t) => a + t.amountCents, 0); };
    const best = CH_DEFS.filter((x) => x.kind === 'noCat').map((x) => ({ x, v: spent(x.keys!) })).sort((a, b) => b.v - a.v)[0];
    if (best && best.v >= 2000) cand.push({ id: `ch-sugg:${today.slice(0, 7)}`, emoji: best.x.emoji, title: fill(L('Experimenta: {n} durante 7 dias'), { n: L(best.x.title) }), sub: fill(L('No último mês foram {v} nisto. Ganhas pontos e um mimo no fim.'), { v: money(best.v) }) });
  }
  cand = cand.filter((c) => !seen(c.id)); // já lidos ou dispensados não voltam
  if (!cand.length) return null;
  let last: { id: string; date: string } | null = null;
  try { last = JSON.parse(localStorage.getItem(NOTE_KEY()) || 'null'); } catch { /* */ }
  const keep = last && cand.find((c) => c.id === last!.id);
  if (keep) return keep; // o mesmo aviso continua até ser lido/dispensado
  if (last && dayDiff(last.date, today) < 3) return null; // espaçar: um novo aviso de desafios no máximo a cada 3 dias
  const pick = cand[0];
  try { localStorage.setItem(NOTE_KEY(), JSON.stringify({ id: pick.id, date: today })); } catch { /* */ }
  return pick;
}
