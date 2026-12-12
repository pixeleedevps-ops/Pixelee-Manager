import ChartCanvas, { chartPalette } from './ChartCanvas';
import { Section } from './OverviewUi';
import { fmtMoney } from '../lib/format';

function monthKey(date) {
  const value = new Date(date);
  if (Number.isNaN(value.getTime())) return null;
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}`;
}

function monthLabel(key) {
  const [year, month] = key.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { month: 'short' }).format(new Date(year, month - 1, 1)).replace('.', '');
}

export function DevelopmentScheduleChart({ deliveries = [], projects = [] }) {
  const start = new Date();
  start.setDate(1);
  start.setHours(0, 0, 0, 0);
  const months = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(start.getFullYear(), start.getMonth() + index, 1);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
  });
  const countByMonth = (rows) => months.map((month) => rows.filter((row) => monthKey(row.date) === month).length);
  const data = {
    labels: months.map(monthLabel),
    datasets: [
      { label: 'Entregables', data: countByMonth(deliveries), backgroundColor: chartPalette.lime, borderRadius: 5, borderSkipped: false, maxBarThickness: 26 },
      { label: 'Proyectos', data: countByMonth(projects), backgroundColor: 'rgba(56, 198, 180, 0.78)', borderRadius: 5, borderSkipped: false, maxBarThickness: 26 },
    ],
  };
  return <Section title="Carga de entregas próximas">
    <ChartCanvas type="bar" data={data} ariaLabel="Cantidad de entregables y proyectos por mes para los próximos seis meses" className="development-chart" />
  </Section>;
}

export function ProjectProfitChart({ rows = [] }) {
  const projects = [...rows].sort((a, b) => Math.abs(Number(b.collected) || 0) - Math.abs(Number(a.collected) || 0)).slice(0, 8);
  const data = {
    labels: projects.map((project) => `${project.client_name || 'Cliente sin nombre'} — ${project.name || 'Proyecto'}`),
    datasets: [
      { label: 'Recaudado', data: projects.map((project) => Number(project.collected) || 0), backgroundColor: chartPalette.lime, borderRadius: 5, borderSkipped: false, maxBarThickness: 16 },
      { label: 'Gastos', data: projects.map((project) => Number(project.expenses) || 0), backgroundColor: 'rgba(120, 130, 115, 0.72)', borderRadius: 5, borderSkipped: false, maxBarThickness: 16 },
    ],
  };
  const options = {
    indexAxis: 'y',
    scales: {
      x: { beginAtZero: true, grid: { color: chartPalette.grid, drawBorder: false }, border: { display: false }, ticks: { color: chartPalette.text, callback: (value) => fmtMoney(value), font: { size: 9 } } },
      y: { grid: { display: false }, border: { display: false }, ticks: { color: chartPalette.text, autoSkip: false, font: { size: 10 } } },
    },
    plugins: { tooltip: { callbacks: { label: (context) => ` ${context.dataset.label}: ${fmtMoney(context.raw)}` } } },
  };
  return <Section title="Recaudado vs gastos · principales proyectos">
    <ChartCanvas type="bar" data={data} options={options} ariaLabel="Comparación de recaudado y gastos para los principales proyectos" className="project-profit-chart" />
    <p className="mt-2 text-xs text-slate-400">Muestra los 8 proyectos con más recaudo, identificados como Cliente — Proyecto.</p>
  </Section>;
}
