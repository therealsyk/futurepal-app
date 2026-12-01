import { L } from '../i18n/phrases';
import { fill } from '../ui/AccountPlan';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import * as XLSX from 'xlsx';
import { db } from '../db/app-db';
import type { Category, Transaction } from '../db/database';
import { activeCategories, addTransaction, setSalary } from '../core/finance';
import { syncSalaryTransactions } from '../core/salaryTx';
import { listAccounts, ensureDefaultAccount, createAccount, addTransfer, updateAccount, accountBalanceCents, salariesUntil, loadTransfers } from '../core/accounts';
import { formatMoney } from '../core/money';
import { loadSettings } from '../core/settings';
import { chat, isConfigured, loadAiConfig } from '../core/ai';
import {
  bestTable, decodeText, parseOFX, parseQIF, rowsFromText, pdfText, suggestCategory, dupKey, rowsFromAiJson, detectSalaryRows,
  AI_EXTRACT_PROMPT, detectInvestmentRows, investmentName, reconcileStatement, type StatementRow,
} from '../core/statementImport';
import { CategorySelect, CatIcon, catLabel, Ic, ICON } from '../ui/fx';
import { AccountRow } from '../ui/formFields';
import { accKindLabel } from '../core/accKind';
import { useIsMobile } from '../ui/useIsMobile';
import { addRuleWord, askApplyToPast, loadRules, ruleCategory, saveRules } from '../core/catRules';

// Importar extrato bancário / documento -> pré-visualização -> transações.
type Line = StatementRow & { key: string; selected: boolean; dup: boolean; categoryId: string; invest?: string };
const nz = (x: string) => x.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
/** Palavra-chave sugerida para uma regra: as 2 primeiras palavras (só letras) da descrição. */
const ruleKey = (d: string) => nz(d).replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim().split(' ').filter((w) => w.length > 1).slice(0, 2).join(' ');
type Phase = 'pick' | 'reading' | 'review' | 'done';

const ACCEPT = '.csv,.txt,.xlsx,.xls,.ods,.ofx,.qfx,.qif,.pdf,image/*';

/** Ecrã tátil (telemóvel/APK): não há arrastar ficheiros, por isso o texto diz para tocar. */
const TOUCH = typeof window !== 'undefined' && !!window.matchMedia?.('(hover: none) and (pointer: coarse)').matches;

