// Regras de categoria: "se a descrição tiver X → categoria Y". Guardadas no aparelho (uma lista por conta).
// Usadas na importação de extratos e ao registar um movimento (escolhe a categoria sozinha).
import { currentDbName } from '../db/app-db';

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
/** Junta uma palavra: se já há regra para essa categoria, acrescenta-a a essa regra; se não, cria uma nova. */
export function addRuleWord(word: string, cat: string, rules: CatRule[] = loadRules()): { rules: CatRule[]; id: string } {
  const w = word.trim().toLowerCase();
  const clean = rules.map((r) => { const ws = ruleWords(r).filter((x) => norm(x) !== norm(w)); return ws.length ? { ...r, word: ws[0], more: ws.slice(1) } : null; }).filter(Boolean) as CatRule[];
  const same = clean.find((r) => r.cat === cat);
  if (same) return { rules: clean.map((r) => (r === same ? { ...r, more: [...(r.more ?? []), w] } : r)), id: same.id };
  const id = Math.random().toString(36).slice(2, 8);
  return { rules: [{ id, word: w, cat }, ...clean], id };
}
