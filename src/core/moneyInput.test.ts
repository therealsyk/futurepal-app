import { describe, expect, it } from 'vitest';
import { centsToInput, typeMoney } from './moneyInput';
import { parseMoneyToCents } from './money';

describe('escrever valores pelos cêntimos', () => {
  it('cada dígito empurra os anteriores para a esquerda', () => {
    expect(['1', '10', '100', '1000', '10000', '100000', '1000000', '10000000'].map((x) => typeMoney(x))).toEqual(['0,01', '0,10', '1,00', '10,00', '100,00', '1.000,00', '10.000,00', '100.000,00']);
    expect(typeMoney('100000000')).toBe('1.000.000,00');
  });
  it('apagar o último dígito tira o último cêntimo; zeros à esquerda e símbolos ignorados', () => {
    expect(typeMoney('1,0')).toBe('0,10');
    expect(typeMoney('−12,345')).toBe('123,45');
    expect(typeMoney('0')).toBe('');
  });
  it('inglês usa ponto decimal; o valor lê-se sempre bem', () => {
    expect(typeMoney('123456', 'en')).toBe('1,234.56');
    for (const s of ['1.234,56', '1,234.56', centsToInput(100000000)]) expect(parseMoneyToCents(s)).toBeGreaterThan(0);
    expect(parseMoneyToCents('1.234,56')).toBe(123456);
    expect(parseMoneyToCents(centsToInput(100000000))).toBe(100000000);
  });
  it('com sinal (saldo que pode ser negativo)', () => {
    expect(typeMoney('-5000', 'pt-PT', true)).toBe('-50,00');
    expect(typeMoney('-', 'pt-PT', true)).toBe('-');
  });
});