export function ImportStatement({ onDone }: { onDone?: () => void }) {
  const rulesNow = loadRules(); // regras de categoria da pessoa (Categorias › Categorias automáticas)
  const { t } = useTranslation();
  const settings = loadSettings();
  const money = (c: number) => formatMoney(c, settings.currency, settings.language);
  const fileRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const isMobile = useIsMobile(), apkPick = isMobile && TOUCH; // a caixa de escolher ficheiro do telemóvel só no APK (toque); o PC fica como estava
  const [howOpen, setHowOpen] = useState(false);
  const [phase, setPhase] = useState<Phase>('pick');
  const [drag, setDrag] = useState(false);
  const [fileName, setFileName] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [cats, setCats] = useState<Category[]>([]);
  const [accounts, setAccounts] = useState<Array<{ id: string; name: string; sub: string; bal: number }>>([]);
  const [accountId, setAccountId] = useState('');
  const [message, setMessage] = useState('');
  const [aiSource, setAiSource] = useState<{ text?: string; image?: string } | null>(null);
  const [positiveAre, setPositiveAre] = useState<'expense' | 'income'>('expense');
  const [imported, setImported] = useState(0);
  const [typeF, setTypeF] = useState<'all' | 'expense' | 'income'>('all'), [q, setQ] = useState(''), [catF, setCatF] = useState(''), [ruleOpen, setRuleOpen] = useState(false);
  const [limit, setLimit] = useState(40), [dismissed, setDismissed] = useState<Set<string>>(new Set()), [balAsk, setBalAsk] = useState(false), [balNote, setBalNote] = useState(''), [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<'all' | 'review' | 'dup'>('all');
  const [invest, setInvest] = useState<'ask' | 'yes' | 'no'>('ask'); // investimentos detetados: perguntar, tratar à parte ou deixar como despesa
  const [ruleBox, setRuleBox] = useState<{ cat: string; words: string[]; type: 'expense' | 'income' } | null>(null), [ruleDone, setRuleDone] = useState<string | null>(null), [newWord, setNewWord] = useState('');
  const ai = loadAiConfig();
  const aiReady = isConfigured(ai);

  useEffect(() => {
    (async () => {
      setCats(await activeCategories(db));
      await ensureDefaultAccount(db, settings.currency, t('accounts.mainName')); // app nova: ainda sem contas
      const all = await listAccounts(db), accs = all.filter((a) => a.type !== 'debt');
      const [txs, sals, trs] = await Promise.all([db.transactions.toArray(), db.salaries.toArray(), loadTransfers(db)]), now = new Date();
      setAccounts(accs.map((a) => ({ id: a.id, name: a.name, sub: accKindLabel(a), bal: accountBalanceCents(a, txs, all, salariesUntil(sals, now.getFullYear(), now.getMonth() + 1), trs) })));
      setAccountId((accs.find((a) => a.isDefault) ?? accs[0])?.id ?? '');
    })().catch(() => {});
  }, []);

  const hasUnsigned = lines.some((l) => l.signed === false);

  async function toLines(rows: StatementRow[]) {
    const existing = (await db.transactions.toArray()).filter((x: Transaction) => x.deletedAt === null);
    const seen = new Set(existing.map(dupKey));
    const history = existing.map((x) => ({ description: x.description, categoryId: x.categoryId }));
    const byName = (name?: string) => {
      if (!name) return undefined;
      const n = name.toLowerCase();
      return cats.find((c) => catLabel(t, c).toLowerCase() === n || c.name.toLowerCase() === n)?.id;
    };
    const inFile = new Set<string>();
    // Salários: pelas palavras ou por se repetirem todos os meses; vão para a aba Salários.
    const typed = rows.map((r) => ({ ...r, type: r.signed === false ? positiveAre : r.type }));
    const salaryIdx = detectSalaryRows(typed);
    const investIdx = detectInvestmentRows(typed);
    const salaryCat = cats.find((c) => c.nameKey === 'catSalary')?.id;
    // meses que já têm salário na aba Salários: o salário do extrato desse mês seria repetido
    const salaryMonths = new Set((await db.salaries.toArray()).filter((x) => x.deletedAt === null && x.amountCents > 0).map((x) => `${x.year}-${String(x.month).padStart(2, '0')}`));
    return typed.map((r, i) => {
      const type = r.type;
      const key = dupKey(r);
      const isSalary = type === 'income' && salaryIdx.has(i) && !!salaryCat;
      const dup = seen.has(key) || (isSalary && salaryMonths.has(r.date.slice(0, 7)));
      inFile.add(key);
      const rules = rulesNow;
      const categoryId = isSalary ? salaryCat! : byName(r.category) ?? ruleCategory(r.description, rules, new Set(cats.map((c) => c.id))) ?? suggestCategory(r.description, type, cats, history) ?? cats.find((c) => c.nameKey === 'catUnknown')?.id ?? ''; // sem palpite: "Sem categoria", nunca a primeira da lista
      const invest = !isSalary && investIdx.has(i) ? investmentName(r.description) ?? L('Investimento') : undefined;
      return { ...r, type, key: key + '#' + i, dup, selected: !dup, categoryId, invest };
    });
  }

  async function show(rows: StatementRow[], source?: { text?: string; image?: string }) {
    if (rows.length === 0) {
      setAiSource(source ?? null);
      setMessage(source ? (aiReady ? t('importer.noRowsTryAi') : t('importer.noRowsNoAi')) : t('importer.noRows'));
      setPhase('pick');
      return;
    }
    setLines(await toLines(rows));
    setMessage('');
    setPhase('review');
  }

  async function onFile(file: File) {
    setFileName(file.name); setMessage(''); setAiSource(null); setPhase('reading');
    const ext = file.name.toLowerCase().split('.').pop() ?? '';
    try {
      if (file.type.startsWith('image/')) {
        const image = await new Promise<string>((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = ko; r.readAsDataURL(file); });
        if (aiReady) { await runAi({ image }); return; }
        await show([], { image });
        return;
      }
      const buf = await file.arrayBuffer();
      if (ext === 'ofx' || ext === 'qfx') { await show(parseOFX(decodeText(buf))); return; }
      if (ext === 'qif') { await show(parseQIF(decodeText(buf))); return; }
      if (ext === 'pdf') {
        const text = await pdfText(buf);
        await show(rowsFromText(text), { text });
        return;
      }
      if (ext === 'txt') { const text = decodeText(buf); await show(rowsFromText(text), { text }); return; }
      // CSV: descodificado aqui (UTF-8 ou Windows-1252) e lido como texto, sem o SheetJS adivinhar datas/números.
      // Excel/ODS: todas as folhas; fica a que tiver mais movimentos.
      const wb = ext === 'csv'
        ? XLSX.read(decodeText(buf), { type: 'string', raw: true })
        : XLSX.read(buf, { type: 'array', cellDates: true });
      const tables = wb.SheetNames.map((n) => XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[n], { header: 1, raw: true, blankrows: false }));
      const rows = bestTable(tables);
      if (rows.length) { await show(rows); return; }
      await show([], { text: XLSX.utils.sheet_to_csv(wb.Sheets[wb.SheetNames[0]]) });
    } catch (err) {
      setMessage(t('importer.readError', { error: String((err as Error)?.message ?? err) }));
      setPhase('pick');
    }
  }

  async function runAi(source: { text?: string; image?: string }) {
    setPhase('reading'); setMessage(t('importer.aiWorking'));
    try {
      const content = source.image
        ? [{ type: 'text' as const, text: AI_EXTRACT_PROMPT }, { type: 'image' as const, dataUrl: source.image }]
        : AI_EXTRACT_PROMPT + '\n\nDOCUMENT:\n' + (source.text ?? '').slice(0, 60000);
      const reply = await chat(ai, [{ role: 'user', content }], 4000);
      const rows = rowsFromAiJson(reply);
      if (rows.length === 0) { setMessage(t('importer.aiNothing')); setPhase('pick'); return; }
      await show(rows);
    } catch (err) {
      setMessage(t('importer.aiError', { error: String((err as Error)?.message ?? err) }));
      setPhase('pick');
    }
  }

  function flipUnsigned(v: 'expense' | 'income') {
    setPositiveAre(v);
    setLines((ls) => ls.map((l) => (l.signed === false ? { ...l, type: v } : l)));
  }

  const linesRef = useRef(lines); linesRef.current = lines;
  const unknownId = cats.find((c) => c.nameKey === 'catUnknown')?.id;
  const validIds = useMemo(() => new Set(cats.map((c) => c.id)), [cats]);
  const onToggle = useCallback((k: string) => setLines((ls) => ls.map((l) => (l.key === k ? { ...l, selected: !l.selected } : l))), []);
  const onType = useCallback((k: string) => setLines((ls) => ls.map((l) => (l.key === k ? { ...l, type: l.type === 'expense' ? 'income' : 'expense' } : l))), []);
  const onCat = useCallback((k: string, v: string) => {
    const l = linesRef.current.find((x) => x.key === k);
    setLines((ls) => ls.map((x) => (x.key === k ? { ...x, categoryId: v } : x)));
    if (!l) return;
    const w = ruleKey(l.description);
    if (w.length < 3 || ruleCategory(l.description, loadRules(), validIds) === v) return;
    setRuleDone(null); setNewWord(''); setRuleBox({ cat: v, words: [w], type: l.type });
  }, [validIds]);
  // sugestão automática: vários movimentos com o mesmo nome (ou parecido, pela 1.ª palavra) e a mesma categoria, ainda sem regra
  const autoBox = useMemo(() => {
    if (phase !== 'review') return null;
    const GENERIC = new Set(['compra', 'compras', 'pagamento', 'pag', 'transferencia', 'transf', 'trf', 'debito', 'credito', 'levantamento', 'mbway', 'mb', 'way', 'purchase', 'payment', 'card', 'cartao']);
    const rules = loadRules(), groups = new Map<string, Line[]>();
    for (const l of lines) {
      if (l.invest || ruleCategory(l.description, rules, validIds)) continue;
      const w = nz(l.description).replace(/[^a-z ]/g, ' ').split(/\s+/).filter((x) => x.length >= 4 && !GENERIC.has(x))[0];
      if (!w || dismissed.has(w)) continue;
      const g = groups.get(w); if (g) g.push(l); else groups.set(w, [l]);
    }
    let best: { w: string; cat: string; type: 'expense' | 'income'; n: number } | null = null;
    for (const [w, ls] of groups) {
      if (ls.length < 2) continue;
      const cnt = new Map<string, number>();
      for (const l of ls) if (l.categoryId && l.categoryId !== unknownId) cnt.set(l.categoryId, (cnt.get(l.categoryId) ?? 0) + 1);
      const top = [...cnt].sort((a, b) => b[1] - a[1])[0];
      if (!top || top[1] < 2) continue;
      if (!best || top[1] > best.n) best = { w, cat: top[0], type: ls[0].type, n: top[1] };
    }
    return best ? { cat: best.cat, words: [best.w], type: best.type } : null;
  }, [lines, phase, dismissed, validIds, unknownId]);
  const bal = useMemo(() => reconcileStatement(lines), [lines]);
  const catOf = (id: string) => cats.find((c) => c.id === id);
  const matchesOf = (words: string[], type?: 'expense' | 'income') => lines.filter((x) => (!type || x.type === type) && words.some((w) => nz(x.description).includes(w)));
  function applyRule() {
    const bx = ruleBox ?? autoBox;
    if (!bx) return;
    let rules = loadRules();
    for (const w of bx.words) rules = addRuleWord(w, bx.cat, rules).rules;
    saveRules(rules);
    const hit = new Set(matchesOf(bx.words, bx.type).filter((x) => !x.invest).map((x) => x.key));
    setLines((ls) => ls.map((x) => (hit.has(x.key) ? { ...x, categoryId: bx.cat } : x)));
    const cc = catOf(bx.cat); void askApplyToPast(db, bx.words, bx.cat, cc ? catLabel(t, cc) : ''); // pergunta se o histórico já na base de dados também muda
    setRuleDone(fill(L('Regra criada: {n} movimentos atualizados. Os próximos com este nome já vão para a categoria certa.'), { n: String(hit.size) }));
    setRuleBox(null);
    setTimeout(() => setRuleDone(null), 4200);
  }
  const addWord = () => { const w = nz(newWord), bx = ruleBox ?? autoBox; if (w.length >= 3 && bx && !bx.words.includes(w)) setRuleBox({ ...bx, words: [...bx.words, w] }); setNewWord(''); };
  const investLines = lines.filter((l) => l.invest);
  const investOn = invest === 'yes';
  const selected = useMemo(() => lines.filter((l) => l.selected), [lines]);
  const totals = useMemo(() => ({
    out: selected.filter((l) => l.type === 'expense').reduce((a, l) => a + l.amountCents, 0),
    in: selected.filter((l) => l.type === 'income').reduce((a, l) => a + l.amountCents, 0),
  }), [selected]);

  async function doImport(force = false) {
    if (!force && bal.final !== null && bal.breaks > 0) { setBalAsk(true); return; }
    setBusy(true);
    try { await runImport(); } finally { setBusy(false); }
  }
  async function runImport() {
    let n = 0;
    // Salários: somados por mês e guardados na aba Salários (que cria a transação de rendimento).
    // Um mês que já tenha salário não é mexido, para não duplicar.
    const salaryCat = cats.find((c) => c.nameKey === 'catSalary')?.id;
    const isSal = (l: Line) => l.type === 'income' && !!salaryCat && l.categoryId === salaryCat;
    const perMonth = new Map<string, number>();
    for (const l of selected.filter(isSal)) perMonth.set(l.date.slice(0, 7), (perMonth.get(l.date.slice(0, 7)) ?? 0) + l.amountCents);
    if (perMonth.size) {
      const have = new Set((await db.salaries.toArray()).filter((x) => x.deletedAt === null && x.amountCents > 0).map((x) => `${x.year}-${String(x.month).padStart(2, '0')}`));
      for (const [ym, cents] of perMonth) {
        if (have.has(ym)) continue;
        await setSalary(db, +ym.slice(0, 4), +ym.slice(5, 7), cents);
        n++;
      }
      await syncSalaryTransactions(db).catch(() => {});
    }
    let invAcc: string | undefined;
    for (const l of selected) {
      if (isSal(l)) continue;
      if (investOn && l.invest && accountId) { // dinheiro enviado para investir: transferência para a conta "Investimentos", não despesa
        try {
          if (!invAcc) {
            const all = await listAccounts(db), name = L('Investimentos');
            invAcc = (all.find((a) => a.type === 'savings' && a.name.toLowerCase() === name.toLowerCase()) ?? await createAccount(db, { name, description: '', type: 'savings', currency: settings.currency, initialBalanceCents: 0, includeInNetWorth: true, isDefault: false, showOnHome: true })).id;
          }
          await addTransfer(db, l.type === 'expense' ? { fromAccountId: accountId, toAccountId: invAcc, amountCents: l.amountCents, date: l.date, note: l.description, categoryId: null } : { fromAccountId: invAcc, toAccountId: accountId, amountCents: l.amountCents, date: l.date, note: l.description, categoryId: null });
          n++;
        } catch { /* ignora e continua */ }
        continue;
      }
      try {
        await addTransaction(db, { date: l.date, type: l.type, categoryId: l.categoryId, description: l.description, amountCents: l.amountCents, currency: settings.currency, accountId: accountId || undefined });
        n++;
      } catch { /* linha inválida: ignora e continua */ }
    }
    // o saldo da conta passa a ser o que o extrato mostra
    setBalNote('');
    if (bal.final !== null && accountId) {
      try {
        const [accs, txs, sals, trs] = await Promise.all([listAccounts(db), db.transactions.toArray(), db.salaries.toArray(), loadTransfers(db)]);
        const acc = accs.find((a) => a.id === accountId), now = new Date();
        if (acc) {
          const last = lines.reduce((m, l) => (l.date > m ? l.date : m), ''), uptoY = last ? +last.slice(0, 4) : now.getFullYear(), uptoM = last ? +last.slice(5, 7) : now.getMonth() + 1; // só conta até ao fim do extrato
          const cur = accountBalanceCents(acc, last ? txs.filter((x) => x.date <= last) : txs, accs, salariesUntil(sals, uptoY, uptoM), last ? trs.filter((x) => x.date <= last) : trs), diff = bal.final - cur;
          if (diff !== 0) await updateAccount(db, acc.id, { initialBalanceCents: acc.initialBalanceCents + diff });
          setBalNote(fill(L('O saldo da conta ficou igual ao do extrato: {s}.'), { s: money(bal.final) }));
        }
      } catch { /* o saldo fica como está */ }
    }
    setBusy(false);
    setImported(n);
    setPhase('done');
    onDone?.();
  }

  if (phase === 'done') {
    return (
      <div className="im-done" role="status">
        <span className="im-done-ic"><Ic d={ICON.check} size={28} /></span>
        <b>{t('importer.doneTitle', { count: imported })}</b>
        <span className="fx-muted">{t('importer.doneSub')}</span>
        {balNote && <span className="imx-ok done"><span>✅</span><span>{balNote}</span></span>}
        <button type="button" className="fx-btn" onClick={() => { setLines([]); setPhase('pick'); }}>{t('importer.another')}</button>
      </div>
    );
  }

  if (phase !== 'review') {
    const reading = phase === 'reading';
    const fmts = t('importer.formats').split(/,\s*|\s+(?:ou|or|o)\s+/).filter(Boolean);
    const tips = [
      ['M3 21h18M5 21V10M19 21V10M12 3 3 8h18zM9 21v-6h6v6', t('importer.tipBank')],
      ['M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z', t('importer.tipAi') + (aiReady ? '' : ' ' + t('importer.tipAiOff'))],
      ['M6 11V8a6 6 0 0 1 12 0v3M5 11h14v10H5zM12 15v2', t('importer.tipPrivacy')],
    ].map(([d, txt], i) => <div key={i} className="im-tip" style={{ '--i': i } as CSSProperties}><span className="im-tic"><Ic d={d} size={17} /></span><p>{txt}</p></div>);
    const inputs = <>
      <input ref={fileRef} hidden type="file" accept={ACCEPT} data-testid="import-file" onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
      {apkPick && <input ref={camRef} hidden type="file" accept="image/*" capture="environment" data-testid="import-camera" onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />}
    </>;
    const msg = <>
      {message && <p className="im-msg" role="status"><Ic d="M12 8v5M12 16h.01M12 3l9 16H3z" size={16} />{message}</p>}
      {aiSource && aiReady && <button type="button" className="fx-btn primary" onClick={() => runAi(aiSource)}>{t('importer.useAi')}</button>}
    </>;
    if (apkPick) {
      return (
        <div className="im-pick imp-m">
          <button type="button" className={'im-drop imp-drop' + (reading ? ' busy' : '')} onClick={() => fileRef.current?.click()} disabled={reading} data-testid="import-drop">
            <span className="im-orb" aria-hidden="true">{reading ? <i className="im-spin" /> : <Ic d="M12 16V4M7 9l5-5 5 5M4 20h16" size={26} />}</span>
            <b>{reading ? t('importer.reading', { name: fileName }) : L('Escolher ficheiro')}</b>
          </button>
          <div className="imp-src">
            <button type="button" disabled={reading} onClick={() => fileRef.current?.click()}><Ic d="M6 3h8l4 4v14H6zM14 3v4h4" size={16} />{L('Ficheiros')}</button>
            <button type="button" disabled={reading} onClick={() => camRef.current?.click()}><Ic d="M4 8h3l2-3h6l2 3h3v12H4zM12 17a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z" size={16} />{L('Câmara')}</button>
          </div>
          <span className="im-fmts imp-fmts">{fmts.filter((f) => !/^(imagem|image|imagen|immagine|bild)$/i.test(f.trim())).map((f, i) => <em key={f} style={{ '--i': i } as CSSProperties}>{f}</em>)}</span>
          {inputs}{msg}
          <p className="imp-priv"><Ic d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6zM9 12l2 2 4-4" size={14} />{L('Fica só no teu telemóvel')}</p>
          <button type="button" className={'imp-how' + (howOpen ? ' open' : '')} aria-expanded={howOpen} onClick={() => setHowOpen(!howOpen)}>{L('Como funciona?')}<Ic d="M6 9l6 6 6-6" size={14} /></button>
          <div className={'imp-tipswrap' + (howOpen ? ' open' : '')} aria-hidden={!howOpen}><div className="imp-tipsin"><div className="im-tips">{tips}</div></div></div>
        </div>
      );
    }
    return (
      <div className="im-pick">
        <button type="button" className={'im-drop' + (drag ? ' drag' : '') + (reading ? ' busy' : '')} onClick={() => fileRef.current?.click()} disabled={reading}
          onDragOver={(e) => { e.preventDefault(); if (!drag) setDrag(true); }} onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files?.[0]; if (f) onFile(f); }} data-testid="import-drop">
          <span className="im-orb" aria-hidden="true">
            {reading ? <i className="im-spin" /> : <Ic d="M12 16V4M7 9l5-5 5 5M4 20h16" size={26} />}
          </span>
          <b>{reading ? t('importer.reading', { name: fileName }) : TOUCH ? L('Toca para escolher um ficheiro') : t('importer.pick')}</b>{TOUCH && !reading && <small className="im-touch">{L('Do telemóvel, do e-mail ou da nuvem')}</small>}
          <span className="im-fmts">{fmts.map((f, i) => <em key={f} style={{ '--i': i } as CSSProperties}>{f}</em>)}</span>
        </button>
        {inputs}{msg}
        <div className="im-tips">{tips}</div>
        <p className="im-local"><span className="im-lock"><Ic d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6zM9 12l2 2 4-4" size={15} /></span>{t('importer.localOnly')}</p>
      </div>
    );
  }

  const needsReview = (l: Line) => !!l.invest || !l.categoryId || l.categoryId === unknownId;
  const qn = nz(q);
  const shown = lines.filter((l) => (filter === 'all' ? true : filter === 'dup' ? l.dup : needsReview(l)) && (typeF === 'all' || l.type === typeF) && (!catF || l.categoryId === catF) && (!qn || nz(l.description).includes(qn)));
  const nDup = lines.filter((l) => l.dup).length;
  const box = ruleBox ?? autoBox;
  const ruleMatches = box ? matchesOf(box.words, box.type) : [];
  const ruleN = ruleMatches.length, ruleCat = box ? catOf(box.cat) : undefined;
  // nomes parecidos (ex.: "continente lisboa", "continente porto") que se podem juntar à regra com um toque
  const variants = box ? [...new Set(ruleMatches.map((x) => ruleKey(x.description)).filter((k) => k.length >= 3 && !box.words.includes(k) && !box.words.some((w) => k === w)))].slice(0, 5) : [];
  const stat = (i: number, ic: string, label: string, val: string, tone = '') => <div className={'imx-stat ' + tone} title={label} aria-label={label + ': ' + val} style={{ '--i': i } as CSSProperties}><span><Ic d={ic} size={16} /></span><small>{label}</small><b>{val}</b></div>;
  const setWords = (words: string[]) => { if (!box) return; if (words.length) setRuleBox({ cat: box.cat, type: box.type, words }); else { setRuleBox(null); setDismissed((d) => new Set(d).add(box.words[0])); } };
  const dismissBox = () => { if (box) setDismissed((d) => new Set(d).add(box.words[0])); setRuleBox(null); };
  const visible = shown.slice(0, limit);

  return (
    <div className={'im-review imx' + (isMobile ? ' imx-m' : '')}>
      <div className="imx-stats">
        {stat(0, 'M4 6h16M4 12h16M4 18h10', L('Movimentos'), String(lines.length))}
        {stat(1, 'M12 5v14M5 12l7 7 7-7', L('Saídas'), money(totals.out), 'neg')}
        {stat(2, 'M12 19V5M5 12l7-7 7 7', L('Entradas'), money(totals.in), 'pos')}
        <button type="button" className={'imx-stat-btn' + (filter === 'dup' ? ' on' : '')} disabled={nDup === 0} onClick={() => { setFilter(filter === 'dup' ? 'all' : 'dup'); setLimit(40); }} aria-pressed={filter === 'dup'} title={L('Repetidos')}>{stat(3, 'M8 7h10v12H8zM6 17V5h10', L('Repetidos'), String(nDup), nDup ? 'warn' : '')}</button>
      </div>
      <div className="imx-bar">
        <span className="imx-file"><Ic d="M6 3h8l4 4v14H6zM14 3v4h4" size={15} /><b title={fileName}>{fileName}</b></span>
        <div className="imx-acc tx-rows"><AccountRow label={t('importer.account')} value={accountId} options={accounts.map((a) => ({ id: a.id, name: a.name, sub: a.sub, right: money(a.bal) }))} balance={money(accounts.find((a) => a.id === accountId)?.bal ?? 0)} onChange={setAccountId} /></div>
      </div>
      {bal.final !== null && <div className={'imx-bal' + (bal.breaks > 0 ? ' warn' : '')}><span>{bal.breaks > 0 ? '⚠️' : '✅'}</span><span>{fill(bal.breaks > 0 ? L('Saldo do extrato: {s}. Parece que faltam movimentos neste ficheiro.') : L('Saldo do extrato: {s}. A conta vai ficar com este saldo.'), { s: money(bal.final) })}</span></div>}
      {hasUnsigned && (
        <div className="im-note">
          <span>{t('importer.unsigned')}</span>
          <div className="fx-seg sm" role="group">
            <button type="button" className={positiveAre === 'expense' ? 'on' : ''} onClick={() => flipUnsigned('expense')}>{t('importer.asExpense')}</button>
            <button type="button" className={positiveAre === 'income' ? 'on' : ''} onClick={() => flipUnsigned('income')}>{t('importer.asIncome')}</button>
          </div>
        </div>
      )}
      {investLines.length > 0 && invest === 'ask' && <div className="imx-inv" role="group" aria-label={L('Investimentos detetados')}>
        <div className="imx-inv-h"><span className="imx-inv-ic">📈</span><div><b>{fill(L('{n} movimentos parecem investimentos'), { n: String(investLines.length) })}</b>
          <small>{[...new Set(investLines.map((l) => l.invest))].slice(0, 4).join(' · ')} · {money(investLines.reduce((a, l) => a + (l.type === 'expense' ? l.amountCents : 0), 0))}</small></div></div>
        <p>{L('Mandaste dinheiro para investir? Isso não é uma despesa: o dinheiro continua teu. Podemos acompanhá-lo à parte, numa conta "Investimentos".')}</p>
        <div className="imx-inv-acts"><button type="button" className="yes" onClick={() => setInvest('yes')}><Ic d="M20 6 9 17l-5-5" size={15} />{L('Sim, acompanhar à parte')}</button><button type="button" className="no" onClick={() => { setInvest('no'); setLines((ls) => ls.map((l) => (l.invest ? { ...l, invest: undefined } : l))); }}>{L('Não, são despesas')}</button></div>
      </div>}
      {investLines.length > 0 && invest === 'yes' && <div className="imx-ok"><span>📈</span><span>{fill(L('{n} movimentos vão para a conta "Investimentos" (criada sozinha) e não contam como despesa.'), { n: String(investLines.filter((l) => l.selected).length) })}</span><button type="button" onClick={() => setInvest('ask')}>{L('Desfazer')}</button></div>}
      {box && <div className={'imx-rulewrap' + (ruleOpen ? ' open' : '')} key={box.cat + box.words.join()}>
        <button type="button" className="imx-rulebar" aria-expanded={ruleOpen} onClick={() => setRuleOpen(!ruleOpen)}>
          <span className="imx-rule-ic">🪄</span>
          <span className="imx-rulebar-t"><b>{ruleN > 1 ? fill(L('{n} movimentos parecidos. Criar uma regra?'), { n: String(ruleN) }) : fill(L('Passar "{w}" sempre para a mesma categoria?'), { w: box.words[0] })}</b><small>{L('Toca para ver e ajustar')}</small></span>
          <i className="imx-rulebar-n">{ruleN}</i><Ic d="M6 9l6 6 6-6" size={16} />
        </button>
        <div className="imx-rulepanel" aria-hidden={!ruleOpen}>
          <div className="imx-rp-sec"><small>{L('Adicionar outras palavras')}</small>
            <p>{L('Queres apanhar mais movimentos? Escreve outras palavras que apareçam no nome e carrega Enter.')}</p>
            <div className="imx-addbig"><Ic d="M12 5v14M5 12h14" size={14} /><input value={newWord} onChange={(e) => setNewWord(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') addWord(); }} placeholder={L('Ex.: continente, pingo doce')} aria-label={L('Nova palavra')} /><button type="button" onClick={addWord} disabled={nz(newWord).length < 3}>{L('Juntar')}</button></div>
            <div className="imx-chips">
              {box.words.map((w) => <span key={w} className="imx-chip">"{w}"<button type="button" aria-label={L('Tirar palavra')} onClick={() => setWords(box.words.filter((x) => x !== w))}><Ic d="M6 6l12 12M18 6 6 18" size={11} /></button></span>)}
              {variants.map((v) => <button key={v} type="button" className="imx-chip var" onClick={() => setWords([...box.words, v])}><Ic d="M12 5v14M5 12h14" size={11} />{v}</button>)}
            </div></div>
          <div className="imx-rp-sec"><small>{L('Categoria')}</small>
            <div className="imx-rp-cat">
              {ruleCat && <button type="button" className="imx-rule-cat link" title={L('Ver os movimentos desta categoria')} onClick={() => { setCatF(ruleCat.id); setFilter('all'); setTypeF('all'); setQ(''); setLimit(40); setRuleOpen(false); }}><CatIcon cat={ruleCat} size={24} /><b>{catLabel(t, ruleCat)}</b><i>{ruleN}</i><Ic d="M9 6l6 6-6 6" size={14} /></button>}
              <span className="imx-rp-other"><CategorySelect cats={cats} value="" emptyLabel={L('+ Outra categoria')} onChange={(v) => v && setRuleBox({ cat: v, words: box.words, type: box.type })} ariaLabel={L('Escolher outra categoria')} /></span>
            </div></div>
          <div className="imx-rule-acts"><button type="button" className="yes" onClick={() => { applyRule(); setRuleOpen(false); }}><Ic d="M20 6 9 17l-5-5" size={15} />{L('Sim, criar regra')}</button><button type="button" className="no" onClick={() => { dismissBox(); setRuleOpen(false); }}>{L('Agora não')}</button></div>
        </div>
      </div>}
      {ruleDone && <div className="imx-ok done" role="status"><span>✨</span><span>{ruleDone}</span></div>}
      <div className="imx-tools">
        <button type="button" className={'imx-ck imx-ckall' + (selected.length === lines.length ? ' on' : selected.length > 0 ? ' part' : '')} role="checkbox" aria-checked={selected.length === lines.length ? true : selected.length > 0 ? 'mixed' : false} title={selected.length === lines.length ? L('Desmarcar tudo') : L('Marcar tudo')} aria-label={L('Marcar tudo')} onClick={() => setLines((ls) => { const all = ls.every((l) => l.selected); return ls.map((l) => ({ ...l, selected: !all })); })}><Ic d={selected.length === lines.length ? 'M20 6 9 17l-5-5' : 'M6 12h12'} size={13} /></button>
        <div className="imx-search"><Ic d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-4.3-4.3" size={15} /><input value={q} onChange={(e) => { setQ(e.target.value); setLimit(40); }} placeholder={L('Procurar por nome')} aria-label={L('Procurar por nome')} />{q && <button type="button" aria-label={L('Limpar')} onClick={() => setQ('')}><Ic d="M6 6l12 12M18 6 6 18" size={12} /></button>}</div>
        <div className="imx-seg" role="tablist" aria-label={L('Tipo')} data-k={typeF} style={{ '--k': typeF === 'all' ? 0 : typeF === 'expense' ? 1 : 2 } as CSSProperties}>
          {([['all', L('Tudo'), ''], ['expense', L('Saídas'), 'neg'], ['income', L('Entradas'), 'pos']] as const).map(([k, l, tone]) => <button key={k} type="button" role="tab" aria-selected={typeF === k} className={(typeF === k ? 'on ' : '') + tone} onClick={() => { setTypeF(k); setLimit(40); }}>{l}</button>)}
        </div>
        {catF && catOf(catF) && <button type="button" className="imx-catf" onClick={() => setCatF('')}><CatIcon cat={catOf(catF)!} size={18} />{catLabel(t, catOf(catF)!)}<Ic d="M6 6l12 12M18 6 6 18" size={11} /></button>}
      </div>
      <div className="imx-list" role="list" aria-label={t('importer.preview')}>
        {shown.length === 0 && <p className="imx-empty">{filter === 'review' ? L('Tudo categorizado. Bom trabalho!') : L('Nada para mostrar aqui.')}</p>}
        {visible.map((l, i) => <ImxRow key={l.key} l={l} i={i} cats={cats} investOn={investOn} currency={settings.currency} lang={settings.language} onToggle={onToggle} onCat={onCat} onType={onType} />)}
        {shown.length > limit && <button type="button" className="imx-more" onClick={() => setLimit((n) => n + 60)}>{fill(L('Mostrar mais ({n})'), { n: String(shown.length - limit) })}</button>}
      </div>
      <div className="imx-foot">
        <div className="imx-foot-sum"><b>{fill(L('{n} a importar'), { n: String(selected.length) })}</b></div>
        <button type="button" className="imx-cancel" onClick={() => { setLines([]); setPhase('pick'); setInvest('ask'); setRuleBox(null); }}>{t('common.cancel')}</button>
        <button type="button" className="imx-go" disabled={selected.length === 0 || !accountId || busy} onClick={() => doImport()} data-testid="import-confirm"><Ic d="M12 4v12M7 11l5 5 5-5M5 20h14" size={17} />{busy ? L('A importar…') : t('importer.import', { count: selected.length })}</button>
      </div>
      {balAsk && createPortal(<div className="spi-back nsv-back" onMouseDown={(e) => { if (e.target === e.currentTarget) setBalAsk(false); }}>
        <section className="spi-card nsv-card" role="dialog" aria-modal="true" aria-label={L('O saldo não bate certo')}>
          <span className="nsv-ic warn" aria-hidden="true"><Ic d="M12 8v5M12 16h.01M12 3l9 16H3z" size={26} /></span>
          <h2>{L('Faltam informações neste extrato')}</h2>
          <p>{fill(L('O saldo que o extrato mostra ({s}) não bate certo com os movimentos do ficheiro: faltam cerca de {m}. Provavelmente há movimentos que não vieram neste extrato.'), { s: money(bal.final ?? 0), m: money(bal.missingCents) })}</p>
          <p className="nsv-sub">{L('Se continuares, ajustamos o saldo inicial da conta para ficar igual ao saldo do extrato. Com um extrato mais completo o histórico fica certo.')}</p>
          <div className="nsv-acts"><button type="button" className="gl-act" onClick={() => { setBalAsk(false); setLines([]); setInvest('ask'); setRuleBox(null); setPhase('pick'); }}>{L('Adicionar extrato mais completo')}</button><button type="button" className="gl-act ok" onClick={() => { setBalAsk(false); doImport(true); }}><Ic d="M20 6 9 17l-5-5" size={16} />{L('Continuar mesmo assim')}</button></div>
        </section></div>, document.body)}
    </div>
  );
}

/** Uma linha do extrato. Em memória: só volta a desenhar-se se esta linha mudar (a lista fica fluida com muitos movimentos). */
const ImxRow = memo(function ImxRow({ l, i, cats, investOn, currency, lang, onToggle, onCat, onType }: {
  l: Line; i: number; cats: Category[]; investOn: boolean; currency: string; lang: string;
  onToggle: (k: string) => void; onCat: (k: string, v: string) => void; onType: (k: string) => void;
}) {
  const { t } = useTranslation();
  const d = new Date(l.date + 'T12:00:00');
  return (
    <div role="listitem" className={'imx-row' + (l.selected ? '' : ' off') + (l.dup ? ' dup' : '') + (l.invest && investOn ? ' inv' : '')} style={{ '--i': Math.min(i, 10) } as CSSProperties}>
      <button type="button" className={'imx-ck' + (l.selected ? ' on' : '')} role="checkbox" aria-checked={l.selected} aria-label={l.description} onClick={() => onToggle(l.key)}><Ic d="M20 6 9 17l-5-5" size={13} /></button>
      <span className="imx-day"><b>{d.getDate()}</b><small>{d.toLocaleDateString(lang, { month: 'short' }).replace('.', '')}</small></span>
      <span className="imx-desc"><span className="imx-nm"><b>{l.description}</b>{l.dup && <em className="dup">{t('importer.dupTag')}</em>}</span>
        <span className="imx-tags">{l.invest && <em className="inv">📈 {investOn ? L('Investimento') : L('Parece investimento')}</em>}</span></span>
      <span className={'imx-amt ' + (l.type === 'income' ? 'pos' : '')}>{(l.type === 'income' ? '+' : '−') + formatMoney(l.amountCents, currency, lang)}</span>
      <span className="imx-cat">{l.invest && investOn ? <span className="imx-invpill">📈 {L('Investimentos')}</span> : <CategorySelect cats={cats} value={l.categoryId} onChange={(v) => onCat(l.key, v)} ariaLabel={t('transactions.category')} />}</span>
      <button type="button" className={'imx-type ' + l.type} onClick={() => onType(l.key)} title={L('Tocar para trocar')}>{l.type === 'expense' ? t('importer.expense') : t('importer.income')}</button>
    </div>
  );
});
