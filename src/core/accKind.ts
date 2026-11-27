// Tipo de conta "visível": o fundo de emergência é guardado como conta de poupança (para a sincronização),
// mas para a pessoa é uma coisa à parte e nunca deve aparecer, contar ou somar como "Poupança".
import type { Account } from '../db/database';
import { splitDesc } from './debtPlan';
import { L } from '../i18n/phrases';

export type AccKind = 'spending' | 'savings' | 'emergency' | 'debt';

export const isEmergencyAcc = (a: Pick<Account, 'type' | 'description' | 'name'>): boolean =>
  a.type === 'savings' && (splitDesc(a.description).plan?.kind === 'emergency' || /fundo de emerg|emergency fund|fondo de emerg|fonds d.urgence/i.test(a.name));

/** Poupança "a sério": conta de poupança que não é o fundo de emergência. */
export const isSavingsAcc = (a: Pick<Account, 'type' | 'description' | 'name'>): boolean => a.type === 'savings' && !isEmergencyAcc(a);

export const accKind = (a: Pick<Account, 'type' | 'description' | 'name'>): AccKind => (isEmergencyAcc(a) ? 'emergency' : a.type);

export const accKindLabel = (a: Pick<Account, 'type' | 'description' | 'name'>): string =>
  ({ spending: L('Gastos'), savings: L('Poupança'), emergency: L('Fundo de emergência'), debt: L('Dívida') })[accKind(a)];
