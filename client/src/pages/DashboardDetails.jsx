import { Wallet, TrendingUp, Activity, Package } from 'lucide-react';
import { Section } from '../components/OverviewUi';
import ChartCanvas, { chartPalette } from '../components/ChartCanvas';
import DashboardAnalyticsCharts from '../components/DashboardAnalyticsCharts';
import { useData } from '../lib/useData';
import { Table, Badge, statusColor, Spinner } from '../components/ui';
import { fmtMoney, fmtDate, fmtDateTime, label } from '../lib/format';

export default function DashboardDetails({ initialData }) {
  const { data: fetchedData, error, loading } = useData('/dashboard/details', { enabled: !initialData });
  const data = initialData || fetchedData;
  const monthlyChartData = {
    labels: (data?.monthly || []).map(({ month }) => {
      const date = new Date(`${month}-01T12:00:00`);
      return new Intl.DateTimeFormat('es-CO', { month: 'short' }).format(date).replace('.', '');
    }),
    datasets: [
      { label: 'Recaudado', data: (data?.monthly || []).map((row) => Number(row.income) || 0), backgroundColor: chartPalette.lime, borderRadius: 5, borderSkipped: false, maxBarThickness: 28 },
      { label: 'Gastos', data: (data?.monthly || []).map((row) => Number(row.expenses) || 0), backgroundColor: 'rgba(120, 130, 115, 0.75)', borderRadius: 5, borderSkipped: false, maxBarThickness: 28 },
    ],
  };
  const monthlyChartOptions = {
    plugins: { tooltip: { callbacks: { label: (context) => ` ${context.dataset.label}: ${fmtMoney(context.raw)}` } } },
  };
  if (loading) return <div className="py-8"><Spinner /></div>;
  if (error) return <div className="bg-amber-50 border border-amber-200 text-amber-800 text-sm rounded-lg px-4 py-3">Los indicadores están disponibles; no se pudieron cargar los gráficos y la actividad: {error}</div>;
  if (!data) return null;
  return <>
    <DashboardAnalyticsCharts data={data} />
    <div className="grid lg:grid-cols-2 gap-4">
      <Section title="Ingresos vs gastos (últimos 6 meses)" icon={TrendingUp}>
        {data.monthly.length ? <ChartCanvas type="bar" data={monthlyChartData} options={monthlyChartOptions} ariaLabel="Recaudos y gastos mensuales en los últimos seis meses" className="dashboard-finance-chart" /> : <p className="text-sm text-slate-400">Sin movimientos en los últimos meses.</p>}
      </Section>
      <Section title="Actividad reciente" icon={Activity}>
        {data.recentActivity.length ? <Table columns={[{ label: 'Fecha' }, { label: 'Tabla' }, { label: 'Acción' }]}>{data.recentActivity.map((a) => <tr key={a.id}><td className="px-4 py-3 text-xs">{fmtDateTime(a.created_at)}</td><td className="px-4 py-3 text-sm">{label(a.table_name)}</td><td className="px-4 py-3"><Badge color={a.action === 'DELETE' ? 'red' : a.action === 'INSERT' ? 'green' : 'blue'}>{a.action}</Badge></td></tr>)}</Table> : <p className="text-sm text-slate-400">Sin actividad registrada todavía.</p>}
      </Section>
    </div>
    <div className="grid lg:grid-cols-2 gap-4">
      <Section title="Próximas entregas" icon={Package}>
        {data.upcomingDeliveries.length ? <Table columns={[{ label: 'Entregable' }, { label: 'Proyecto' }, { label: 'Fecha' }, { label: 'Estado' }]}>{data.upcomingDeliveries.map((d) => <tr key={d.id}><td className="px-4 py-3 font-medium text-slate-700">{d.name}</td><td className="px-4 py-3">{d.project_name || '—'}</td><td className="px-4 py-3">{fmtDate(d.date)}</td><td className="px-4 py-3"><Badge color={statusColor(d.status)}>{label(d.status)}</Badge></td></tr>)}</Table> : <p className="text-sm text-slate-400">Sin entregas próximas.</p>}
      </Section>
      <Section title="Movimientos recientes (recaudos)" icon={Wallet}>
        {data.recentMovements.length ? <Table columns={[{ label: 'Fecha' }, { label: 'Cliente' }, { label: 'Proyecto' }, { label: 'Monto' }, { label: 'Estado' }]}>{data.recentMovements.map((m) => <tr key={m.id}><td className="px-4 py-3">{fmtDate(m.date)}</td><td className="px-4 py-3">{m.payment_type === 'ingreso_anterior' ? 'Ingreso anterior' : m.client_name || '—'}</td><td className="px-4 py-3">{m.payment_type === 'ingreso_anterior' ? 'Trabajos previos' : m.project_name || '—'}</td><td className="px-4 py-3 tabular-nums font-semibold text-emerald-600">{fmtMoney(m.amount)}</td><td className="px-4 py-3"><Badge color={statusColor(m.status)}>{label(m.status)}</Badge></td></tr>)}</Table> : <p className="text-sm text-slate-400">Sin recaudos registrados.</p>}
      </Section>
    </div>
    <p className="text-xs text-slate-400">«Ingresos» = recaudos con estado <strong>confirmado</strong>. «Facturado» se muestra por separado y nunca se suma al recaudo. Todos los importes en COP, calculados en el backend.</p>
  </>;
}
