// Estado vazio / nota curta, com o mesmo visual em toda a app: ícone numa bolha, título e uma frase.
import type { ReactNode } from 'react';

export function SoftNote({ emo, title, children, tone = 'calm' }: { emo: string; title?: string; children?: ReactNode; tone?: 'calm' | 'hint' }) {
  return (
    <div className={'soft-note ' + tone} role="note">
      <span className="emo" aria-hidden="true">{emo}</span>
      <span className="tx">{title && <b>{title}</b>}{children && <small>{children}</small>}</span>
    </div>
  );
}
