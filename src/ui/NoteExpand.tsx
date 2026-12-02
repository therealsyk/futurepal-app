import { useState, type ReactNode } from 'react';

/** Notificação expansível: fechada = uma linha (ícone, título, chip essencial, seta); aberta = mostra o conteúdo com animação. */
export function NoteExpand({ icon, title, detail, chip, className = '', children }: { icon: ReactNode; title: ReactNode; detail?: ReactNode; chip?: ReactNode; className?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={'nt-ask nt-xp ' + className + (open ? ' open' : '')}>
      <button type="button" className="nt-xp-h" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="nt-ask-ic">{icon}</span>
        <span className="nt-xp-tt"><b className="nt-xp-t">{title}</b>{detail ? <small className="nt-xp-d">{detail}</small> : null}</span>
        {chip ? <em className="nt-xp-chip">{chip}</em> : null}
        <svg className="nt-xp-chev" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      <div className="nt-xp-b"><div className="nt-xp-in" inert={!open}>{children}</div></div>
    </div>
  );
}
