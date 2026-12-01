// Visita guiada (missões): depois do setup, a pessoa percorre a app a fazer coisas a sério (despesa, meta, limite…).
// Cada passo cumprido dá XP, confetti e avança. Pode saltar tudo no início, ou qualquer passo. O percurso muda com o objetivo escolhido.
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { db } from '../db/app-db';
import { needsFirstAccount } from '../core/accounts';
import { did, TIPS_EVENT, track, type Mile } from '../core/onboarding';
import { L } from '../i18n/phrases';
import { Ic, ICON } from './fx';
import { openTxForm } from './TxForm';
import { showWelcome } from './WelcomeSplash';

const KEY = 'wallet.tour', EVT = 'wallet:tour';
type Stage = 'ask' | 'run' | 'end' | 'paused' | 'done';
interface TourState { s: Stage; i: number; xp: number; skipped: number }
const read = (): TourState | null => { try { const r = localStorage.getItem(KEY); return r ? JSON.parse(r) as TourState : null; } catch { return null; } };
const write = (t: TourState | null) => { try { if (t) localStorage.setItem(KEY, JSON.stringify(t)); else localStorage.removeItem(KEY); } catch { /* sem storage */ } window.dispatchEvent(new Event(EVT)); };
const goalKind = (): string => { try { return localStorage.getItem('wallet.ob.goal') || 'expenses'; } catch { return 'expenses'; } };

/** A visita está a decorrer ou à espera de resposta: os outros avisos esperam. */
export const tourActive = (): boolean => { const t = read(); return !!t && (t.s === 'ask' || t.s === 'run' || t.s === 'end'); };
/** A pessoa já começou e deixou a meio. */
export const tourStarted = (): boolean => { const t = read(); return !!t && t.s === 'paused' && t.i > 0; };
/** Começa (ou continua) a visita, por exemplo a partir da Ajuda. */
export function startTour(): void { const t = read(); write(t && t.s === 'paused' ? { ...t, s: 'run' } : { s: 'ask', i: 0, xp: 0, skipped: 0 }); }
export function beginTourAfterSetup(): void { write({ s: 'ask', i: 0, xp: 0, skipped: 0 }); }

