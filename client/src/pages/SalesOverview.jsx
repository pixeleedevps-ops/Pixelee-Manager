import { lazy, Suspense, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, Target, BadgeCheck, CircleDollarSign } from 'lucide-react';
import { get } from '../lib/api';
import { fmtMoney, fmtNum } from '../lib/format';
import { StatCard, Spinner } from '../components/ui';
import DataTable from '../components/DataTable';
import { Section } from '../components/OverviewUi';

const SalesPipelineChart = lazy(() => import('../components/SalesCharts'));

const dateOnly = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const firstOfMonth = (date) => new Date(date.getFullYear(), date.getMonth(), 1);
const lastOfMonth = (date) => new Date(date.getFullYear(), date.getMonth() + 1, 0);
const monthValue = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

export default function SalesOverview() {
  const today = new Date();
  const [preset, setPreset] = useState('12m');
  const [startMonth, setStartMonth] = useState(monthValue(new Date(today.getFullYear(), today.getMonth() - 11, 1)));
  const [endMonth, setEndMonth] = useState(monthValue(today));
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  let from = dateOnly(firstOfMonth(new Date(`${startMonth}-01T12:00:00`)));
  let to = dateOnly(lastOfMonth(new Date(`${endMonth}-01T12:00:00`)));
  if (preset === 'week') {
    const monday = new Date(today); monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
    from = dateOnly(monday); to = dateOnly(today);
  } else if (preset === 'month') {
    from = dateOnly(firstOfMonth(today)); to = dateOnly(today);
  } else if (preset === 'year') {
    from = `${today.getFullYear()}-01-01`; to = dateOnly(today);
  } else if (preset === '12m') {
    from = dateOnly(firstOfMonth(new Date(today.getFullYear(), today.getMonth() - 11, 1))); to = dateOnly(today);
  }
  if (preset === 'custom' && from > to) [from, to] = [to, from];

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError('');
    get('/sales/overview', { from, to }, { signal: controller.signal })
      .then(setData).catch((e) => { if (e.name !== 'AbortError') setError(e.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [from, to]);

  return <div className="space-y-4">
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center gap-2">
        <CalendarDays size={17} className="text-slate-500" />
        <span className="mr-2 text-sm font-semibold text-slate-700">Periodo</span>
        {[['week', 'Esta semana'], ['month', 'Este mes'], ['12m', 'Últimos 12 meses'], ['year', 'Este año'], ['custom', 'Elegir meses']].map(([id, text]) =>
          <button key={id} onClick={() => setPreset(id)} className={`rounded-lg border px-3 py-2 text-sm ${preset === id ? 'border-[#5170ff] bg-[#eef1ff] font-semibold text-[#405ee8]' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>{text}</button>)}
        {preset === 'custom' && <div className="flex items-center gap-2 pl-1"><input aria-label="Mes inicial" type="month" value={startMonth} onChange={(e) => setStartMonth(e.target.value)} className="rounded-lg border border-slate-200 px-2 py-2 text-sm" /><span className="text-slate-400">a</span><input aria-label="Mes final" type="month" value={endMonth} onChange={(e) => setEndMonth(e.target.value)} className="rounded-lg border border-slate-200 px-2 py-2 text-sm" /></div>}
      </div>
    </section>
    {loading ? <Spinner /> : error ? <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div> : data && <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard icon={Target} label="Leads recibidos" value={fmtNum(data.totals.leads_received)} />
        <StatCard icon={BadgeCheck} label="Leads cerrados" value={fmtNum(data.totals.leads_won + data.totals.leads_lost)} hint={`${fmtNum(data.totals.leads_won)} ganados · ${fmtNum(data.totals.leads_lost)} perdidos`} tone="green" />
        <StatCard icon={CircleDollarSign} label="Valor cotizado" value={fmtMoney(data.totals.quoted_value)} hint="Cotizaciones enviadas o aceptadas en el periodo" tone="blue" />
      </div>
      {data.phases.length > 0 && <Suspense fallback={<Section title="Oportunidades por fase"><Spinner /></Section>}><SalesPipelineChart rows={data.phases} /></Suspense>}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-3"><h2 className="text-sm font-bold text-slate-800">Pipeline comercial actual</h2><p className="mt-1 text-xs text-slate-500">Abre una fase para revisar sus prospectos.</p></div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">{[
          ['prospecto_recibido', 'Prospecto recibido'], ['contacto_calificacion', 'Contacto y calificación'],
          ['alcance_definido', 'Preparar y enviar cotización'], ['propuesta_aprobada', 'Definir alcance y área'],
          ['contrato_firmado', 'Contrato firmado'], ['anticipo_confirmado', 'Anticipo confirmado'],
        ].map(([phase, title], index) => <Link key={phase} to={`/comercial?section=fase-${index + 1}`} className="rounded-lg border border-slate-200 p-3 hover:border-[#5170ff] hover:bg-[#f7f8ff]"><p className="text-xs font-medium text-slate-500">{title}</p><p className="mt-1 text-xl font-bold text-slate-900">{fmtNum(data.phases.find((item) => item.phase === phase)?.count || 0)}</p></Link>)}</div>
      </section>
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 px-5 py-4"><h2 className="text-sm font-bold text-slate-800">Resultados por mes</h2><p className="mt-1 text-xs text-slate-500">{data.from} — {data.to}</p></div>
        <DataTable
          rows={data.monthly}
          height="380px"
          pageSizeOptions={[5, 10, 25, 50]}
          getRowId={(row) => row.month}
          columns={[
            { field: 'month', headerName: 'Mes', minWidth: 180, flex: 1, renderCell: ({ value }) => <span className="font-medium">{new Intl.DateTimeFormat('es-CO', { month: 'long', year: 'numeric' }).format(new Date(`${value}-01T12:00:00`))}</span> },
            { field: 'leads_received', headerName: 'Leads recibidos', type: 'number', minWidth: 150, flex: 1, renderCell: ({ value }) => fmtNum(value) },
            { field: 'leads_won', headerName: 'Ganados', type: 'number', minWidth: 120, flex: 1, renderCell: ({ value }) => fmtNum(value) },
            { field: 'leads_lost', headerName: 'Perdidos', type: 'number', minWidth: 120, flex: 1, renderCell: ({ value }) => fmtNum(value) },
            { field: 'quoted_value', headerName: 'Valor cotizado', type: 'number', minWidth: 170, flex: 1, renderCell: ({ value }) => <span className="font-semibold tabular-nums">{fmtMoney(value)}</span> },
          ]}
        />
      </section>
    </>}
  </div>;
}
