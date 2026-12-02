import { describe, it, expect } from 'vitest';
import { pctDelta } from './compare';

describe('pctDelta', () => {
  it('calcula a variação quando há valores nos dois períodos', () => {
    expect(pctDelta(150, 100)).toBeCloseTo(0.5);
    expect(pctDelta(50, 100)).toBeCloseTo(-0.5);
    expect(pctDelta(100, -100)).toBeCloseTo(2);
  });

  it('não compara sem dados no período anterior ou no atual', () => {
    expect(pctDelta(100, 0)).toBeNull();
    expect(pctDelta(0, 100)).toBeNull();
    expect(pctDelta(0, 0)).toBeNull();
  });
});
