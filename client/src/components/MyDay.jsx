import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CalendarDays, CheckCircle2, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { get } from '../lib/api';
import { fmtDate, fmtMoney } from '../lib/format';
import { Button, Spinner } from './ui';

function dateValue(value) { const date = new Date(value); return Number.isNaN(date.valueOf()) ? null : date; }

export default function MyDay() {
  const { can, user } = useAuth();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true); setError('');
    const requests = [];
      const add = (entity, filter, type, getName, getDate, getUrl) => requests.push(
      get(`/resources/${entity}`, { page: 1, pageSize: 200, ...filter })
        .then((response) => (response.items || []).map((row) => ({
          id: `${entity}-${row.id}`, type, name: getName(row), date: getDate(row), url: getUrl,
          status: row.status, amount: row.total_amount, done: ['completada', 'finalizado', 'cancelado', 'cerrado', 'resuelto', 'pagado', 'renovado'].includes(row.status),
        })))
    );
    if (can('sales.view') && can('sales.manage')) {
      add('follow_ups', { assigned_to: user.id, status: 'pendiente' }, 'Seguimiento', (row) => row.description || row.channel || 'Contactar cliente', (row) => row.follow_up_date, '/comercial');
    }
    if (can('projects.view') && can('projects.manage')) {
      add('tasks', { assigned_to: user.id }, 'Tarea', (row) => row.title || 'Tarea de proyecto', (row) => row.due_date || row.created_at, '/desarrollo');
    }
    if (can('services.view') && can('services.manage')) {
      add('client_service_engagements', { assigned_to: user.id }, 'Servicio', (row) => row.service_name || row.scope || 'Servicio de cliente', (row) => row.estimated_end_date || row.start_date, '/servicios-clientes');
    }
    if (can('ops.view') && can('ops.manage')) {
      add('tickets', { assigned_to: user.id }, 'Ticket', (row) => row.subject || 'Ticket', (row) => row.opened_at, '/operaciones');
      add('renewals', {}, 'Renovación', (row) => row.renewal_type || 'Renovación de servicio', (row) => row.due_date, '/operaciones');
    }
    if (can('accounting.view')) {
      add('invoices', { status: 'pendiente' }, 'Factura', (row) => row.invoice_number || 'Factura pendiente', (row) => row.due_date, '/contabilidad');
    }
    try {
      const batches = await Promise.all(requests);
      const today = new Date(); today.setHours(23, 59, 59, 999);
      const renewalsLimit = new Date(today); renewalsLimit.setDate(renewalsLimit.getDate() + 30);
      setItems(batches.flat().filter((item) => {
        const due = dateValue(item.date);
        return !item.done && due && (due <= today || (item.type === 'Renovación' && due <= renewalsLimit));
      }).sort((a, b) => dateValue(a.date) - dateValue(b.date)));
    } catch (err) { setError(err.message || 'No se pudieron cargar tus pendientes.'); }
    finally { setLoading(false); }
  }, [can, user?.id]);

  useEffect(() => { load(); }, [load]);

  return <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" aria-labelledby="my-day-title">
    <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2"><span className="rounded-lg bg-[#b4ff1e]/20 p-2 text-slate-800"><CalendarDays size={17} /></span><div><h2 id="my-day-title" className="text-sm font-bold text-slate-900">Mi día</h2><p className="text-xs text-slate-500">Seguimientos y tareas asignados, más alertas del área permitidas para tu perfil</p></div></div>
      <Button variant="ghost" className="!px-2 !py-1.5" onClick={load} loading={loading} aria-label="Actualizar pendientes"><RefreshCw size={14} /></Button>
    </header>
    {loading && <Spinner />}
    {!loading && error && <div role="alert" className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"><AlertTriangle size={14} />{error}<button className="ml-auto underline" onClick={load}>Reintentar</button></div>}
    {!loading && !error && !items.length && <p className="flex items-center gap-2 text-sm text-emerald-700"><CheckCircle2 size={16} /> No tienes pendientes vencidos o para hoy.</p>}
    {!loading && !error && items.length > 0 && <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{items.slice(0, 6).map((item) => <li key={item.id}><a href={item.url} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2 hover:border-[#5170ff]/40 hover:bg-slate-50"><span className="min-w-0"><span className="block truncate text-xs font-semibold text-slate-800">{item.name}</span><span className="text-[11px] text-slate-500">{item.type} · {fmtDate(item.date)}</span></span>{item.type === 'Factura' && <span className="shrink-0 text-xs font-semibold tabular-nums text-amber-700">{fmtMoney(item.amount)}</span>}</a></li>)}</ul>}
  </section>;
}
