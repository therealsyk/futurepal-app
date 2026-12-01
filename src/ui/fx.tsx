import { L } from '../i18n/phrases';
import { useFitSheet } from './useFitSheet';
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { db } from '../db/app-db';
import type { Account, Category } from '../db/database';
import { catalogItem, CATEGORY_GROUPS, groupOf, iconPathOf, GROUP_ORDER, catalogRank } from '../core/categoryCatalog';
import {
  ALL_ACCOUNTS, getActiveAccountId, setActiveAccountId, listAccounts, ensureDefaultAccount,
} from '../core/accounts';
import { loadSettings } from '../core/settings';

// Peças partilhadas pelas páginas (mesmo visual do Painel).

export const ICON = {
  trash2: 'M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3', coins: 'M12 3c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3zM4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6', takeOut: 'M12 20V8M6 13l6-6 6 6M5 4h14', payIn: 'M3 10 12 3l9 7M5 10v10h14V10M12 17v-5M9.5 14.5 12 12l2.5 2.5',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6L6 18',
  left: 'M15 6l-6 6 6 6',
  right: 'M9 6l6 6-6 6',
  down: 'M6 9l6 6 6-6',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
  trash: 'M5 7h14M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  wallet: 'M3 7a2 2 0 0 1 2-2h13v4M3 7v11a2 2 0 0 0 2 2h14a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1H5a2 2 0 0 1-2-2zM16 14.5h.01',
  piggy: 'M5 11a7 6 0 0 1 12-3h3v4l-2 1v3h-3l-1-1h-3l-1 1H7v-3a5 5 0 0 1-2-2zM15 11h.01',
  debt: 'M12 3v18M16.5 7.5C15.5 6.5 14 6 12 6c-2.5 0-4 1.1-4 2.8 0 4 8.5 1.8 8.5 6 0 1.7-1.7 3.2-4.5 3.2-2 0-3.7-.7-4.8-1.8',
  target: 'M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8zM12 12h.01',
  search: 'M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14zM20 20l-4-4',
  check: 'M5 12l5 5 9-10',
  repeat: 'M4 9h13l-3-3M20 15H7l3 3',
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
};

// Nome de uma categoria: chave i18n (catHome → categories.catHome) ou nome próprio.
export function catLabel(t: (k: string) => string, c: { name: string; nameKey?: string }): string {
  if (!c.nameKey) return c.name;
  const key = c.nameKey.includes('.') ? c.nameKey : 'categories.' + c.nameKey;
  const v = t(key);
  return v === key ? c.name : v;
}

export function Ic({ d, size = 18 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ display: 'block' }}>
      <path d={d} />
    </svg>
  );
}

export function PageHead({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="fx-head">
      <div>
        <h1>{title}</h1>
      </div>
      {children ? <div className="fx-head-actions">{children}</div> : null}
    </header>
  );
}

export function Seg<T extends string>({ options, value, onChange, label }: { options: Array<{ id: T; label: string }>; value: T; onChange: (v: T) => void; label?: string }) {
  return (
    <div className="fx-seg" role="tablist" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" role="tab" aria-selected={o.id === value} className={o.id === value ? 'on' : ''} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ on, onChange, label, hint }: { on: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <div className="fx-toggle-row">
      <div>
        <b>{label}</b>
        {hint ? <span>{hint}</span> : null}
      </div>
      <button type="button" role="switch" aria-checked={on} aria-label={label} className={'fx-toggle' + (on ? ' on' : '')} onClick={() => onChange(!on)}>
        <i />
      </button>
    </div>
  );
}

export function MonthNav({ label, onPrev, onNext }: { label: string; onPrev: () => void; onNext: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="fx-monthnav">
      <button type="button" className="fx-round" onClick={onPrev} aria-label={t('calendar.prevMonth')}><Ic d={ICON.left} /></button>
      <span>{label}</span>
      <button type="button" className="fx-round" onClick={onNext} aria-label={t('calendar.nextMonth')}><Ic d={ICON.right} /></button>
    </div>
  );
}

