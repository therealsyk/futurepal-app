// LABORATÓRIO (só na preview): regras de categorização — a app aprende com as correções e sugere regras.
// No protótipo as regras ficam só neste aparelho e não mudam nenhum movimento.
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { db } from '../db/app-db';
import type { Category, Transaction } from '../db/database';
import { CatIcon, catLabel, Ic } from '../ui/fx';
import { L } from '../i18n/phrases';

const T = L; // protótipo: textos só em português até ser aprovado
interface Rule { id: string; word: string; cat: string }
const KEY = 'lab.catRules';
const load = (): Rule[] => { try { return JSON.parse(localStorage.getItem(KEY) || '[]') as Rule[]; } catch { return []; } };
const key = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim().split(' ').slice(0, 2).join(' ');

export function CatRules() {
  const { t } = useTranslation();
  const [txs, setTxs] = useState<Transaction[]>([]), [cats, setCats] = useState<Category[]>([]), [rules, setRules] = useState<Rule[]>(load);
  const [word, setWord] = useState(''), [cat, setCat] = useState(''), [ask, setAsk] = useState(true), [fresh, setFresh] = useState<string | null>(null);
  useEffect(() => { Promise.all([db.transactions.toArray(), db.categories.toArray()]).then(([x, c]) => { setTxs(x.filter((v) => v.deletedAt === null && !v.transferId)); setCats(c.filter((v) => v.deletedAt === null)); }).catch(() => {}); }, []);
  const save = (r: Rule[]) => { setRules(r); try { localStorage.setItem(KEY, JSON.stringify(r)); } catch { /* */ } };
  const add = (w: string, c: string) => { if (!w.trim() || !c) return; const r = { id: Math.random().toString(36).slice(2, 8), word: w.trim().toLowerCase(), cat: c }; save([r, ...rules.filter((x) => x.word !== r.word)]); setFresh(r.id); setWord(''); setTimeout(() => setFresh(null), 1200); };
  const catOf = (id: string) => cats.find((c) => c.id === id);
  const hits = (w: string) => txs.filter((x) => x.description.toLowerCase().includes(w.toLowerCase())).length;
  // sugestões: descrições que aparecem 3+ vezes, sempre com a mesma categoria, e que ainda não têm regra
  const sugg = useMemo(() => {
    const m = new Map<string, { n: number; cats: Set<string>; sample: string }>();
    for (const x of txs) { const k = key(x.description); if (k.length < 3) continue; const v = m.get(k) ?? { n: 0, cats: new Set(), sample: x.description }; v.n++; v.cats.add(x.categoryId); m.set(k, v); }
    return [...m].filter(([k, v]) => v.n >= 3 && v.cats.size === 1 && !rules.some((r) => k.includes(r.word))).sort((a, b) => b[1].n - a[1].n).slice(0, 4).map(([k, v]) => ({ word: k, n: v.n, cat: [...v.cats][0] }));
  }, [txs, rules]);
  const demoCat = cats.find((c) => c.nameKey === 'catGroceries');

  return (
    <section className="lab-card lab-rules">
      <header className="lab-ch-head"><span className="lab-ch-ic">🪄</span><div><h3>{T('Categorias automáticas')}</h3><small>{T('Diz uma vez e a app lembra-se: os próximos movimentos com esta palavra ficam logo na categoria certa (também ao importar extratos).')}</small></div></header>

      {ask && demoCat && <div className="nt-ask nt-boost lab-rules-ask">
        <span className="nt-ask-ic">🪄</span>
        <div className="nt-ask-body"><b>{T('Usar sempre "Supermercado" para "Pingo Doce"?')}</b>
          <small>{T('Acabaste de mudar a categoria deste movimento. É assim que a pergunta aparece.')}</small>
          <div className="nt-ask-btns"><button type="button" className="yes" onClick={() => { add('pingo doce', demoCat.id); setAsk(false); }}><Ic d="M20 6 9 17l-5-5" size={15} />{T('Sim, sempre')}</button><button type="button" className="no" onClick={() => setAsk(false)}>{T('Só desta vez')}</button></div></div>
      </div>}

      {sugg.length > 0 && <><p className="lab-ef-q">{T('Sugestões a partir do teu histórico')}</p>
        <div className="lab-rules-sugg">{sugg.map((s, i) => { const c = catOf(s.cat); return (
          <button key={s.word} type="button" style={{ '--i': i } as CSSProperties} onClick={() => add(s.word, s.cat)}>
            <CatIcon cat={c ?? {}} size={30} /><span className="lab-sg"><b>"{s.word}"</b><small>{c ? catLabel(t, c) : ''} · {s.n} {T('vezes')}</small></span><em><Ic d="M12 5v14M5 12h14" size={14} />{T('Criar')}</em>
          </button>); })}</div></>}

      <p className="lab-ef-q">{T('As tuas regras')}</p>
      <div className="lab-rules-new">
        <input value={word} onChange={(e) => setWord(e.target.value)} placeholder={T('Se a descrição tiver… (ex.: continente)')} aria-label={T('Palavra')} />
        <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label={T('Categoria')}><option value="">{T('Categoria…')}</option>{cats.map((c) => <option key={c.id} value={c.id}>{catLabel(t, c)}</option>)}</select>
        <button type="button" disabled={!word.trim() || !cat} onClick={() => add(word, cat)}>{T('Adicionar')}</button>
      </div>
      {word.trim().length >= 3 && <small className="lab-note">{T('Aplicava-se a')} {hits(word)} {T('movimentos que já tens.')}</small>}
      {rules.length === 0 ? <p className="lab-cal-empty">{T('Ainda não tens regras. Cria uma acima ou aceita uma sugestão.')}</p>
        : <div className="lab-rules-list">{rules.map((r, i) => { const c = catOf(r.cat); return (
          <div key={r.id} className={'lab-rule' + (fresh === r.id ? ' fresh' : '')} style={{ '--i': i } as CSSProperties}>
            <span className="w">"{r.word}"</span><Ic d="M5 12h14M13 6l6 6-6 6" size={14} /><span className="c"><CatIcon cat={c ?? {}} size={22} />{c ? catLabel(t, c) : '?'}</span>
            <small>{hits(r.word)} {T('movimentos')}</small><button type="button" aria-label={T('Apagar regra')} onClick={() => save(rules.filter((x) => x.id !== r.id))}><Ic d="M6 6l12 12M18 6 6 18" size={14} /></button>
          </div>); })}</div>}
    </section>
  );
}
