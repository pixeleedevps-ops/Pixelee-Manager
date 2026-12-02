import ChartCanvas, { chartPalette } from './ChartCanvas';
import { Section } from './OverviewUi';
import { fmtMoney, label } from '../lib/format';

export function ChannelChart({ rows }) {
  const validRows = rows.filter((row) => Number(row.spent) > 0);
  const data = {
    labels: validRows.map((row) => label(row.channel || 'Sin canal')),
    datasets: [{
      label: 'Inversión',
      data: validRows.map((row) => Number(row.spent) || 0),
      backgroundColor: validRows.map((_, index) => chartPalette.segment[index % chartPalette.segment.length]),
      borderColor: '#10130e',
      borderWidth: 3,
      hoverOffset: 7,
    }],
  };
  const options = {
    cutout: '68%',
    plugins: {
      tooltip: { callbacks: { label: (context) => ` ${context.label}: ${fmtMoney(context.raw)}` } },
    },
  };

  return <Section title="Inversión por canal">
    {validRows.length
      ? <ChartCanvas type="doughnut" data={data} options={options} ariaLabel="Distribución de la inversión de marketing por canal" className="marketing-channel-chart" />
      : <p className="text-sm text-slate-400">Aún no hay inversión registrada por canal.</p>}
  </Section>;
}

export function CampaignPerformanceChart({ rows }) {
  const campaigns = [...rows].sort((a, b) => (Number(b.spent) || 0) - (Number(a.spent) || 0)).slice(0, 8);
  const data = {
    labels: campaigns.map((campaign) => campaign.name || label(campaign.channel || 'Campaña')),
    datasets: [
      { label: 'Presupuesto', data: campaigns.map((campaign) => Number(campaign.budget) || 0), backgroundColor: 'rgba(120, 130, 115, 0.42)', borderRadius: 5, borderSkipped: false, maxBarThickness: 16 },
      { label: 'Inversión', data: campaigns.map((campaign) => Number(campaign.spent) || 0), backgroundColor: chartPalette.lime, borderRadius: 5, borderSkipped: false, maxBarThickness: 16 },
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

  return <Section title="Presupuesto e inversión por campaña">
    {campaigns.length
      ? <ChartCanvas type="bar" data={data} options={options} ariaLabel="Comparación de presupuesto e inversión de las campañas principales" className="campaign-chart" />
      : <p className="text-sm text-slate-400">Sin campañas para comparar.</p>}
  </Section>;
}
