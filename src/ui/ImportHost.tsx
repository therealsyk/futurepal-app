import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Sheet } from './fx';
import { ImportStatement } from '../pages/ImportStatement';
import { LoginPopup, useNeedsLogin } from './LoginLock';
import { L } from '../i18n/phrases';

// Abre a janela "Importar extrato" de qualquer página (Início, nova transação…).
export const OPEN_IMPORT = 'wallet:open-import';
export const openImport = () => window.dispatchEvent(new Event(OPEN_IMPORT));

export function ImportHost() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false), need = useNeedsLogin();
  useEffect(() => { const on = () => setOpen(true); window.addEventListener(OPEN_IMPORT, on); return () => window.removeEventListener(OPEN_IMPORT, on); }, []);
  // sem sessão: só a janela de login (com o fundo desfocado igual ao das outras abas), nunca a janela de importar por trás
  if (need) return open ? <LoginPopup icon="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M12 18v-6M9 15l3 3 3-3" title={L('Entra para importar extratos')} text={L('Ler extratos e documentos usa a tua conta, para os teus movimentos entrarem certos em todos os aparelhos.')} perks={[L('Demora menos de um minuto'), L('Os teus dados ficam como estão')]} hideLater onClose={() => setOpen(false)} /> : null;
  return <Sheet open={open} onClose={() => setOpen(false)} title={t('importer.title')} wide><ImportStatement /></Sheet>;
}
