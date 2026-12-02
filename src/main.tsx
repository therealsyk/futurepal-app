import React from 'react';
import ReactDOM from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import ptPT from './i18n/pt-PT.json';
import ptBR from './i18n/pt-BR.json';
import en from './i18n/en.json';
import es from './i18n/es.json';
import fr from './i18n/fr.json';
import App from './App';
import { AuthProvider } from './auth/AuthContext';
import './ui/theme.css';
import './ui/finity.css';
import './ui/mobile.css';
import './ui/pc-mobile.css';
import './ui/debtboost.css';
import './ui/plan-day.css'; // Planeamento › Dia e Semana // depois das outras: as regras novas (dbx-, gtip, rst, nac-sec...) ganham às antigas
import './ui/apk-tx.css';
import './ui/apk-fit.css';
import './ui/apk-import.css';
import './ui/apk-debt.css';
import './ui/apk-goals.css';
import './ui/goal-sugg.css';
import './ui/lim-sugg.css';
import './ui/notif-compact.css';
import './ui/notif-clean.css';
import './ui/notif-center.css';
import './ui/apk-edit.css';
import './ui/rate-card.css';
import './ui/aura-buttons.css'; // efeito "aura" igual em todos os botões principais
import './ui/overlays.css'; // mesmo fundo desfocado em todas as janelas
import './ui/tx-extras.css';
import './ui/goals-done.css';
import './ui/plan-week.css';
import './ui/apk-polish.css'; // etiqueta Automática, caixa Feito!, separador Sem conta e repetidos expansíveis
import './ui/apply-past.css';
import './ui/tour.css';
import './ui/no-account.css';
import './ui/forecast-empty.css';
import './ui/pc-fixes.css';
import './ui/cat-rules-ui.css';
import './ui/apk-sizes.css'; // visita guiada em missões
import './ui/empty-states.css';
import './ui/widget-menu.css';
import './ui/import-nudge.css'; // estados vazios animados
import './ui/apk-r12-a.css';
import './ui/apk-r12-b.css';
import './ui/apk-r12-c.css';
import { loadSettings, setTheme } from './core/settings';
import { prepareDemo } from './demo/demo';
import { setupAndroidBack } from './core/androidBack';
import { setupMockSplit } from './dev/mockSplit';

setupMockSplit(import.meta.env.VITE_SUPABASE_URL || ''); // só em desenvolvimento e só se ligado (preview)

setupAndroidBack();
prepareDemo(); // modo demonstração do website: língua, setup feito, sem tutorial
const settings = loadSettings();

i18n.use(initReactI18next).init({
  resources: {
    'pt-PT': { translation: ptPT },
    'pt-BR': { translation: ptBR },
    en: { translation: en },
    es: { translation: es },
    fr: { translation: fr },
  },
  lng: settings.language,
  // Textos novos ainda só em PT/EN: es e fr caem para inglês, o resto para português.
  fallbackLng: { es: ['en'], fr: ['en'], default: ['pt-PT'] },
  interpolation: { escapeValue: false },
});

// a página diz em que língua está (leitores de ecrã, corretor e tradutor do navegador)
document.documentElement.lang = settings.language;
i18n.on('languageChanged', (l) => { document.documentElement.lang = l; });

// App de Windows: barra do título própria (arrastar a janela) por baixo dos botões do sistema
if ((window as unknown as { __electronBridge?: unknown }).__electronBridge) {
  document.documentElement.classList.add('is-electron');
  const bar = document.createElement('div');
  bar.className = 'win-titlebar';
  bar.innerHTML = '<span>MyFuturePal</span>';
  document.body.prepend(bar);
}
setTheme(settings.theme);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <HashRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </HashRouter>
  </React.StrictMode>
);

// Arrastar um link/imagem mostrava o endereço interno da app: só se arrastam textos selecionados e campos.
document.addEventListener('dragstart', (e) => { const el = e.target as HTMLElement | null; if (el && el.closest && el.closest('a, img, button, [role="button"], [role="tab"]')) e.preventDefault(); });
