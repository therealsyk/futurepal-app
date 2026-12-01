// Revisão do mês: abre sozinha SÓ no 1.º dia de cada mês (uma vez por mês) com o resultado do mês que acabou.
// O relatório em si vive em ui/MonthReportDialog.
import { useEffect, useState } from 'react';
import { db, currentDbName } from '../db/app-db';
import { usePopSlot } from '../core/popQueue';
import { lastFullMonth, reportKey } from '../core/monthReport';
import { MonthReportDialog } from '../ui/MonthReportDialog';

const SHOWN = () => `wallet.mrvShown.${currentDbName()}`;

/** No 1.º dia do mês: pop-up com a revisão do mês anterior, só uma vez por período mensal. */
export function MonthEndPopup() {
  const [show, setShow] = useState<{ y: number; m: number } | null>(null);
  useEffect(() => {
    const id = setTimeout(() => {
      (async () => {
        const n = new Date();
        if (n.getDate() !== 1) return; // só no primeiro dia do mês
        const prev = lastFullMonth(n), key = reportKey(prev.y, prev.m);
        if (localStorage.getItem(SHOWN()) === key) return;
        const any = (await db.transactions.where('date').between(key + '-01', key + '-31', true, true).toArray()).some((x) => x.deletedAt === null);
        if (!any) return;
        setShow(prev);
      })().catch(() => {});
    }, 2500);
    return () => clearTimeout(id);
  }, []);
  const [forced, setForced] = useState(false);
  // teste (painel admin): abre a revisão do mês passado em qualquer dia, sem marcar como já mostrada
  useEffect(() => { const on = () => { setForced(true); setShow(lastFullMonth(new Date())); }; window.addEventListener('wallet:test-monthend', on); return () => window.removeEventListener('wallet:test-monthend', on); }, []);
  const turn = usePopSlot('month-end', !!show, 3);
  // conta como "já mostrada" assim que aparece: nem um recarregamento a repete
  useEffect(() => { if (show && turn && !forced) try { localStorage.setItem(SHOWN(), reportKey(show.y, show.m)); } catch { /* sem storage */ } }, [show, turn, forced]);
  if (!show || !turn) return null;
  return <MonthReportDialog y={show.y} m={show.m} onClose={() => { setShow(null); setForced(false); }} />;
}
