// Funcionalidades que precisam de conta (grupos, importar extratos, assistente IA, planos):
// o conteúdo fica visível por trás, desfocado, com um cadeado e um cartão leve para entrar num toque.
// Sem login no demo do site (não há como entrar): aí nunca bloqueia.
import type { CSSProperties, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { DEMO_FULL, IS_DEMO } from '../demo/demo';
import { openLogin } from './LoginWindow';
import { Ic, ICON } from './fx';
import { L } from '../i18n/phrases';

const LOCK = 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 7.5-2';
export interface LockText { title: string; text: string; perks?: string[]; icon?: string }

/** Precisa de sessão? (no demo público nunca, porque lá não há login) */
export function useNeedsLogin(): boolean {
  const auth = useAuth();
  // preview de desenvolvimento (DEMO_FULL): tudo aberto, para se poder ver tudo; localStorage 'wallet.previewLocked' = '1' mostra os bloqueios
  if (DEMO_FULL) { try { return localStorage.getItem('wallet.previewLocked') === '1'; } catch { return false; } }
  return !auth.user && !IS_DEMO;
}

/** O cartão: cadeado animado, porquê em 1 frase, 2–3 vantagens e os botões alinhados numa coluna. */
export function LockCard({ title, text, perks = [], icon, onBack, onLater, hideLater }: LockText & { onBack?: () => void; onLater?: () => void; hideLater?: boolean }) {
  const go = (mode: 'signin' | 'signup') => { onLater?.(); openLogin(mode); };
  return (
    <section className="llk-card" role="dialog" aria-modal="true" aria-label={title}>
      {onBack && <button type="button" className="bs-back llk-back" onClick={onBack}><Ic d={ICON.left} size={18} />{L('Voltar')}</button>}
      <div className="llk-art" aria-hidden="true">
        <span className="llk-ring" /><span className="llk-ring b" />
        <span className="llk-lock"><Ic d={LOCK} size={26} /></span>
        {icon && <span className="llk-feat"><Ic d={icon} size={15} /></span>}
      </div>
      <h2>{title}</h2>
      <p>{text}</p>
      <ul className="llk-perks">{[...perks, L('Dados sincronizados entre dispositivos')].map((x, i) => <li key={x} style={{ '--i': i } as CSSProperties}><Ic d="M20 6 9 17l-5-5" size={13} />{x}</li>)}</ul>
      <div className="llk-acts">
        <button type="button" className="llk-go" onClick={() => go('signin')}><Ic d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3" size={17} />{L('Entrar')}</button>
        <button type="button" className="llk-new" onClick={() => go('signup')}>{L('Criar conta grátis')}</button>
        {onLater && !hideLater && <button type="button" className="llk-later" onClick={onLater}>{L('Agora não')}</button>}
      </div>
    </section>
  );
}

/** Aviso em janela, quando a pessoa toca numa ação que precisa de conta (ex.: "Novo grupo"). */
export function LoginPopup({ onClose, hideLater, ...t }: LockText & { onClose: () => void; hideLater?: boolean }) {
  return createPortal(<div className="llk-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <LockCard {...t} onBack={onClose} onLater={onClose} hideLater={hideLater} />
  </div>, document.body);
}

/** Página inteira que precisa de conta: o conteúdo aparece por trás, desfocado e "trancado". */
export function LoginGate({ children, back = true, ...t }: LockText & { children: ReactNode; back?: boolean }) {
  const need = useNeedsLogin(), navigate = useNavigate();
  if (!need) return <>{children}</>;
  return (
    <>
      <div className="llk-plain" aria-hidden="true" inert>{children}</div>
      {createPortal(<div className="llk-back" onMouseDown={(e) => { if (e.target === e.currentTarget && back) navigate(-1); }}>
        <LockCard {...t} onBack={back ? () => navigate(-1) : undefined} />
      </div>, document.body)}
    </>
  );
}

/** Caixa (ex.: widget do início) que precisa de conta: o conteúdo fica por trás, desfocado, com um cadeado e "Entrar" num toque. */
export function LockedBox({ children, text, icon }: { children: ReactNode; text: string; icon?: string }) {
  const need = useNeedsLogin();
  if (!need) return <>{children}</>;
  return (
    <div className="llk-box">
      <div className="llk-behind sm" aria-hidden="true" inert>{children}</div>
      <div className="llk-boxfront">
        <span className="llk-boxlock"><span className="llk-ring" /><Ic d={LOCK} size={18} />{icon && <em><Ic d={icon} size={10} /></em>}</span>
        <p>{text}</p>
        <div className="llk-boxacts">
          <button type="button" className="llk-go sm" onClick={() => openLogin('signin')}><Ic d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3" size={15} />{L('Entrar')}</button>
          <button type="button" className="llk-new sm" onClick={() => openLogin('signup')}>{L('Criar conta grátis')}</button>
        </div>
      </div>
    </div>
  );
}
