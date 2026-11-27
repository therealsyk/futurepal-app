// Dica opcional (não é aconselhamento financeiro): separar também na vida real o dinheiro de poupar.
// kind="account" (nova conta poupança): ter no banco uma conta só para poupar.
// kind="goal" (nova meta): pôr o dinheiro da meta de parte — numa conta nova ou numa que já tens.
// A app só regista; o dinheiro continua onde a pessoa o tem. Abre para explicar e pode esconder-se de vez.
import { useEffect, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Ic } from './fx';
import { L } from '../i18n/phrases';

const BANK = 'M3 10 12 4l9 6M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18';
const PHONE = 'M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM11 18h2';
const TARGET = 'M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8zM12 12h.01';

const EV = 'wallet:savings-tip';
/** Depois de criar: a dica aparece nas 2 primeiras contas poupança e na 1.ª meta; depois nunca mais. */
export function queueSavingsTip(kind: 'account' | 'goal') {
  const key = kind === 'goal' ? 'wallet.tipRealGoalN' : 'wallet.tipRealSavingsN', max = kind === 'goal' ? 1 : 2;
  try {
    const off = localStorage.getItem(kind === 'goal' ? 'wallet.tipRealGoal' : 'wallet.tipRealSavings') === 'off';
    const n = Number(localStorage.getItem(key) || '0');
    if (off || n >= max) return;
    localStorage.setItem(key, String(n + 1));
  } catch { return; }
  setTimeout(() => window.dispatchEvent(new CustomEvent(EV, { detail: kind })), 450); // depois de a janela fechar
}
/** Popup da dica, montado uma vez na app. */
export function SavingsTipPopup() {
  const [kind, setKind] = useState<'account' | 'goal' | null>(null);
  useEffect(() => { const on = (e: Event) => setKind((e as CustomEvent).detail); window.addEventListener(EV, on); return () => window.removeEventListener(EV, on); }, []);
  if (!kind) return null;
  const goal = kind === 'goal', close = () => setKind(null);
  const never = () => { try { localStorage.setItem(goal ? 'wallet.tipRealGoal' : 'wallet.tipRealSavings', 'off'); } catch { /* sem storage */ } close(); };
  return createPortal(<div className="spi-back nsv-back" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
    <section className="spi-card nsv-card rst-pop" role="dialog" aria-modal="true" aria-label={L('Dica')}>
      <span className="rst-ic rst-pop-ic" aria-hidden="true">💡</span>
      <h2>{goal ? L('Dica (opcional): guarda também este dinheiro à parte no teu banco') : L('Dica (opcional): abre no teu banco uma conta só para poupar')}</h2>
      <TipBody goal={goal} />
      <button type="button" className="tx-addbtn rst-pop-ok" onClick={close}>{L('Percebi')}</button>
      <button type="button" className="hw-back" onClick={never}>{L('Não mostrar mais')}</button>
    </section>
  </div>, document.body);
}
function TipBody({ goal }: { goal: boolean }) {
  const side = (s: 'app' | 'bank', i: number) => (
    <div className={'rst-side ' + s} style={{ '--i': i } as CSSProperties}>
      <span className="rst-sic"><Ic d={s === 'app' ? PHONE : BANK} size={15} /></span>
      <small>{s === 'app' ? L('Na app') : L('No teu banco')}</small>
      {goal
        ? s === 'app' ? <span className="rst-acc save"><Ic d={TARGET} size={12} /> {L('A tua meta')}</span> : <span className="rst-acc save">{L('Dinheiro de parte')}</span>
        : <><span className="rst-acc spend">{s === 'app' ? L('Gastos') : L('Conta à ordem')}</span><span className="rst-acc save">{s === 'app' ? L('Poupança') : L('Conta poupança')}</span></>}
    </div>
  );
  const points = goal ? [
    [L('Separa também o dinheiro da meta no teu banco: abre uma conta só para isto, ou deixa-o de lado numa conta que já tens (por exemplo, uma conta poupança).'), 'M20 6 9 17l-5-5'],
    [L('Assim o que é para a meta não se mistura com o que é para gastar, e fica ainda mais fácil acompanhar.'), 'M3 17l6-6 4 4 8-8M14 7h7v7'],
    [L('A app só regista o que juntas, para te ajudar a organizar. O dinheiro continua exatamente onde o tens na vida real.'), PHONE],
  ] : [
    [L('Com duas contas na app e duas no banco, o que é para gastar e o que é para poupar ficam mesmo separados. Fica mais fácil não mexer na poupança.'), 'M20 6 9 17l-5-5'],
    [L('Também podes fazer tudo sem abrir outra conta. Mas, se no banco tens tudo junto, precisas de atenção a dobrar para não gastares o que é para poupar.'), 'M12 8v5M12 16h.01M12 3l9 16H3z'],
    [L('A app só regista as tuas despesas e poupanças para te ajudar a organizar. O dinheiro continua exatamente onde o tens na vida real, separado ou junto.'), PHONE],
  ];
  return <div className="rst-pop-body">
    <div className="rst-pairs" aria-hidden="true">{side('app', 0)}<span className="rst-link"><i /><i /></span>{side('bank', 1)}</div>
    <ul className="rst-list">{points.map(([t, ic], i) => <li key={i} style={{ '--i': i } as CSSProperties}><Ic d={ic} size={14} /><span>{t}</span></li>)}</ul>
    <p className="rst-legal">{L('É só uma ideia de organização e é opcional. Não é aconselhamento financeiro.')}</p>
  </div>;
}

