// Euribor 3M/6M/12M obtida sozinha, sem chave. Fonte: BCE Data Portal (CORS aberto, Access-Control-Allow-Origin: *).
// URL: https://data-api.ecb.europa.eu/service/data/FM/M.U2.EUR.RT.MM.EURIBOR3MD_+EURIBOR6MD_+EURIBOR1YD_.HSTA?lastNObservations=1&format=jsondata
// Validado em 2026-11-30 (curl + fetch com Origin localhost): último mês fechado 2026-10 = 3M 2,635 / 6M 2,975 / 12M 3,239.
// Série mensal (média do mês); o BPstat do Banco de Portugal não tem séries Euribor (só LISBOR antigas), por isso não serve.
import { allAccounts } from './accounts';
import type { WalletDB } from '../db/database';
import { joinDesc, splitDesc, variableRate } from './debtPlan';

export interface EuriborData { m3: number; m6: number; m12: number; date: string }

const KEY = 'wallet.euribor.v1', TTL = 12 * 3600 * 1000;
const URL_ECB = 'https://data-api.ecb.europa.eu/service/data/FM/M.U2.EUR.RT.MM.EURIBOR3MD_+EURIBOR6MD_+EURIBOR1YD_.HSTA?lastNObservations=1&format=jsondata';

interface Cached { at: number; data: EuriborData }
const readCache = (): Cached | null => { try { const c = JSON.parse(localStorage.getItem(KEY) || 'null'); return c && typeof c.at === 'number' && valid(c.data) ? c : null; } catch { return null; } };
const valid = (d: any): d is EuriborData => !!d && [d.m3, d.m6, d.m12].every((v) => typeof v === 'number' && Number.isFinite(v) && v >= -1 && v <= 15) && typeof d.date === 'string';

/** Lê a resposta SDMX-JSON do BCE; null se o formato não for o esperado. */
export function parseEcb(j: any): EuriborData | null {
  try {
    const ids: string[] = j.structure.dimensions.series.find((x: any) => x.id === 'PROVIDER_FM_ID').values.map((v: any) => v.id);
    const pos = j.structure.dimensions.series.findIndex((x: any) => x.id === 'PROVIDER_FM_ID');
    const date: string = j.structure.dimensions.observation[0].values[0].id, out: Record<string, number> = {};
    for (const [k, s] of Object.entries<any>(j.dataSets[0].series)) out[ids[Number(k.split(':')[pos])]] = Number(s.observations['0'][0]);
    const d = { m3: out.EURIBOR3MD_, m6: out.EURIBOR6MD_, m12: out.EURIBOR1YD_, date };
    return valid(d) ? { ...d, m3: round(d.m3), m6: round(d.m6), m12: round(d.m12) } : null;
  } catch { return null; }
}
const round = (n: number) => Math.round(n * 1000) / 1000;

/** Euribor atual: cache fresca (12h) → rede (8s) → cache velha → null. Nunca lança. */
export async function fetchEuribor(): Promise<EuriborData | null> {
  const c = readCache();
  if (c && Date.now() - c.at < TTL) return c.data;
  try {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 8000);
    try {
      const r = await fetch(URL_ECB, { signal: ctl.signal, headers: { Accept: 'application/json' } });
      if (!r.ok) throw new Error(String(r.status));
      const data = parseEcb(await r.json());
      if (!data) throw new Error('invalid');
      try { localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), data })); } catch { /* sem armazenamento */ }
      return data;
    } finally { clearTimeout(t); }
  } catch { return c?.data ?? null; }
}

export const euriborFor = (index: 3 | 6 | 12, d: EuriborData): number => (index === 3 ? d.m3 : index === 6 ? d.m6 : d.m12);

const dayDiff = (a: string, b: string) => Math.round((new Date(b + 'T12:00:00').getTime() - new Date(a + 'T12:00:00').getTime()) / 864e5);

/** Atualiza a Euribor das dívidas de taxa variável (se mudou ou passou mais de 1 dia). Silenciosa; devolve quantas mudou. */
export async function refreshVariableDebts(db: WalletDB, today: string): Promise<number> {
  try {
    const debts = (await allAccounts(db)).filter((a) => a.type === 'debt' && !a.deletedAt && splitDesc(a.description).plan?.rateKind === 'variable');
    if (!debts.length) return 0;
    const data = await fetchEuribor();
    if (!data) return 0;
    let n = 0;
    for (const a of debts) {
      const { text, plan } = splitDesc(a.description);
      if (!plan || plan.rateKind !== 'variable' || !plan.index || plan.spread === undefined) continue;
      const v = euriborFor(plan.index, data);
      if (v === plan.indexRate && plan.indexAt && dayDiff(plan.indexAt, today) <= 1) continue;
      await db.accounts.update(a.id, { description: joinDesc(text, { ...plan, indexRate: v, indexAt: today, rate: variableRate(v, plan.spread) }), updatedAt: new Date().toISOString() });
      n++;
    }
    return n;
  } catch { return 0; }
}
