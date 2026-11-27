import logoUrl from '../assets/logo.svg';
import { useCallback, useEffect, useState } from 'react';
import { usePopSlot } from '../core/popQueue';
import { useTranslation } from 'react-i18next';
import { getSupabase } from '../auth/supabase';
import { registerPlugin, Capacitor } from '@capacitor/core';
import { checkForUpdate, fallbackRepo, GITHUB_REPO, desktopUpdater, githubApk, isSnoozed, loadSnooze, snoozeUpdate, SNOOZE_STEPS_H, openExternal, type UpdateInfo } from '../core/updates';
import { DEMO_FULL } from '../demo/demo';
import { Ic } from './fx';
import { L } from '../i18n/phrases';
import { fill } from './AccountPlan';
import { compareVersions } from '../core/version';

// Aviso de atualização (banner) ou bloqueio (versão abaixo da mínima). Verifica ao abrir e de 6 em 6 horas.
const EVERY_MS = 6 * 60 * 60 * 1000;
export const UPDATE_CHECK_EVENT = 'wallet:update-check'; // as Definições pedem uma verificação manual

// Plugin nativo (android/.../ApkUpdaterPlugin.java): descarrega o APK dentro da app e abre o instalador.
const ApkUpdater = registerPlugin<{ downloadAndInstall: (o: { url: string }) => Promise<void>; addListener: (e: 'progress', cb: (d: { percent: number }) => void) => Promise<{ remove: () => void }> }>('ApkUpdater');

type Phase = 'idle' | 'downloading' | 'installing' | 'ready' | 'error' | 'perm';

/** Junta a tabela do Supabase com o atualizador nativo do Windows (GitHub Releases). */
let lastReserve = ''; // repositório de reserva lido na última verificação
export async function fullCheck(): Promise<UpdateInfo> {
  // preview de desenvolvimento: localStorage 'wallet.fakeUpdate' = '1' mostra uma versão nova a fingir (para ver o aviso)
  if (DEMO_FULL && localStorage.getItem('wallet.fakeUpdate') === '1') return { status: 'available', platform: 'web', current: '1.1.3', latest: '1.2.0', notes: '- Simulador de dívidas novo\n- Avisos que deslizam do topo\n- Valores escritos pelos cêntimos', url: 'https://github.com' } as UpdateInfo;
  const info = await checkForUpdate(getSupabase());
  const du = desktopUpdater();
  const reserve = await fallbackRepo(getSupabase());
  lastReserve = reserve;
  if (info.platform === 'windows' && du?.supported) {
    try {
      const native = await du.check(reserve);
      if (native && compareVersions(native.version, info.current) > 0 && info.status !== 'required') {
        return { ...info, status: 'available', latest: native.version, notes: native.notes || info.notes };
      }
    } catch { /* sem internet ou sem releases: fica o resultado do Supabase */ }
  }
  // Android: a versão nova é o APK da última release do GitHub (não precisa da tabela do Supabase).
  if (info.platform === 'android' && info.status !== 'required') {
    const apk = await githubApk(fetch, reserve);
    if (apk && compareVersions(apk.version, info.current) > 0) return { ...info, status: 'available', latest: apk.version, notes: apk.notes || info.notes, url: apk.url };
  }
  return info;
}

// Quem adia uma versão nova durante mais de 7 dias passa a ter de atualizar (fica como "obrigatória").
const GRACE_MS = 7 * 864e5;
const firstSeen = (v: string) => { const k = 'wallet.updFirst.' + v; try { const x = Number(localStorage.getItem(k)); if (x) return x; localStorage.setItem(k, String(Date.now())); } catch { /* sem storage */ } return Date.now(); };

