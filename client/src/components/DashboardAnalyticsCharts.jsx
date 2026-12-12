import ChartCanvas, { chartPalette } from './ChartCanvas';
import { Section } from './OverviewUi';
import { fmtMoney, label } from '../lib/format';

const monthKey = (date) => {
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return null;
  return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}`;
};

const monthShort = (key) => {
  const [year, month] = key.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { month: 'short' }).format(new Date(year, month - 1, 1)).replace('.', '');
};

function ManagerTrendChart({ monthly }) {
  const data = {
    labels: monthly.map(({ month }) => monthShort(month)),
    datasets: [
      { label: 'Recaudado', data: monthly.map((row) => Number(row.income) || 0), borderColor: chartPalette.lime, backgroundColor: chartPalette.lime, pointRadius: 3, pointHoverRadius: 5, tension: 0.32, borderWidth: 2.5 },
      { label: 'Gastos', data: monthly.map((row) => Number(row.expenses) || 0), borderColor: chartPalette.teal, backgroundColor: chartPalette.teal, pointRadius: 3, pointHoverRadius: 5, tension: 0.32, borderWidth: 2.5 },
    ],
  };
  const options = { plugins: { tooltip: { callbacks: { label: (context) => ` ${context.dataset.label}: ${fmtMoney(context.raw)}` } } } };
  return <Section title="Tendencia de caja · 6 meses">
    <ChartCanvas type="line" data={data} options={options} ariaLabel="Tendencia de recaudos y gastos de los últimos seis meses" className="manager-line-chart" />
  </Section>;
}

function MonthlyOperatingResultChart({ monthly }) {
  const data = {
    labels: monthly.map(({ month }) => monthShort(month)),
    datasets: [{
      label: 'Recaudado menos gastos',
      data: monthly.map((row) => (Number(row.income) || 0) - (Number(row.expenses) || 0)),
      backgroundColor: monthly.map((row) => (Number(row.income) || 0) - (Number(row.expenses) || 0) >= 0 ? chartPalette.lime : '#fb7185'),
      borderRadius: 6,
      borderSkipped: false,
      maxBarThickness: 34,
    }],
  };
  const options = {
    plugins: { legend: { display: false }, tooltip: { callbacks: { label: (context) => ` Flujo antes de bonificaciones: ${fmtMoney(context.raw)}` } } },
    scales: { y: { grid: { color: chartPalette.grid }, border: { display: false }, ticks: { color: chartPalette.text, callback: (value) => fmtMoney(value) } } },
  };
  return <Section title="Flujo operativo mensual">
    <ChartCanvas type="bar" data={data} options={options} ariaLabel="Recaudado menos gastos por mes, antes de bonificaciones" className="manager-bar-chart" />
    <p className="mt-2 text-xs text-slate-400">Recaudos confirmados menos gastos registrados; no incluye bonificaciones.</p>
  </Section>;
}

function RecentCollectionsChart({ movements }) {
  const totals = new Map();
  movements.filter((movement) => movement.status === 'confirmado').forEach((movement) => {
    const client = movement.payment_type === 'ingreso_anterior' ? 'Ingreso anterior · trabajos previos' : movement.client_name || 'Sin cliente asociado';
    totals.set(client, (totals.get(client) || 0) + (Number(movement.amount) || 0));
  });
  const entries = [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  if (!entries.length) return null;
  const data = {
    labels: entries.map(([client]) => client),
    datasets: [{ label: 'Recaudado', data: entries.map(([, amount]) => amount), backgroundColor: chartPalette.lime, borderRadius: 5, borderSkipped: false, maxBarThickness: 18 }],
  };
  const options = {
    indexAxis: 'y',
    plugins: { legend: { display: false }, tooltip: { callbacks: { label: (context) => ` Recaudado: ${fmtMoney(context.raw)}` } } },
    scales: {
      x: { grid: { color: chartPalette.grid }, border: { display: false }, ticks: { color: chartPalette.text, callback: (value) => fmtMoney(value) } },
      y: { grid: { display: false }, border: { display: false }, ticks: { color: chartPalette.text, autoSkip: false } },
    },
  };
  return <Section title="Recaudos recientes agrupados">
    <ChartCanvas type="bar" data={data} options={options} ariaLabel="Recaudos confirmados recientes agrupados por cliente o tipo de ingreso" className="manager-client-chart" />
    <p className="mt-2 text-xs text-slate-400">Agrupa los últimos movimientos por cliente; los ingresos anteriores aparecen en su propio grupo.</p>
  </Section>;
}

function UpcomingWorkloadChart({ deliveries, projects }) {
  const now = new Date();
  const firstMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const months = Array.from({ length: 6 }, (_, index) => monthKey(new Date(firstMonth.getFullYear(), firstMonth.getMonth() + index, 1)));
  const countForMonth = (rows, month) => rows.filter((row) => monthKey(row.date) === month).length;
  const data = {
    labels: months.map(monthShort),
    datasets: [
      { label: 'Entregables', data: months.map((month) => countForMonth(deliveries, month)), backgroundColor: chartPalette.lime, borderRadius: 5, borderSkipped: false, maxBarThickness: 30 },
      { label: 'Proyectos', data: months.map((month) => countForMonth(projects, month)), backgroundColor: 'rgba(56, 198, 180, 0.78)', borderRadius: 5, borderSkipped: false, maxBarThickness: 30 },
    ],
  };
  return <Section title="Carga de trabajo · próximos 6 meses">
    <ChartCanvas type="bar" data={data} ariaLabel="Entregables y fechas estimadas de proyectos en los próximos seis meses" className="manager-workload-chart" />
    <p className="mt-2 text-xs text-slate-400">Basado en las próximas entregas y fechas estimadas disponibles.</p>
  </Section>;
}

function DeliveryStatusChart({ deliveries }) {
  const totals = new Map();
  deliveries.forEach((delivery) => {
    const status = label(delivery.status || 'Sin estado');
    totals.set(status, (totals.get(status) || 0) + 1);
  });
  if (!totals.size) return null;
  const data = {
    labels: [...totals.keys()],
    datasets: [{ data: [...totals.values()], backgroundColor: [...totals.keys()].map((_, index) => chartPalette.segment[index % chartPalette.segment.length]), borderColor: '#10130e', borderWidth: 3, hoverOffset: 7 }],
  };
  return <Section title="Estado de entregas próximas">
    <ChartCanvas type="doughnut" data={data} ariaLabel="Distribución por estado de las entregas próximas registradas" className="manager-doughnut-chart" />
    <p className="mt-2 text-xs text-slate-400">Estados de las entregas pendientes incluidas en el resumen operativo.</p>
  </Section>;
}

function RecentActivityChart({ activity }) {
  const totals = new Map();
  activity.forEach((event) => {
    const action = label(event.action || 'Sin acción');
    totals.set(action, (totals.get(action) || 0) + 1);
  });
  if (!totals.size) return null;
  const data = {
    labels: [...totals.keys()],
    datasets: [{ data: [...totals.values()], backgroundColor: [...totals.keys()].map((_, index) => chartPalette.segment[index % chartPalette.segment.length]), borderColor: '#10130e', borderWidth: 3, hoverOffset: 7 }],
  };
  return <Section title="Actividad reciente por tipo">
    <ChartCanvas type="doughnut" data={data} ariaLabel="Distribución de los últimos eventos de actividad por tipo de acción" className="manager-doughnut-chart" />
    <p className="mt-2 text-xs text-slate-400">Distribución de los eventos de auditoría más recientes disponibles.</p>
  </Section>;
}

export default function DashboardAnalyticsCharts({ data }) {
  const monthly = data?.monthly || [];
  const deliveries = data?.upcomingDeliveries || [];
  const projects = data?.upcomingProjectDates || [];
  const movements = data?.recentMovements || [];
  const activity = data?.recentActivity || [];
  return <section className="dashboard-analytics space-y-4" aria-labelledby="manager-analytics-title">
    <header className="dashboard-analytics-heading">
      <div><p className="dashboard-analytics-eyebrow">LECTURA GERENCIAL</p><h2 id="manager-analytics-title">Indicadores en contexto</h2></div>
      <p>Tendencias de caja, actividad y carga operativa construidas con los registros disponibles.</p>
    </header>
    {monthly.length > 0 && <div className="grid gap-4 xl:grid-cols-2"><ManagerTrendChart monthly={monthly} /><MonthlyOperatingResultChart monthly={monthly} /></div>}
    {(deliveries.length > 0 || projects.length > 0) && <div className="grid gap-4 xl:grid-cols-2"><UpcomingWorkloadChart deliveries={deliveries} projects={projects} /><DeliveryStatusChart deliveries={deliveries} /></div>}
    <div className="grid gap-4 xl:grid-cols-2"><RecentCollectionsChart movements={movements} /><RecentActivityChart activity={activity} /></div>
  </section>;
}
