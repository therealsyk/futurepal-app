// Compras simuladas (Planeamento): guardadas no aparelho, uma lista por conta.
// O Mês mostra e gere a lista; o "E se gastar…?" do Dia e da Semana também pode guardar nela.
import { currentDbName } from '../db/app-db';

export interface SimBuy { id: string; name: string; cents: number; categoryId: string; accountId: string; date: string; inst: boolean; months: number; groupId: string; createdAt: string }
const simKey = () => `wallet.sims.${currentDbName()}`;
export const loadSims = (): SimBuy[] => { try { return JSON.parse(localStorage.getItem(simKey()) || '[]'); } catch { return []; } };
export const saveSims = (l: SimBuy[]) => { try { localStorage.setItem(simKey(), JSON.stringify(l)); } catch { /* sem storage */ } };
