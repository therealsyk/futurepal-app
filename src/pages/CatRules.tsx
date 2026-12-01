import { createPortal } from 'react-dom';
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { db } from '../db/app-db';
import type { Category, Transaction } from '../db/database';
import { CategorySelect, CatIcon, catLabel, Ic } from '../ui/fx';
import { L } from '../i18n/phrases';
import { addRuleWord, askApplyToPast, loadRules, ruleWords, saveRules, type CatRule } from '../core/catRules';
import { BottomSheet } from './SimplePages';

type Rule = CatRule;
/** Aplica a regra ao passado e devolve o aviso "N movimentos atualizados" (ou '' se nada mudou). */
const retroPast = (words: string[], cat: string, cats: Category[], t: (k: string) => string): Promise<string> => { const c = cats.find((x) => x.id === cat); return askApplyToPast(db, words, cat, c ? catLabel(t, c) : '').then((n) => (n > 0 ? `${n} ${n === 1 ? L('movimento atualizado') : L('movimentos atualizados')}` : '')); };
function useRetroNote(): [string, (p: Promise<string>) => void] {
  const [note, setN] = useState('');
  return [note, (p) => { p.then((s) => { if (!s) return; setN(s); setTimeout(() => setN(''), 3200); }); }];
}
const fill = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');

