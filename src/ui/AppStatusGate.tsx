// Estado da app definido no painel de admin (tabela app_status no Supabase):
//   maintenance → ninguém usa a app até a manutenção acabar (ecrã com "Tentar de novo");
//   closing     → aviso de que o projeto vai terminar numa data, com "Exportar os meus dados"; continua a funcionar até lá;
//   closed      → a app deixa de funcionar; só dá para exportar os dados (são da pessoa).
// A app tem de confirmar o estado online pelo menos de 30 em 30 dias; sem isso pede ligação à internet.
// O painel de admin (#/admin) nunca é bloqueado, para se poder voltar a ligar a app.
import { allAccounts } from '../core/accounts';
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import * as XLSX from 'xlsx';
import { getSupabase } from '../auth/supabase';
import { db } from '../db/app-db';
import { exportBackup } from '../core/backup';
import { loadSettings } from '../core/settings';
import { Ic } from './fx';
import { L } from '../i18n/phrases';

type Mode = 'active' | 'maintenance' | 'closing' | 'closed';
interface Status { mode: Mode; message: string; until: string | null; checkedAt: number }
const KEY = 'wallet.appStatus', FIRST = 'wallet.appStatusFirst', MAX_OFFLINE = 30 * 864e5;
const load = (): Status | null => { try { return JSON.parse(localStorage.getItem(KEY) || 'null') as Status | null; } catch { return null; } };

async function fetchStatus(): Promise<Status | null> {
  const sb = getSupabase();
  if (!sb) return null;
  const { data, error } = await sb.from('app_status').select('mode, message, until_at').eq('id', 1).maybeSingle();
  if (error) return error.code === '42P01' || /app_status/.test(error.message) ? { mode: 'active', message: '', until: null, checkedAt: Date.now() } : null; // tabela ainda não criada: tudo normal
  const s: Status = { mode: ((data?.mode as Mode) || 'active'), message: data?.message || '', until: data?.until_at || null, checkedAt: Date.now() };
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* sem storage */ }
  return s;
}

