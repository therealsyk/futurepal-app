// Ao registar: se o nome já apareceu noutros movimentos, pergunta se quer que vá sempre para a mesma categoria
// (cria uma regra das Categorias automáticas). Se já houver regra, mostra só um aviso pequeno de que foi aplicada.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { currentDbName, db } from '../db/app-db';
import type { Category, Transaction } from '../db/database';
import { addRuleWord, loadRules, queueApplyToPast, ruleCategory, saveRules } from '../core/catRules';
import { CatIcon, CategorySelect, catLabel, Ic } from './fx';
import { L } from '../i18n/phrases';

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
const NO_KEY = () => `wallet.ruleNo.${currentDbName()}`; // nomes para os quais a pessoa disse "não perguntar mais"
const loadNo = (): string[] => { try { return JSON.parse(localStorage.getItem(NO_KEY()) || '[]') as string[]; } catch { return []; } };

/** Só se pergunta quando há um padrão: o mesmo nome em pelo menos 3 movimentos (1 ou 2 vezes não conta). */
const MIN_HITS = 3;

/** Categoria que uma regra automática dá a esta descrição (para mostrar ao lado do campo Categoria). */
export function useAutoCategory(description: string, type: 'expense' | 'income', cats: Category[]): string | undefined {
  const [word, setWord] = useState('');
  useEffect(() => { const id = setTimeout(() => setWord(norm(description)), 300); return () => clearTimeout(id); }, [description]);
  const valid = useMemo(() => new Set(cats.filter((c) => (c.group === 'income') === (type === 'income')).map((c) => c.id)), [cats, type]);
  return word.length >= 3 ? ruleCategory(description, loadRules(), valid) : undefined;
}

/** Etiqueta "Automática" ao lado do campo Categoria: toca para mudar a categoria se não estiver certa. */
export function AutoChip({ catName }: { catName: string }): ReactNode {
  const open = (e: React.MouseEvent<HTMLButtonElement>) => { e.preventDefault(); e.stopPropagation(); (e.currentTarget.closest('.tx-row')?.querySelector('.fx-selectbtn') as HTMLButtonElement | null)?.click(); };
  return <button type="button" className="rka-auto" onClick={open} title={`${L('Categoria automática')}: ${catName}. ${L('Toca para mudar')}`} aria-label={`${L('Categoria automática')}: ${catName}. ${L('Toca para mudar')}`}><span aria-hidden="true">🪄</span>{L('Automática')}</button>;
}

