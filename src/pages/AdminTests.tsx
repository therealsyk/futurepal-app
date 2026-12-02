// Painel de admin > Testes: gera uma pessoa fictícia com um perfil, nesta app, para testar ecrãs e cálculos.
import { useState, type CSSProperties } from 'react';
import { db } from '../db/app-db';
import { generateScenario, type Scenario } from '../core/testData';
import { appConfirm } from '../ui/confirm';
import { loadSettings } from '../core/settings';
import { Ic } from '../ui/fx';
import { L } from '../i18n/phrases';
import { TUTORIAL_EVENT } from '../ui/MobileTutorial';
import { saveSettings } from '../core/settings';
import { resetTips } from '../core/onboarding';
import { beginTourAfterSetup } from '../ui/Tour';
import { openLogin } from '../ui/LoginWindow';
import { openImport } from '../ui/ImportHost';
const A = L; // painel de admin: textos só em português (como o resto do painel)

const ev = (name: string, detail?: unknown) => window.dispatchEvent(new CustomEvent(name, { detail }));
const toast = (kind: string, text: string, to = '/') => ev('wallet:test-toast', { id: 'test-' + kind + '-' + Date.now(), kind, text, to });
const today = () => new Date().toISOString().slice(0, 10);
/** Alerta do Planeamento (sino/toast): ícone, cor e duração dependem do tipo e da prioridade. */
const alertToast = (kind: string, id: string, priority: 1 | 2 | 3, text: string, p: Record<string, unknown>, to = '/') => ev('wallet:test-toast', { id: 'test-' + id + '-' + Date.now(), kind: 'alert', text, to, alert: { id: id + ':test', kind, priority, date: today(), to, p } });
const ask = (id: string, text: string, extra: Record<string, unknown>) => ev('wallet:test-toast', { id: 'test-' + id + '-' + Date.now(), kind: 'ask', to: '/', text, ...extra });
const GENERIC = 'M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM12 8v4l3 2';
/** Popups e avisos que só aparecem em certos momentos: aqui abrem quando quiseres. */
const POPS: Array<{ title: string; text: string; color: string; icon: string; go: () => void }> = [
  { title: 'Novo mês', text: 'Aviso de cima no início do mês', color: '#2dd4bf', icon: 'M5 5h14v15H5zM5 10h14M8 3v4M16 3v4', go: () => toast('plan', A('Novo mês! Já podes planear dezembro: vê se as tuas despesas e metas cabem.'), '/planeamento') },
  { title: 'Alerta de limite', text: 'Gastos perto do limite', color: '#fbbf24', icon: 'M12 8v5M12 16h.01M12 3l9 16H3z', go: () => toast('sub', A('Já gastaste 90% do limite de Supermercado este mês.'), '/limites') },
  { title: 'Pagamento recorrente', text: 'Lembrete de uma subscrição', color: '#a78bfa', icon: 'M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM12 7v5l3 2', go: () => toast('sub', A('O Spotify (10,99 €) sai hoje da tua conta.'), '/recorrentes') },
  { title: 'Garantia a acabar', text: 'Aviso de garantia', color: '#38bdf8', icon: 'M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z', go: () => toast('warranty', A('A garantia do Portátil acaba daqui a 15 dias.'), '/transacoes') },
  { title: 'Juntar dados: conta vazia', text: 'Entrou numa conta sem dados e tem registos no aparelho', color: '#38bdf8', icon: 'M21 12a9 9 0 1 1-3-6.7M21 4v5h-5', go: () => ev('wallet:test-merge', { n: 12, remote: 0 }) },
  { title: 'Juntar dados: conta com dados', text: 'A conta onde entrou já tem registos: avisa e pergunta se junta', color: '#fb923c', icon: 'M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6', go: () => ev('wallet:test-merge', { n: 12, remote: 47 }) },
  { title: 'Pagamento que se repete', text: 'Pergunta se queres adicionar aos recorrentes', color: '#2dd4bf', icon: 'M17 2l4 4-4 4M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v1a4 4 0 0 1-4 4H3', go: () => ev('wallet:test-recpop') },
  { title: 'Há uma atualização', text: 'Versão nova disponível', color: '#34d399', icon: 'M12 3v12M7 10l5 5 5-5M5 21h14', go: () => ev('wallet:test-update', false) },
  { title: 'Atualização obrigatória', text: 'Versão mínima', color: '#f87171', icon: 'M12 8v5M12 16h.01M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18z', go: () => ev('wallet:test-update', true) },
  { title: 'Dica de poupança', text: 'Depois de criar uma poupança', color: '#fbbf24', icon: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z', go: () => ev('wallet:savings-tip', 'account') },
  { title: 'Dica da meta', text: 'Depois de criar uma meta', color: '#fb923c', icon: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z', go: () => ev('wallet:savings-tip', 'goal') },
  { title: 'Manutenção', text: 'Ecrã de manutenção (só neste aparelho)', color: '#fbbf24', icon: 'M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z', go: () => ev('wallet:test-status', 'maintenance') },
  { title: 'Projeto a terminar', text: 'Aviso de fim com exportação', color: '#fb923c', icon: 'M12 3v9M18.4 6.6a9 9 0 1 1-12.8 0', go: () => ev('wallet:test-status', 'closing') },
  { title: 'Revisão do mês', text: 'O resumo do mês passado, em qualquer dia (não conta como já mostrada)', color: '#2dd4bf', icon: 'M4 21V4M4 4h13l-2 4 2 4H4', go: () => ev('wallet:test-monthend') },
  { title: 'Alerta: saldo negativo', text: 'Previsão de saldo a ficar abaixo de zero (urgente)', color: '#f87171', icon: 'M12 8v5M12 16h.01M12 3l9 16H3z', go: () => alertToast('lowBalance', 'low', 1, A('Previsão: o saldo pode ficar em -23,00 € a 28 dez.'), { cents: -2300, date: today(), forecast: true }, '/planeamento') },
  { title: 'Alerta: limite ultrapassado', text: 'Passaste o limite de uma categoria', color: '#fbbf24', icon: 'M12 3a9 9 0 1 0 9 9h-9zM15 3.5V9h5.5A9 9 0 0 0 15 3.5z', go: () => alertToast('budget', 'budget', 1, A('Passaste o limite de Supermercado: já vais em 112%. Tenta não gastar mais nesta categoria este mês.'), { name: 'Supermercado', ratio: 1.12, tier: 100 }, '/orcamentos') },
  { title: 'Alerta: meta concluída', text: 'Parabéns por uma meta atingida', color: '#34d399', icon: 'M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM12 16a4 4 0 1 1 0-8', go: () => alertToast('goal', 'goalDone', 3, A('Meta concluída: Viagem ao Japão 🎉'), { name: 'Viagem ao Japão' }, '/metas') },
  { title: 'Alerta: dívida concluída', text: 'Parabéns por uma dívida paga', color: '#a78bfa', icon: 'M3 10l9-6 9 6M5 10v9h14v-9', go: () => alertToast('debt', 'debtDone', 3, A('Dívida concluída: Cartão de crédito 🎉'), { name: 'Cartão de crédito' }, '/contas') },
  { title: 'Alerta: despesa anual', text: 'Seguro, IUC… a aproximar-se', color: '#38bdf8', icon: 'M5 5h14v15H5zM5 10h14M8 3v4M16 3v4M12 14v3', go: () => alertToast('annual', 'annual', 2, A('Despesa anual: Seguro do carro (312,00 €) em 30 dias.'), { name: 'Seguro do carro', cents: 31200, days: 30 }, '/recorrentes') },
  { title: 'Aviso: IRS', text: 'Só aparece em janeiro e fevereiro', color: '#fbbf24', icon: 'M7 3h10v18l-5-3-5 3zM10 8h4M10 12h4', go: () => toast('tax', A('Já podes validar as faturas do IRS no e-Fatura. O prazo é 25 de fevereiro.'), '/irs') },
  { title: 'Aviso: possíveis repetidos', text: 'Movimentos que parecem duplicados', color: '#fb923c', icon: 'M8 4h10v12H8zM4 8v12h10', go: () => toast('dup', A('Encontrámos 3 possíveis movimentos repetidos. Toca para rever.'), '/transacoes?rever=1') },
  { title: 'Aviso: desafio', text: 'Lembrete de um desafio de poupança', color: '#2dd4bf', icon: 'M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z', go: () => toast('challenge', A('🏁 Último dia do desafio "Sem takeaway": estás a 1 dia de ganhar!'), '/desafios') },
  { title: 'Pergunta: fundo de emergência', text: 'Sugestão de criar a reserva', color: '#fbbf24', icon: 'M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z', go: () => ask('ef', A('Cria o teu fundo de emergência'), { to: '/contas?tab=emergency&novo=sugerido', amount: 'Ideal: 2670,00 €', when: 'Ainda sem reserva', sub: A('Uma reserva para imprevistos: 3 meses das tuas despesas essenciais, guardados à parte.'), boost: { no: 'boost-no:test-ef', icon: '🛡️', yes: A('Criar o meu fundo'), noLabel: A('Não quero') } }) },
  { title: 'Pergunta: acabar dívida mais cedo', text: 'Sugestão de pagar um pouco mais por mês', color: '#a78bfa', icon: 'M3 10l9-6 9 6M5 10v9h14v-9', go: () => ask('boost', A('Queres acabar o Cartão de crédito mais cedo?'), { to: '/contas?tab=debt', amount: '+50 €/mês', when: '2 anos mais cedo', sub: A('Com um pouco mais por mês, acabas de pagar antes e poupas em juros.'), boost: { no: 'boost-no:test-debt' } }) },
  { title: 'Pergunta: acelerar uma meta', text: 'Sugestão de juntar mais por mês', color: '#34d399', icon: 'M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM12 16a4 4 0 1 1 0-8', go: () => ask('boostg', A('Queres chegar à meta mais cedo?'), { to: '/metas', amount: '+40 €/mês', when: '6 meses mais cedo', sub: A('Tens folga este mês para juntar um pouco mais.'), boost: { no: 'boost-no:test-goal', goal: true } }) },
  { title: 'Boas-vindas', text: 'O ecrã "Bem-vindo ao MyFuturePal" do fim do setup', color: '#2dd4bf', icon: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z', go: () => ev('wallet:welcome') },
  { title: 'Janela de login', text: 'Entrar (para ver só tens de ter sessão terminada)', color: '#38bdf8', icon: 'M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3', go: () => openLogin('signin') },
  { title: 'Janela de criar conta', text: 'Criar conta grátis', color: '#38bdf8', icon: 'M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6M19 8v6M22 11h-6', go: () => openLogin('signup') },
  { title: 'Importar extrato', text: 'Sem sessão mostra só o pedido de login', color: '#fb923c', icon: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5', go: () => openImport() },
  { title: 'App terminada', text: 'Ecrã "O MyFuturePal terminou"', color: '#f87171', icon: 'M12 3v9M18.4 6.6a9 9 0 1 1-12.8 0', go: () => ev('wallet:test-status', 'closed') },
  { title: 'Confirmação', text: 'A janela de confirmar (apagar, etc.)', color: '#94a3b8', icon: GENERIC, go: () => { appConfirm(A('Isto é só um teste da janela de confirmação.'), { ok: A('Ok'), danger: true }).catch(() => {}); } },
  { title: 'Guia passo a passo', text: 'Recomeça o guia da 1.ª conta e da 1.ª despesa', color: '#2dd4bf', icon: 'M9 18l6-6-6-6', go: () => { resetTips(); beginTourAfterSetup(); } },
  { title: 'Tutorial', text: 'O tutorial do telemóvel', color: '#94a3b8', icon: 'M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20zM9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01', go: () => ev(TUTORIAL_EVENT) },
];

const OPTS: Array<{ id: Scenario; color: string; icon: string; title: string; text: string; tests: string[] }> = [
  { id: 'calm', color: '#34d399', icon: 'M20 6 9 17l-5-5', title: 'Tudo em ordem', text: 'Bom salário, gastos controlados, poupanças a crescer e metas a tempo.', tests: ['Tudo verde', 'Simulador com folga', 'Metas a tempo'] },
  { id: 'broke', color: '#f87171', icon: 'M12 8v5M12 16h.01M12 3l9 16H3z', title: 'Gasta mais do que ganha', text: 'Salário baixo, compras por impulso e dívidas caras. O dinheiro não chega para pagar mais.', tests: ['Avisos vermelhos', 'Sem saldo para abater', 'Simulador sem sugestões'] },
  { id: 'goals', color: '#fbbf24', icon: 'M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8z', title: 'Metas fora de alcance', text: 'Rendimento médio e metas grandes com prazos curtos: não vai chegar a tempo.', tests: ['Metas atrasadas', 'Previsões depois do prazo', 'Poupança apertada'] },
  { id: 'debts', color: '#a78bfa', icon: 'M3 10 12 4l9 6M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18', title: 'Muitas dívidas', text: 'Casa, carro, cartão e um empréstimo de família, com prestações a sair todos os meses.', tests: ['Página de dívidas cheia', 'Juros altos e sem juros', 'Recorrentes de prestações'] },
  { id: 'irregular', color: '#38bdf8', icon: 'M3 12h4l3-8 4 16 3-8h4', title: 'Rendimento irregular', text: 'Freelancer sem salário fixo: há meses muito bons e outros muito fracos.', tests: ['Médias e meses fracos', 'Só rendimentos extra', 'Orçamentos'] },
  { id: 'saver', color: '#2dd4bf', icon: 'M19 7h-1V5a3 3 0 0 0-6 0v2H5v13h14zM14 5a1 1 0 0 1 2 0v2h-2z', title: 'Poupador', text: 'Gasta pouco e poupa muito há 6 meses: metas quase cumpridas e reservas grandes.', tests: ['Metas quase concluídas', 'Património alto', 'Histórico longo'] },
  { id: 'fresh', color: '#94a3b8', icon: 'M12 5v14M5 12h14', title: 'Acabou de começar', text: 'Só este mês, poucas despesas, sem poupanças nem dívidas.', tests: ['Ecrãs vazios', 'Simulador sem histórico', 'Primeiros passos'] },
];
const STEPS: Array<[string, string]> = [['wipe', 'A limpar os dados atuais'], ['spend', 'A criar meses de despesas e salários'], ['accounts', 'A criar poupanças e dívidas'], ['goals', 'A criar metas e recorrentes'], ['sync', 'A acabar e sincronizar']];

export function AdminTests() {
  const [sel, setSel] = useState<Scenario | null>(null), [step, setStep] = useState(''), [done, setDone] = useState<Scenario | null>(null), [err, setErr] = useState('');
  const busy = !!step && step !== 'end';
  const run = async (id: Scenario) => {
    if (busy) return;
    const o = OPTS.find((x) => x.id === id)!;
    if (!(await appConfirm(fill(A('Gerar o perfil "{p}"? Os dados atuais desta app são apagados e substituídos por dados fictícios.'), o.title), { ok: A('Gerar'), danger: true }))) return;
    setSel(id); setDone(null); setErr('');
    try {
      await generateScenario(db, id, A('Principal'), loadSettings().currency || 'EUR', (s) => setStep(s));
      setStep('end'); setDone(id);
      window.dispatchEvent(new Event('wallet:data-changed'));
    } catch (e) { setErr(String((e as Error)?.message || e)); setStep(''); }
  };
  const idx = STEPS.findIndex(([k]) => k === step);
  return (
    <section className="ad-card tst">
      <header className="tst-head"><span className="tst-hic"><Ic d="M9 3h6M10 3v6L4.5 18.5A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.5-2.5L14 9V3" size={20} /></span>
        <div><h3>{A('Gerar dados de teste')}</h3><small>{A('Escolhe um perfil e a app enche-se com uma pessoa fictícia. Cada vez sai diferente. Só mexe nos dados desta app.')}</small></div></header>
      <div className="tst-grid">{OPTS.map((o, i) => (
        <button key={o.id} type="button" disabled={busy} className={'tst-opt' + (sel === o.id ? ' on' : '') + (done === o.id ? ' ok' : '')} style={{ '--c': o.color, '--i': i } as CSSProperties} onClick={() => { run(o.id).catch(() => {}); }}>
          <span className="tst-ic"><Ic d={o.icon} size={20} /></span>
          <b>{L(o.title)}</b><small>{L(o.text)}</small>
          <span className="tst-tags">{o.tests.map((t) => <i key={t}>{L(t)}</i>)}</span>
          <span className="tst-go">{done === o.id ? <><Ic d="M20 6 9 17l-5-5" size={14} />{A('Gerado')}</> : sel === o.id && busy ? A('A gerar…') : <>{A('Gerar')}<Ic d="M5 12h14M13 6l6 6-6 6" size={14} /></>}</span>
        </button>
      ))}</div>
      {(busy || done) && <div className="tst-prog" aria-live="polite">
        {STEPS.map(([k, t], i) => <p key={k} className={step === 'end' || i < idx ? 'done' : i === idx ? 'now' : ''} style={{ '--i': i } as CSSProperties}><span>{step === 'end' || i < idx ? <Ic d="M20 6 9 17l-5-5" size={12} /> : <i />}</span>{L(t)}</p>)}
        {done && <a className="tst-see" href="#/">{A('Ver na app')}<Ic d="M5 12h14M13 6l6 6-6 6" size={15} /></a>}
      </div>}
      {err && <p className="fx-error">{err}</p>}
      <header className="tst-head tst-head2"><span className="tst-hic"><Ic d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0" size={20} /></span>
        <div><h3>{A('Popups e avisos')}</h3><small>{A('Abre já os avisos que só aparecem em certos momentos. Não mudam nenhum dado.')}</small></div></header>
      <div className="tst-pops">{POPS.map((o, i) => (
        <button key={o.title} type="button" className="tst-pop" style={{ '--c': o.color, '--i': i } as CSSProperties} onClick={(e) => { o.go(); const b = e.currentTarget; b.classList.remove('hit'); void b.offsetWidth; b.classList.add('hit'); }}>
          <span className="tst-ic"><Ic d={o.icon} size={17} /></span><span><b>{L(o.title)}</b><small>{L(o.text)}</small></span><Ic d="M5 12h14M13 6l6 6-6 6" size={14} />
        </button>
      ))}</div>
      <header className="tst-head tst-head2"><span className="tst-hic"><Ic d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z" size={20} /></span>
        <div><h3>{A('Ferramentas de teste')}</h3><small>{A('Repete o setup, repõe os avisos já vistos ou começa de zero. Só mexe nos dados desta app.')}</small></div></header>
      <div className="tst-pops">{TOOLS.map((o, i) => (
        <button key={o.title} type="button" className="tst-pop" style={{ '--c': o.color, '--i': i } as CSSProperties} onClick={async (e) => {
          if (o.ask && !(await appConfirm(A(o.ask), { ok: A('Continuar'), danger: !!o.danger }))) return;
          await o.go(); const b = e.currentTarget; b.classList.remove('hit'); void b.offsetWidth; b.classList.add('hit');
        }}>
          <span className="tst-ic"><Ic d={o.icon} size={17} /></span><span><b>{L(o.title)}</b><small>{L(o.text)}</small></span><Ic d="M5 12h14M13 6l6 6-6 6" size={14} />
        </button>
      ))}</div>
    </section>
  );
}
const fill = (t: string, p: string) => t.replace('{p}', p);

/** Chaves de "já mostrei / já viste / dispensado": apagá-las faz os avisos voltarem a aparecer. */
const SEEN_PREFIX = ['wallet.notes.', 'wallet.mrvShown.', 'wallet.ruleNo.', 'wallet.recIgnored.', 'wallet.dupOk.', 'wallet.chNote.', 'wallet.chPhaseSeen.', 'wallet.recAsk.', 'wallet.recPending.', 'wallet.updFirst.'];
const SEEN_KEYS = ['wallet.welcomed', 'wallet.tipsSeen', 'wallet.guideAt.more', 'wallet.guideAt.more2', 'wallet.tour', 'wallet.nudge', 'wallet.dupMainsNo', 'wallet.chIntro', 'wallet:split-intro-seen', 'wallet.tipRealGoal', 'wallet.tipRealSavings', 'wallet.tipRealGoalN', 'wallet.tipRealSavingsN', 'wallet.tipFromAcc', 'wallet.efExplained', 'wallet.annClosed', 'wallet.updateSnooze', 'wallet.updateDismissed'];
const SEEN_SESSION = ['wallet.toasted', 'wallet.invSeen', 'wallet.recLater', 'wallet.salLater', 'wallet.closingSeen', 'wallet.nudge'];
const SETUP_KEYS = ['wallet.ob.start', 'wallet.ob.goal', 'wallet.welcomed', 'wallet.tutorialSeen', 'wallet.guide', 'wallet.tour', 'wallet.guideAt.more', 'wallet.guideAt.more2', 'wallet.tour', 'wallet.tipsSeen', 'wallet.fresh'];
const dropPrefix = (st: Storage, prefixes: string[]) => { for (const k of Object.keys(st)) if (prefixes.some((p) => k.startsWith(p))) st.removeItem(k); };
const resetSeen = () => { for (const k of SEEN_KEYS) localStorage.removeItem(k); dropPrefix(localStorage, SEEN_PREFIX); for (const k of SEEN_SESSION) sessionStorage.removeItem(k); resetTips(); setTimeout(() => window.location.reload(), 150); };
/** Repete o setup do princípio: limpa o que o setup deixou e volta ao ecrã de boas-vindas (os dados ficam como estão). */
const redoSetup = () => { for (const k of SETUP_KEYS) localStorage.removeItem(k); dropPrefix(localStorage, ['wallet.ob.m.']); sessionStorage.removeItem('wallet.justOnboarded'); saveSettings({ ...loadSettings(), country: '' }); setTimeout(() => window.location.reload(), 150); };
const wipeAll = async () => { await Promise.all(['transactions', 'accounts', 'transfers', 'goals', 'budgets', 'recurrings', 'salaries', 'groups', 'warranties', 'txTags'].map((t) => (db as unknown as Record<string, { clear: () => Promise<void> }>)[t]?.clear())); };

const TOOLS: Array<{ title: string; text: string; color: string; icon: string; danger?: boolean; ask: string; go: () => void | Promise<void> }> = [
  { title: 'Repetir o setup', text: 'Volta ao primeiro ecrã de configuração, como um utilizador novo. Os dados ficam.', color: '#2dd4bf', icon: 'M4 12a8 8 0 0 1 13.7-5.6L20 8M20 4v4h-4M20 12a8 8 0 0 1-13.7 5.6L4 16M4 20v-4h4', ask: 'Repetir o setup? Vais ver o ecrã de boas-vindas e escolher país, moeda e idioma outra vez. Os teus dados não são apagados.', go: redoSetup },
  { title: 'Repor avisos', text: 'Faz voltar a aparecer tudo o que já foi mostrado ou dispensado (dicas, revisão do mês, boas-vindas, perguntas…).', color: '#fbbf24', icon: 'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0', ask: 'Repor todos os avisos já vistos? Não mexe nos teus dados.', go: resetSeen },
  { title: 'Repetir só a visita guiada', text: 'Repõe as dicas e recomeça o guia, sem refazer o setup.', color: '#a78bfa', icon: 'M9 18l6-6-6-6', ask: '', go: () => { resetTips(); beginTourAfterSetup(); } },
  { title: 'Apagar todos os dados', text: 'Limpa movimentos, contas, metas, limites, recorrentes e salários desta app (para começar de zero).', color: '#f87171', icon: 'M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14', danger: true, ask: 'Apagar TODOS os dados desta app? Não dá para desfazer.', go: async () => { await wipeAll(); window.dispatchEvent(new Event('wallet:data-changed')); } },
];
