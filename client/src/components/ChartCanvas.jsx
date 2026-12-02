import { useEffect, useRef } from 'react';
import {
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  DoughnutController,
  Legend,
  LineController,
  LineElement,
  LinearScale,
  PointElement,
  Tooltip,
} from 'chart.js';

Chart.register(
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  DoughnutController,
  Legend,
  LineController,
  LineElement,
  LinearScale,
  PointElement,
  Tooltip,
);

export const chartPalette = {
  lime: '#b4ff1e',
  green: '#76c442',
  teal: '#38c6b4',
  muted: '#788273',
  grid: 'rgba(173, 190, 159, 0.12)',
  text: '#a5af9b',
  surface: '#141712',
  segment: ['#b4ff1e', '#78c43c', '#38c6b4', '#72a4e8', '#a78bfa', '#edba5a', '#ef7a8a'],
};

const formatCompact = (value) => new Intl.NumberFormat('es-CO', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
const EMPTY_OPTIONS = {};

function chartOptions(type, data, options) {
  const defaultPlugins = {
    legend: {
      display: type === 'doughnut' || (data.datasets?.length || 0) > 1,
      position: type === 'doughnut' ? 'bottom' : 'top',
      align: 'start',
      labels: { color: chartPalette.text, usePointStyle: true, pointStyle: 'circle', boxWidth: 7, boxHeight: 7, padding: 18, font: { family: 'Inter, system-ui, sans-serif', size: 11 } },
    },
    tooltip: {
      backgroundColor: chartPalette.surface,
      borderColor: '#30372d',
      borderWidth: 1,
      titleColor: '#f1f5f0',
      bodyColor: '#c8d0c3',
      padding: 11,
      cornerRadius: 9,
      displayColors: true,
      boxPadding: 4,
    },
  };
  const customPlugins = options.plugins || {};
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: { duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 450 },
    interaction: { intersect: false, mode: type === 'doughnut' ? 'nearest' : 'index' },
    scales: type === 'doughnut' ? {} : {
      x: { grid: { color: chartPalette.grid, drawBorder: false }, border: { display: false }, ticks: { color: chartPalette.text, font: { family: 'Inter, system-ui, sans-serif', size: 10 }, maxRotation: 0, autoSkip: true, callback(value) { return this.getLabelForValue(value); } } },
      y: { beginAtZero: true, grid: { color: chartPalette.grid, drawBorder: false }, border: { display: false }, ticks: { color: chartPalette.text, font: { family: 'Inter, system-ui, sans-serif', size: 10 }, callback: formatCompact } },
    },
    ...options,
    plugins: {
      ...defaultPlugins,
      ...customPlugins,
      legend: { ...defaultPlugins.legend, ...customPlugins.legend, labels: { ...defaultPlugins.legend.labels, ...customPlugins.legend?.labels } },
      tooltip: { ...defaultPlugins.tooltip, ...customPlugins.tooltip, callbacks: { ...customPlugins.tooltip?.callbacks } },
    },
  };
}

/** Shared Chart.js canvas with the PIXELÉE dark and lime presentation. */
export default function ChartCanvas({ type, data, options = EMPTY_OPTIONS, ariaLabel, className = '' }) {
  const canvasRef = useRef(null);
  const chartRef = useRef(null);

  useEffect(() => {
    if (!canvasRef.current) return undefined;
    chartRef.current = new Chart(canvasRef.current, {
      type,
      data: { labels: [], datasets: [] },
      options: chartOptions(type, {}, options),
    });
    return () => {
      chartRef.current?.destroy();
      chartRef.current = null;
    };
  }, [type]);

  useEffect(() => {
    if (!chartRef.current) return;
    chartRef.current.config.data = data;
    chartRef.current.config.options = chartOptions(type, data, options);
    chartRef.current.update();
  }, [data, options, type]);

  return <div className={`chart-canvas ${className}`} role="img" aria-label={ariaLabel}>
    <canvas ref={canvasRef} aria-hidden="true" />
  </div>;
}