export function RealSavingsTip({ kind = 'account' }: { kind?: 'account' | 'goal' }) {
  const key = kind === 'goal' ? 'wallet.tipRealGoal' : 'wallet.tipRealSavings';
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(key) === 'off'; } catch { return false; } });
  const [open, setOpen] = useState(false);
  if (hidden) return null;
  const hide = () => { setHidden(true); try { localStorage.setItem(key, 'off'); } catch { /* sem storage */ } };
  const goal = kind === 'goal';
  const side = (s: 'app' | 'bank', i: number) => (
    <div className={'rst-side ' + s} style={{ '--i': i } as CSSProperties}>
      <span className="rst-sic"><Ic d={s === 'app' ? PHONE : BANK} size={15} /></span>
      <small>{s === 'app' ? L('Na app') : L('No teu banco')}</small>
      {goal
        ? s === 'app' ? <span className="rst-acc save"><Ic d={TARGET} size={12} /> {L('A tua meta')}</span> : <span className="rst-acc save">{L('Dinheiro de parte')}</span>
        : <><span className="rst-acc spend">{s === 'app' ? L('Gastos') : L('Conta à ordem')}</span><span className="rst-acc save">{s === 'app' ? L('Poupança') : L('Conta poupança')}</span></>}
    </div>
  );
  const points = goal ? [
    [L('Separa também o dinheiro da meta no teu banco: abre uma conta só para isto, ou deixa-o de lado numa conta que já tens (por exemplo, uma conta poupança).'), 'M20 6 9 17l-5-5'],
    [L('Assim o que é para a meta não se mistura com o que é para gastar, e fica ainda mais fácil acompanhar.'), 'M3 17l6-6 4 4 8-8M14 7h7v7'],
    [L('A app só regista o que juntas, para te ajudar a organizar. O dinheiro continua exatamente onde o tens na vida real.'), PHONE],
  ] : [
    [L('Com duas contas na app e duas no banco, o que é para gastar e o que é para poupar ficam mesmo separados. Fica mais fácil não mexer na poupança.'), 'M20 6 9 17l-5-5'],
    [L('Também podes fazer tudo sem abrir outra conta. Mas, se no banco tens tudo junto, precisas de atenção a dobrar para não gastares o que é para poupar.'), 'M12 8v5M12 16h.01M12 3l9 16H3z'],
    [L('A app só regista as tuas despesas e poupanças para te ajudar a organizar. O dinheiro continua exatamente onde o tens na vida real, separado ou junto.'), PHONE],
  ];
  return (
    <section className={'rst' + (open ? ' open' : '')}>
      <button type="button" className="rst-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="rst-ic" aria-hidden="true">💡</span>
        <span className="rst-t"><b>{goal ? L('Dica (opcional): guarda também este dinheiro à parte no teu banco') : L('Dica (opcional): abre no teu banco uma conta só para poupar')}</b><small>{open ? L('Toca para fechar') : L('Toca para saberes porquê')}</small></span>
        <Ic d="M6 9l6 6 6-6" size={18} />
      </button>
      <div className="rst-body" inert={!open}><div>
        <div className="rst-pairs" aria-hidden="true">{side('app', 0)}<span className="rst-link"><i /><i /></span>{side('bank', 1)}</div>
        <ul className="rst-list">{points.map(([t, ic], i) => <li key={i} style={{ '--i': i } as CSSProperties}><Ic d={ic} size={14} /><span>{t}</span></li>)}</ul>
        <p className="rst-legal">{L('É só uma ideia de organização e é opcional. Não é aconselhamento financeiro.')}</p>
        <button type="button" className="rst-ok" onClick={hide}>{L('Percebi, não mostrar mais')}</button>
      </div></div>
    </section>
  );
}
