// Fila dos pop-ups flutuantes: só aparece UM de cada vez. Os outros esperam pela vez, por importância
// (número mais baixo = mais importante) e com uma pequena pausa entre um e outro, para dar tempo de ler.
import { useEffect, useSyncExternalStore } from 'react';

const GAP = 1500; // pausa entre dois pop-ups
interface Slot { id: string; pri: number; at: number }
let cur: string | null = null, waiting: Slot[] = [], coolUntil = 0, timer: ReturnType<typeof setTimeout> | null = null;
const subs = new Set<() => void>();
const notify = () => subs.forEach((f) => f());
export const modalOpen = () => typeof document !== 'undefined' && !!document.querySelector('.bs-backdrop, .spi-back, .gd-ask, .llk-back, .fa-form, .chl-party, .chl-pick');

function pump() {
  if (cur || !waiting.length) return notify();
  const wait = coolUntil - Date.now();
  if (wait > 0) { if (!timer) timer = setTimeout(() => { timer = null; pump(); }, wait); return; }
  waiting.sort((a, b) => a.pri - b.pri || a.at - b.at);
  // com uma janela aberta (guia, formulário, confirmação) os avisos esperam; só as janelas obrigatórias (prioridade 0) passam
  if (waiting[0].pri > 0 && modalOpen()) { if (!timer) timer = setTimeout(() => { timer = null; pump(); }, 1500); return; }
  cur = waiting.shift()!.id;
  notify();
}
export function requestPop(id: string, pri: number) {
  if (cur === id || waiting.some((w) => w.id === id)) return;
  waiting.push({ id, pri, at: Date.now() }); pump();
}
export function releasePop(id: string) {
  waiting = waiting.filter((w) => w.id !== id);
  if (cur === id) { cur = null; coolUntil = Date.now() + GAP; }
  pump();
}

/** Pede a vez para mostrar um pop-up. Devolve true quando é a vez dele; ao deixar de querer (ou desmontar) passa a vez. */
export function usePopSlot(id: string, want: boolean, pri = 5): boolean {
  const mine = useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => cur === id);
  useEffect(() => { if (want) requestPop(id, pri); else releasePop(id); }, [id, want, pri]);
  useEffect(() => () => releasePop(id), [id]);
  return want && mine;
}

/** Quanto tempo um aviso fica no ecrã: o suficiente para ler e decidir (perguntas mais tempo do que simples avisos). */
export function popDuration(kind: 'boost' | 'ask' | 'alert1' | 'alert2' | 'alert3' | 'challenge' | 'info', text = ''): number {
  const read = Math.min(12000, Math.max(6000, 4000 + text.length * 45)); // ~ tempo de leitura
  switch (kind) {
    case 'boost': return 22000; // sugestão com três escolhas
    case 'ask': return 18000; // "Já te cobraram…?" — pede uma resposta
    case 'alert1': return Math.max(read, 12000); // aviso importante (ex.: saldo a ficar negativo)
    case 'alert2': return Math.max(read, 9000);
    case 'challenge': return Math.max(read, 9000);
    default: return read;
  }
}
