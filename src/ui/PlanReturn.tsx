// Passo do Planeamento feito noutra página (salário, despesa, pagamento fixo, meta): volta ao Planeamento e mostra o visto.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { db, DB_CHANGED_EVENT } from '../db/app-db';
import { TIPS_EVENT } from '../core/onboarding';
import { L } from '../i18n/phrases';
import { Ic } from './fx';

const KEY = 'wallet.plan.ret';
export type PlanStep = 'income' | 'expense' | 'recurring' | 'goal';
/** Chamado quando a pessoa toca num passo do Planeamento: guarda qual, para a trazer de volta quando o cumprir. */
export function planGoStep(step: PlanStep): void { try { sessionStorage.setItem(KEY, step); } catch { /* sem storage */ } }
const alive = (x: unknown) => !(x as { deletedAt?: unknown }).deletedAt;
async function isDone(step: PlanStep): Promise<boolean> {
  try {
    if (step === 'income') return (await db.salaries.count()) > 0;
    if (step === 'expense') return (await db.transactions.filter((x) => alive(x) && x.type === 'expense' && !x.transferId).count()) > 0;
    if (step === 'recurring') return (await db.recurrings.filter((x) => alive(x) && x.type === 'expense').count()) > 0;
    return (await db.goals.filter(alive).count()) > 0;
  } catch { return false; }
}
const TITLE: Record<PlanStep, () => string> = {
  income: () => L('Salário registado'), expense: () => L('Despesa registada'), recurring: () => L('Pagamento fixo marcado'), goal: () => L('Meta criada'),
};

export function PlanReturn() {
  const navigate = useNavigate();
  const [done, setDone] = useState<PlanStep | null>(null), busy = useRef(false), burst = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const check = async () => {
      const step = (() => { try { return sessionStorage.getItem(KEY) as PlanStep | null; } catch { return null; } })();
      if (!step || busy.current) return;
      busy.current = true;
      const ok = await isDone(step);
      if (!ok) { busy.current = false; return; }
      try { sessionStorage.removeItem(KEY); } catch { /* sem storage */ }
      setTimeout(() => {
        navigate('/planeamento'); setDone(step);
        const host = burst.current;
        if (host) { const cols = ['#5ee0a0', '#7cc4ff', '#ffd666', '#ff8fb1']; for (let n = 0; n < 26; n++) { const e = document.createElement('i'); e.style.cssText = `--dx:${(Math.random() - .5) * 300}px;--dy:${-100 - Math.random() * 180}px;--r:${Math.random() * 720 - 360}deg;--c:${cols[n % 4]};--d:${Math.random() * .12}s`; host.appendChild(e); } setTimeout(() => { host.textContent = ''; }, 1800); }
        setTimeout(() => { setDone(null); busy.current = false; }, 2300);
      }, 700);
    };
    const on = () => { void check(); };
    window.addEventListener(DB_CHANGED_EVENT, on); window.addEventListener('wallet:tx-saved', on); window.addEventListener(TIPS_EVENT, on);
    return () => { window.removeEventListener(DB_CHANGED_EVENT, on); window.removeEventListener('wallet:tx-saved', on); window.removeEventListener(TIPS_EVENT, on); };
  }, [navigate]);
  return createPortal(<>
    <div className="tr-burst" ref={burst} aria-hidden="true" />
    {done && <div className="tr-cheer pr-cheer" role="status"><span className="tr-chk"><Ic d="M20 6 9 17l-5-5" size={30} /></span><b>{TITLE[done]()}</b><em>{L('Passo cumprido!')}</em></div>}
  </>, document.body);
}
