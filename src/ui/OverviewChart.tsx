// Gráfico "Rendimentos vs despesas" do dashboard do PC (veio do dashboard antigo, que foi retirado).
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { L } from '../i18n/phrases';

type TFn = ReturnType<typeof useTranslation>['t'];

export function smoothPath(points: { x: number; y: number }[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] ?? points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] ?? p2;
    const c1x = p1.x + (p2.x - p0.x) / 6;
    // y dos pontos de controlo limitado ao intervalo [p1, p2]: a curva não "passa" abaixo de 0 nem acima do valor real.
    const lo = Math.min(p1.y, p2.y), hi = Math.max(p1.y, p2.y);
    const clampY = (v: number) => Math.min(hi, Math.max(lo, v));
    const c1y = clampY(p1.y + (p2.y - p0.y) / 6);
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = clampY(p2.y - (p3.y - p1.y) / 6);
    d += ` C ${c1x.toFixed(2)} ${c1y.toFixed(2)}, ${c2x.toFixed(2)} ${c2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  return d;
}


export function OverviewChart({ series, upTo, money, t }: {
  series: { label: string; tick?: string; earning: number; spending: number }[];
  upTo: number; // último índice com dados (meses futuros não são desenhados)
  money: (c: number) => string;
  t: TFn;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 600, H = 200;
  const max = Math.max(1, ...series.map((s) => Math.max(s.earning, s.spending)));
  const step = Math.pow(10, Math.floor(Math.log10(max)));
  const top = Math.ceil(max / step) * step;
  const x = (i: number) => (series.length <= 1 ? 0 : (i / (series.length - 1)) * W);
  const y = (v: number) => H - (v / top) * H;
  const pts = (k: 'earning' | 'spending') => series.slice(0, upTo + 1).map((s, i) => ({ x: x(i), y: y(s[k]) }));
  const line = (k: 'earning' | 'spending') => smoothPath(pts(k));
  const area = (k: 'earning' | 'spending') => `${line(k)} L ${x(upTo)} ${H} L 0 ${H} Z`;
  const ticks = [top, top * 0.75, top * 0.5, top * 0.25, 0];
  const short = (c: number) => {
    const v = c / 100;
    return v >= 1000 ? `${Math.round(v / 100) / 10}k` : String(Math.round(v));
  };
  const hv = hover !== null ? series[hover] : null;

  return (
    <div className="fx-chart" onMouseLeave={() => setHover(null)}>
      <div className="fx-yaxis">{ticks.map((v) => <span key={v}>{short(v)}</span>)}</div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={t('panel.overview')}>
        <defs>
          <linearGradient id="fxEarn" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.45" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="fxSpend" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--teal)" stopOpacity="0.25" />
            <stop offset="100%" stopColor="var(--teal)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map((v) => (
          <line key={v} x1="0" x2={W} y1={y(v)} y2={y(v)} stroke="var(--track)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        ))}
        <path d={area('earning')} fill="url(#fxEarn)" />
        <path d={line('earning')} fill="none" stroke="var(--accent)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
        <path d={area('spending')} fill="url(#fxSpend)" />
        <path d={line('spending')} fill="none" stroke="var(--teal)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
        {hover !== null && (
          <line x1={x(hover)} x2={x(hover)} y1="0" y2={H} stroke="var(--muted)" strokeDasharray="4 4" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        )}
        {series.map((_, i) => (
          <rect key={i} x={x(i) - W / series.length / 2} y="0" width={W / series.length} height={H}
            fill="transparent" onMouseEnter={() => setHover(i <= upTo ? i : null)} />
        ))}
      </svg>
      {hv && hover !== null && (
        <div key={hover} className="fx-bubble oc-tip" style={{
          left: `calc(44px + (100% - 44px) * ${x(hover) / W})`,
          top: `calc((100% - 22px) * ${y(Math.max(hv.earning, hv.spending)) / H})`,
          // perto das margens o balão encosta para dentro (não fica cortado); perto do topo aparece por baixo do ponto
          ['--tx' as string]: x(hover) / W < 0.2 ? '-12%' : x(hover) / W > 0.8 ? '-88%' : '-50%',
          ['--ty' as string]: y(Math.max(hv.earning, hv.spending)) / H < 0.4 ? '18%' : '-125%',
        }}>
          <b className="cht-m">{hv.label}</b>
          <span className="cht-r"><i className="inc" />{t('pco.income')}<b>{money(hv.earning)}</b></span><span className="cht-r"><i className="exp" />{t('pco.expenses')}<b>{money(hv.spending)}</b></span>
          <span className="cht-r oc-bal"><i className="bal" />{L('Saldo')}<b className={hv.earning - hv.spending < 0 ? 'fx-neg' : 'fx-pos'}>{money(hv.earning - hv.spending)}</b></span>
        </div>
      )}
      <div className="fx-xaxis">{series.map((s, i) => <span key={i}>{s.tick ?? s.label}</span>)}</div>
    </div>
  );
}

