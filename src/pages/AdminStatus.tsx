// Painel de admin > Estado da app: ativa, manutenção, a terminar e terminada (+ apagar os dados do servidor no fim).
import { useEffect, useState, type CSSProperties } from 'react';
import { getAdminSupabase as getSupabase } from '../auth/supabase';
import { appConfirm } from '../ui/confirm';
import { Ic } from '../ui/fx';
import { L } from '../i18n/phrases';

const A = L; // painel de admin: textos só em português
type Mode = 'active' | 'maintenance' | 'closing' | 'closed';
const MODES: Array<{ id: Mode; color: string; emoji: string; title: string; text: string }> = [
  { id: 'active', color: '#34d399', emoji: '✅', title: 'Ativa', text: 'Tudo normal: toda a gente usa a app.' },
  { id: 'maintenance', color: '#fbbf24', emoji: '🛠️', title: 'Manutenção', text: 'Ninguém consegue usar a app até voltares a pôr "Ativa". Para problemas graves.' },
  { id: 'closing', color: '#fb923c', emoji: '👋', title: 'A terminar', text: 'Avisa que o projeto acaba numa data e pede para exportarem os dados. Continua a funcionar até lá.' },
  { id: 'closed', color: '#f87171', emoji: '⛔', title: 'Terminada', text: 'A app deixa de funcionar para toda a gente. Só dá para exportar os dados. Força também a atualização das versões antigas.' },
];
const localInput = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60e3).toISOString().slice(0, 16) : '');

export function AdminStatus() {
  const sb = getSupabase();
  const [cur, setCur] = useState<{ mode: Mode; message: string; until_at: string | null; updated_at?: string } | null>(null);
  const [mode, setMode] = useState<Mode>('active'), [msg, setMsg] = useState(''), [until, setUntil] = useState(''), [err, setErr] = useState(''), [ok, setOk] = useState(''), [busy, setBusy] = useState(false);
  const load = async () => {
    if (!sb) return;
    const { data, error } = await sb.from('app_status').select('mode, message, until_at, updated_at').eq('id', 1).maybeSingle();
    if (error) { setErr(A('Falta criar a tabela no Supabase: corre o ficheiro supabase/app_status.sql no SQL Editor.')); return; }
    if (data) { setCur(data as never); setMode(data.mode as Mode); setMsg(data.message || ''); setUntil(localInput(data.until_at)); }
  };
  useEffect(() => { load().catch(() => {}); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    if (!sb) return;
    setErr(''); setOk('');
    const o = MODES.find((m) => m.id === mode)!;
    if (mode === 'closing' && !until) { setErr(A('Escolhe a data em que a app termina.')); return; }
    if (mode === 'closed') {
      const typed = window.prompt(A('Isto desliga a app para toda a gente. Escreve ENCERRAR para confirmar.'));
      if (typed !== 'ENCERRAR') return;
    } else if (!(await appConfirm(`${A('Mudar o estado da app para')} "${A(o.title)}"?`, { ok: A('Mudar'), danger: mode !== 'active' }))) return;
    setBusy(true);
    try {
      const { error } = await sb.rpc('admin_set_app_status', { p_mode: mode, p_message: msg.trim(), p_until: until ? new Date(until).toISOString() : null });
      if (error) throw error;
      if (mode === 'closed') { // versões antigas (sem este ecrã) ficam bloqueadas pela "atualização obrigatória" até instalarem a última
        const { data: vers } = await sb.from('app_versions').select('platform, latest_version');
        for (const v of (vers ?? []) as Array<{ platform: string; latest_version: string }>) if (v.latest_version) await sb.from('app_versions').update({ min_version: v.latest_version }).eq('platform', v.platform);
      }
      setOk(A('Estado mudado. As apps abertas mudam em até 5 minutos; as outras, quando abrirem.'));
      await load();
    } catch (e) { setErr(String((e as Error)?.message || e)); } finally { setBusy(false); }
  };
  const purge = async () => {
    if (!sb) return;
    const typed = window.prompt(A('IRREVERSÍVEL: apaga os dados de todas as pessoas do servidor. Escreve APAGAR TUDO para confirmar.'));
    if (typed !== 'APAGAR TUDO') return;
    const { error } = await sb.rpc('admin_purge_user_data', { p_confirm: typed });
    if (error) setErr(error.message); else setOk(A('Dados do servidor apagados.'));
  };

  return (
    <section className="ad-card tst ast">
      <header className="tst-head"><span className="tst-hic"><Ic d="M12 3v9M18.4 6.6a9 9 0 1 1-12.8 0" size={20} /></span>
        <div><h3>{A('Estado da app')}</h3><small>{A('Põe a app em manutenção quando há um problema grave, ou termina o projeto. O painel de admin continua sempre acessível.')}</small></div></header>
      {cur && <p className="ast-now">{A('Agora')}: <b>{MODES.find((m) => m.id === cur.mode)?.emoji} {A(MODES.find((m) => m.id === cur.mode)?.title ?? '')}</b>{cur.updated_at && <small> · {new Date(cur.updated_at).toLocaleString()}</small>}</p>}
      <div className="tst-grid">{MODES.map((o, i) => (
        <button key={o.id} type="button" className={'tst-opt' + (mode === o.id ? ' on ok' : '')} style={{ '--c': o.color, '--i': i } as CSSProperties} onClick={() => setMode(o.id)}>
          <span className="tst-ic ast-emo">{o.emoji}</span><b>{A(o.title)}</b><small>{A(o.text)}</small>
          <span className="tst-go">{mode === o.id ? <><Ic d="M20 6 9 17l-5-5" size={14} />{A('Escolhido')}</> : A('Escolher')}</span>
        </button>
      ))}</div>
      {mode !== 'active' && <div className="ast-form">
        <label><span>{A('Mensagem para as pessoas (opcional)')}</span><textarea rows={3} value={msg} onChange={(e) => setMsg(e.target.value)} placeholder={mode === 'maintenance' ? A('Ex.: Estamos a resolver um problema na sincronização. Voltamos já.') : A('Ex.: Obrigado por teres usado o MyFuturePal.')} /></label>
        {(mode === 'maintenance' || mode === 'closing') && <label><span>{mode === 'maintenance' ? A('Previsão de fim (opcional)') : A('Data em que a app termina')}</span><input type="datetime-local" value={until} onChange={(e) => setUntil(e.target.value)} /></label>}
      </div>}
      <div className="ast-acts">
        <button type="button" className="tst-see" disabled={busy || !sb} onClick={() => { save().catch(() => {}); }}>{busy ? A('A guardar…') : A('Guardar estado')}<Ic d="M5 12h14M13 6l6 6-6 6" size={15} /></button>
        <button type="button" className="ast-try" onClick={() => window.dispatchEvent(new CustomEvent('wallet:test-status', { detail: mode === 'active' ? null : mode }))}>{A('Ver como fica (só neste aparelho)')}</button>
      </div>
      {ok && <p className="ast-ok">{ok}</p>}
      {err && <p className="fx-error">{err}</p>}
      {cur?.mode === 'closed' && <div className="ast-danger"><b>{A('Fim do projeto')}</b><small>{A('Depois de as pessoas terem tido tempo para exportar, podes apagar os dados de todas do servidor. Não dá para desfazer.')}</small><button type="button" onClick={() => { purge().catch(() => {}); }}>{A('Apagar os dados do servidor')}</button></div>}
    </section>
  );
}