/** Janela das regras: apagar, mudar a categoria e acrescentar palavras a uma regra que já existe. */
function RulesPopInner({ rules, cats, hits, fresh, onSave, onClose }: { rules: Rule[]; cats: Category[]; hits: (w: string) => number; fresh: string | null; onSave: (r: Rule[]) => void; onClose: () => void }) {
  const { t } = useTranslation();
  const [adding, setAdding] = useState<string | null>(null), [nw, setNw] = useState(''), [editCat, setEditCat] = useState<string | null>(null);
  const [note, setNote] = useRetroNote();
  const upd = (id: string, f: (r: Rule) => Rule) => onSave(rules.map((r) => (r.id === id ? f(r) : r)));
  const addWord = (r: Rule) => { const w = nw.trim().toLowerCase(); if (w.length < 2 || ruleWords(r).includes(w)) return; upd(r.id, (x) => ({ ...x, more: [...(x.more ?? []), w] })); setNote(retroPast([w], r.cat, cats, t)); setNw(''); setAdding(null); };
  const dropWord = (r: Rule, w: string) => { const all = ruleWords(r).filter((x) => x !== w); if (!all.length) return; upd(r.id, (x) => ({ ...x, word: all[0], more: all.slice(1) })); };
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  return (
    <div className="crr-pop" role="dialog" aria-label={L('As minhas regras')} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="crr-pop-card">
        <header><span className="ic"><Ic d="M4 20 14 10M15 3.5l1.2 2.3 2.3 1.2-2.3 1.2L15 10.5l-1.2-2.3-2.3-1.2 2.3-1.2zM19.5 13l.7 1.3 1.3.7-1.3.7-.7 1.3-.7-1.3-1.3-.7 1.3-.7z" size={18} /></span><div><b>{L('As minhas regras')}</b><small>{L('Cada regra pode ter várias palavras. Toca no + para acrescentar uma.')}</small></div><button type="button" className="x" aria-label={L('Fechar')} onClick={onClose}><Ic d="M6 6l12 12M18 6 6 18" size={15} /></button></header>
        {note && <div className="imx-ok done crr-note" role="status"><span>✨</span><span>{note}</span></div>}
        {rules.length === 0 ? <div className="crr-empty"><span>🪄</span><p>{L('Ainda não tens regras. Toca no + de uma sugestão ou cria a tua.')}</p></div>
          : <div className="crr-rules">{rules.map((r, i) => { const c = cats.find((x) => x.id === r.cat), n = ruleWords(r).reduce((a, w) => a + hits(w), 0); return (
            <article key={r.id} className={'crr-rule' + (fresh === r.id ? ' fresh' : '')} style={{ '--i': i } as CSSProperties}>
              <div className="top">
                <button type="button" className="cat" onClick={() => setEditCat(editCat === r.id ? null : r.id)} aria-expanded={editCat === r.id}><CatIcon cat={c ?? {}} size={30} /><span><small>{L('Vai para')}</small><b>{c ? catLabel(t, c) : '?'}</b></span><Ic d="M6 9l6 6 6-6" size={14} /></button>
                <span className="n">{n} {n === 1 ? L('movimento') : L('movimentos')}</span>
                <button type="button" className="del" aria-label={L('Apagar regra')} onClick={() => onSave(rules.filter((x) => x.id !== r.id))}><Ic d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" size={16} /></button>
              </div>
              {editCat === r.id && <div className="crr-ecat"><CategorySelect cats={cats} value={r.cat} onChange={(v) => { upd(r.id, (x) => ({ ...x, cat: v })); if (v !== r.cat) setNote(retroPast(ruleWords(r), v, cats, t)); setEditCat(null); }} className="crr-sel" ariaLabel={L('Categoria')} kind="expense" /></div>}
              <div className="words"><small>{L('Quando a descrição tiver')}</small>
                <div className="chips">{ruleWords(r).map((w) => <span key={w} className="w">"{w}"{ruleWords(r).length > 1 && <button type="button" aria-label={L('Tirar palavra')} onClick={() => dropWord(r, w)}><Ic d="M6 6l12 12M18 6 6 18" size={11} /></button>}</span>)}
                  {adding === r.id ? <span className="newin"><input autoFocus value={nw} onChange={(e) => setNw(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') addWord(r); if (e.key === 'Escape') setAdding(null); }} placeholder={L('nova palavra')} aria-label={L('Nova palavra')} /><button type="button" onClick={() => addWord(r)} disabled={nw.trim().length < 2}><Ic d="M20 6 9 17l-5-5" size={13} /></button></span>
                    : <button type="button" className="plus" onClick={() => { setAdding(r.id); setNw(''); }}><Ic d="M12 5v14M5 12h14" size={12} />{L('palavra')}</button>}</div></div>
            </article>); })}</div>}
      </div>
    </div>
  );
}
function RulesPop(p: Parameters<typeof RulesPopInner>[0]) { return createPortal(<RulesPopInner {...p} />, document.body); } // por cima de tudo, sem ficar preso a janelas com transform
const key = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim().split(' ').slice(0, 2).join(' ');

export function CatRules({ embedded }: { embedded?: boolean }) {
  const { t } = useTranslation();
  const [txs, setTxs] = useState<Transaction[]>([]), [cats, setCats] = useState<Category[]>([]), [rules, setRules] = useState<Rule[]>(loadRules);
  const [words, setWords] = useState<string[]>([]), [draft, setDraft] = useState(''), [cat, setCat] = useState(''), [declined, setDeclined] = useState(false), [, setFresh] = useState<string | null>(null), [mine, setMine] = useState(false), [note, setNote] = useRetroNote();
  useEffect(() => { Promise.all([db.transactions.toArray(), db.categories.toArray()]).then(([x, c]) => { setTxs(x.filter((v) => v.deletedAt === null && !v.transferId)); setCats(c.filter((v) => v.deletedAt === null)); }).catch(() => {}); }, []);
  const save = (r: Rule[]) => { setRules(r); saveRules(r); };
  const add = (w: string, c: string) => addMany([w], c);
  const addMany = (ws: string[], c: string) => {
    const list = ws.map((x) => x.trim()).filter(Boolean); if (!list.length || !c) return;
    let cur = rules, id = '';
    for (const w of list) { const r = addRuleWord(w, c, cur); cur = r.rules; id = r.id; }
    save(cur); setFresh(id); setNote(retroPast(list, c, cats, t)); setWords([]); setDraft(''); setTimeout(() => setFresh(null), 1200);
  };
  const pushDraft = () => { const w = draft.trim().toLowerCase(); if (w.length >= 2 && !words.includes(w)) setWords([...words, w]); setDraft(''); };
  const catOf = (id: string) => cats.find((c) => c.id === id);
  // sugestões: descrições que aparecem 3+ vezes, sempre com a mesma categoria, e que ainda não têm regra
  const sugg = useMemo(() => {
    const m = new Map<string, { n: number; cats: Set<string>; sample: string }>();
    for (const x of txs) { const k = key(x.description); if (k.length < 3) continue; const v = m.get(k) ?? { n: 0, cats: new Set(), sample: x.description }; v.n++; v.cats.add(x.categoryId); m.set(k, v); }
    return [...m].filter(([k, v]) => v.n >= 3 && v.cats.size === 1 && !rules.some((r) => ruleWords(r).some((w) => k.includes(w)))).sort((a, b) => b[1].n - a[1].n).slice(0, 4).map(([k, v]) => ({ word: k, n: v.n, cat: [...v.cats][0] }));
  }, [txs, rules]);

  // exemplo animado: vai passando pelas sugestões (ou regras) da própria pessoa
  const demo = [...sugg.map((x) => ({ word: x.word, cat: x.cat })), ...rules.map((r) => ({ word: r.word, cat: r.cat }))];
  const [di, setDi] = useState(0);
  useEffect(() => { if (demo.length < 2) return; const id = setInterval(() => setDi((v) => v + 1), 2600); return () => clearInterval(id); }, [demo.length]);
  const ex = demo.length ? demo[di % demo.length] : null, exCat = ex ? catOf(ex.cat) : undefined;
  const [gone, setGone] = useState<string | null>(null);
  const take = (w: string, c: string) => { setGone(w); setTimeout(() => { add(w, c); setGone(null); }, 450); };
  const all = draft.trim().length >= 2 ? [...words, draft.trim().toLowerCase()] : words;
  const matched = all.length ? txs.filter((x) => all.some((w) => x.description.toLowerCase().includes(w.toLowerCase()))) : [];
  // já existe uma regra? (da mesma categoria: juntar as palavras; outras palavras já noutra regra: avisar)
  const sameCat = cat ? rules.find((x) => x.cat === cat) : undefined;
  const taken = all.map((w) => ({ w, r: rules.find((x) => ruleWords(x).some((y) => y.toLowerCase() === w.toLowerCase())) })).filter((x) => x.r && x.r.cat !== cat);
  const dupWords = sameCat ? all.filter((w) => ruleWords(sameCat).some((y) => y.toLowerCase() === w.toLowerCase())) : [];
  const n = matched.length, samples = [...new Set(matched.map((x) => x.description.trim()))].slice(0, 3);

  return (
    <section className={'crr' + (embedded ? ' in' : ' mv-card')}>
      <div className="crr-hero">
        <div className="crr-demo" aria-hidden="true" key={di}>
          <span className="w">"{ex?.word ?? 'continente'}"</span>
          <span className="arrow"><i /><i /><i /></span>
          <span className="c">{exCat ? <CatIcon cat={exCat} size={26} /> : <span className="e">🛒</span>}<b>{exCat ? catLabel(t, exCat) : L('Supermercado')}</b></span>
        </div>
        <p>{L('Escreves uma palavra uma vez. Daí em diante, os movimentos com ela ficam logo na categoria certa, também ao importar extratos.')}</p>
      </div>

      {note && <div className="imx-ok done crr-note" role="status"><span>✨</span><span>{note}</span></div>}
      {sugg.length > 0 && <div className="crr-sec">
        <h4><span>✨</span>{L('Sugestões para ti')}<small>{L('Toca no + para criar')}</small></h4>
        <div className="crr-list">{sugg.map((x, i) => { const c = catOf(x.cat); return (
          <div key={x.word} className={'crr-row sugg' + (gone === x.word ? ' gone' : '')} style={{ '--i': i } as CSSProperties}>
            <CatIcon cat={c ?? {}} size={36} />
            <span className="t"><span className="crr-map"><b>"{x.word}"</b><Ic d="M5 12h14M13 6l6 6-6 6" size={12} /><em>{c ? catLabel(t, c) : ''}</em></span><small>{fill(L('Já registaste {n} movimentos com este nome, todos em {c}'), { n: String(x.n), c: c ? catLabel(t, c) : '' })}</small></span>
            <button type="button" className="add" aria-label={L('Criar regra')} onClick={() => take(x.word, x.cat)}>{gone === x.word ? '✓' : <Ic d="M12 5v14M5 12h14" size={18} />}</button>
          </div>); })}</div>
      </div>}

      <div className="crr-sec">
        <h4><span>✍️</span>{L('Criar uma regra')}<button type="button" className="crr-see" onClick={() => setMine(true)} aria-label={L('Ver regras')}><Ic d="M4 6h16M4 12h16M4 18h10" size={13} />{L('Ver regras')}<span className="cnt">{rules.length}</span></button></h4>
        <div className="crr-make2">
          <div className="crr-kw">
            <small>{L('Quando a descrição tiver')}</small>
            <div className="crr-box" onClick={(e) => (e.currentTarget.querySelector('input') as HTMLInputElement | null)?.focus()}>
              {words.map((w) => <span key={w} className="crr-kc">"{w}"<button type="button" aria-label={L('Tirar palavra')} onClick={() => setWords(words.filter((x) => x !== w))}><Ic d="M6 6l12 12M18 6 6 18" size={11} /></button></span>)}
              <input value={draft} onChange={(e) => { const v = e.target.value; if (v.endsWith(',')) { setDraft(v.slice(0, -1)); setTimeout(pushDraft, 0); } else setDraft(v); }}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Tab' && draft.trim()) { e.preventDefault(); pushDraft(); } if (e.key === 'Backspace' && !draft && words.length) setWords(words.slice(0, -1)); }}
                onBlur={pushDraft} placeholder={words.length ? L('outra palavra…') : L('ex.: continente')} aria-label={L('Palavra')} />
              <button type="button" className="crr-addw" disabled={draft.trim().length < 2} onClick={pushDraft} aria-label={L('Juntar palavra')}><Ic d="M12 5v14M5 12h14" size={14} /></button>
            </div>
            <small className="crr-tip">{L('Escreve e carrega em Enter para juntar mais palavras: qualquer uma delas leva à mesma categoria.')}</small>
          </div>
          <div className="crr-pipe" aria-hidden="true"><i /><i /><i /><b><Ic d="M12 5v14M6 13l6 6 6-6" size={14} /></b></div>
          <label className="crr-to"><small>{L('fica em')}</small><CategorySelect cats={cats} value={cat} onChange={setCat} className="crr-sel" ariaLabel={L('Categoria')} emptyLabel={L('Escolher categoria…')} kind="expense" /></label>
          {all.length > 0 && <div className="crr-live" key={n + '-' + all.length}>
            <p className="crr-hint">{n > 0 ? <>🎯 {L('Já tens')} <b>{n}</b> {n === 1 ? L('movimento com esta palavra') : L('movimentos com esta palavra')}</> : L('Ainda não tens movimentos com esta palavra. Fica pronta para os próximos.')}</p>
            {samples.length > 0 && <div className="crr-samp">{samples.map((x) => <span key={x}>{x}</span>)}</div>}
          </div>}
          {sameCat && !declined && all.length > 0 && <div className="crr-dup" role="status" key={sameCat.id}>
            <p><span aria-hidden="true">🔁</span><span>{L('Já existe uma regra para esta categoria:')} <b>{catLabel(t, catOf(cat)!)}</b></span></p>
            <div className="words">{ruleWords(sameCat).map((w) => <span key={w}>"{w}"</span>)}</div>
            <div className="acts"><button type="button" className="yes" onClick={() => { pushDraft(); addMany(all, cat); }}><Ic d="M12 5v14M5 12h14" size={14} />{dupWords.length === all.length ? L('Já está incluída') : L('Juntar à regra existente')}</button>
              <button type="button" className="no" onClick={() => setDeclined(true)}>{L('Não, criar à parte')}</button></div>
          </div>}
          {taken.length > 0 && <div className="crr-dup" role="status"><p><span aria-hidden="true">⚠️</span><span>{taken.map((x) => `"${x.w}"`).join(', ')} {L('já está noutra regra e vai passar para esta categoria.')}</span></p></div>}
          <button type="button" className="crr-go" disabled={all.length === 0 || !cat} onClick={() => { pushDraft(); addMany(all, cat); }}><Ic d="M12 5v14M5 12h14" size={16} />{all.length > 1 ? fill(L('Criar regra com {n} palavras'), { n: String(all.length) }) : L('Criar regra')}</button>
        </div>
      </div>
      {mine && <MyRules onClose={() => setMine(false)} />}
    </section>
  );
}

/** Linha compacta na página Categorias: quantas regras e sugestões há; abre a janela com tudo. */
/** As minhas regras, numa janela própria (carrega o que precisa). */
function MyRules({ onClose }: { onClose: () => void }) {
  const [txs, setTxs] = useState<Transaction[]>([]), [cats, setCats] = useState<Category[]>([]), [rules, setRules] = useState<Rule[]>(loadRules);
  useEffect(() => { Promise.all([db.transactions.toArray(), db.categories.toArray()]).then(([x, c]) => { setTxs(x.filter((v) => v.deletedAt === null && !v.transferId)); setCats(c.filter((v) => v.deletedAt === null)); }).catch(() => {}); }, []);
  const hits = (w: string) => txs.filter((x) => x.description.toLowerCase().includes(w.toLowerCase())).length;
  return <RulesPop rules={rules} cats={cats} hits={hits} fresh={null} onSave={(r) => { setRules(r); saveRules(r); }} onClose={onClose} />;
}

export function CatRulesRow() {
  const [open, setOpen] = useState(false), [mine, setMine] = useState(false), [n, setN] = useState(loadRules().length);
  useEffect(() => { const on = () => setN(loadRules().length); window.addEventListener('wallet:cat-rules', on); return () => window.removeEventListener('wallet:cat-rules', on); }, []);
  return (<>
    <div className="crl-row">
      <button type="button" className="crl-main" onClick={() => setOpen(true)}>
        <span className="ic"><Ic d="M4 20 14 10M15 3.5l1.2 2.3 2.3 1.2-2.3 1.2L15 10.5l-1.2-2.3-2.3-1.2 2.3-1.2zM19.5 13l.7 1.3 1.3.7-1.3.7-.7 1.3-.7-1.3-1.3-.7 1.3-.7z" size={20} /></span>
        <span className="t"><b>{L('Categorias automáticas')}</b><small>{L('Diz uma vez e a app lembra-se: escolhe a categoria sozinha pela descrição.')}</small></span>
        <span className="go">{n ? L('Criar mais') : L('Criar regras')}<Ic d="M5 12h14M13 6l6 6-6 6" size={14} /></span>
      </button>
      {n > 0 && <button type="button" className="crl-mine" onClick={() => setMine(true)}><Ic d="M4 6h16M4 12h16M4 18h10" size={14} />{L('As minhas regras')}<em key={n}>{n}</em></button>}
    </div>
    {open && <BottomSheet title={L('Categorias automáticas')} onClose={() => setOpen(false)}><CatRules embedded /></BottomSheet>}
    {mine && <MyRules onClose={() => setMine(false)} />}
  </>);
}