// Janela modal centrada (no telemóvel seria uma folha por baixo).
export function Sheet({ title, open, onClose, children, footer, wide }: { title: string; open: boolean; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const body = useRef<HTMLDivElement>(null);
  useFitSheet(body, open);
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open, onClose]);
  if (!open) return null;
  // Portal para o <body>: a animação de .fx-page usa transform, o que prenderia o position:fixed à página.
  return createPortal(
    <div className="fx-backdrop" onMouseDown={onClose}>
      <div className={'fx-sheet' + (wide ? ' wide' : '')} role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => e.stopPropagation()}>
        <span className="bs-grab" aria-hidden="true" />
        <header className="fx-sheet-head bs-head"><button type="button" className="bs-back" onClick={onClose}><Ic d={ICON.left} size={18} />{L('Voltar')}</button><h2>{title}</h2><span /></header>
        <div className="fx-sheet-body" ref={body}>{children}</div>
        {footer ? <div className="fx-sheet-foot">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}

export function Field({ label, children, miss = '' }: { label: string; children: ReactNode; miss?: string }) {
  return (
    <label className={'fx-field' + miss}>
      <span>{label}</span>
      {children}
    </label>
  );
}

export function EmptyState({ icon, title, sub, action }: { icon: string; title: string; sub?: string; action?: ReactNode }) {
  return (
    <div className="fx-emptystate">
      <div className="fx-emptyic"><Ic d={icon} size={26} /></div>
      <h3>{title}</h3>
      {sub ? <p>{sub}</p> : null}
      {action}
    </div>
  );
}

/** Botao "+ criar" dentro da animacao do estado vazio (pulsa e integra-se na carta). */
export function EmptyCreateBtn({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="fx-btn primary fx-empty-create" onClick={onClick}>
      <Ic d={ICON.plus} size={16} />{label}
    </button>
  );
}

