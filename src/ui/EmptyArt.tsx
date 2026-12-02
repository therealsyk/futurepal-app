// Uma cena animada DIFERENTE para cada tipo de widget vazio (carteira, limites, mealheiro, sol, escudo...).
// Tudo em SVG + CSS (empty-art.css); a cor de destaque vem de --ec. Passar o rato / tocar mexe na cena.
import type { CSSProperties, ReactNode } from 'react';
import { EI } from './emptyIcons';
import './empty-art.css';

export type ArtKey = 'wallet' | 'gauge' | 'piggy' | 'search' | 'sun' | 'agenda' | 'shield' | 'bag' | 'receipt' | 'groups' | 'target' | 'bars' | 'heat' | 'pie' | 'pieIn';

/** Escolhe a cena pelo desenho central (e pelos satélites quando o mesmo desenho serve dois widgets). */
export function artFor(icon: string, around: string[]): ArtKey | null {
  switch (icon) {
    case EI.wallet: return 'wallet';
    case EI.gauge: return 'gauge';
    case EI.piggy: return 'piggy';
    case EI.search: return 'search';
    case EI.sun: return 'sun';
    case EI.cal: return around.includes(EI.repeat) ? 'agenda' : 'heat';
    case EI.shield: return 'shield';
    case EI.bag: return 'bag';
    case EI.receipt: return 'receipt';
    case EI.layers: return 'groups';
    case EI.target: return 'target';
    case EI.bars: return 'bars';
    case EI.pie: return around.includes(EI.briefcase) ? 'pieIn' : 'pie';
    default: return null;
  }
}

const GOLD = '#ffd666';
const d = (n: number): CSSProperties => ({ '--d': n } as CSSProperties);
const Coin = ({ x, y, cls, st }: { x: number; y: number; cls: string; st?: CSSProperties }) => (
  <g className={cls} style={st}><circle cx={x} cy={y} r="8" fill={GOLD} /><text x={x} y={y + 3.3} textAnchor="middle" fontSize="9.5" fontWeight="800" fill="#3a2600">€</text></g>
);
const Sparkle = ({ x, y, s = 1, n = 0 }: { x: number; y: number; s?: number; n?: number }) => (
  <g transform={`translate(${x} ${y}) scale(${s})`}><path className="ea-spk" style={d(n)} d="M0-7L1.8-1.8 7 0 1.8 1.8 0 7-1.8 1.8-7 0-1.8-1.8Z" /></g>
);