/** Excel com os movimentos (fácil de abrir em qualquer lado) + cópia completa em JSON (dá para importar noutra app). */
async function exportMine(kind: 'xlsx' | 'json') {
  const day = new Date().toLocaleDateString('sv-SE'), a = document.createElement('a');
  if (kind === 'json') {
    a.href = URL.createObjectURL(new Blob([JSON.stringify(await exportBackup(db))], { type: 'application/json' }));
    a.download = `myfuturepal-dados-${day}.json`;
  } else {
    const [txs, cats, accs, trs] = await Promise.all([db.transactions.toArray(), db.categories.toArray(), allAccounts(db), db.transfers.toArray()]);
    const cat = new Map(cats.map((c) => [c.id, c.name])), acc = new Map(accs.map((x) => [x.id, x.name]));
    const rows = txs.filter((t) => t.deletedAt === null).sort((x, y) => x.date.localeCompare(y.date)).map((t) => ({ Data: t.date, Tipo: t.type === 'income' ? L('Rendimento') : L('Despesa'), Descrição: t.description, Categoria: cat.get(t.categoryId) ?? '', Conta: acc.get(t.accountId ?? '') ?? '', Valor: (t.type === 'income' ? 1 : -1) * t.amountCents / 100, Moeda: t.currency }));
    const tr = trs.filter((t) => t.deletedAt === null).map((t) => ({ Data: t.date, De: acc.get(t.fromAccountId) ?? '', Para: acc.get(t.toAccountId) ?? '', Valor: t.amountCents / 100, Nota: t.note }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), L('Movimentos'));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(tr), L('Transferências'));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(accs.filter((x) => x.deletedAt === null).map((x) => ({ Conta: x.name, Tipo: x.type, 'Saldo inicial': x.initialBalanceCents / 100, Moeda: x.currency }))), L('Contas'));
    a.href = URL.createObjectURL(new Blob([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    a.download = `myfuturepal-movimentos-${day}.xlsx`;
  }
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function AppStatusGate() {
  const [st, setSt] = useState<Status | null>(load), [test, setTest] = useState<Status | null>(null), [busy, setBusy] = useState(false);
  const [hash, setHash] = useState(location.hash), [seen, setSeen] = useState(() => { try { return sessionStorage.getItem('wallet.closingSeen') === '1'; } catch { return false; } });
  const check = useCallback(async () => { setBusy(true); try { const s = await fetchStatus(); if (s) setSt(s); } catch { /* sem rede */ } finally { setBusy(false); } }, []);
  useEffect(() => {
    try { if (!localStorage.getItem(FIRST)) localStorage.setItem(FIRST, String(Date.now())); } catch { /* */ }
    check().catch(() => {});
    const id = setInterval(() => { check().catch(() => {}); }, 5 * 60e3), onFocus = () => { check().catch(() => {}); }, onHash = () => setHash(location.hash);
    const onTest = (e: Event) => { const m = (e as CustomEvent<Mode | null>).detail; setTest(m ? { mode: m, message: m === 'maintenance' ? L('Estamos a resolver um problema. Os teus dados estão seguros.') : '', until: new Date(Date.now() + (m === 'maintenance' ? 2 * 3600e3 : 30 * 864e5)).toISOString(), checkedAt: Date.now() } : null); setSeen(false); };
    window.addEventListener('focus', onFocus); window.addEventListener('hashchange', onHash); window.addEventListener('wallet:test-status', onTest);
    return () => { clearInterval(id); window.removeEventListener('focus', onFocus); window.removeEventListener('hashchange', onHash); window.removeEventListener('wallet:test-status', onTest); };
  }, [check]);

  const cur = test ?? st;
  if (hash.startsWith('#/admin') && !test) return null; // o painel de admin fica sempre acessível
  const lang = loadSettings().language, when = (iso: string | null, time = false) => (iso ? new Date(iso).toLocaleString(lang, time ? { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'long', year: 'numeric' }) : '');
  // sem confirmar online há mais de 30 dias (só se a app tem servidor)
  let firstAt = Date.now(); try { firstAt = Number(localStorage.getItem(FIRST)) || Date.now(); } catch { /* */ }
  const offline = !test && !!getSupabase() && Date.now() - (st?.checkedAt ?? firstAt) > MAX_OFFLINE;
  let mode: Mode | 'offline' = cur?.mode ?? 'active';
  if (mode === 'closing' && cur?.until && Date.now() >= new Date(cur.until).getTime()) mode = 'closed';
  if (offline && mode === 'active') mode = 'offline';
  if (mode === 'active' || (mode === 'closing' && seen)) return null;

  const exp = <div className="asg-exp">
    <button type="button" className="asg-btn main" onClick={() => { exportMine('xlsx').catch(() => {}); }}><Ic d="M12 3v12M7 10l5 5 5-5M5 21h14" size={17} />{L('Exportar os meus dados (Excel)')}</button>
    <button type="button" className="asg-btn" onClick={() => { exportMine('json').catch(() => {}); }}><Ic d="M14 3v4a1 1 0 0 0 1 1h4M5 3h9l5 5v13H5z" size={16} />{L('Cópia completa (JSON)')}</button>
  </div>;
  const body = mode === 'maintenance' ? <>
      <span className="asg-ic maint" aria-hidden="true">🛠️</span>
      <h1>{L('Estamos em manutenção')}</h1>
      <p>{cur?.message || L('Estamos a resolver um problema. Os teus dados estão seguros.')}</p>
      {cur?.until && <span className="asg-pill"><Ic d="M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM12 7v5l3 2" size={14} />{L('Previsão')}: {when(cur.until, true)}</span>}
      <button type="button" className="asg-btn main" disabled={busy} onClick={() => { if (test) setTest(null); else check().catch(() => {}); }}><Ic d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5" size={16} />{busy ? L('A verificar…') : L('Tentar de novo')}</button>
    </> : mode === 'offline' ? <>
      <span className="asg-ic" aria-hidden="true">📡</span>
      <h1>{L('Liga-te à internet para continuar')}</h1>
      <p>{L('A app precisa de confirmar online de 30 em 30 dias. Liga o Wi-Fi ou os dados móveis e toca em Tentar de novo.')}</p>
      <button type="button" className="asg-btn main" disabled={busy} onClick={() => { check().catch(() => {}); }}><Ic d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5" size={16} />{busy ? L('A verificar…') : L('Tentar de novo')}</button>
      {exp}
    </> : mode === 'closing' ? <>
      <span className="asg-ic" aria-hidden="true">👋</span>
      <h1>{L('O MyFuturePal vai terminar')}</h1>
      <p>{cur?.message || fill(L('A app deixa de funcionar a {d}. Até lá funciona normalmente. Exporta os teus dados para os guardares.'), cur?.until ?? '', when)}</p>
      {exp}
      <button type="button" className="asg-link" onClick={() => { setSeen(true); if (test) setTest(null); try { sessionStorage.setItem('wallet.closingSeen', '1'); } catch { /* */ } }}>{L('Continuar a usar por agora')}</button>
    </> : <>
      <span className="asg-ic" aria-hidden="true">💙</span>
      <h1>{L('O MyFuturePal terminou')}</h1>
      <p>{cur?.message || L('Obrigado por teres usado a app. Os teus dados continuam neste aparelho: exporta-os para os guardares.')}</p>
      {exp}
      {test && <button type="button" className="asg-link" onClick={() => setTest(null)}>{L('Sair do teste')}</button>}
    </>;
  return createPortal(<div className={'asg asg-' + mode} role="alertdialog" aria-modal="true"><div className="asg-card">{body}</div></div>, document.body);
}
const fill = (t: string, iso: string, when: (i: string | null) => string) => t.replace('{d}', when(iso));
