// Análise de rendimentos sem dados: convite a importar o extrato do banco, com as vantagens e a garantia de privacidade.
import type { CSSProperties } from 'react';
import { L } from '../i18n/phrases';
import { Ic } from './fx';
import { openImport } from './ImportHost';
import { openTxForm } from './TxForm';

export function ImportNudge() {
  const perks: Array<[string, string, string]> = [
    ['M13 2 4 14h7l-1 8 9-12h-7z', L('Poupas tempo'), L('Centenas de movimentos entram de uma vez.')],
    ['M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', L('Tudo organizado'), L('As categorias e os repetidos são tratados por ti.')],
    ['M3 17l6-6 4 4 8-8M14 7h7v7', L('Gráficos logo prontos'), L('Vês a evolução e o planeamento sem esperar semanas.')],
  ];
  return (
    <div className="in-wrap">
      <div className="in-art" aria-hidden="true">
        <span className="in-doc"><Ic d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h6" size={26} /></span>
        <span className="in-flow"><i /><i /><i /></span>
        <span className="in-dev"><Ic d="M7 3h10a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM11 18h2" size={26} /><em><Ic d="M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3" size={11} /></em></span>
      </div>
      <h4 className="in-title">{L('Importa o teu extrato e começa já')}</h4>
      <p className="in-sub">{L('Podes importar um extrato do banco ou um documento (CSV, Excel ou PDF).')}</p>
      <ul className="in-perks">{perks.map(([d, t, x], i) => <li key={t} style={{ '--i': i } as CSSProperties}><span><Ic d={d} size={16} /></span><div><b>{t}</b><small>{x}</small></div></li>)}</ul>
      <p className="in-priv"><Ic d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4" size={16} />{L('Tudo o que importares fica só e apenas no teu aparelho. Nada é enviado para fora.')}</p>
      <div className="en-btns">
        <button type="button" className="en-btn inc" onClick={openImport}><span><Ic d="M12 4v12M7 11l5 5 5-5M4 20h16" size={16} /></span>{L('Importar extrato')}</button>
        <button type="button" className="en-btn exp" onClick={() => openTxForm({ type: 'expense' })}><span><Ic d="M12 5v14M5 12h14" size={16} /></span>{L('Prefiro registar à mão')}</button>
      </div>
    </div>
  );
}