// Carrega as contas e a conta ativa (guardada entre sessões).
export function useAccounts() {
  const { t } = useTranslation();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [active, setActiveState] = useState<string>(getActiveAccountId());
  const refresh = async () => {
    const s = loadSettings();
    await ensureDefaultAccount(db, s.currency, t('accounts.mainName'));
    const list = await listAccounts(db);
    setAccounts(list);
    setActiveState((cur) => (cur !== ALL_ACCOUNTS && !list.some((a) => a.id === cur) ? ALL_ACCOUNTS : cur));
  };
  useEffect(() => { refresh().catch(() => {}); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  const setActive = (id: string) => { setActiveAccountId(id); setActiveState(id); };
  return { accounts, active, setActive, refresh };
}

// Ícone redondo de uma categoria (cor do grupo + ícone do catálogo; ou a imagem própria, se a pessoa a escolheu).
export function CatIcon({ cat, size = 40 }: { cat: { icon?: string; nameKey?: string; image?: string; color?: string; group?: string }; size?: number }) {
  if (cat.image && cat.image.startsWith('data:')) {
    return <img className="fx-caticon img" src={cat.image} alt="" style={{ width: size, height: size }} />;
  }
  const color = cat.color || catalogItem(cat.nameKey)?.color || 'var(--accent)';
  return (
    <span className="fx-caticon" style={{ width: size, height: size, background: `color-mix(in srgb, ${color} 22%, var(--card-2))`, color }} aria-hidden="true">
      <Ic d={iconPathOf(cat)} size={Math.round(size * 0.5)} />
    </span>
  );
}

// <select> de categorias agrupado (com 60+ categorias, a lista fica legível por grupos).
type CatLike = Pick<Category, 'id' | 'name'> & { nameKey?: string; group?: string };
// Rendimentos só mostram categorias de rendimento (e poupança/outros/próprias); despesas nunca mostram as de rendimento.
const INCOME_GROUPS = new Set(['income', 'savings', 'misc', 'custom']);
export function catFitsKind(c: { group?: string; nameKey?: string }, kind: 'expense' | 'income'): boolean {
  const g = groupOf(c);
  return kind === 'income' ? INCOME_GROUPS.has(g) : g !== 'income';
}

export function CategorySelect({ cats: all, value, onChange, className = 'fx-input', ariaLabel, emptyLabel, optionValue, kind }: {
  cats: CatLike[]; value: string; onChange: (v: string) => void; className?: string; ariaLabel?: string; emptyLabel?: string;
  optionValue?: (c: CatLike) => string; kind?: 'expense' | 'income';
}) {
  const { t } = useTranslation();
  const val = optionValue ?? ((c: CatLike) => c.id);
  const cats = kind ? all.filter((c) => catFitsKind(c, kind)) : all;
  // Ao trocar entre despesa e rendimento, se a categoria escolhida deixar de servir, passa para a primeira que serve.
  useEffect(() => {
    if (!kind || cats.length === 0 || (value === '' && emptyLabel !== undefined)) return;
    if (!cats.some((c) => val(c) === value)) {
      const first = kind === 'income' ? (cats.find((c) => groupOf(c) === 'income') ?? cats[0]) : cats[0];
      onChange(val(first));
    }
  }, [kind, value, all.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [hi, setHi] = useState(0); // opção realçada pelo teclado
  const btnRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const listEmpty = emptyLabel !== undefined && emptyLabel !== L('Escolher…'); // "Escolher…" é só o aviso de que falta: não é uma opção
  const groups = GROUP_ORDER.map((g) => ({
    g,
    items: cats.filter((c) => groupOf(c) === g && (!q || norm(catLabel(t, c)).includes(norm(q)) || norm(t('categoryGroups.' + g)).includes(norm(q))))
      .sort((a, b) => catalogRank(a) - catalogRank(b) || catLabel(t, a).localeCompare(catLabel(t, b))),
  })).filter((x) => x.items.length > 0);
  // lista plana (para o teclado): [vazio?, ...categorias por grupo]
  const flat: Array<{ v: string; label: string }> = [
    ...(listEmpty && !q ? [{ v: '', label: emptyLabel! }] : []),
    ...groups.flatMap((x) => x.items.map((c) => ({ v: val(c), label: catLabel(t, c) }))),
  ];
  const current = value === '' && emptyLabel !== undefined ? emptyLabel : (() => { const c = all.find((x) => val(x) === value); return c ? catLabel(t, c) : ''; })();
  const pick = (v: string) => { onChange(v); setOpen(false); setQ(''); btnRef.current?.focus(); };
  useEffect(() => { if (open) { setHi(Math.max(0, flat.findIndex((o) => o.v === value))); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (q) setHi(0); }, [q]);
  useEffect(() => { listRef.current?.querySelector('[data-hi="1"]')?.scrollIntoView({ block: 'nearest' }); }, [hi, open]);
  const onKey = (e: ReactKeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setHi((i) => Math.min(flat.length - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((i) => Math.max(0, i - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (flat[hi]) pick(flat[hi].v); }
    else if (e.key === 'Escape') { e.preventDefault(); setOpen(false); setQ(''); btnRef.current?.focus(); }
  };
  let n = -1;
  return (
    <>
      <button ref={btnRef} type="button" className={className + ' fx-selectbtn'} aria-haspopup="listbox" aria-expanded={open} aria-label={ariaLabel ? `${ariaLabel}: ${current}` : current}
        onClick={() => setOpen(!open)}>
        <span>{current || '—'}</span>
        <Ic d={ICON.down} size={14} />
      </button>
      <Popover anchor={btnRef} open={open} onClose={() => { setOpen(false); setQ(''); }} minWidth={260}>
        <div className="fx-pop-search">
          <Ic d={ICON.search} size={15} />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} placeholder={t('transactions.searchCategory')} aria-label={t('transactions.searchCategory')} />
        </div>
        <div className="fx-pop-list" role="listbox" aria-label={ariaLabel} ref={listRef}>
          {listEmpty && !q && (() => { n++; const i = n; return (
            <button type="button" role="option" aria-selected={value === ''} data-hi={hi === i ? '1' : undefined} className={(value === '' ? 'on' : '') + (hi === i ? ' hi' : '')}
              onMouseEnter={() => setHi(i)} onClick={() => pick('')}>{emptyLabel}</button>
          ); })()}
          {groups.map(({ g, items }) => (
            <div key={g} role="group" className="fx-pop-sec" style={{ ['--g' as string]: CATEGORY_GROUPS.find((x) => x.id === g)?.color ?? 'var(--muted)' }} aria-label={t('categoryGroups.' + g)}>
              <div className="fx-pop-group"><i aria-hidden="true" />{t('categoryGroups.' + g)}</div>
              {items.map((c) => { n++; const i = n; const v = val(c); return (
                <button key={c.id} type="button" role="option" aria-selected={v === value} data-hi={hi === i ? '1' : undefined}
                  className={(v === value ? 'on' : '') + (hi === i ? ' hi' : '')} onMouseEnter={() => setHi(i)} onClick={() => pick(v)}>
                  {catLabel(t, c)}
                </button>
              ); })}
            </div>
          ))}
          {flat.length === 0 && <p className="fx-pop-empty">{t('transactions.noCategoryFound')}</p>}
        </div>
      </Popover>
    </>
  );
}

/** Painel flutuante preso a um botão (abre para baixo, ou para cima se não houver espaço). Vai para o <body>,
 *  por isso não fica cortado dentro de janelas com scroll. */
export function Popover({ anchor, open, onClose, children, minWidth = 220, className = '', loose }: {
  loose?: boolean; // não fica preso à janela onde está (ex.: calendário inteiro, sem scroll)
  anchor: { current: HTMLElement | null }; open: boolean; onClose: () => void; children: ReactNode; minWidth?: number; className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; width: number; maxH: number } | null>(null);
  useLayoutEffect(() => {
    if (!open) { setPos(null); return; }
    const place = () => {
      const a = anchor.current?.getBoundingClientRect();
      if (!a) return;
      const vw = window.innerWidth, vh = window.innerHeight;
      const width = Math.min(Math.max(a.width, minWidth), vw - 16);
      // telemóvel: abre como uma folha em baixo (por cima da barra), com altura que cabe no ecrã e sem tapar os botões de cima
      if (vw <= 520) {
        // dentro de uma janela (ex.: "Da conta" ao criar uma conta): abre logo junto ao campo, por baixo ou por cima
        if (!loose && anchor.current?.closest('.bs-sheet, .fx-sheet')) {
          const below = vh - a.bottom - 14, above = a.top - 14;
          if (below >= 170 || above >= 170) {
            if (below >= 170 && (below >= 260 || below >= above)) setPos({ left: 8, top: a.bottom + 6, width: vw - 16, maxH: Math.min(360, below) });
            else setPos({ left: 8, bottom: vh - a.top + 6, width: vw - 16, maxH: Math.min(360, above) });
            return;
          }
        }
        // fora de janelas: cola ao campo (por baixo se couber, senão por cima), acima da barra de separadores
        if (!loose) {
          const tab = document.querySelector('.mb-tabbar')?.getBoundingClientRect();
          const bottomLimit = tab && tab.height > 0 && tab.top > vh / 2 ? tab.top : vh - 8;
          const below = bottomLimit - a.bottom - 10, above = a.top - 12;
          const w = Math.min(Math.max(a.width, 220), vw - 16), l = Math.max(8, Math.min(a.left, vw - 8 - w));
          if (below >= 160 || below >= above) setPos({ left: l, top: a.bottom + 6, width: w, maxH: Math.max(120, Math.min(360, below)) });
          else setPos({ left: l, bottom: vh - a.top + 6, width: w, maxH: Math.max(120, Math.min(360, above)) });
          return;
        }
        setPos({ left: 8, bottom: 84, width: vw - 16, maxH: Math.max(300, vh - 140) }); return;
      }
      // dentro de uma janela, a lista não sai dela (para os lados, e para cima/baixo se houver espaço)
      const host = loose ? undefined : anchor.current?.closest('.fx-sheet, .bs-sheet')?.getBoundingClientRect();
      const left = Math.max(8, Math.min(a.left, (host ? host.right - 14 : vw - 8) - width));
      let below = vh - a.bottom - 12, above = a.top - 12;
      if (host) {
        const hb = host.bottom - a.bottom - 18, ha = a.top - host.top - 18;
        if (hb >= 260 || ha >= 260) { below = hb; above = ha; }
      }
      if (below >= 300 || below >= above) setPos({ left, top: a.bottom + 6, width, maxH: Math.min(loose ? 560 : 420, below) });
      else setPos({ left, bottom: vh - a.top + 6, width, maxH: Math.min(loose ? 560 : 420, above) });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [open, anchor, minWidth]);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => {
      const tg = e.target as Node;
      if (ref.current?.contains(tg) || anchor.current?.contains(tg)) return;
      onClose();
    };
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    document.addEventListener('mousedown', h, true);
    document.addEventListener('keydown', k, true);
    return () => { document.removeEventListener('mousedown', h, true); document.removeEventListener('keydown', k, true); };
  }, [open, onClose, anchor]);
  // há mais para ver: desvanece em cima/baixo e mostra um indicador de scroll (no telemóvel não há barra do sistema)
  const thumb = useRef<HTMLElement>(null);
  useEffect(() => {
    const box = ref.current;
    if (!open || !pos || !box) return;
    const sc = [box, ...box.querySelectorAll<HTMLElement>('.fx-pop-list')].find((e) => e.scrollHeight > e.clientHeight + 4) ?? box;
    const upd = () => {
      const more = sc.scrollHeight - sc.clientHeight, th = thumb.current;
      box.classList.toggle('can-up', more > 4 && sc.scrollTop > 4);
      box.classList.toggle('can-down', more > 4 && sc.scrollTop < more - 4);
      if (th) { const h = Math.max(28, (box.clientHeight - 28) * (sc.clientHeight / sc.scrollHeight)), r = more > 0 ? sc.scrollTop / more : 0; th.style.display = more > 4 ? '' : 'none'; th.style.height = h + 'px'; th.style.top = box.offsetTop + 14 + r * (box.clientHeight - 28 - h) + 'px'; th.style.left = box.offsetLeft + box.offsetWidth - 8 + 'px'; }
    };
    const id = setTimeout(upd, 30);
    sc.addEventListener('scroll', upd, { passive: true });
    return () => { clearTimeout(id); sc.removeEventListener('scroll', upd); };
  }, [open, pos]);
  if (!open || !pos) return null;
  return createPortal(
    <><div ref={ref} className={'fx-pop ' + className} onMouseDown={(e) => e.stopPropagation()}
      style={{ left: pos.left, top: pos.top, bottom: pos.bottom, width: pos.width, maxHeight: pos.maxH }}>
      {children}
    </div><i ref={thumb} className="fx-pop-thumb" aria-hidden="true" style={{ display: 'none' }} /></>,
    document.body,
  );
}

// Menu de escolha com o mesmo visual do seletor de contas (substitui o <select> nativo, que abre com o estilo do sistema).
/** Valor em dinheiro numa lista: verde se positivo, vermelho se negativo (outros textos ficam como estão). */
const moneyTone = (s: string) => (/\d/.test(s) && !/[1-9]/.test(s) ? 'fx-zero' : /^[-−]/.test(s) ? 'fx-neg' : /\d[\d\s.,]*\s?[€$£¥]|[€$£¥]\s?\d|\d\s?(EUR|USD|GBP|BRL|CHF)/.test(s) ? 'fx-pos' : '');

export function PickMenu<T extends string | number>({ value, options, onChange, label, testId, compact }: {
  value: T; options: Array<{ value: T; label: string; sub?: string; right?: string; tag?: string; icon?: string; sep?: boolean }>; onChange: (v: T) => void; label: string; testId?: string; compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    // a opção escolhida fica visível e com foco (útil numa lista de 12 meses), sem mexer na página
    const id = setTimeout(() => {
      const box = listRef.current, cur = box?.querySelector<HTMLButtonElement>('button.on') ?? box?.querySelector<HTMLButtonElement>('button');
      const sc = box?.parentElement;
      if (cur && sc) sc.scrollTop = Math.max(0, cur.offsetTop - sc.clientHeight / 2);
      cur?.focus({ preventScroll: true });
    }, 0);
    return () => clearTimeout(id);
  }, [open]);
  const current = options.find((o) => o.value === value);
  const pick = (v: T) => { onChange(v); setOpen(false); };
  const onKey = (e: ReactKeyboardEvent) => {
    const items = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? []);
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape') { setOpen(false); (ref.current?.querySelector('button') as HTMLButtonElement | null)?.focus(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); items[Math.min(items.length - 1, i + 1)]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[Math.max(0, i - 1)]?.focus(); }
    else if (e.key === 'Home') { e.preventDefault(); items[0]?.focus(); }
    else if (e.key === 'End') { e.preventDefault(); items[items.length - 1]?.focus(); }
  };
  return (
    <div className={'fx-switch fx-pick' + (compact ? ' compact' : '')} ref={ref} onKeyDown={open ? onKey : undefined}>
      <button ref={btn} type="button" className="fx-btn" aria-haspopup="listbox" aria-expanded={open} aria-label={`${label}: ${current?.label ?? ''}`}
        onClick={() => setOpen(!open)} data-testid={testId}>
        {current?.tag && <em className="fx-ptag on" key={String(value)} title={current.tag}><Ic d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z" size={11} /></em>}
        {current?.icon && <span className="fx-pick-ic sm"><Ic d={current.icon} size={13} /></span>}
        <span className="fx-switch-name">{current?.label ?? ''}</span>
        <Ic d={ICON.down} size={14} />
      </button>
      {open && (
        <Popover anchor={btn} open onClose={() => setOpen(false)} minWidth={options.some((o) => o.right) ? 280 : options.some((o) => o.icon) ? 250 : 200} className="fx-pick-pop"><div className="fx-pick-list" role="listbox" aria-label={label} ref={listRef}>
          {options.map((o) => (<Fragment key={String(o.value)}>
            {o.sep && <div className="fx-pick-sep" role="separator" />}
            <button type="button" role="option" aria-selected={o.value === value} className={o.value === value ? 'on' : ''} onClick={() => pick(o.value)}>
              {o.icon && <span className="fx-pick-ic"><Ic d={o.icon} size={16} /></span>}
              <span className="fx-pick-txt"><span className="fx-pick-name">{o.tag && <em className="fx-ptag"><Ic d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z" size={10} />{o.tag}</em>}{o.label}</span>{o.sub ? <small>{o.sub}</small> : null}</span>
              {o.right ? <b className={moneyTone(o.right)}>{o.right}</b> : null}
            </button></Fragment>
          ))}
        </div></Popover>
      )}
    </div>
  );
}

export function AccountSwitch({ accounts, active, onChange, money }: { accounts: Account[]; active: string; onChange: (id: string) => void; money?: (a: Account) => string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);
  const current = accounts.find((a) => a.id === active);
  const name = current ? current.name : t('accounts.all');
  return (
    <div className="fx-switch" ref={ref}>
      <button type="button" className="fx-btn" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Ic d={ICON.wallet} size={16} />
        <span className="fx-switch-name">{name}</span>
        <Ic d={ICON.down} size={14} />
      </button>
      {open && (
        <div className="fx-menu" role="listbox" aria-label={t('accounts.switch')}>
          <button type="button" role="option" aria-selected={active === ALL_ACCOUNTS} className={active === ALL_ACCOUNTS ? 'on' : ''} onClick={() => { onChange(ALL_ACCOUNTS); setOpen(false); }}>
            <span>{t('accounts.all')}</span>
          </button>
          {accounts.map((a) => (
            <button key={a.id} type="button" role="option" aria-selected={active === a.id} className={active === a.id ? 'on' : ''} onClick={() => { onChange(a.id); setOpen(false); }}>
              <span>{a.name}</span>
              <small>{money ? money(a) : t('accounts.type_' + a.type)}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