export function RuleAsk({ description, type, categoryId, cats, onPick, miniAuto = true }: { description: string; type: 'expense' | 'income'; categoryId: string; cats: Category[]; onPick: (id: string) => void; miniAuto?: boolean }) {
  const { t } = useTranslation();
  const [past, setPast] = useState<Transaction[]>([]), [word, setWord] = useState(''), [later, setLater] = useState<string[]>([]), [made, setMade] = useState<string | null>(null), [pick, setPick] = useState(''), [old, setOld] = useState(0);
  useEffect(() => { db.transactions.toArray().then((x) => setPast(x.filter((v) => v.deletedAt === null && !v.transferId))).catch(() => {}); }, []);
  // espera que a pessoa acabe de escrever
  useEffect(() => { const id = setTimeout(() => setWord(norm(description)), 550); return () => clearTimeout(id); }, [description]);
  const valid = useMemo(() => new Set(cats.filter((c) => (c.group === 'income') === (type === 'income')).map((c) => c.id)), [cats, type]);
  const hits = useMemo(() => (word.length >= 3 ? past.filter((x) => x.type === type && norm(x.description).includes(word)) : []), [past, word, type]);
  // as categorias mais usadas com este nome
  const top = useMemo(() => { const n = new Map<string, number>(); for (const x of hits) if (valid.has(x.categoryId)) n.set(x.categoryId, (n.get(x.categoryId) ?? 0) + 1); return [...n].sort((a, b) => b[1] - a[1]).map(([id]) => id); }, [hits, valid]);
  useEffect(() => { setPick(categoryId && valid.has(categoryId) ? categoryId : top[0] ?? ''); }, [word, top.join(), categoryId]); // eslint-disable-line react-hooks/exhaustive-deps
  const ruled = word.length >= 3 ? ruleCategory(description, loadRules(), valid) : undefined;
  const catOf = (id: string) => cats.find((c) => c.id === id);

  if (made) { const c = catOf(made); return (
    <button type="button" className="rka done" role="status" onClick={() => setMade(null)} aria-label={L('Feito!')}>
      <span className="chk" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg><i /><i /><i /><i /></span>
      <span className="tx"><b>{L('Feito!')} ✨</b>
        <span>"{description.trim()}" {L('vai sempre para')}</span>
        <span className="cat">{c && <CatIcon cat={c} size={22} />}<b>{c ? catLabel(t, c) : ''}</b></span>
        {old > 0 && <small>{old} {old === 1 ? L('movimento antigo foi atualizado') : L('movimentos antigos foram atualizados')}</small>}</span>
      <span className="bar" aria-hidden="true" />
    </button>); }
  if (ruled) { const c = catOf(ruled); return c && miniAuto ? <div className="rka mini"><span>🪄</span>{L('Categoria automática')}: <b>{catLabel(t, c)}</b></div> : null; }
  if (hits.length < MIN_HITS || !pick || later.includes(word) || loadNo().includes(word)) return null;
  const options = [...new Set([pick, ...top])].slice(0, 3);
  const yes = async () => {
    const chosen = pick;
    saveRules(addRuleWord(description, chosen).rules); // se já houver regra para esta categoria, a palavra junta-se a ela
    onPick(chosen); // a categoria da despesa em registo passa para a escolhida
    const cc = catOf(chosen);
    queueApplyToPast(db, [description.trim()], chosen, cc ? catLabel(t, cc) : ''); // a pergunta dos movimentos antigos só aparece depois de acabar o registo
    setOld(0); setMade(chosen); setTimeout(() => setMade(null), 2600);
  };
  return (
    <div className="rka" key={word}>
      <div className="rka-top"><span className="ic" aria-hidden="true">🪄</span>
        <span className="tx"><b>{L('Já registaste')} "{description.trim()}" {hits.length} {hits.length === 1 ? L('vez') : L('vezes')}</b><small>{L('Queres que vá sempre para esta categoria?')}</small></span>
        <button type="button" className="x" aria-label={L('Agora não')} onClick={() => setLater([...later, word])}><Ic d="M6 6l12 12M18 6 6 18" size={13} /></button></div>
      <div className="rka-cats">{options.map((id) => { const c = catOf(id); return c ? <button key={id} type="button" className={pick === id ? 'on' : ''} onClick={() => setPick(id)}><CatIcon cat={c} size={22} />{catLabel(t, c)}{pick === id && <Ic d="M20 6 9 17l-5-5" size={13} />}</button> : null; })}
        <span className="rka-other"><CategorySelect cats={cats.filter((c) => valid.has(c.id))} value="" emptyLabel={L('Outra categoria')} onChange={(v) => v && setPick(v)} ariaLabel={L('Outra categoria')} className="rka-sel" kind={type} /></span></div>
      <div className="rka-btns">
        <button type="button" className="yes" onClick={yes}><Ic d="M20 6 9 17l-5-5" size={15} />{L('Sim, sempre')}</button>
        <button type="button" className="no" onClick={() => setLater([...later, word])}>{L('Agora não')}</button>
        <button type="button" className="never" onClick={() => { try { localStorage.setItem(NO_KEY(), JSON.stringify([...loadNo(), word])); } catch { /* */ } setLater([...later, word]); }}>{L('Não perguntar mais')}</button>
      </div>
    </div>
  );
}
