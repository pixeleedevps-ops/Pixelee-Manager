import ChartCanvas, { chartPalette } from './ChartCanvas';
import { Section } from './OverviewUi';
import { label } from '../lib/format';

export default function SalesPipelineChart({ rows = [] }) {
  const orderedPhases = [
    ['prospecto_recibido', 'Prospecto'],
    ['contacto_calificacion', 'Contacto'],
    ['alcance_definido', 'Cotización'],
    ['propuesta_aprobada', 'Alcance'],
    ['contrato_firmado', 'Contrato'],
    ['anticipo_confirmado', 'Anticipo'],
  ];
  const data = {
    labels: orderedPhases.map(([, shortName]) => shortName),
    datasets: [{
      label: 'Oportunidades',
      data: orderedPhases.map(([phase]) => Number(rows.find((row) => row.phase === phase)?.count) || 0),
      backgroundColor: orderedPhases.map((_, index) => chartPalette.segment[index % chartPalette.segment.length]),
      borderRadius: 5,
      borderSkipped: false,
      maxBarThickness: 30,
    }],
  };
  const options = {
    plugins: { legend: { display: false }, tooltip: { callbacks: { title: (items) => label(orderedPhases[items[0]?.dataIndex]?.[0] || '') } } },
  };
  return <Section title="Oportunidades por fase">
    <ChartCanvas type="bar" data={data} options={options} ariaLabel="Cantidad de oportunidades comerciales en cada una de las seis fases" className="sales-pipeline-chart" />
  </Section>;
}
