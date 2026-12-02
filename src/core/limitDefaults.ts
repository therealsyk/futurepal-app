// Sugestões de limites para quem ainda não tem despesas registadas: categorias comuns com um valor típico por mês.
const TYPICAL: Array<[string, number]> = [['catGroceries', 25000], ['catFood', 15000], ['catCoffee', 3000], ['catGas', 10000], ['catTransport', 6000], ['catLeisure', 6000], ['catShopping', 10000], ['catClothes', 8000]];

/** Até 6 categorias de despesa comuns (as que existem), com um valor típico em cêntimos. */
export function commonLimitCats<T extends { id: string; nameKey?: string }>(cats: T[]): Array<{ c: T; v: number }> {
  const out: Array<{ c: T; v: number }> = [];
  for (const [k, v] of TYPICAL) { const c = cats.find((x) => x.nameKey === k); if (c) out.push({ c, v }); }
  if (!out.length) for (const c of cats.slice(0, 6)) out.push({ c, v: 10000 });
  return out.slice(0, 6);
}