interface Step { id: string; ic: string; mile?: Mile; xp: number; title: () => string; text: () => string; cta: () => string; run: (go: (path: string, click?: string[]) => void) => void }
const ADD = ['.fx-page > .sh-btn.in', '.fx-page > .sh-pill', '.fx-head .fx-btn.primary', '.fx-page > .fx-btn.primary', '.pg-addtile'];
const S: Record<string, Step> = {
  account: { id: 'account', ic: ICON.wallet, mile: 'account', xp: 20, title: () => L('Cria a tua primeira conta'), text: () => L('Uma conta é onde o teu dinheiro está: o banco, um cartão ou dinheiro vivo. Assim a app sabe sempre quanto tens.'), cta: () => L('Criar conta'), run: (go) => go('/contas', ADD) },
  expense: { id: 'expense', ic: 'M12 5v14M5 12l7 7 7-7', mile: 'expense', xp: 30, title: () => L('Regista uma despesa'), text: () => L('Escreve quanto gastaste e escolhe a categoria. Demora 5 segundos e é a base de tudo o resto.'), cta: () => L('Registar despesa'), run: () => openTxForm({ type: 'expense' }) },
  income: { id: 'income', ic: 'M12 19V5M5 12l7-7 7 7', mile: 'income', xp: 30, title: () => L('Regista um rendimento'), text: () => L('Salário, mesada, uma venda… Regista o que recebes para veres quanto te sobra no fim do mês.'), cta: () => L('Registar rendimento'), run: () => openTxForm({ type: 'income' }) },
  recurring: { id: 'recurring', ic: 'M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3', mile: 'recurring', xp: 30, title: () => L('Marca um pagamento fixo'), text: () => L('Renda, internet, subscrições… Regista uma vez e liga “Recorrente”: a app conta com ele todos os meses.'), cta: () => L('Adicionar pagamento fixo'), run: () => openTxForm({ type: 'expense', recurring: true }) },
  category: { id: 'category', ic: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', mile: 'category', xp: 25, title: () => L('Cria uma categoria tua'), text: () => L('Dá nome, ícone e cor às coisas que importam para ti. A app ainda aprende sozinha as categorias de cada compra.'), cta: () => L('Criar categoria'), run: (go) => go('/categorias', ADD) },
  goal: { id: 'goal', ic: 'M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8z', mile: 'goal', xp: 40, title: () => L('Cria a tua primeira meta'), text: () => L('Diz o que queres juntar e para quando. A app calcula quanto pôr de lado por mês e quando lá chegas.'), cta: () => L('Criar meta'), run: (go) => go('/metas', ADD) },
  limit: { id: 'limit', ic: 'M12 3a9 9 0 1 0 9 9h-9zM15 3.5V9h5.5A9 9 0 0 0 15 3.5z', mile: 'limit', xp: 30, title: () => L('Define um limite'), text: () => L('Escolhe o máximo a gastar numa categoria (por exemplo, restaurantes). A app avisa-te antes de passares.'), cta: () => L('Criar limite'), run: (go) => go('/orcamentos', ADD) },
  group: { id: 'group', ic: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14a6.5 6.5 0 0 1 3.5 6', mile: 'group', xp: 40, title: () => L('Cria um grupo'), text: () => L('Uma viagem, um jantar, a casa… Junta as despesas num grupo e a app diz quem deve a quem.'), cta: () => L('Criar grupo'), run: (go) => go('/grupos', ADD) },
  savings: { id: 'savings', ic: 'M12 3v18M7 8c0-2 2-3 5-3s5 1 5 3-2 3-5 3-5 1-5 3 2 3 5 3 5-1 5-3', xp: 20, title: () => L('Conhece as contas de poupança'), text: () => L('Ao criar uma conta, escolhe o tipo “Poupança” para juntar dinheiro à parte. O que lá está não conta como gasto.'), cta: () => L('Ver contas'), run: (go) => go('/contas') },
  planning: { id: 'planning', ic: 'M3 17l6-6 4 4 8-8M14 7h7v7', xp: 20, title: () => L('Vê o teu planeamento'), text: () => L('Com o que costumas ganhar e gastar, a app mostra se o próximo mês fecha bem e o que podes fazer para folgar.'), cta: () => L('Ver planeamento'), run: (go) => go('/planeamento') },
  calendar: { id: 'calendar', ic: 'M5 5h14v15H5zM5 10h14M8 3v4M16 3v4', xp: 20, title: () => L('Explora o calendário'), text: () => L('Vê quanto gastaste em cada dia e o que vai entrar ou sair. Toca num dia para ver o detalhe.'), cta: () => L('Ver calendário'), run: (go) => go('/calendario') },
  review: { id: 'review', ic: 'M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z', xp: 20, title: () => L('Descobre a revisão do mês'), text: () => L('No dia 1 de cada mês, a app mostra-te um resumo do mês anterior: o que correu bem, o que melhorar e conquistas.'), cta: () => L('Ver início'), run: (go) => go('/') },
};
// o percurso depende do objetivo escolhido no início (mas passa sempre pelo essencial)
const PATHS: Record<string, string[]> = {
  expenses: ['account', 'expense', 'income', 'category', 'limit', 'recurring', 'calendar', 'planning', 'goal', 'review'],
  goal: ['account', 'goal', 'income', 'expense', 'savings', 'recurring', 'planning', 'limit', 'review'],
  split: ['account', 'group', 'expense', 'income', 'recurring', 'category', 'limit', 'goal', 'planning', 'review'],
  save: ['account', 'income', 'expense', 'recurring', 'goal', 'savings', 'limit', 'planning', 'review'],
};
const INTRO: Record<string, () => string> = {
  expenses: () => L('Vamos montar o teu controlo de gastos: despesas, categorias, limites e planeamento.'),
  goal: () => L('Vamos pôr o teu objetivo em marcha: meta, poupança e planeamento.'),
  split: () => L('Vamos preparar a partilha de despesas: grupos, despesas e acertos.'),
  save: () => L('Vamos fazer o teu dinheiro render: rendimentos, pagamentos fixos, metas e poupança.'),
};
/** Onde fica, conforme o aparelho: no PC é o menu da esquerda, no telemóvel a barra de baixo e o Menu. */
const where = (s: Step): string => {
  const pc = window.innerWidth > 768;
  if (s.id === 'expense' || s.id === 'income' || s.id === 'recurring') return pc ? L('Usa o botão + do Início.') : L('Usa o botão + da barra de baixo.');
  return pc ? L('Encontras isto no menu à esquerda.') : L('Encontras isto na barra de baixo ou em Menu.');
};
const CHEERS = () => [L('Boa!'), L('Excelente!'), L('Isso mesmo!'), L('A voar!'), L('Que classe!')];
const RANKS = () => [L('Curioso'), L('Explorador'), L('Organizado'), L('Mestre das finanças')];

function confetti(host: HTMLElement) {
  const cols = ['#5ee0a0', '#7cc4ff', '#ffd666', '#ff8fb1', '#b69cff'];
  for (let n = 0; n < 34; n++) {
    const e = document.createElement('i');
    e.style.cssText = `--dx:${(Math.random() - .5) * 360}px;--dy:${-120 - Math.random() * 220}px;--r:${Math.random() * 720 - 360}deg;--c:${cols[n % cols.length]};--d:${Math.random() * .15}s`;
    host.appendChild(e);
  }
  setTimeout(() => { host.textContent = ''; }, 1900);
}

export function Tour() {
  const navigate = useNavigate();
  const [t, setT] = useState<TourState | null>(read);
  const [hasAcc, setHasAcc] = useState(false), [acting, setActing] = useState(false), [cheer, setCheer] = useState<{ xp: number; text: string } | null>(null);
  const [, bump] = useState(0), burst = useRef<HTMLDivElement>(null), startDid = useRef<boolean>(false);
  useEffect(() => { const on = () => setT(read()); window.addEventListener(EVT, on); return () => window.removeEventListener(EVT, on); }, []);
  useEffect(() => { const on = () => bump((x) => x + 1); window.addEventListener(TIPS_EVENT, on); window.addEventListener('wallet:tx-saved', on); return () => { window.removeEventListener(TIPS_EVENT, on); window.removeEventListener('wallet:tx-saved', on); }; }, []);
  useEffect(() => { if (t) needsFirstAccount(db).then((x) => setHasAcc(!x)).catch(() => {}); }, [t?.s]); // eslint-disable-line react-hooks/exhaustive-deps
  const active = !!t && (t.s === 'ask' || t.s === 'run' || t.s === 'end');
  useEffect(() => { document.documentElement.classList.toggle('touring', active); return () => document.documentElement.classList.remove('touring'); }, [active]);

  const list = useMemo(() => (PATHS[goalKind()] ?? PATHS.expenses).map((id) => S[id]), [t?.s === 'ask']); // eslint-disable-line react-hooks/exhaustive-deps
  const isDone = (s: Step) => (s.id === 'account' ? hasAcc : false) || (s.mile ? did(s.mile) : false);
  const go = useCallback((path: string, click?: string[]) => {
    navigate(path);
    if (click) setTimeout(() => { for (const q of click) { const el = document.querySelector<HTMLElement>(q); if (el && el.getBoundingClientRect().width > 0) { el.click(); break; } } }, 650);
  }, [navigate]);
  const advance = (xp: number, skipped = false) => {
    const cur = read(); if (!cur) return;
    let i = cur.i + 1, gain = xp;
    while (i < list.length && isDone(list[i]) && list[i].mile) { gain += list[i].xp; i++; } // o que já está feito conta e passa à frente
    write({ s: i >= list.length ? 'end' : 'run', i, xp: cur.xp + gain, skipped: cur.skipped + (skipped ? 1 : 0) });
    setActing(false);
  };
  const step = t && t.s === 'run' ? list[t.i] : null;
  useEffect(() => { if (step) startDid.current = isDone(step); setActing(false); }, [t?.i, t?.s]); // eslint-disable-line react-hooks/exhaustive-deps
  const celebrate = (xp: number) => {
    setCheer({ xp, text: CHEERS()[Math.floor(Math.random() * 5)] });
    if (burst.current) confetti(burst.current);
    setTimeout(() => { setCheer(null); advance(xp); }, 1500);
  };
  // fez mesmo a coisa pedida (por exemplo, guardou a despesa): celebra e avança
  useEffect(() => {
    if (!step || cheer || !step.mile) return;
    if (!startDid.current && did(step.mile)) celebrate(step.xp);
  }); // corre a cada evento
  if (!t || !active) return null;

  const total = list.length, total_xp = list.reduce((a, s) => a + s.xp, 0);
  const begin = () => { track('tour_start'); const first = list.findIndex((s) => !isDone(s)); write({ s: first < 0 ? 'end' : 'run', i: Math.max(0, first), xp: 0, skipped: 0 }); };
  const skipAll = () => { track('tour_skip'); write({ ...t, s: 'done' }); showWelcome(); };
  const finish = () => { track('tour_done'); write({ ...t, s: 'done' }); navigate('/'); showWelcome(); };
  const pause = () => { write({ ...t, s: 'paused' }); showWelcome(); };
  const pct = Math.min(100, (t.xp / Math.max(1, total_xp)) * 100), rank = RANKS()[Math.min(3, Math.floor((t.i / total) * 4))];

  return createPortal(<>
    <div className="tr-burst" ref={burst} aria-hidden="true" />
    {cheer && <div className="tr-cheer" role="status"><span className="tr-chk"><Ic d="M20 6 9 17l-5-5" size={30} /></span><b>{cheer.text}</b><em>+{cheer.xp} XP</em></div>}

    {t.s === 'ask' && <div className="tr-back"><section className="tr-intro" role="dialog" aria-modal="true" aria-label={L('Visita rápida')}>
      <span className="tr-art" aria-hidden="true"><i /><i /><b>🚀</b></span>
      <h2>{L('Queres uma visita rápida?')}</h2>
      <p>{(INTRO[goalKind()] ?? INTRO.expenses)()}</p>
      <div className="tr-chips" aria-hidden="true">{list.slice(0, 6).map((s, i) => <span key={s.id} style={{ '--i': i } as CSSProperties}><Ic d={s.ic} size={17} /></span>)}</div>
      <ul className="tr-perks">
        <li><Ic d="M20 6 9 17l-5-5" size={14} />{(total === 1 ? L('{n} passo, cerca de 1 minuto') : L('{n} passos, cerca de 2 minutos')).replace('{n}', String(total))}</li>
        <li><Ic d="M20 6 9 17l-5-5" size={14} />{L('Fazes as coisas a sério e ganhas XP')}</li>
        <li><Ic d="M20 6 9 17l-5-5" size={14} />{L('Podes saltar qualquer passo')}</li>
      </ul>
      <button type="button" className="tr-go" onClick={begin}>{L('Começar a visita')}<Ic d="M5 12h14M13 6l6 6-6 6" size={18} /></button>
      <button type="button" className="tr-skip" onClick={skipAll}>{L('Saltar a visita')}</button>
    </section></div>}

    {t.s === 'run' && step && (acting
      ? <aside className="tr-pill" role="status" key={'p' + t.i}>
        <span className="tr-pic"><Ic d={step.ic} size={16} /></span>
        <span className="tr-ptx"><small>{t.i + 1}/{total}</small><b>{step.mile ? step.title() : L('Percebeste?')}</b></span>
        {!step.mile && <button type="button" className="tr-ok" onClick={() => celebrate(step.xp)}>{L('Percebi')}<Ic d="M20 6 9 17l-5-5" size={15} /></button>}
        <button type="button" className="tr-sk" onClick={() => advance(0, true)}>{L('Saltar')}</button>
        <button type="button" className="tr-back2" onClick={() => setActing(false)} aria-label={L('Mostrar o passo')}><Ic d="M6 15l6-6 6 6" size={16} /></button>
      </aside>
      : <aside className="tr-card" role="dialog" aria-label={step.title()} key={'c' + t.i}>
        <div className="tr-top"><span className="tr-rank">{rank}</span><span className="tr-xp"><i style={{ width: `${pct}%` }} /></span><b>{t.xp} XP</b>
          <button type="button" className="tr-x" onClick={pause} aria-label={L('Sair da visita')}><Ic d={ICON.close} size={16} /></button></div>
        <div className="tr-body"><span className="tr-ic"><Ic d={step.ic} size={26} /></span><div><small>{L('Passo')} {t.i + 1}/{total}</small><h3>{step.title()}</h3><p>{step.text()}</p><p className="tr-where"><Ic d="M12 21s7-6.3 7-11.5A7 7 0 0 0 5 9.5C5 14.7 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z" size={13} />{where(step)}</p></div></div>
        <div className="tr-dots" aria-hidden="true">{list.map((s, k) => <i key={s.id} className={k < t.i ? 'on' : k === t.i ? 'now' : ''} />)}</div>
        <div className="tr-acts">
          <button type="button" className="tr-do" onClick={() => { step.run(go); setActing(true); }}>{step.cta()}<Ic d="M5 12h14M13 6l6 6-6 6" size={17} /></button>
          <button type="button" className="tr-later" onClick={() => advance(0, true)}>{L('Saltar passo')}</button>
        </div>
      </aside>)}

    {t.s === 'end' && <div className="tr-back"><section className="tr-intro tr-end" role="dialog" aria-modal="true" aria-label={L('Visita concluída')}>
      <span className="tr-art" aria-hidden="true"><i /><i /><b>🏆</b></span>
      <h2>{L('Já sabes usar o MyFuturePal!')}</h2>
      <div className="tr-score"><b>{t.xp}</b><span>XP</span></div>
      <p>{t.skipped > 0 ? L('Podes ver os passos que saltaste quando quiseres, na Ajuda.') : L('Fizeste tudo. Agora é só continuar a registar e ver o dinheiro a render!')}</p>
      <button type="button" className="tr-go" onClick={finish}>{L('Ir para o início')}<Ic d="M5 12h14M13 6l6 6-6 6" size={18} /></button>
    </section></div>}
  </>, document.body);
}