export function UpdateNotice() {
  const { t } = useTranslation();
  const [info, setInfo] = useState<UpdateInfo | null>(null);
  const [hidden, setHidden] = useState(false);
  const [phase, setPhase] = useState<Phase>('idle');
  const [percent, setPercent] = useState(0);
  const [notesOpen, setNotesOpen] = useState(false), [leaving, setLeaving] = useState(false);

  // Admin > Testes: simula uma versão nova (só o aviso; descarregar não faz nada de real)
  useEffect(() => { const on = (e: Event) => { const req = (e as CustomEvent<boolean>).detail; setHidden(false); setPhase('idle'); setInfo((i) => ({ status: req ? 'required' : 'available', platform: i?.platform ?? 'web', current: i?.current ?? '0.0.0', latest: '9.9.9', notes: L('Versão de teste: este aviso foi aberto no painel de admin.'), url: '' } as UpdateInfo)); }; window.addEventListener('wallet:test-update', on); return () => window.removeEventListener('wallet:test-update', on); }, []);
  const run = useCallback(async (manual = false) => {
    let r = await fullCheck();
    if (r.status === 'available' && r.latest && Date.now() - firstSeen(r.latest) > GRACE_MS) r = { ...r, status: 'required' };
    setInfo(r);
    setHidden(!manual && !!r.latest && r.status === 'available' && isSnoozed(r.latest));
  }, []);

  useEffect(() => {
    run().catch(() => {});
    const id = setInterval(() => { run().catch(() => {}); }, EVERY_MS);
    const onManual = () => { run(true).catch(() => {}); };
    const wake = setInterval(() => { const sz = loadSnooze(); if (sz && Date.now() >= sz.until) setHidden(false); }, 60_000);
    window.addEventListener(UPDATE_CHECK_EVENT, onManual);
    return () => { clearInterval(id); clearInterval(wake); window.removeEventListener(UPDATE_CHECK_EVENT, onManual); };
  }, [run]);

  const showUpd = !!info && (info.status === 'available' || info.status === 'required') && !(hidden && info.status === 'available');
  const updTurn = usePopSlot('update', showUpd && info?.status !== 'required', 0); // obrigatória passa sempre à frente
  if (!info || !showUpd || (info.status !== 'required' && !updTurn)) return null;

  const du = desktopUpdater();
  const nativeWin = info.platform === 'windows' && du?.supported;
  const nativeApk = info.platform === 'android' && Capacitor.isNativePlatform() && /\.apk(\?|$)/i.test(info.url || '');

  const update = async () => {
    if (nativeWin && du) {
      if (phase === 'ready') { du.install(); return; }
      setPhase('downloading'); setPercent(0);
      const off = du.onProgress((p) => setPercent(Math.round(p)));
      try {
        const ok = await du.download(lastReserve);
        if (!ok) { setPhase('error'); await openExternal(info.url && /^https:\/\//.test(info.url) ? info.url : `https://github.com/${lastReserve || GITHUB_REPO}/releases/latest`); return; }
        // um só clique: descarregou, instala logo. Se a app não fechar (instalação bloqueada), volta o botão.
        setPhase('installing'); setPercent(100);
        setTimeout(() => du.install(), 600);
        setTimeout(() => setPhase('ready'), 45_000);
      } catch {
        setPhase('error');
      } finally {
        off();
      }
      return;
    }
    const apkUrl = info.url || '';
    if (info.platform === 'android' && Capacitor.isNativePlatform() && /\.apk(\?|$)/i.test(apkUrl)) {
      setPhase('downloading'); setPercent(0);
      const h = await ApkUpdater.addListener('progress', (d) => setPercent(d.percent));
      try { await ApkUpdater.downloadAndInstall({ url: apkUrl }); setPhase('installing'); setTimeout(() => setPhase('idle'), 20_000); } // se a pessoa cancelar a janela do Android, o aviso volta; se instalar, o Android fecha e reabre a app no fim
      catch (e) { setPhase(String((e as Error)?.message ?? e).includes('permission') ? 'perm' : 'error'); }
      finally { h.remove(); }
      return;
    }
    await openExternal(apkUrl);
  };

  const label = phase === 'downloading' ? t('updates.downloading', { percent })
    : phase === 'ready' ? t('updates.restart')
    : nativeWin || nativeApk ? t('updates.downloadInstall')
    // Android fora da Play Store (APK no GitHub): o link descarrega a versão nova, não abre a loja
    : (info.platform === 'android' || info.platform === 'ios') && !/github\.com|\.apk(\?|$)/i.test(info.url || '') ? t('updates.openStore')
    : t('updates.download');
  const canAct = phase !== 'downloading' && (nativeWin || !!info.url);
  const notes = (info.notes || '').replace(/\*\*|__|`/g, '').replace(/^#+\s*/gm, '').split('\n').map((x) => x.replace(/^\s*[-*•]\s*/, '').trim()).filter(Boolean).slice(0, 6);
  const later = () => {
    if (!info.latest) return;
    const until = snoozeUpdate(info.latest), h = Math.round((until - Date.now()) / 3600e3);
    setLeaving(true); setTimeout(() => { setHidden(true); setLeaving(false); setNotesOpen(false); }, 320);
    void h;
  };
  const n0 = loadSnooze(), nextH = SNOOZE_STEPS_H[Math.min(n0 && n0.v === info.latest ? n0.n + 1 : 1, SNOOZE_STEPS_H.length) - 1];
  const laterTxt = nextH < 24 ? fill(L('Lembrar daqui a {n} h'), { n: String(nextH) }) : nextH === 24 ? L('Lembrar amanhã') : fill(L('Lembrar daqui a {n} dias'), { n: String(nextH / 24) });
  const art = (ring?: number) => (
    <span className={'upn-art' + (ring !== undefined ? ' prog' : '')} aria-hidden="true" style={ring !== undefined ? { '--p': ring } as React.CSSProperties : undefined}>
      <i className="upn-orbit" /><i className="upn-orbit b" />
      <span className="upn-logo"><img src={logoUrl} alt="" /></span>
      {ring === undefined && <em className="upn-spark"><Ic d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z" size={12} /></em>}
    </span>
  );

  if (phase === 'downloading' || phase === 'installing') {
    return (
      <div className="up-block upn-back" role="alertdialog" aria-modal="true" aria-label={t('updates.availableTitle', { version: info.latest })}>
        <div className="upn-card upn-progress">
          {art(phase === 'installing' ? 100 : percent)}
          <b>{t('updates.wait')}</b>
          <span>{t(phase === 'installing' ? 'updates.waitInstall' : 'updates.waitText', { version: info.latest })}</span>
          <div className="upn-track" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${phase === 'installing' ? 100 : percent}%` }} /></div>
          <small>{phase === 'installing' ? t('updates.installing') : t('updates.downloading', { percent })}</small>
        </div>
      </div>
    );
  }
  const card = (
    <div className={'upn-card' + (info.status === 'required' ? ' req' : '')}>
      <div className="upn-top">
        {art()}
        <div className="upn-head">
          <small className="upn-chip">{info.status === 'required' ? L('Atualização obrigatória') : L('Nova versão')}<b>{info.latest}</b></small>
          <b>{info.status === 'required' ? t('updates.requiredTitle') : L('Há uma versão nova da app')}</b>
          {info.status === 'available' && info.latest && info.latest !== '9.9.9' && <small className="upn-dl"><Ic d="M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM12 7v5l3 2" size={12} />{fill(L('Atualiza até {d}. Depois disso, a app só abre com a versão nova.'), { d: new Date(firstSeen(info.latest) + GRACE_MS).toLocaleDateString(undefined, { day: 'numeric', month: 'long' }) })}</small>}
          <span>{info.status === 'required' ? t('updates.requiredText', { version: info.latest, current: info.current }) : fill(L('Tens a {c}. Demora um minuto e não perdes nada.'), { c: info.current })}</span>
        </div>
        {info.status === 'available' && <button type="button" className="upn-x" onClick={later} aria-label={laterTxt} title={laterTxt}><Ic d="M6 6l12 12M18 6 6 18" size={14} /></button>}
      </div>
      {notes.length > 0 && <>
        <button type="button" className={'upn-more' + (notesOpen ? ' on' : '')} onClick={() => setNotesOpen(!notesOpen)} aria-expanded={notesOpen}><Ic d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z" size={13} />{L('O que há de novo')}<Ic d="M6 9l6 6 6-6" size={14} /></button>
        <div className={'upn-notes' + (notesOpen ? ' open' : '')} inert={!notesOpen}><ul>{notes.map((x, i) => <li key={i} style={{ '--i': i } as React.CSSProperties}><Ic d="M20 6 9 17l-5-5" size={13} />{x}</li>)}</ul></div>
      </>}
      {phase === 'error' && <small className="up-err">{t('updates.error')}</small>}
      {phase === 'perm' && <small className="upn-muted">{L('Permite "Instalar apps desta origem" para a MyFuturePal nas definições que abriram e toca outra vez em Atualizar.')}</small>}
      {!canAct && <small className="upn-muted">{t('updates.noLink')}</small>}
      <div className="upn-acts">
        <button type="button" className="upn-go" disabled={!canAct} onClick={update} data-testid="update-action"><Ic d="M12 4v11M7 10l5 5 5-5M5 20h14" size={16} />{label}</button>
        {info.status === 'available' && (phase === 'idle' || phase === 'perm' || phase === 'error') && <button type="button" className="upn-later" onClick={later}>{laterTxt}</button>}
      </div>
    </div>
  );
  if (info.status === 'required') return <div className="up-block upn-back" role="alertdialog" aria-modal="true" aria-label={t('updates.requiredTitle')}>{card}</div>;
  // a altura do cartão vai para uma variável CSS: o botão "+" do Início sobe exatamente o necessário
  return <div ref={(el) => { if (el) document.body.style.setProperty('--upn-h', el.offsetHeight + 'px'); }} className={'upn' + (leaving ? ' out' : '')} role="status" data-testid="update-banner">{card}</div>;
}
