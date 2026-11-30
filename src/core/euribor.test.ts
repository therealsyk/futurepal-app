import { beforeEach, describe, expect, it, vi } from 'vitest';
import { euriborFor, fetchEuribor, parseEcb } from './euribor';

const ecb = (a: number, b: number, c: number) => ({
  structure: { dimensions: { series: [{ id: 'FREQ' }, { id: 'PROVIDER_FM_ID', values: [{ id: 'EURIBOR1YD_' }, { id: 'EURIBOR3MD_' }, { id: 'EURIBOR6MD_' }] }], observation: [{ values: [{ id: '2026-10' }] }] } },
  dataSets: [{ series: { '0:0': { observations: { 0: [c] } }, '0:1': { observations: { 0: [a] } }, '0:2': { observations: { 0: [b] } } } }],
});
const ok = (j: unknown) => vi.fn(async () => ({ ok: true, json: async () => j }) as Response);

describe('euribor', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), clear: () => m.clear() });
  });
  it('sucesso: lê 3M/6M/12M e guarda cache', async () => {
    vi.stubGlobal('fetch', ok(ecb(2.6346818, 2.9746818, 3.2385909)));
    const d = await fetchEuribor();
    expect(d).toEqual({ m3: 2.635, m6: 2.975, m12: 3.239, date: '2026-10' });
    expect(euriborFor(6, d!)).toBe(2.975);
    expect(localStorage.getItem('wallet.euribor.v1')).toBeTruthy();
  });
  it('falha de rede: devolve a cache', async () => {
    localStorage.setItem('wallet.euribor.v1', JSON.stringify({ at: 1, data: { m3: 2, m6: 2.1, m12: 2.2, date: '2026-09' } }));
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    expect((await fetchEuribor())?.m6).toBe(2.1);
  });
  it('falha sem cache: null', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    expect(await fetchEuribor()).toBeNull();
  });
  it('dados inválidos: null', async () => {
    vi.stubGlobal('fetch', ok(ecb(99, 2, 3)));
    expect(await fetchEuribor()).toBeNull();
    expect(parseEcb({})).toBeNull();
  });
});
