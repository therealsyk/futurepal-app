// Painel de admin > Testes: gera uma pessoa fictícia com um perfil, nesta app, para testar ecrãs e cálculos.
import { useState, type CSSProperties } from 'react';
import { db } from '../db/app-db';
import { generateScenario, type Scenario } from '../core/testData';
import { appConfirm } from '../ui/confirm';
import { loadSettings } from '../core/settings';
import { Ic } from '../ui/fx';
import { L } from '../i18n/phrases';
import { TUTORIAL_EVENT } from '../ui/MobileTutorial';
const A = L; // painel de admin: textos só em português (como o resto do painel)

const ev = (name: string, detail?: unknown) => window.dispatchEvent(new CustomEvent(name, { detail }));
const toast = (kind: string, text: string, to = '/') => ev('wallet:test-toast', { id: 'test-' + kind + '-' + Date.now(), kind, text, to });
/** Popups e avisos que só aparecem em certos momentos: aqui abrem quando quiseres. */
const POPS: Array<{ title: string; text: string; color: string; icon: string; go: () => void }> = [
  { title: 'Novo mês', text: 'Aviso de cima no início do mês', color: '#2dd4bf', icon: 'M5 5h14v15H5zM5 10h14M8 3v4M16 3v4', go: () => toast('plan', A('Novo mês! Já podes planear dezembro: vê se as tuas despesas e metas cabem.'), '/planeamento') },
  { title: 'Alerta de limite', text: 'Gastos perto do limite', color: '#fbbf24', icon: 'M12 8v5M12 16h.01M12 3l9 16H3z', go: () => toast('sub', A('Já gastaste 90% do limite de Supermercado este mês.'), '/limites') },
  { title: 'Pagamento recorrente', text: 'Lembrete de uma subscrição', color: '#a78bfa', icon: 'M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM12 7v5l3 2', go: () => toast('sub', A('O Spotify (10,99 €) sai hoje da tua conta.'), '/recorrentes') },
  { title: 'Garantia a acabar', text: 'Aviso de garantia', color: '#38bdf8', icon: 'M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z', go: () => toast('warranty', A('A garantia do Portátil acaba daqui a 15 dias.'), '/transacoes') },
  { title: 'Pagamento que se repete', text: 'Pergunta se queres adicionar aos recorrentes', color: '#2dd4bf', icon: 'M17 2l4 4-4 4M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v1a4 4 0 0 1-4 4H3', go: () => ev('wallet:test-recpop') },
  { title: 'Há uma atualização', text: 'Versão nova disponível', color: '#34d399', icon: 'M12 3v12M7 10l5 5 5-5M5 21h14', go: () => ev('wallet:test-update', false) },
  { title: 'Atualização obrigatória', text: 'Versão mínima', color: '#f87171', icon: 'M12 8v5M12 16h.01M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18z', go: () => ev('wallet:test-update', true) },
  { title: 'Dica de poupança', text: 'Depois de criar uma poupança', color: '#fbbf24', icon: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z', go: () => ev('wallet:savings-tip', 'account') },
  { title: 'Dica da meta', text: 'Depois de criar uma meta', color: '#fb923c', icon: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z', go: () => ev('wallet:savings-tip', 'goal') },
  { title: 'Manutenção', text: 'Ecrã de manutenção (só neste aparelho)', color: '#fbbf24', icon: 'M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z', go: () => ev('wallet:test-status', 'maintenance') },
  { title: 'Projeto a terminar', text: 'Aviso de fim com exportação', color: '#fb923c', icon: 'M12 3v9M18.4 6.6a9 9 0 1 1-12.8 0', go: () => ev('wallet:test-status', 'closing') },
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
    </section>
  );
}
const fill = (t: string, p: string) => t.replace('{p}', p);
