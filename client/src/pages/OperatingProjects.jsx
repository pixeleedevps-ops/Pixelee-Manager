import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, FolderKanban, RefreshCw } from 'lucide-react';
import { get } from '../lib/api';
import { fmtDate, fmtMoney } from '../lib/format';
import { Button, EmptyState, Spinner } from '../components/ui';

const AREA_LINKS = { Marketing: '/marketing', Desarrollo: '/desarrollo', Operaciones: '/operaciones' };

export default function OperatingProjects() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { const result = await get('/commercial/projects/operating'); setItems(result.items || []); }
    catch (e) { setError(e.message || 'No se pudieron cargar los proyectos en operación.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const openContract = async (item) => {
    const popup = window.open('about:blank', '_blank');
    try {
      if (!item.signed_contract_id) throw new Error('Este proyecto no tiene contrato firmado disponible.');
      const result = await get(`/contracts/pauta-redes/${item.signed_contract_id}/links`);
      if (!result.signedPdfUrl) throw new Error('No se pudo obtener el enlace privado del contrato.');
      if (popup) popup.location = result.signedPdfUrl;
      else window.location.assign(result.signedPdfUrl);
    } catch (e) { popup?.close(); window.alert(e.message); }
  };

  if (loading) return <Spinner />;
  return <section className="space-y-4">
    <div className="flex items-center justify-between gap-3">
      <div><h2 className="text-lg font-semibold text-slate-900">Proyectos en operación</h2><p className="text-sm text-slate-500">Proyectos creados al finalizar la fase 6, con sus contratos firmados privados.</p></div>
      <Button variant="secondary" onClick={load}><RefreshCw size={15} /> Actualizar</Button>
    </div>
    {error && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
    {!items.length && !error ? <EmptyState icon={FolderKanban} title="No hay proyectos en operación" description="Al finalizar una oportunidad Ganada en la fase 6, aparecerá aquí." /> : null}
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {items.map((item) => <article key={item.project_id} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{item.project_code}</p><h3 className="mt-1 text-base font-bold text-slate-900">{item.client_name}</h3></div><span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">En operación</span></div>
        <dl className="mt-4 space-y-2 text-sm"><div><dt className="inline text-slate-400">Servicio: </dt><dd className="inline text-slate-700">{item.service_name || item.project_name || 'Servicio contratado'}</dd></div><div><dt className="inline text-slate-400">Alcance: </dt><dd className="inline text-slate-700">{item.scope || '—'}</dd></div><div><dt className="inline text-slate-400">Áreas: </dt><dd className="inline text-slate-700">{(item.areas || []).map((area) => <a key={area} href={AREA_LINKS[area] || '#'} className="mr-1 text-[#5170ff] hover:underline">{area}</a>)}</dd></div><div><dt className="inline text-slate-400">Valor: </dt><dd className="inline text-slate-700">{fmtMoney(item.contract_amount)}</dd></div><div><dt className="inline text-slate-400">Contrato: </dt><dd className="inline text-slate-700">{fmtDate(item.contract_date)}</dd></div></dl>
        <button type="button" disabled={!item.signed_contract_id} onClick={() => openContract(item)} className="mt-4 inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:border-[#5170ff]/40 hover:text-[#5170ff] disabled:cursor-not-allowed disabled:opacity-50"><ExternalLink size={15} /> Ver contrato firmado</button>
      </article>)}
    </div>
  </section>;
}
