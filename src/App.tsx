import { MobileTopBar } from './ui/MobileTopBar';
import { resetRoll } from './ui/rollGate';
import { lazy, Suspense, useEffect, useState, type CSSProperties } from 'react';
import { Link, Navigate, Routes, Route, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Rail from './ui/Rail';
import MobileNav from './ui/MobileNav';
import { UpdateNotice } from './ui/UpdateNotice';
import { SavingsTipPopup } from './ui/RealSavingsTip';
import { AppStatusGate } from './ui/AppStatusGate';
import { MobileTutorial } from './ui/MobileTutorial';
import { Tour } from './ui/Tour';
import { PlanReturn } from './ui/PlanReturn';
import { Transactions, Budgets, Goals, Salaries, Categories } from './pages';
import { Accounts } from './pages/Accounts';
import { Overview } from './pages/Overview';
import Calendar from './pages/Calendar';
import DayDetail from './pages/DayDetail';
import { Settings } from './pages/Settings';
import { SimpleHome } from './pages/SimpleHome';
import { SIMPLE_UI, PC_MOBILE } from './core/uiMode';
import { PcOverview } from './pages/PcOverview';
import { AdminLogin, ADMIN_LOGIN_EVENT } from './pages/AdminPhase1';
import { SplitInvitePopup } from './ui/SplitInvitePopup';
import { TxFormHost } from './ui/TxForm';
import { ImportHost } from './ui/ImportHost';
import { LoginGate } from './ui/LoginLock';
import { NoteToasts } from './ui/AccountBar';
import { WelcomeSplash } from './ui/WelcomeSplash';
import { HelpPage } from './ui/Tips';
import { AccountNudge, Guide } from './ui/Guide';
import { LoginWindow } from './ui/LoginWindow';
import { RecurringPage, RecurringPopup } from './pages/Recurring';
import { PlanningPage } from './pages/Planning';
import { DuplicateAccountsPopup } from './ui/DuplicateAccountsPopup';
import { Groups } from './pages/Groups';
import { SimpleAccounts, SimpleGoals, SimpleLimits, SimpleOverview } from './pages/SimplePages';
const Challenges = lazy(() => import('./pages/Challenges'));
import { MonthEndPopup } from './pages/MonthReview';
import { CHALLENGES_ON } from './core/challenges';
import { AdminPage } from './pages/Admin';
import { FamilyPage } from './pages/Family';
import { AssistantPage } from './pages/Assistant';
import { PlusPage, IrsPage, YearPage, WarrantiesPage, FreelancePage } from './pages/Premium';
import { useIsMobile } from './ui/useIsMobile';
import SetupWizard, { ONBOARDED_FLAG } from './pages/SetupWizard';
import { db, activateDatabaseFor, guestDataCount, moveGuestDataIntoCurrent, DB_CHANGED_EVENT, currentDbName, userDbName } from './db/app-db';
import { Ic, ICON } from './ui/fx';
import { refreshVariableDebts } from './core/euribor';
import { ensureDefaultCategories, addMissingCatalogCategories, materializeGoalAuto } from './core/finance';
import { todayISO } from './core/dates';
import { adoptGoalCategory } from './core/goalCategory';
import { loadSettings, setTheme, type AppSettings } from './core/settings';
import { useAuth } from './auth/AuthContext';
import { usePresence, useAnnouncement } from './core/presence';
import { getSupabase } from './auth/supabase';
import { applyServerPlan, setPlanOwner } from './core/plan';
import { applyPendingAvatar } from './core/avatar';
import { syncAll, startAutoSync, SYNC_DONE_EVENT, type SyncDone } from './sync/syncHub';
import { remoteDataCount } from './sync/supabase-sync';
import { mirrorSettings } from './core/settingsSync';
import { SETTINGS_EVENT } from './core/settings';
import { syncSalaryTransactions } from './core/salaryTx';
import { IS_DEMO, DEMO_FULL, seedDemo } from './demo/demo';
// LABORATÓRIO: protótipos só na preview (DEMO_FULL); nos instaladores esta rota não existe
const LabPage = DEMO_FULL ? lazy(() => import('./lab/LabPage')) : null;
import { migrateTransferExpenses, refreshDebtTerms } from './core/accounts';
import { askBeforeRecurringExpenses } from './core/finance';
import { sweepPending } from './core/recurringConfirm';
askBeforeRecurringExpenses(true); // despesas recorrentes: só entram depois de a pessoa confirmar que foram pagas
import { DemoGate } from './demo/DemoGate';
import { L } from './i18n/phrases';

export default function App() {
  const { t } = useTranslation();
  const auth = useAuth();
  const [settings, setSettings] = useState<AppSettings>(loadSettings());
  const isMobile = useIsMobile();
  usePresence(IS_DEMO ? undefined : auth.user?.id);
  const [adminLogin, setAdminLogin] = useState(false);
  useEffect(() => { const h = () => setAdminLogin(true); window.addEventListener(ADMIN_LOGIN_EVENT, h); return () => window.removeEventListener(ADMIN_LOGIN_EVENT, h); }, []);
  const ann = useAnnouncement();

  // Uma base de dados local por conta: ao entrar/sair de uma conta, a app muda para a base dessa conta
  // (ou para a base sem conta). Depois disso garante as categorias e só então mostra as páginas.
  const [dbName, setDbName] = useState<string | null>(null);
  const [mergeCount, setMergeCount] = useState(0); // dados feitos sem conta, à espera da decisão da pessoa
  const [merging, setMerging] = useState(false);
  const [mergeSure, setMergeSure] = useState(false); // segundo passo: confirmar que quer levar os dados
  const [mergeRemote, setMergeRemote] = useState(0); // registos que a conta onde entrou já tem (0 = conta vazia)
  const [mergeMail, setMergeMail] = useState(''); // só para a pré-visualização de teste
  const userId = auth.user?.id ?? null;

  const syncNowSilently = (uid: string) => {
    const sb = getSupabase();
    if (!sb || !loadSettings().country) return;
    syncAll(sb, uid).catch(() => {});
  };

  // Plano: com sessão iniciada, a subscrição guardada no servidor é que manda (ex.: mudada no painel admin).
  useEffect(() => {
    setPlanOwner(userId);
    const sb = getSupabase();
    if (!sb || !userId) return;
    sb.from('subscriptions').select('plan,status,current_period_end').eq('user_id', userId).maybeSingle()
      .then(({ data, error }) => { if (!error) applyServerPlan(data); }, () => {});
  }, [userId]);

  // Foto escolhida no registo (antes de haver sessão): envia-a no primeiro login.
  useEffect(() => {
    if (userId) applyPendingAvatar(getSupabase(), auth.user).catch(() => {});
  }, [userId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!auth.ready) return;
    let alive = true;
    (async () => {
      const r = await activateDatabaseFor(userId);
      await ensureDefaultCategories(db);
      await adoptGoalCategory(db).catch(() => {}); // "Metas" antiga (categoria própria) passa para o catálogo
      await addMissingCatalogCategories(db);
      await materializeGoalAuto(db, todayISO()).catch(() => 0); // metas que juntam sozinhas todos os meses
      await migrateTransferExpenses(db).catch(() => {});
      await refreshDebtTerms(db).catch(() => 0);
      void refreshVariableDebts(db, todayISO()); // Euribor das dívidas variáveis: sozinha, em segundo plano
      await sweepPending(db, todayISO()).catch(() => 0); // uma semana sem confirmação: entra como pendente // empréstimos com prazo: data final segue os atrasos // transferências antigas → regras atuais (dívida = despesa, poupança = transferência)
      if (IS_DEMO) await seedDemo(db, t('accounts.mainName')).catch(() => {});
      const cur = loadSettings();
      if (cur.country) await mirrorSettings(db, cur).catch(() => {});
      await syncSalaryTransactions(db).catch(() => {}); // salários -> transações de rendimento
      if (!alive) return;
      setDbName(r.name);
      if (!userId) { setMergeCount(0); return; }
      const pending = r.firstTime ? await guestDataCount() : 0;
      if (pending > 0) {
        const sb2 = getSupabase();
        const remote = sb2 ? await remoteDataCount(sb2, userId).catch(() => 0) : 0; // a conta já tem dados? então avisa e pergunta se junta
        if (!alive) return;
        setMergeRemote(remote); setMergeCount(pending); // pergunta antes de sincronizar
      }
      else syncNowSilently(userId);
    })().catch(() => setDbName(currentDbName()));
    return () => { alive = false; };
  }, [auth.ready, userId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Pré-visualização (Admin > Janelas): wallet:test-merge com {n, remote, email}
  useEffect(() => {
    const on = (e: Event) => { const d = (e as CustomEvent<{ n?: number; remote?: number; email?: string }>).detail ?? {}; setMergeRemote(d.remote ?? 0); setMergeMail(d.email ?? 'ana@exemplo.pt'); setMergeSure(false); setMergeCount(d.n ?? 12); };
    window.addEventListener('wallet:test-merge', on);
    return () => window.removeEventListener('wallet:test-merge', on);
  }, []);

  // Sincronização automática (de minuto a minuto, ao voltar à app e quando outro aparelho avisa).
  useEffect(() => {
    const sb = getSupabase();
    if (!sb || !userId || !dbName || mergeCount > 0) return;
    return startAutoSync(sb, userId, () => Boolean(loadSettings().country) && currentDbName() === userDbName(userId));
  }, [userId, dbName === null, mergeCount]); // eslint-disable-line react-hooks/exhaustive-deps

  // Depois de cada sincronização: aplica definições vindas de outro aparelho e, se chegaram dados novos,
  // recarrega as páginas (mas não a meio de escrever num campo; aí fica para a próxima).
  useEffect(() => {
    const on = (e: Event) => {
      const r = (e as CustomEvent<SyncDone>).detail;
      if (r.settings) setSettings(r.settings);
      const typing = document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement || document.activeElement instanceof HTMLSelectElement;
      const sheetOpen = Boolean(document.querySelector('.fx-backdrop, [role="dialog"]'));
      if (r.pulled > 0 && !typing && !sheetOpen) setDbName(currentDbName() + '#' + Date.now());
    };
    window.addEventListener(SYNC_DONE_EVENT, on);
    return () => window.removeEventListener(SYNC_DONE_EVENT, on);
  }, []);

  // Outra parte da app pode mudar de base (ex.: setup); acompanha para recarregar as páginas.
  useEffect(() => {
    const on = (e: Event) => setDbName((e as CustomEvent<string>).detail);
    window.addEventListener(DB_CHANGED_EVENT, on);
    return () => window.removeEventListener(DB_CHANGED_EVENT, on);
  }, []);

  async function decideMerge(bring: boolean) {
    if (mergeMail) { setMergeCount(0); setMergeSure(false); setMergeMail(''); return; } // pré-visualização: não mexe em dados
    setMerging(true);
    try {
      if (bring) await moveGuestDataIntoCurrent();
    } finally {
      setMerging(false);
      setMergeCount(0); setMergeSure(false);
      setDbName(currentDbName() + (bring ? '#merged' : '')); // recarrega as páginas com os dados novos
      if (userId) syncNowSilently(userId);
    }
  }

  // Cada mudança das definições (saveSettings) é copiada para a tabela sincronizada da base ativa.
  useEffect(() => {
    const onChange = (e: Event) => {
      const next = (e as CustomEvent<AppSettings>).detail;
      if (next?.country) mirrorSettings(db, next).catch(() => {});
    };
    window.addEventListener(SETTINGS_EVENT, onChange);
    return () => window.removeEventListener(SETTINGS_EVENT, onChange);
  }, []);

  // Cada página abre no topo (sem isto ficava a posição do scroll da página anterior).
  const { pathname } = useLocation();
  useEffect(() => { resetRoll(); }, [pathname]); // ao abrir uma página os números não rolam
  const [settingsOpen, setSettingsOpen] = useState(false);
  useEffect(() => {
    const open = () => setSettingsOpen(true);
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setSettingsOpen(false); };
    window.addEventListener('wallet:open-settings', open); window.addEventListener('keydown', key);
    return () => { window.removeEventListener('wallet:open-settings', open); window.removeEventListener('keydown', key); };
  }, []);
  useEffect(() => { setSettingsOpen(false); }, [pathname]);
  useEffect(() => { window.scrollTo({ top: 0, behavior: 'instant' }); document.querySelector('.app-main')?.scrollTo({ top: 0, behavior: 'instant' }); }, [pathname]);

  // o aviso "Está tudo pronto!" foi retirado: depois do setup fica só a animação de boas-vindas.
  useEffect(() => { if (settings.country) { try { sessionStorage.removeItem(ONBOARDED_FLAG); } catch { /* sem storage */ } } }, [settings.country]);

  if (!settings.country) {
    return (
      <>
        <SetupWizard onDone={(next) => { setTheme(next.theme); setSettings(next); }} />
        <UpdateNotice />
      </>
    );
  }

  if (!dbName) return <div className="app-shell" aria-busy="true" />;

  return (
    <div className="app-shell">
      <Rail />
      <main className="app-main" key={dbName}>
        {SIMPLE_UI && isMobile && !PC_MOBILE && <MobileTopBar />}
        <div className="pg-fade" key={pathname}>
        <Routes>
          <Route path="/" element={isMobile && !PC_MOBILE ? <SimpleHome /> : <PcOverview />} />
          <Route path="/resumo-ano" element={<SimpleOverview yearly />} />
          <Route path="/planeamento" element={<PlanningPage />} />
          <Route path="/grupos" element={<LoginGate icon="M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6M22 19v-1a4 4 0 0 0-3-3.9M16 4.1a3 3 0 0 1 0 5.8" title={L('Entra para usares os grupos')} text={L('Os grupos ficam guardados na tua conta, para os veres em todos os aparelhos e poderes dividir despesas com outras pessoas.')} perks={[L('Demora menos de um minuto'), L('Os teus dados ficam como estão')]}><Groups /></LoginGate>} />
          <Route path="/grupos/:id" element={<LoginGate icon="M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6M22 19v-1a4 4 0 0 0-3-3.9M16 4.1a3 3 0 0 1 0 5.8" title={L('Entra para usares os grupos')} text={L('Os grupos ficam guardados na tua conta, para os veres em todos os aparelhos e poderes dividir despesas com outras pessoas.')} perks={[L('Demora menos de um minuto'), L('Os teus dados ficam como estão')]}><Groups /></LoginGate>} />
          <Route path="/contas" element={SIMPLE_UI && isMobile ? <SimpleAccounts /> : <Accounts />} />
          <Route path="/contas-completo" element={<Accounts />} />
          <Route path="/visao-mensal" element={SIMPLE_UI && isMobile ? <SimpleOverview /> : <Overview />} />
          <Route path="/calendario" element={<Calendar />} />
          <Route path="/dia/:date" element={<DayDetail />} />
           <Route path="/dia/:date/:day" element={<DayDetail />} />
          <Route path="/transacoes" element={<Transactions />} />
          <Route path="/orcamentos" element={SIMPLE_UI && isMobile ? <SimpleLimits /> : <Budgets />} />
          <Route path="/orcamentos-completo" element={<Budgets />} />
          <Route path="/metas" element={SIMPLE_UI && isMobile ? <SimpleGoals /> : <Goals />} />
          {CHALLENGES_ON && <Route path="/desafios" element={<Suspense fallback={null}><Challenges /></Suspense>} />}
          <Route path="/salarios" element={<Salaries />} />
          <Route path="/categorias" element={<Categories />} />
          <Route path="/definicoes" element={<Settings />} />
          <Route path="/plus" element={<LoginGate icon="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z" title={L('Entra para veres os planos')} text={L('Os planos ficam ligados à tua conta, para os usares em todos os aparelhos.')} perks={[L('Demora menos de um minuto'), L('Os teus dados ficam como estão')]}><PlusPage /></LoginGate>} />
          <Route path="/ajuda" element={<HelpPage />} />
          <Route path="/admin" element={<AdminPage />} />
          <Route path="/irs" element={<IrsPage />} />
          <Route path="/subscricoes" element={<RecurringPage />} />
          <Route path="/ano" element={<YearPage />} />
          {LabPage && <Route path="/lab" element={<Suspense fallback={null}><LabPage /></Suspense>} />}
          <Route path="/garantias" element={<WarrantiesPage />} />
          <Route path="/independentes" element={<FreelancePage />} />
          <Route path="/casa" element={<LoginGate icon="M3 10 12 3l9 7M5 10v10h14V10M10 20v-6h4v6" title={L('Entra para partilhares a casa')} text={L('As despesas da casa são partilhadas com outras pessoas, por isso precisam da tua conta.')} perks={[L('Demora menos de um minuto'), L('Os teus dados ficam como estão')]}><FamilyPage /></LoginGate>} />
          <Route path="/assistente" element={<LoginGate icon="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8zM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z" title={L('Entra para usares o assistente')} text={L('O assistente com IA precisa da tua conta para responder às tuas perguntas sobre o teu dinheiro.')} perks={[L('Demora menos de um minuto'), L('Os teus dados ficam como estão')]}><AssistantPage /></LoginGate>} />
          <Route path="/dividir" element={<Navigate to="/grupos" replace />} />
        </Routes>
        </div>
        {/* PC: Definições numa janela a flutuar por cima da página aberta */}
        {PC_MOBILE && settingsOpen && (
          <div className="stm-backdrop" onClick={() => setSettingsOpen(false)}>
            <div className="stm" role="dialog" aria-modal="true" aria-label={L('Definições')} onClick={(e) => e.stopPropagation()}>
              <header className="bs-head stm-head"><button type="button" className="bs-back" onClick={() => setSettingsOpen(false)}><Ic d={ICON.left} size={18} />{L('Voltar')}</button><h2>{L('Definições')}</h2><span /></header>
              <Settings />
            </div>
          </div>
        )}
        {/* Painel do PC: botão sempre visível para adicionar transações */}
        {PC_MOBILE && pathname === '/' && <Link to="/transacoes?nova=1" className="pc-fab" aria-label={L('Nova transação')}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>{L('Nova transação')}</Link>}
      </main>
      <MobileNav />
      <TxFormHost key={'tx' + dbName} />
      <ImportHost key={'im' + dbName} />
      <NoteToasts key={'nt' + dbName} />
      <MonthEndPopup key={'me' + dbName} />
      <WelcomeSplash />
      <SavingsTipPopup />
      <AppStatusGate />
      {!IS_DEMO && <LoginWindow />}
      {!IS_DEMO && <Guide />}
      {!IS_DEMO && <Tour />}
      <PlanReturn />
      {!IS_DEMO && <AccountNudge />}
      <MobileTutorial enabled={isMobile && !PC_MOBILE} />
      {(!IS_DEMO || DEMO_FULL) && <UpdateNotice />}
      {!IS_DEMO && <SplitInvitePopup />}
      {(!IS_DEMO || DEMO_FULL) && <RecurringPopup key={'rp' + dbName} />}
      {!IS_DEMO && <DuplicateAccountsPopup />}
      {adminLogin && <AdminLogin onDone={() => { setAdminLogin(false); window.location.hash = '#/admin'; }} onCancel={() => setAdminLogin(false)} />}
      {ann && <div className={'ann-bar ' + ann.level} role="status"><span>{ann.message}</span><button type="button" onClick={ann.close} aria-label={L('Fechar')}>✕</button></div>}
      {IS_DEMO && !DEMO_FULL && <DemoGate />}
      {mergeCount > 0 && (
        <div className="spi-back md-back" onMouseDown={(e) => { if (e.target === e.currentTarget && !merging) decideMerge(false); }}>
          <div className="spi-card md-card" role="dialog" aria-modal="true" aria-labelledby="md-title">
            {/* aparelho -> conta: os registos "viajam" para a nuvem */}
            <div className="md-art" aria-hidden="true">
              <span className="md-dev"><Ic d="M7 3h10v18H7zM11 18h2" size={26} /></span>
              <span className="md-path"><i /><i /><i /></span>
              <span className="md-cloud"><Ic d="M7 18a4 4 0 0 1-.6-7.96A6 6 0 0 1 18 9a4.5 4.5 0 0 1 0 9z" size={28} /></span>
            </div>
            {mergeSure ? <div className="md-sure" key="sure">
              <h2 id="md-title">{L('Tens a certeza?')}</h2>
              <p className="md-text">{L('Os {n} registos deste aparelho vão passar para a conta').replace('{n}', String(mergeCount))} <b>{auth.user?.email ?? ''}</b>.</p>
              <ul className="md-what">
                <li style={{ '--i': 0 } as CSSProperties}><span className="md-ic ok"><Ic d="M21 12a9 9 0 1 1-3-6.7M21 4v5h-5" size={17} /></span><span>{L('Juntam-se aos dados que já tens nesta conta e sincronizam em todos os aparelhos onde entrares.')}</span></li>
                <li style={{ '--i': 1 } as CSSProperties}><span className="md-ic warn"><Ic d="M7 3h10v18H7zM11 18h2" size={17} /></span><span>{L('Deixam de aparecer quando usares a app sem conta neste aparelho.')}</span></li>
                <li style={{ '--i': 2 } as CSSProperties}><span className="md-ic no"><Ic d="M12 8v5M12 16h.01M12 3l9 16H3z" size={17} /></span><span>{L('Não dá para desfazer: depois de passarem para a conta, ficam lá.')}</span></li>
              </ul>
              <div className="md-btns">
                <button type="button" className="md-back-btn" disabled={merging} onClick={() => setMergeSure(false)}><Ic d="M15 6l-6 6 6 6" size={17} />{L('Voltar')}</button>
                <button type="button" className="md-yes" disabled={merging} onClick={() => decideMerge(true)} data-testid="merge-confirm">{merging ? <span className="md-spin" /> : <Ic d="M20 6 9 17l-5-5" size={17} />}{L('Sim, levar os dados')}</button>
              </div>
            </div> : <>
            <h2 id="md-title">{mergeRemote > 0 ? L('Esta conta já tem dados') : L('Queres manter e sincronizar os teus dados?')}</h2>
            {mergeRemote > 0 && <div className="md-acct" role="status">
              <span className="md-acct-ic" aria-hidden="true"><Ic d="M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6M17 11l2 2 4-4" size={18} /></span>
              <span><small>{L('A conta com que entraste')}</small><b>{auth.user?.email ?? mergeMail}</b><em>{L('já tem {n} registos guardados.').replace('{n}', String(mergeRemote))}</em></span>
            </div>}
            <p className="md-text">{mergeRemote > 0 ? L('Neste aparelho tens {n} registos feitos sem conta. Queres juntá-los aos da conta?').replace('{n}', String(mergeCount)) : <>{L('Encontrámos {n} registos feitos sem conta neste aparelho.').replace('{n}', String(mergeCount))}<br /><b>{auth.user?.email ?? mergeMail}</b></>}</p>
            <div className="md-opts">
              <button type="button" className="md-opt main" disabled={merging} onClick={() => setMergeSure(true)} data-testid="merge-yes" style={{ '--i': 0 } as CSSProperties}>
                <span className="md-ic"><Ic d="M21 12a9 9 0 1 1-3-6.7M21 4v5h-5" size={20} /></span>
                <span className="md-txt"><b>{mergeRemote > 0 ? L('Juntar com os dados da conta') : L('Manter e sincronizar')}</b><small>{mergeRemote > 0 ? L('Ficam todos juntos e sincronizam em todos os aparelhos.') : L('Ficam na tua conta e sincronizam em todos os aparelhos.')}</small></span>
                <span className="md-go"><Ic d="M5 12h14M13 6l6 6-6 6" size={18} /></span>
              </button>
              <button type="button" className="md-opt" disabled={merging} onClick={() => decideMerge(false)} data-testid="merge-no" style={{ '--i': 1 } as CSSProperties}>
                <span className="md-ic"><Ic d="M7 3h10v18H7zM11 18h2" size={20} /></span>
                <span className="md-txt"><b>{mergeRemote > 0 ? L('Não juntar') : L('Começar sem dados')}</b><small>{mergeRemote > 0 ? L('Ficam só neste aparelho. A conta mantém os dados que já tem.') : L('A conta começa vazia. Os dados ficam só neste aparelho, para quando usares a app sem conta.')}</small></span>
                <span className="md-go"><Ic d="M5 12h14M13 6l6 6-6 6" size={18} /></span>
              </button>
            </div>
            {merging && <p className="md-busy"><span className="md-spin" />{L('A mover os teus dados…')}</p>}
            </>}
            <p className="md-note"><Ic d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" size={13} />{L('Os dados de uma conta nunca passam para outra.')}</p>
          </div>
        </div>
      )}
    </div>
  );
}
