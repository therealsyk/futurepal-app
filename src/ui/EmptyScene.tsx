// Cena animada comum para widgets sem informações (PC e telemóvel): um botão central com anéis, três ícones
// ligados a ele e moedas a chegar. O botão central faz a ação principal; o cartão inteiro também.
import type { CSSProperties } from 'react';
import { Ic, ICON } from './fx';
import { EmptyArt, artFor } from './EmptyArt';
import './empty-scene.css';

export interface SceneAction { label: string; onClick: () => void; icon?: string }

export function EmptyScene({ icon, around, title, text, action, second, color }: {
  icon: string; // desenho do centro (path)
  around: [string, string, string]; // três desenhos à volta: esquerda, direita, cima
  title: string; text?: string;
  action?: SceneAction; second?: SceneAction;
  color?: string; // cor de destaque (por omissão a cor da app)
}) {
  const art = artFor(icon, around);
  if (art) return ( // cena própria de cada widget (EmptyArt) + ligação discreta em vez de um botão igual em todo o lado
    <div className={'esc has-art' + (action ? ' tap' : '')} style={color ? ({ '--ec': color } as CSSProperties) : undefined} onClick={action?.onClick}>
      <EmptyArt k={art} />
      <h4>{title}</h4>
      {text && <p>{text}</p>}
      {action && <button type="button" className="esc-link" onClick={(e) => { e.stopPropagation(); action.onClick(); }}>{action.label}<Ic d={ICON.right} size={14} /></button>}
      {second && <button type="button" className="esc-second" onClick={(e) => { e.stopPropagation(); second.onClick(); }}>{second.icon && <Ic d={second.icon} size={14} />}{second.label}</button>}
    </div>
  );
  const core = (<>
    <span className="esc-core" aria-hidden="true"><i /><i /><span className="esc-tile"><Ic d={icon} size={26} /></span>{action && <em><Ic d={action.icon ?? ICON.plus} size={13} /></em>}</span>
    {action && <span className="esc-label">{action.label}</span>}
  </>);
  return (
    <div className={'esc' + (action ? ' tap' : '')} style={color ? ({ '--ec': color } as CSSProperties) : undefined} onClick={action?.onClick}>
      <div className={'esc-art' + (action ? '' : ' still')}>
        <svg viewBox="0 0 260 150" preserveAspectRatio="none" aria-hidden="true"><path d="M34 84Q76 84 130 64M226 84Q184 84 130 64M130 14V64" /></svg>
        {around.map((d, i) => <span key={i} className={'esc-who w' + i} aria-hidden="true"><Ic d={d} size={15} /></span>)}
        {[0, 1, 2].map((i) => <i key={i} className={'esc-coin c' + i} aria-hidden="true">€</i>)}
        {action
          ? <button type="button" className="esc-orb" aria-label={action.label} onClick={(e) => { e.stopPropagation(); action.onClick(); }}>{core}</button>
          : <span className="esc-orb">{core}</span>}
      </div>
      <h4>{title}</h4>
      {text && <p>{text}</p>}
      {second && <button type="button" className="esc-second" onClick={(e) => { e.stopPropagation(); second.onClick(); }}>{second.icon && <Ic d={second.icon} size={14} />}{second.label}</button>}
    </div>
  );
}
