// Regras de categoria: "se a descrição tiver X → categoria Y". Guardadas no aparelho (uma lista por conta).
// Usadas na importação de extratos e ao registar um movimento (escolhe a categoria sozinha).
import { currentDbName } from '../db/app-db';
import type { WalletDB, Transaction } from '../db/database';
import { askApplyChoice } from '../ui/applyPast';

export interface CatRule { id: string; word: string; cat: string; more?: string[] } // more: outras palavras que levam à mesma categoria
export const ruleWords = (r: CatRule) => [r.word, ...(r.more ?? [])].filter(Boolean);
const key = () => `wallet.catRules.${currentDbName()}`;
export const loadRules = (): CatRule[] => { try { return JSON.parse(localStorage.getItem(key()) || '[]') as CatRule[]; } catch { return []; } };
export const saveRules = (r: CatRule[]) => { try { localStorage.setItem(key(), JSON.stringify(r)); } catch { /* sem storage */ } window.dispatchEvent(new Event('wallet:cat-rules')); };
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
/** Categoria da primeira regra cuja palavra aparece na descrição (as palavras mais compridas primeiro). */
export function ruleCategory(description: string, rules: CatRule[] = loadRules(), validIds?: Set<string>): string | undefined {
  const d = norm(description);
  if (!d.trim()) return undefined;
  const pairs = rules.flatMap((r) => ruleWords(r).map((w) => ({ w, cat: r.cat })));
  return pairs.sort((a, b) => b.w.length - a.w.length).find((x) => d.includes(norm(x.w)) && (!validIds || validIds.has(x.cat)))?.cat;
}
/** Movimentos antigos que a regra mudaria (mesmos critérios de applyRuleToPast). Não altera nada. */
async function pastMatches(db: WalletDB, words: string[], catId: string): Promise<Transaction[]> {
  const ws = words.map((w) => norm(w).trim()).filter((w) => w.length >= 3);
  if (!ws.length || !catId) return [];
  const cat = await db.categories.get(catId);
  if (!cat || cat.deletedAt) return [];
  const type = cat.group === 'income' ? 'income' : 'expense';
  return (await db.transactions.toArray()).filter((t) => t.deletedAt === null && !t.transferId && !t.id.startsWith('tr-') && !t.id.startsWith('sal-')
    && t.type === type && t.categoryId !== catId && ws.some((w) => norm(t.description).includes(w)));
}
/** Quantos movimentos antigos passariam para a categoria (só conta). */
export async function countRuleToPast(db: WalletDB, words: string[], catId: string): Promise<number> { return (await pastMatches(db, words, catId)).length; }
/** Aplica uma regra ao passado: movimentos já registados cuja descrição tem alguma palavra passam para a categoria. Devolve quantos mudaram. */
export async function applyRuleToPast(db: WalletDB, words: string[], catId: string): Promise<number> {
  const hit = await pastMatches(db, words, catId);
  if (!hit.length) return 0;
  const now = new Date().toISOString();
  await db.transactions.bulkPut(hit.map((t) => ({ ...t, categoryId: catId, updatedAt: now })));
  return hit.length;
}
/** Pergunta (janela da app) se os movimentos antigos também devem mudar; se sim, aplica. Devolve quantos mudaram (0 se mantidos). */
export async function askApplyToPast(db: WalletDB, words: string[], catId: string, catName: string): Promise<number> {
  try {
    const n = await countRuleToPast(db, words, catId);
    if (n < 1) return 0;
    const ok = await askApplyChoice({ count: n, words, category: catName });
    if (!ok) return 0;
    const done = await applyRuleToPast(db, words, catId);
    if (done > 0) window.dispatchEvent(new Event('wallet:tx-saved'));
    return done;
  } catch { return 0; }
}
// Regra criada enquanto se regista um movimento: a pergunta fica à espera e só aparece depois de a pessoa acabar o registo.
const pending: Array<{ db: WalletDB; words: string[]; catId: string; catName: string }> = [];
export function queueApplyToPast(db: WalletDB, words: string[], catId: string, catName: string): void { pending.push({ db, words, catId, catName }); }
/** Mostra as perguntas que ficaram à espera (uma de cada vez). */
export async function flushApplyToPast(): Promise<void> {
  while (pending.length) { const q = pending.shift()!; await askApplyToPast(q.db, q.words, q.catId, q.catName); }
}
/** Junta uma palavra: se já há regra para essa categoria, acrescenta-a a essa regra; se não, cria uma nova. */
export function addRuleWord(word: string, cat: string, rules: CatRule[] = loadRules()): { rules: CatRule[]; id: string } {
  const w = word.trim().toLowerCase();
  const clean = rules.map((r) => { const ws = ruleWords(r).filter((x) => norm(x) !== norm(w)); return ws.length ? { ...r, word: ws[0], more: ws.slice(1) } : null; }).filter(Boolean) as CatRule[];
  const same = clean.find((r) => r.cat === cat);
  if (same) return { rules: clean.map((r) => (r === same ? { ...r, more: [...(r.more ?? []), w] } : r)), id: same.id };
  const id = Math.random().toString(36).slice(2, 8);
  return { rules: [{ id, word: w, cat }, ...clean], id };
}
