// Pré-visualização (só desenvolvimento) de todos os estados vazios animados: npx vite → /preview-empty.html
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import '../src/ui/theme.css';
import '../src/ui/finity.css';
import '../src/ui/mobile.css';
import '../src/ui/pc-mobile.css';
import '../src/ui/empty-states.css';
import '../src/ui/import-nudge.css';
import '../src/ui/forecast-empty.css';
import '../src/ui/notif-clean.css';
import { loadSettings, setTheme } from '../src/core/settings';
import { EmptyScene } from '../src/ui/EmptyScene';
import { EI } from '../src/ui/emptyIcons';
import { LatestEmpty, ChartEmpty, CalEmpty } from '../src/ui/EmptyNudge';
import { LeftFill, SalaryNudge, SpentCalm } from '../src/ui/MetricEmpty';
import { ForecastEmpty } from '../src/ui/ForecastEmpty';

setTheme(loadSettings().theme);
const go = () => undefined;
const A = (label: string) => ({ label, onClick: go });
// ?w=330&h=300 testa um widget do PC com esse tamanho (container query); ?m=1 testa um cartão de telemóvel (altura livre)
const q = new URLSearchParams(location.search), W = Number(q.get('w') || 330), H = Number(q.get('h') || 300), MOB = q.get('m') === '1';
const Card = ({ name, children }: { name: string; children: ReactNode }) => (
  <div style={{ width: W }}><div style={{ font: '700 11px sans-serif', opacity: .55, margin: '0 0 6px 4px', textTransform: 'uppercase', letterSpacing: 1 }}>{name}</div>
    {MOB ? <section className="mv-card" style={{ margin: 0 }}>{children}</section>
      : <div className="pco-cell" style={{ width: W, height: H }}><section className="mv-card">{children}</section></div>}</div>
);
const amber = 'var(--amber, #ffb02e)', pos = 'var(--pos, #5ee0a0)';

createRoot(document.getElementById('root')!).render(
  <MemoryRouter>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 22, padding: 24, alignItems: 'flex-start', background: 'var(--bg)', minHeight: '100vh', color: 'var(--text)' }}>
      <Card name="Contas"><EmptyScene icon={EI.wallet} around={[EI.card, EI.bank, EI.coins]} title="Onde está o teu dinheiro?" text="Junta as tuas contas e vê o saldo de cada uma." action={A('Criar conta')} /></Card>
      <Card name="Limites"><EmptyScene icon={EI.gauge} around={[EI.cart, EI.food, EI.car]} color={amber} title="Sem limites este mês" text="Põe um teto numa categoria." action={A('Novo limite')} /></Card>
      <Card name="Poupanças e dívidas"><EmptyScene icon={EI.piggy} around={[EI.flag, EI.home, EI.coins]} color={pos} title="Poupanças e dívidas à vista" text="Cria uma conta para a acompanhares aqui." action={A('Nova poupança')} /></Card>
      <Card name="Conta removida"><EmptyScene icon={EI.search} around={[EI.piggy, EI.bank, EI.card]} title="Esta conta já não existe." text="Podes tirar este widget em Personalizar." /></Card>
      <Card name="Hoje podes gastar"><EmptyScene icon={EI.sun} around={[EI.cup, EI.cart, EI.cal]} color={amber} title="Quanto podes gastar hoje?" text="Regista o teu rendimento." /></Card>
      <Card name="Próximos pagamentos"><EmptyScene icon={EI.cal} around={[EI.repeat, EI.bell, EI.check]} title="Caminho livre" text="Nada marcado para os próximos 30 dias." action={A('Recorrentes')} /></Card>
      <Card name="Fundo de emergência"><EmptyScene icon={EI.shield} around={[EI.heart, EI.tool, EI.home]} color="#7cc4ff" title="A tua almofada de segurança" text="Calculamos com o histórico de despesas." action={A('Criar fundo')} /></Card>
      <Card name="Compras simuladas"><EmptyScene icon={EI.bag} around={[EI.phone, EI.plane, EI.gift]} color="#b79cff" title="Cabe no teu mês?" text="Simula no Planeamento." action={A('Simular compra')} /></Card>
      <Card name="Grupos (sem sessão)"><EmptyScene icon={EI.receipt} around={[EI.person, EI.person, EI.person]} title="Dividam as despesas juntos" text="Entra para criares grupos." action={A('Iniciar sessão')} second={A('Criar conta grátis')} /></Card>
      <Card name="Grupos"><EmptyScene icon={EI.layers} around={[EI.plane, EI.tool, EI.gift]} color="#7cc4ff" title="Contas a meias, sem confusões" text="Junta despesas de uma coisa só." action={A('Novo grupo')} /></Card>
      <Card name="Metas"><EmptyScene icon={EI.target} around={[EI.plane, EI.car, EI.star]} color="#ffd666" title="Qual é o teu próximo objetivo?" text="Define um objetivo." action={A('Criar meta')} /></Card>
      <Card name="Barras (Income vs Spending)"><EmptyScene icon={EI.bars} around={[EI.up, EI.down, EI.cal]} color="#7cc4ff" title="Ainda sem barras para comparar" text="Rendimentos e despesas lado a lado." /></Card>
      <Card name="Calendário"><CalEmpty /></Card>
      <Card name="Despesas (Spending)"><ChartEmpty kind="expense" /></Card>
      <Card name="Rendimentos (Income)"><ChartEmpty kind="income" /></Card>
      <Card name="Últimos movimentos"><LatestEmpty /></Card>
      <Card name="Previsão da meta"><ForecastEmpty has={false} onAdd={go} /></Card>
      <Card name="Caixas: Rendimento / Gastos / Sobra"><div style={{ display: 'grid', gap: 22, padding: 12 }}><div className="pco-metric"><div className="pco-vrow"><SalaryNudge /></div></div><SpentCalm /><LeftFill /></div></Card>
    </div>
  </MemoryRouter>,
);