const ART: Record<ArtKey, () => ReactNode> = {
  // cartões que se abrem em leque
  wallet: () => (<>
    <ellipse className="ea-sh" cx="130" cy="118" rx="62" ry="5" />
    <g className="ea-hv w1"><g className="ea-k1"><rect className="ea-f dim" x="78" y="26" width="104" height="68" rx="11" /></g></g>
    <g className="ea-hv w2"><g className="ea-k2"><rect className="ea-f" x="78" y="26" width="104" height="68" rx="11" /></g></g>
    <g className="ea-k3"><rect className="ea-fs" x="78" y="26" width="104" height="68" rx="11" /><rect x="92" y="42" width="22" height="16" rx="4" fill="#fff" opacity=".4" /><rect x="92" y="74" width="46" height="5" rx="2.5" fill="#fff" opacity=".5" /><circle cx="158" cy="74" r="8" fill="#fff" opacity=".4" /><circle cx="168" cy="74" r="8" fill="#fff" opacity=".3" /></g>
    <Coin x={196} y={36} cls="ea-pop" /><Coin x={64} y={92} cls="ea-pop" st={d(1)} />
  </>),
  // conta-quilómetros com ponteiro a oscilar
  gauge: () => {
    const ticks = Array.from({ length: 7 }, (_, i) => { const a = Math.PI + (i * Math.PI) / 6; return [130 + Math.cos(a) * 62, 108 + Math.sin(a) * 62, 130 + Math.cos(a) * 70, 108 + Math.sin(a) * 70]; });
    return (<>
      <path className="ea-trk" d="M56 108A74 74 0 0 1 204 108" />
      <path className="ea-arc" d="M56 108A74 74 0 0 1 204 108" pathLength="100" />
      {ticks.map((t, i) => <line key={i} x1={t[0]} y1={t[1]} x2={t[2]} y2={t[3]} className="ea-tick" />)}
      <g className="ea-pv ea-needle"><path d="M125.5 108L130 44L134.5 108Z" className="ea-fs" /></g>
      <circle cx="130" cy="108" r="9" className="ea-fs" /><circle cx="130" cy="108" r="3.5" fill="var(--card)" />
      <text x="130" y="126" textAnchor="middle" className="ea-tx">€ ———</text>
    </>);
  },
  // mealheiro a apanhar moedas
  piggy: () => (<>
    <ellipse className="ea-sh" cx="128" cy="121" rx="52" ry="5" />
    <Coin x={128} y={16} cls="ea-drop" /><Coin x={128} y={16} cls="ea-drop" st={d(1)} /><Coin x={128} y={16} cls="ea-drop" st={d(2)} />
    <g className="ea-hv pig"><g className="ea-pig">
      <path d="M84 80q-16-6-12 6t-9 3" className="ea-l" />
      <rect x="98" y="102" width="14" height="16" rx="5" className="ea-f" /><rect x="142" y="102" width="14" height="16" rx="5" className="ea-f" />
      <ellipse cx="128" cy="82" rx="46" ry="31" className="ea-fs" />
      <path d="M104 58l4-15 15 9z" className="ea-fs" />
      <rect x="166" y="72" width="20" height="17" rx="8" fill="#fff" opacity=".38" /><circle cx="172" cy="80" r="1.8" fill="var(--card)" /><circle cx="180" cy="80" r="1.8" fill="var(--card)" />
      <circle cx="152" cy="70" r="3" fill="var(--card)" /><rect x="114" y="52" width="28" height="5" rx="2.5" fill="var(--card)" opacity=".85" />
    </g></g>
  </>),
  // lupa a passar por barras
  search: () => (<>
    <line x1="50" y1="108" x2="210" y2="108" className="ea-base" />
    {[[68, 30], [98, 54], [128, 38], [158, 66], [188, 44]].map(([x, h], i) => <rect key={i} x={x} y={108 - h} width="18" height={h} rx="4" className="ea-bar" style={d(i * 0.5)} />)}
    <g className="ea-scan"><circle cx="82" cy="56" r="22" className="ea-lens" /><path d="M98 72L116 92" className="ea-handle" /><path d="M72 50a12 12 0 0 1 10-7" className="ea-glint" /></g>
  </>),
  // sol com raios e nuvem
  sun: () => (<>
    <path className="ea-dash" d="M36 112Q130-18 224 112" />
    <line x1="26" y1="112" x2="234" y2="112" className="ea-base" />
    <g className="ea-hv sun"><g className="ea-bob">
      <g className="ea-pv ea-spin">{Array.from({ length: 10 }, (_, i) => { const a = (i * Math.PI) / 5; return <line key={i} x1={130 + Math.cos(a) * 33} y1={62 + Math.sin(a) * 33} x2={130 + Math.cos(a) * 43} y2={62 + Math.sin(a) * 43} className="ea-ray" />; })}</g>
      <circle cx="130" cy="62" r="24" fill="#ffd666" /><circle cx="130" cy="62" r="24" className="ea-glow" />
    </g></g>
    <g className="ea-cloud"><ellipse cx="72" cy="84" rx="20" ry="9" /><ellipse cx="86" cy="78" rx="13" ry="9" /><ellipse cx="62" cy="79" rx="10" ry="7" /></g>
  </>),
  // calendário com visto e sino
  agenda: () => (<>
    <rect x="76" y="22" width="98" height="90" rx="12" className="ea-f" />
    <path d="M76 34a12 12 0 0 1 12-12h74a12 12 0 0 1 12 12v8H76z" className="ea-fs" />
    <rect x="98" y="14" width="6" height="16" rx="3" className="ea-ring2" /><rect x="146" y="14" width="6" height="16" rx="3" className="ea-ring2" />
    {[58, 76, 94].map((y, i) => (<g key={y}><circle cx="94" cy={y} r="6.5" className="ea-dot" /><path d={`M90.6 ${y}l2.6 2.8 5-5.6`} className="ea-chk" style={d(i)} /><rect x="108" y={y - 3} width={52 - i * 12} height="6" rx="3" className="ea-ln2" /></g>))}
    <g className="ea-pv ea-ring"><path d="M196 22c-8 0-12 6-12 13v7l-3 5h30l-3-5v-7c0-7-4-13-12-13zM191.5 52a4.5 4.5 0 0 0 9 0z" fill={GOLD} /></g>
  </>),
  // escudo com ondas de proteção
  shield: () => (<>
    <path className="ea-rip" d="M130 16L176 32V64C176 90 156 106 130 116C104 106 84 90 84 64V32Z" />
    <path className="ea-rip" style={d(1.4)} d="M130 16L176 32V64C176 90 156 106 130 116C104 106 84 90 84 64V32Z" />
    <g className="ea-hv sh"><path className="ea-f ea-beat" d="M130 16L176 32V64C176 90 156 106 130 116C104 106 84 90 84 64V32Z" /></g>
    <path className="ea-chk big" d="M108 66l16 16 28-32" />
    <Sparkle x={196} y={30} n={0} s={0.9} /><Sparkle x={64} y={84} n={1} s={0.7} /><Sparkle x={200} y={98} n={2} s={0.6} />
  </>),
  // saco pendurado com etiqueta
  bag: () => (<g className="ea-pv ea-swing">
    <path d="M130 4V30" className="ea-l" />
    <path d="M112 52V42a18 18 0 0 1 36 0v10" className="ea-l" />
    <path d="M94 52h72l6 62H88z" className="ea-fs" />
    <path d="M108 52v8M152 52v8" stroke="#fff" strokeOpacity=".5" strokeWidth="3" strokeLinecap="round" />
    <g className="ea-tag"><path d="M148 70h30l6 9-6 9h-30z" fill="#fff" /><circle cx="153" cy="79" r="2" fill="var(--ec)" /><text x="168" y="83" textAnchor="middle" fontSize="11" fontWeight="800" fill="#3a2600">€?</text></g>
    <Sparkle x={72} y={50} n={0} s={0.9} /><Sparkle x={196} y={42} n={1} s={0.7} /><Sparkle x={66} y={100} n={2} s={0.6} />
  </g>),
  // recibo que se divide por três pessoas
  receipt: () => (<>
    {[[78, '#7cc4ff'], [130, '#ff8fb1'], [182, '#b79cff']].map(([x, c], i) => <g key={i}><circle cx={x as number} cy="110" r="11" fill={c as string} opacity=".28" stroke={c as string} strokeWidth="2" /><circle cx={x as number} cy="106" r="3.4" fill={c as string} /><path d={`M${(x as number) - 6} 116a6 4 0 0 1 12 0`} fill={c as string} /></g>)}
    <g className="ea-hv rc"><g className="ea-sway">
      <path d="M94 6H166V70l-9 7-9-7-9 7-9-7-9 7-9-7-9 7-9-7z" className="ea-f" />
      {[[18, 40], [30, 50], [42, 28]].map(([y, w], i) => <rect key={i} x="104" y={y} width={w} height="5" rx="2.5" className="ea-ln2" style={d(i * 0.4)} />)}
      <rect x="104" y="54" width="24" height="6" rx="3" fill="var(--ec)" /><rect x="134" y="54" width="22" height="6" rx="3" className="ea-ln2" />
    </g></g>
    <Coin x={130} y={82} cls="ea-split" st={{ '--dx': '-52px' } as CSSProperties} /><Coin x={130} y={82} cls="ea-split" st={{ '--dx': '0px', '--d': 1.1 } as CSSProperties} /><Coin x={130} y={82} cls="ea-split" st={{ '--dx': '52px', '--d': 2.2 } as CSSProperties} />
  </>),
  // pessoas em órbita à volta do grupo
  groups: () => (<>
    <circle cx="130" cy="64" r="46" className="ea-orb" />
    <g className="ea-pv ea-orbit">
      {[[130, 18, '#7cc4ff'], [170, 87, '#ff8fb1'], [90, 87, '#b79cff']].map(([x, y, c], i) => (<g key={i}><path d={`M130 64L${x} ${y}`} className="ea-link" /><circle cx={x as number} cy={y as number} r="11" fill={c as string} opacity=".28" stroke={c as string} strokeWidth="2" /><circle cx={x as number} cy={(y as number) - 2.5} r="3.4" fill={c as string} /><path d={`M${(x as number) - 6} ${(y as number) + 5}a6 4 0 0 1 12 0`} fill={c as string} /></g>))}
    </g>
    <g className="ea-hv grp"><circle cx="130" cy="64" r="17" className="ea-fs ea-beat" /><text x="130" y="70" textAnchor="middle" fontSize="17" fontWeight="800" fill="#fff">€</text></g>
  </>),
  // alvo onde a seta acerta
  target: () => (<>
    <g className="ea-hv tg"><g className="ea-tgt">
      <circle cx="130" cy="68" r="46" className="ea-f" /><circle cx="130" cy="68" r="32" fill="var(--card)" stroke="var(--ec)" strokeWidth="2" /><circle cx="130" cy="68" r="19" className="ea-f" /><circle cx="130" cy="68" r="7" className="ea-fs" />
    </g></g>
    <circle cx="130" cy="68" r="12" className="ea-hit" />
    <g className="ea-arrow"><path d="M133 65L184 18" stroke="var(--text)" strokeWidth="3" strokeLinecap="round" /><path d="M176 14l10-2-2 10M172 22l8 2M179 16l2 8" fill="none" stroke="var(--ec)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></g>
    <Sparkle x={52} y={36} n={0} s={0.8} /><Sparkle x={210} y={100} n={1.2} s={0.7} />
  </>),
  // barras de rendimentos vs despesas a crescer
  bars: () => (<>
    <line x1="36" y1="112" x2="224" y2="112" className="ea-base" />
    {[[50, 70, 46], [110, 52, 62], [170, 80, 38]].map(([x, a, b], i) => (<g key={i}>
      <rect x={x} y={112 - a} width="18" height={a} rx="5" className="ea-gro pos" style={d(i * 0.5)} /><rect x={x + 22} y={112 - b} width="18" height={b} rx="5" className="ea-gro neg" style={d(i * 0.5 + 0.25)} />
    </g>))}
  </>),
  // calendário de calor: os dias acendem
  heat: () => (<>
    {Array.from({ length: 28 }, (_, i) => { const c = i % 7, r = Math.floor(i / 7); return <rect key={i} x={42 + c * 26} y={14 + r * 26} width="20" height="20" rx="6" className="ea-cell" style={d(((i * 7) % 11) * 0.45)} />; })}
    <rect x="146" y="40" width="20" height="20" rx="6" className="ea-today" />
  </>),
  // donut que se desenha (despesas) e outro ao contrário (rendimentos)
  pie: () => <Pie cols={['#ff6b6b', '#ffb02e', '#b79cff']} dir={1} arrow="M130 52v20m-8-8l8 8 8-8" />,
  pieIn: () => <Pie cols={['#5ee0a0', '#7cc4ff', '#ffd666']} dir={-1} arrow="M130 72V52m-8 8l8-8 8 8" />,
};

function Pie({ cols, dir, arrow }: { cols: string[]; dir: 1 | -1; arrow: string }) {
  const segs: Array<[number, number]> = [[0, 38], [40, 27], [69, 20]];
  return (<>
    <circle cx="130" cy="62" r="36" className="ea-trk" style={{ strokeWidth: 17 }} />
    <g className={'ea-pv ea-pie' + (dir < 0 ? ' rev' : '')} style={{ transformOrigin: '130px 62px' }}>
      {segs.map(([o, l], i) => <circle key={i} cx="130" cy="62" r="36" pathLength="100" className="ea-seg" stroke={cols[i]} strokeDashoffset={-o} style={{ '--l': l, '--r': 100 - l, '--d': i * 0.35 } as CSSProperties} />)}
    </g>
    <g className="ea-hv pc"><path d={arrow} className="ea-arr" stroke={cols[0]} /></g>
    <Coin x={dir > 0 ? 196 : 64} y={dir > 0 ? 40 : 88} cls={dir > 0 ? 'ea-out' : 'ea-in'} />
  </>);
}

export function EmptyArt({ k }: { k: ArtKey }) {
  return <svg className={'ea ea-k-' + k} viewBox="0 0 260 130" aria-hidden="true">{ART[k]()}</svg>;
}
