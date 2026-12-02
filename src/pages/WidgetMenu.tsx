// Painel "Adicionar widget" do dashboard do PC: categorias, pesquisa e cartões animados.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Ic } from '../ui/fx';
import { L } from '../i18n/phrases';

export type PlanRow = { id: string; name: string; kind: 'debt' | 'savings' };
type Cat = 'sum' | 'spend' | 'plan' | 'goals' | 'debt' | 'tools';
type Item = { id: string; name: string; desc: string; icon: string; cat: Cat; h?: number };

const CATS: Array<{ id: Cat; name: string; icon: string }> = [
  { id: 'sum', name: 'Resumo', icon: 'M4 20V10M10 20V4M16 20v-7M22 20H2' },
  { id: 'spend', name: 'Gastos', icon: 'M12 5v14M5 12l7 7 7-7' },
  { id: 'plan', name: 'Planeamento', icon: 'M8 3v4M16 3v4M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z' },
  { id: 'goals', name: 'Metas e poupança', icon: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 12h.01' },
  { id: 'debt', name: 'Dívidas e contas', icon: 'M3 7h18v12H3zM3 7l3-4h12l3 4M16 13h2' },
  { id: 'tools', name: 'Ferramentas', icon: 'M14.7 6.3a4 4 0 0 0-5 5L3 18l3 3 6.7-6.7a4 4 0 0 0 5-5l-2.4 2.4-2.3-.7-.7-2.3z' },
];

// Textos em português (passam por L() ao desenhar).
const ITEMS: Item[] = [
  { id: 'metrics', cat: 'sum', name: 'Rendimento, gastos e poupança', desc: 'As três caixas com o total do período.', icon: 'M12 19V5M5 12l7-7 7 7' },
  { id: 'chart', cat: 'sum', name: 'Gráfico de rendimentos', desc: 'Evolução do ano mês a mês.', icon: 'M4 20V10M10 20V4M16 20v-7M22 20H2' },
  { id: 'bars', cat: 'sum', name: 'Rendimentos e despesas por mês', desc: 'Barras para comparar entradas e saídas.', icon: 'M5 20V12M10 20V6M15 20V9M20 20V4' },
  { id: 'latest', cat: 'spend', name: 'Últimos movimentos', desc: 'As transações mais recentes do período.', icon: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01' },
  { id: 'cats', cat: 'spend', name: 'Categorias', desc: 'Para onde vai o teu dinheiro.', icon: 'M12 3a9 9 0 1 0 9 9h-9zM15 3.5A9 9 0 0 1 20.5 9H15z' },
  { id: 'cal', cat: 'spend', name: 'Calendário de gastos', desc: 'Cada dia com o que gastaste.', icon: 'M8 3v4M16 3v4M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z' },
  { id: 'today', cat: 'plan', name: 'Hoje podes gastar', desc: 'O valor livre para gastar hoje.', icon: 'M12 3v2M12 19v2M5 12H3M21 12h-2M7 7 5.6 5.6M18.4 18.4 17 17M17 7l1.4-1.4M5.6 18.4 7 17M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z' },
  { id: 'upcoming', cat: 'plan', name: 'Próximos pagamentos', desc: 'Recorrentes e contas a pagar em breve.', icon: 'M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z' },
  { id: 'limits', cat: 'plan', name: 'Limites do mês', desc: 'Quanto já gastaste face ao limite.', icon: 'M4 14a8 8 0 0 1 16 0M12 14l4-4M4 18h16' },
  { id: 'goals', cat: 'goals', name: 'Metas', desc: 'O progresso das tuas metas.', icon: 'M5 21V4M5 4h11l-2 4 2 4H5' },
  { id: 'emergency', cat: 'goals', name: 'Fundo de emergência', desc: 'Quantos meses de despesas tens guardados.', icon: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM12 9v4M12 16h.01' },
  { id: 'plans', cat: 'goals', name: 'Poupanças e dívidas', desc: 'Todos os planos num só cartão.', icon: 'M19 7a3 3 0 0 0-3-2H9a6 6 0 0 0-6 6c0 2 1 3.5 2 4.5V19h3v-2h5v2h3v-3a6 6 0 0 0 2-3h2V9h-2z' },
  { id: 'accounts', cat: 'debt', name: 'Contas', desc: 'Saldo de cada uma das tuas contas.', icon: 'M3 7h18v12H3zM3 7l3-4h12l3 4M16 13h2' },
  { id: 'groups', cat: 'debt', name: 'Grupos', desc: 'Despesas partilhadas e quem deve a quem.', icon: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20a6 6 0 0 1 12 0M17 11a2.5 2.5 0 1 0 0-5M17 14a5 5 0 0 1 4 6' },
  { id: 'assistant', cat: 'tools', name: 'Assistente IA', desc: 'Pergunta o que quiseres sobre o teu dinheiro.', icon: 'M12 3l1.8 4.6L18 9l-4.2 1.4L12 15l-1.8-4.6L6 9l4.2-1.4zM18 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z' },
  { id: 'sims', cat: 'tools', name: 'Compras simuladas', desc: 'Vê o efeito de uma compra antes de a fazeres.', icon: 'M6 6h15l-2 9H8zM6 6 5 3H2M9 20h.01M18 20h.01' },
];

export function WidgetMenu({ has, plans, onAdd, onClose }: {
  has: (id: string) => boolean;
  plans: PlanRow[];
  onAdd: (id: string, h?: number) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<Cat | 'all'>('all');
  const [q, setQ] = useState('');
  const [fresh, setFresh] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const [bar, setBar] = useState({ x: 0, y: 0, w: 0, h: 34 });

  const items = useMemo<Item[]>(() => {
    const planItems: Item[] = plans.map((p) => ({
      id: 'plan:' + p.id, name: p.name, h: 9, icon: p.kind === 'debt' ? 'M12 3v18M17 7H9.5a2.5 2.5 0 0 0 0 5h5a2.5 2.5 0 0 1 0 5H6' : 'M19 7a3 3 0 0 0-3-2H9a6 6 0 0 0-6 6c0 2 1 3.5 2 4.5V19h3v-2h5v2h3v-3a6 6 0 0 0 2-3h2V9h-2z',
      cat: p.kind === 'debt' ? 'debt' : 'goals', desc: p.kind === 'debt' ? L('Acompanha só esta dívida.') : L('Acompanha só esta poupança.'),
    }));
    return [...ITEMS, ...planItems];
  }, [plans]);

  const tr = (i: Item) => (i.id.startsWith('plan:') ? i.name : L(i.name));
  const dsc = (i: Item) => (i.id.startsWith('plan:') ? i.desc : L(i.desc));
  const needle = q.trim().toLowerCase();
  const visible = items.filter((i) => (tab === 'all' || i.cat === tab) && (!needle || (tr(i) + ' ' + dsc(i)).toLowerCase().includes(needle)));
  const total = items.length, added = items.filter((i) => has(i.id)).length;
  const free = (c: Cat | 'all') => items.filter((i) => (c === 'all' || i.cat === c) && !has(i.id)).length;

  useLayoutEffect(() => { // mantém o painel dentro do ecrã (fora da barra lateral)
    const el = root.current; if (!el) return;
    el.style.right = '0px';
    const r = el.getBoundingClientRect(), shift = Math.min(Math.max(0, 84 - r.left), Math.max(0, window.innerWidth - 16 - r.right) + 9999);
    if (shift > 0) el.style.right = -Math.min(shift, Math.max(0, window.innerWidth - 12 - r.right)) + 'px';
  }, []);
  useLayoutEffect(() => {
    const el = tabsRef.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (el) setBar({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight });
  }, [tab, added]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    const m = (e: MouseEvent) => {
      const t = e.target as Node;
      if (root.current && !root.current.contains(t) && !(t as HTMLElement).closest?.('.pco-addw')) onClose();
    };
    document.addEventListener('keydown', k);
    document.addEventListener('mousedown', m);
    return () => { document.removeEventListener('keydown', k); document.removeEventListener('mousedown', m); };
  }, [onClose]);

  useEffect(() => { if (!fresh) return; const id = setTimeout(() => setFresh(null), 1100); return () => clearTimeout(id); }, [fresh]);

  const add = (i: Item) => { if (has(i.id)) return; setFresh(i.id); onAdd(i.id, i.h); };
  const groups = (tab === 'all' ? CATS : CATS.filter((c) => c.id === tab)).map((c) => ({ c, list: visible.filter((i) => i.cat === c.id) })).filter((g) => g.list.length);
  let n = 0;

  return (
    <div className="wm" ref={root} role="dialog" aria-label={L('Adicionar widget')}>
      <div className="wm-top">
        <div className="wm-title"><b>{L('Adicionar widget')}</b><small>{added} / {total} {L('no painel')}</small></div>
        <label className="wm-search"><Ic d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-4.3-4.3" size={15} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={L('Pesquisar widgets')} aria-label={L('Pesquisar widgets')} /></label>
        <button type="button" className="wm-x" onClick={onClose} aria-label={L('Fechar')}><Ic d="M6 6l12 12M18 6 6 18" size={16} /></button>
      </div>
      <div className="wm-tabs" role="tablist" aria-label={L('Categorias')} ref={tabsRef}>
        <span className="wm-bar" style={{ transform: `translate(${bar.x}px, ${bar.y}px)`, width: bar.w, height: bar.h }} aria-hidden="true" />
        {([{ id: 'all' as const, name: 'Tudo', icon: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z' }, ...CATS]).map((c) => (
          <button key={c.id} type="button" role="tab" aria-selected={tab === c.id} className={tab === c.id ? 'on' : ''} onClick={() => setTab(c.id)}>
            <Ic d={c.icon} size={14} />{L(c.name)}{free(c.id) > 0 && <em>{free(c.id)}</em>}
          </button>
        ))}
      </div>
      <div className="wm-body" key={tab + '|' + needle}>
        {groups.length === 0 && <p className="wm-empty">{L('Nenhum widget encontrado.')}</p>}
        {groups.map(({ c, list }) => (
          <section key={c.id} className="wm-sec">
            {tab === 'all' && <h4><Ic d={c.icon} size={14} />{L(c.name)}</h4>}
            <div className="wm-grid">
              {list.map((i) => {
                const on = has(i.id);
                return (
                  <button key={i.id} type="button" className={'wm-card' + (on ? ' added' : '') + (fresh === i.id ? ' pop' : '')} style={{ ['--i' as string]: n++ }}
                    disabled={on} onClick={() => add(i)} aria-label={(on ? L('Já no painel') : L('Adicionar')) + ': ' + tr(i)}>
                    <span className="wm-ic"><Ic d={i.icon} size={19} /></span>
                    <span className="wm-tx"><b>{tr(i)}</b>{on ? <small className="wm-in">{L('Já no painel')}</small> : <small>{dsc(i)}</small>}</span>
                    <span className="wm-plus" aria-hidden="true">{on ? <Ic d="M5 12.5l4.5 4.5L19 7.5" size={16} /> : <Ic d="M12 5v14M5 12h14" size={16} />}</span>
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
