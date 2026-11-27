// LABORATÓRIO (só na preview de desenvolvimento): protótipos para veres e decidires antes de entrarem na app.
// Não entra nos instaladores (a rota só existe com DEMO_FULL). Para descartar: apagar a pasta src/lab e a rota em App.tsx.
import './lab.css';
import { Challenges2 } from './Challenges2';
import { FutureCalendar } from './FutureCalendar';
import { EmergencyFund } from './EmergencyFund';
import { DayByDay, HomeShortcut } from './DayByDay';
import { Duplicates } from './Duplicates';
import { CatRules } from './CatRules';
import { TxTools } from './TxTools';
import { MonthReview } from './MonthReview';
import { L } from '../i18n/phrases';

const T = L;
export default function LabPage() {
  return (
    <div className="fx-page lab-page">
      <header className="lab-head"><span>🧪</span><div><h1>{T('Laboratório')}</h1><small>{T('Protótipos para experimentares. Nada disto está na app até dizeres que sim.')}</small></div></header>
      <h2 className="lab-h2">1 · {T('Planeamento: Dia | Semana | Mês')}</h2>
      <DayByDay />
      <h2 className="lab-h2">1b · {T('Atalho na página inicial (opcional)')}</h2>
      <HomeShortcut />
      <h2 className="lab-h2">2 · {T('Desafios 2.0')}</h2>
      <Challenges2 />
      <h2 className="lab-h2">3 · {T('Calendário com o futuro')}</h2>
      <FutureCalendar />
      <h2 className="lab-h2">4 · {T('Fundo de emergência')}</h2>
      <EmergencyFund />
      <h2 className="lab-h2">6 · {T('Repetidos e reconciliação')}</h2>
      <Duplicates />
      <h2 className="lab-h2">7 · {T('Categorias automáticas')}</h2>
      <CatRules />
      <h2 className="lab-h2">8 · {T('Filtros, escolher vários e Anular')}</h2>
      <TxTools />
      <h2 className="lab-h2">9 · {T('Revisão do mês')}</h2>
      <MonthReview />
    </div>
  );
}
