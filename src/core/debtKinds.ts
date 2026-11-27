// De que é uma dívida: dá o ícone da conta, sugere o nome e mostra os juros habituais desse tipo de crédito.
export interface DebtKind { id: string; label: string; icon: string; rate: [number, number] | null; months: number }
// rate = intervalo habitual de juros por ano (%); null = normalmente sem juros. months = prazo típico (para a dica).
export const DEBT_KINDS: DebtKind[] = [
  { id: 'home', label: 'Crédito habitação', icon: 'M3 10 12 3l9 7M5 10v10h14V10M10 20v-6h4v6', rate: [2, 4.5], months: 360 },
  { id: 'car', label: 'Crédito automóvel', icon: 'M5 11l2-5h10l2 5M4 11h16v6H4zM7 17v2M17 17v2M7.5 14h.01M16.5 14h.01', rate: [6, 10], months: 72 },
  { id: 'personal', label: 'Crédito pessoal', icon: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0', rate: [7, 13], months: 60 },
  { id: 'card', label: 'Cartão de crédito', icon: 'M3 6h18v12H3zM3 10h18M7 15h4', rate: [14, 20], months: 24 },
  { id: 'student', label: 'Crédito estudante', icon: 'M2 9l10-5 10 5-10 5zM6 11v5c3 2 9 2 12 0v-5M22 9v6', rate: [1.5, 4], months: 120 },
  { id: 'family', label: 'Família ou amigos', icon: 'M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6M22 19v-1a4 4 0 0 0-3-3.9M16 4.1a3 3 0 0 1 0 5.8', rate: null, months: 12 },
  { id: 'other', label: 'Outros', icon: 'M5 12h.01M12 12h.01M19 12h.01', rate: null, months: 0 },
];
export const debtKind = (id?: string) => DEBT_KINDS.find((k) => k.id === id);
