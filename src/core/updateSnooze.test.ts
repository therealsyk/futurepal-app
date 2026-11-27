import { afterEach, describe, expect, it } from 'vitest';
import { isSnoozed, snoozeUpdate } from './updates';

const mem = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); }, clear: () => mem.clear(), key: () => null, length: 0 } as Storage;
afterEach(() => mem.clear());

describe('atualização: "Agora não" volta a lembrar', () => {
  it('4 h, depois 1 dia, depois de 3 em 3 dias', () => {
    const t = Date.parse('2026-11-25T10:00:00Z'), H = 3600e3;
    expect(snoozeUpdate('1.2.0', t) - t).toBe(4 * H);
    expect(snoozeUpdate('1.2.0', t) - t).toBe(24 * H);
    expect(snoozeUpdate('1.2.0', t) - t).toBe(72 * H);
    expect(snoozeUpdate('1.2.0', t) - t).toBe(72 * H);
    expect(isSnoozed('1.2.0', t + 71 * H)).toBe(true);
    expect(isSnoozed('1.2.0', t + 73 * H)).toBe(false);
  });
  it('uma versão nova recomeça do início e não fica escondida', () => {
    const t = Date.parse('2026-11-25T10:00:00Z');
    snoozeUpdate('1.2.0', t); snoozeUpdate('1.2.0', t);
    expect(isSnoozed('1.3.0', t)).toBe(false);
    expect(snoozeUpdate('1.3.0', t) - t).toBe(4 * 3600e3);
  });
});
