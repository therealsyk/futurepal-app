// Análise de rendimentos sem dados: um gráfico que se desenha, o convite a importar o extrato e a garantia de privacidade.
import type { CSSProperties } from 'react';
import { L } from '../i18n/phrases';
import { Ic } from './fx';
import { openImport } from './ImportHost';

export function ImportNudge() {
  const bars = [22, 34, 29, 46, 39, 57, 50, 68, 63, 84, 77, 96];
  const line = 'M26 98C60 95 70 78 112 80S168 90 204 70s52-5 92-18 54 14 96-4 56-31 98-26 44-14 72-16';
  return (
    <div className="in-wrap">
      <div className="inx-art" aria-hidden="true">
        <svg viewBox="0 0 600 124" preserveAspectRatio="xMidYMid meet">
          <defs><linearGradient id="inx-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--mv, var(--accent))" stopOpacity=".34" /><stop offset="1" stopColor="var(--mv, var(--accent))" stopOpacity="0" /></linearGradient></defs>
          {[24, 51, 78, 105].map((y) => <path key={y} className="inx-grid" d={`M14 ${y}H586`} />)}
          {bars.map((h, i) => <rect key={i} className="inx-bar" x={30 + i * 47} y={116 - h} width="18" height={h} rx="9" style={{ '--i': i } as CSSProperties} />)}
          <path className="inx-area" d={line + 'V116H26Z'} fill="url(#inx-fill)" />
          <path className="inx-line" d={line} pathLength={1} />
          <g className="inx-dot"><circle r="13" /><circle r="5.5" /><animateMotion dur="14s" repeatCount="indefinite" path={line} keyPoints="0;1;0" keyTimes="0;.5;1" calcMode="linear" /></g>
        </svg>
        {['a', 'b', 'c'].map((k) => <i key={k} className={'inx-coin ' + k}>€</i>)}
      </div>
      <div className="inx-copy">
        <h4 className="in-title">{L('Importa o teu extrato e começa já')}</h4>
        <p className="inx-formats">{['CSV', 'Excel', 'PDF'].map((f, i) => <span key={f} style={{ '--i': i } as CSSProperties}>{f}</span>)}</p>
      </div>
      <button type="button" className="inx-go" onClick={openImport}>
        <span className="inx-go-ic" aria-hidden="true"><Ic d="M12 4v11M7 11l5 5 5-5M5 20h14" size={17} /></span>
        <span>{L('Importar extrato')}</span>
        <Ic d="M5 12h14M13 6l6 6-6 6" size={16} />
      </button>
      <p className="inx-priv"><Ic d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4" size={13} />{L('Tudo o que importares fica só e apenas no teu aparelho. Nada é enviado para fora.')}</p>
    </div>
  );
}
