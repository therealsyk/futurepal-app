// Caixas Rendimento / Gastos / Sobra sem dados. Só a do rendimento convida (leva aos Salários); as outras
// duas mostram apenas o que ali vai aparecer, sem voltar a pedir o mesmo.
import { useNavigate } from 'react-router-dom';
import { L } from '../i18n/phrases';
import { Ic, ICON } from './fx';
import './metric-empty.css';

export function SalaryNudge() {
  const navigate = useNavigate();
  return (
    <button type="button" className="mte mte-sal" onClick={() => navigate('/salarios')}>
      <span className="mte-wallet" aria-hidden="true"><i>€</i><i>€</i><Ic d={ICON.wallet} size={17} /></span>
      <span>{L('Adicionar salário')}</span>
      <Ic d={ICON.right} size={15} />
    </button>
  );
}

export function SpentCalm() {
  return (
    <div className="mte mte-calm">
      <svg viewBox="0 0 120 22" preserveAspectRatio="none" aria-hidden="true"><path d="M0 11q10-7 20 0t20 0t20 0t20 0t20 0t20 0t20 0t20 0" /></svg>
      <small>{L('Tudo calmo por aqui')}</small>
    </div>
  );
}

export function LeftFill() {
  return (
    <div className="mte mte-fill">
      <span className="mte-jar" aria-hidden="true"><i /><b /><b /><b /></span>
      <small>{L('O que sobrar aparece aqui')}</small>
    </div>
  );
}
