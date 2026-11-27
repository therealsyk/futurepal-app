// Escrever valores: os dígitos entram pelos cêntimos (1 → 0,01; 100 → 1,00; 100000 → 1.000,00), como numa caixa registadora.
// Separadores como a pessoa lê: português/espanhol/francês "1.000,00", inglês "1,000.00". O valor guardado continua a ser lido
// por parseMoneyToCents (aceita os dois formatos).

/** Formata cêntimos para o campo (sem moeda). */
export function centsToInput(cents: number, lang = 'pt-PT'): string {
  const en = lang.startsWith('en'), dec = en ? '.' : ',', grp = en ? ',' : '.';
  const neg = cents < 0, c = Math.abs(Math.round(cents)), int = String(Math.floor(c / 100)), frac = String(c % 100).padStart(2, '0');
  return (neg ? '-' : '') + int.replace(/\B(?=(\d{3})+(?!\d))/g, grp) + dec + frac;
}

/** O que fica no campo depois de a pessoa escrever `raw` (só conta os dígitos). `signed`: permite "-" à frente. */
export function typeMoney(raw: string, lang = 'pt-PT', signed = false): string {
  const neg = signed && /^\s*-/.test(raw);
  const digits = raw.replace(/\D/g, '').replace(/^0+/, '').slice(0, 13);
  if (!digits) return neg ? '-' : '';
  return (neg ? '-' : '') + centsToInput(Number(digits), lang);
}
