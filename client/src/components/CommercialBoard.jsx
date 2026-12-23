import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DragDropProvider } from '@dnd-kit/react';
import { useSortable } from '@dnd-kit/react/sortable';
import { useDroppable } from '@dnd-kit/react';
import { move } from '@dnd-kit/helpers';
import { Building2, CalendarClock, CircleAlert, Eye, Pencil, RefreshCw, Trash2, UserRound } from 'lucide-react';
import { del, get, put } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { fmtMoney, fmtDate } from '../lib/format';
import ResourcePage from './ResourcePage';
import { Button, Modal, Spinner, Toast } from './ui';

const PHASES = [
  ['prospecto_recibido', 'Nuevo prospecto'], ['contacto_calificacion', 'Contacto y reunión'],
  ['alcance_definido', 'Cotización'], ['propuesta_aprobada', 'Propuesta aceptada'],
  ['contrato_firmado', 'Contrato'], ['anticipo_confirmado', 'Anticipo y entrega'],
];
const PHASE_COLORS = [
  { accent: '#fb8170', soft: 'rgba(251,129,112,.14)', border: 'rgba(251,129,112,.28)' },
  { accent: '#cbd5e1', soft: 'rgba(203,213,225,.10)', border: 'rgba(203,213,225,.24)' },
  { accent: '#60a5fa', soft: 'rgba(96,165,250,.14)', border: 'rgba(96,165,250,.30)' },
  { accent: '#c084fc', soft: 'rgba(192,132,252,.14)', border: 'rgba(192,132,252,.28)' },
  { accent: '#fbbf24', soft: 'rgba(251,191,36,.14)', border: 'rgba(251,191,36,.30)' },
  { accent: '#b4ff1e', soft: 'rgba(180,255,30,.13)', border: 'rgba(180,255,30,.30)' },
];

function orderedCards(rows) {
  return [...rows].sort((a, b) => Number(a.kanban_position ?? Number.MAX_SAFE_INTEGER) - Number(b.kanban_position ?? Number.MAX_SAFE_INTEGER));
}

function SortableOpportunity({ row, index, phase, clientName, ownerName, canManage, onOpen, onFill, onDelete, tone }) {
  const { isDragging, isDropTarget, ref } = useSortable({
    id: String(row.id), index, group: phase,
    data: { leadId: row.id, phase },
    disabled: !canManage || row.status === 'perdido',
    transition: { duration: 180, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
  });
  const days = Math.max(0, Math.floor((Date.now() - new Date(row.updated_at || row.created_at || Date.now()).getTime()) / 86400000));
  const estimated = row.estimated_timeline || row.estimated_close_date || row.estimated_delivery_date;
  return <article ref={ref} role="button" tabIndex={0} aria-roledescription="tarjeta arrastrable" aria-label={`${row.company_name || row.contact_name || 'Oportunidad'}, ${clientName || 'cliente sin vincular'}, ${phase}`} onClick={() => onOpen(row.id)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onOpen(row.id); } }} style={{ '--phase-accent': tone.accent, '--phase-soft': tone.soft, '--phase-border': tone.border }} className={`kanban-card group rounded-xl border p-3.5 transition-[box-shadow,border-color,opacity,transform] duration-200 ${canManage && row.status !== 'perdido' ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'} ${isDragging ? 'z-10 scale-[1.015] opacity-55 shadow-xl' : 'hover:-translate-y-0.5 hover:shadow-lg'} ${isDropTarget ? 'ring-1 ring-[var(--phase-accent)]' : ''}`}>
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0 flex-1">
        <h4 className="text-sm font-semibold leading-5 text-slate-100">{row.company_name || row.contact_name || 'Oportunidad sin nombre'}</h4>
        {row.project_code && <p className="mt-1 text-[11px] font-medium tracking-wide text-slate-400">{row.project_code}</p>}
      </div>
      {days >= 7 && <span title={`${days} días sin cambios`} className="shrink-0 text-amber-300"><CircleAlert size={15} /></span>}
    </div>
    <div className="mt-3 flex items-center gap-2 border-t border-white/10 pt-2">
      <button type="button" onClick={(event) => { event.stopPropagation(); onOpen(row.id); }} onPointerDown={(event) => event.stopPropagation()} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-300 hover:bg-white/5 hover:text-white" aria-label={`Ver información de ${row.company_name || row.contact_name}`} title="Ver información"><Eye size={14} /> Ver</button>
      {canManage && row.status !== 'perdido' && <button type="button" onClick={(event) => { event.stopPropagation(); onFill(row); }} onPointerDown={(event) => event.stopPropagation()} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-[var(--phase-accent)] hover:bg-[var(--phase-soft)]" aria-label={`Llenar información de la fase para ${row.company_name || row.contact_name}`}><Pencil size={13} /> Llenar</button>}
      {canManage && <button type="button" onClick={(event) => { event.stopPropagation(); onDelete(row); }} onPointerDown={(event) => event.stopPropagation()} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-rose-300 hover:bg-rose-500/10 hover:text-rose-200" aria-label={`Borrar ficha de ${row.company_name || row.contact_name || 'oportunidad'}`}><Trash2 size={13} /> Borrar</button>}
    </div>
    <div className="mt-3 flex items-start gap-1.5 text-xs text-slate-300"><Building2 size={13} className="mt-0.5 shrink-0 text-slate-400" /><span className="truncate">{clientName || 'Cliente sin vincular'}</span></div>
    <p className="mt-1 line-clamp-2 text-xs text-slate-400">{row.interest || row.service_interest || 'Sin servicio descrito'}</p>
    <div className="mt-3 grid grid-cols-2 gap-x-2 gap-y-1.5 text-[11px] text-slate-400">
      <span className="inline-flex min-w-0 items-center gap-1"><UserRound size={12} className="shrink-0" /><span className="truncate">{ownerName || 'Sin responsable'}</span></span>
      <span className="truncate">{row.status ? `Estado: ${row.status}` : 'Sin estado'}</span>
      <span title={`Creada ${fmtDate(row.created_at)}`}>Creada {fmtDate(row.created_at)}</span>
      <span className="truncate" title={`Estimado: ${estimated || 'Sin definir'}`}>Estimado: {estimated || 'Sin definir'}</span>
    </div>
    <div className="mt-3 flex items-center justify-between gap-2 border-t border-white/10 pt-2 text-xs">
      <span className="font-semibold tabular-nums text-slate-100">{fmtMoney(row.contract_amount || row.estimated_value || 0)}</span>
      <span className="inline-flex items-center gap-1 text-slate-400"><CalendarClock size={12} />{days ? `${days} días sin movimiento` : 'Actualizada hoy'}</span>
    </div>
  </article>;
}

function PhaseColumn({ phase, title, index, cards, clientNames, owners, canManage, onOpen, onFill, onDelete, amount, tone }) {
  const { ref, isDropTarget } = useDroppable({ id: `column-${phase}`, data: { phase } });
  return <section ref={ref} style={{ '--phase-accent': tone.accent, '--phase-soft': tone.soft, '--phase-border': tone.border }} aria-label={`Fase ${index + 1}: ${title}`} className={`kanban-column flex w-[300px] min-w-[300px] snap-start flex-col rounded-2xl border p-3 transition-colors duration-150 sm:w-[320px] sm:min-w-[320px] ${isDropTarget ? 'is-drop-target' : ''}`}>
    <header className="mb-3 flex items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-2">
        <h3 className="kanban-phase-title min-w-0 truncate rounded-full px-3 py-1.5 text-sm font-bold"><span className="opacity-80">Fase {index + 1}</span><span className="mx-1.5 opacity-50">·</span>{title}</h3>
        <span className="kanban-phase-count shrink-0 rounded-full px-2 py-1 text-xs font-bold tabular-nums" aria-label={`${cards.length} tarjetas`}>{cards.length}</span>
      </div>
      <span className="shrink-0 rounded-full border border-white/10 bg-white/5 px-2 py-1 text-[10px] font-semibold tabular-nums text-slate-300">{fmtMoney(amount)}</span>
    </header>
    <div className="min-h-24 flex-1 space-y-2 rounded-xl" data-phase-drop-target={phase}>
      {cards.length === 0 && <p className="rounded-xl border border-dashed border-white/15 bg-black/10 px-3 py-5 text-center text-xs text-slate-500">Suelta aquí para mover a esta fase</p>}
      {cards.map((row, cardIndex) => <SortableOpportunity key={row.id} row={row} index={cardIndex} phase={phase} clientName={clientNames[row.converted_client_id]} ownerName={owners[row.assigned_to]} canManage={canManage} onOpen={onOpen} onFill={onFill} onDelete={onDelete} tone={tone} />)}
    </div>
  </section>;
}

export default function CommercialBoard() {
  const { can } = useAuth();
  const [rows, setRows] = useState([]);
  const [owners, setOwners] = useState({});
  const [clientNames, setClientNames] = useState({});
  const [clientRecords, setClientRecords] = useState({});
  const [loading, setLoading] = useState(true);
  const [moving, setMoving] = useState('');
  const [toast, setToast] = useState('');
  const [phaseBlockNotice, setPhaseBlockNotice] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [detailId, setDetailId] = useState(null);
  const [editRecord, setEditRecord] = useState(null);
  const suppressClick = useRef(false);
  const canManage = can('sales.manage');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [firstPage, options, clientsFirstPage] = await Promise.all([
        get('/resources/leads', { page: 1, pageSize: 200 }),
        get('/options', { keys: 'assigned_to' }),
        get('/resources/clients', { page: 1, pageSize: 200 }),
      ]);
      const allRows = [...(firstPage.items || [])];
      const pages = Math.min(Math.ceil((firstPage.total || allRows.length) / 200), 50);
      for (let page = 2; page <= pages; page += 1) {
        const next = await get('/resources/leads', { page, pageSize: 200 });
        allRows.push(...(next.items || []));
      }
      const clients = [...(clientsFirstPage.items || [])];
      const clientPages = Math.min(Math.ceil((clientsFirstPage.total || clients.length) / 200), 50);
      for (let page = 2; page <= clientPages; page += 1) {
        const next = await get('/resources/clients', { page, pageSize: 200 });
        clients.push(...(next.items || []));
      }
      setRows(allRows.filter((row) => !row.handed_off_at));
      setOwners(Object.fromEntries((options.options?.assigned_to || []).map((person) => [person.id, person.label])));
      setClientNames(Object.fromEntries(clients.map((client) => [client.id, client.company_name || client.contact_name || 'Cliente'])));
      setClientRecords(Object.fromEntries(clients.map((client) => [client.id, client])));
      return allRows;
    } catch (error) { setToast(error.message || 'No se pudo cargar el embudo comercial.'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const grouped = useMemo(() => Object.fromEntries(PHASES.map(([phase]) => [phase,
    orderedCards(rows.filter((row) => (row.sales_phase || PHASES[0][0]) === phase)),
  ])), [rows]);

  const onDragEnd = async (event) => {
    const operation = event.operation;
    const source = operation?.source;
    const target = operation?.target;
    if (!source || !target || operation.canceled) return;
    const leadId = source.data?.leadId;
    const row = rows.find((item) => String(item.id) === String(leadId ?? source.id));
    if (!row) return;
    const fromPhase = source.data?.phase || PHASES.find(([phase]) => phase === source.group)?.[0];
    const toPhase = target.data?.phase
      || PHASES.find(([phase]) => phase === target.group || `column-${phase}` === String(target.id))?.[0];
    if (!fromPhase) return;

    if (toPhase && toPhase !== fromPhase) {
      if (row.status === 'perdido') return;
      const fromIndex = PHASES.findIndex(([phase]) => phase === fromPhase);
      const toIndex = PHASES.findIndex(([phase]) => phase === toPhase);
      if (Math.abs(toIndex - fromIndex) !== 1) {
        setPhaseBlockNotice({
          from: PHASES[fromIndex]?.[1] || 'fase actual',
          to: PHASES[toIndex]?.[1] || 'fase de destino',
          message: 'El proceso comercial permite avanzar o volver una fase por vez.',
          missing: ['Mover la tarjeta a la fase inmediatamente anterior o siguiente'],
        });
        return;
      }
      setMoving(String(row.id));
      try {
        const destination = grouped[toPhase].filter((item) => String(item.id) !== String(row.id));
        const position = Number.isInteger(target.index) ? Math.max(0, Math.min(target.index, destination.length)) : destination.length;
        const phaseUpdate = await put(`/resources/leads/${row.id}`, { sales_phase: toPhase, kanban_position: position });
        if (phaseUpdate?.item?.sales_phase !== toPhase) {
          throw new Error('El servidor no confirmó el cambio de fase. La tarjeta permanecerá en su etapa actual.');
        }
        setRows((current) => current.map((item) => String(item.id) === String(row.id)
          ? { ...item, sales_phase: phaseUpdate.item.sales_phase, status: phaseUpdate.item.status, kanban_position: phaseUpdate.item.kanban_position }
          : item));
        await Promise.all(destination.map((item, index) => put(`/resources/leads/${item.id}`, { kanban_position: index < position ? index : index + 1 })));
        const refreshedRows = await load();
        const refreshed = refreshedRows?.find((item) => String(item.id) === String(row.id));
        if (refreshed?.sales_phase !== toPhase) {
          setToast('El servidor respondió al movimiento, pero la recarga no encontró la oportunidad en la fase destino. Revisa la fase guardada antes de continuar.');
        } else {
          setToast(`Oportunidad movida a ${PHASES[toIndex][1]}.`);
        }
      } catch (error) {
        if (Array.isArray(error.details) && error.details.length) {
          setPhaseBlockNotice({ from: PHASES[fromIndex]?.[1], to: PHASES[toIndex]?.[1], message: error.message, missing: error.details });
        } else setToast(error.message || 'No se pudo mover la oportunidad.');
        // El servidor es la fuente de verdad: vuelve a cargar la fase y el orden
        // guardados para que cualquier movimiento visual rechazado se revierta.
        await load();
      }
      finally { setMoving(''); }
      return;
    }

    if (!target.group || target.group !== fromPhase || source.index === target.index) return;
    const next = move(grouped, event);
    const orderedRows = next[fromPhase] || [];
    try {
      await Promise.all(orderedRows.map((item, position) => put(`/resources/leads/${item.id}`, { kanban_position: position })));
      setToast('Orden de la columna guardado.');
      await load();
    } catch (error) {
      setToast(error.message || 'No se pudo guardar el orden de las tarjetas.');
      await load();
    }
  };
  const onDragStart = () => { suppressClick.current = true; };
  const openCard = (id) => { if (!suppressClick.current) setDetailId(id); };
  const deleteOpportunity = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await del(`/resources/leads/${deleteTarget.id}`);
      setDeleteTarget(null);
      setToast('La ficha se borró correctamente.');
      await load();
    } catch (error) {
      setDeleteTarget(null);
      setToast(error.message || 'No se pudo borrar la ficha.');
    } finally { setDeleting(false); }
  };

  if (loading && !rows.length) return <div className="py-12"><Spinner /></div>;

  return <section className="commercial-kanban space-y-4 rounded-2xl border border-white/10 p-4 sm:p-5">
    <Toast message={toast} onClose={() => setToast('')} />
    <Modal open={!!phaseBlockNotice} onClose={() => setPhaseBlockNotice(null)} title="No puedes avanzar de fase"
      footer={<Button onClick={() => setPhaseBlockNotice(null)}>Entendido</Button>}>
      {phaseBlockNotice && <div className="space-y-3 text-sm text-slate-700">
        <p>{phaseBlockNotice.message || `Completa los requisitos antes de pasar de ${phaseBlockNotice.from} a ${phaseBlockNotice.to}.`}</p>
        {phaseBlockNotice.from && phaseBlockNotice.to && <p className="text-xs text-slate-500">Movimiento: {phaseBlockNotice.from} → {phaseBlockNotice.to}</p>}
        {phaseBlockNotice.missing?.length > 0 && <div className="rounded-xl border border-amber-300 bg-amber-50 p-3">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-amber-900">Información pendiente</p>
          <ul className="list-disc space-y-1 pl-5 text-sm text-amber-950">{phaseBlockNotice.missing.map((item) => <li key={item}>{item}</li>)}</ul>
        </div>}
      </div>}
    </Modal>
    <Modal open={!!deleteTarget} onClose={() => { if (!deleting) setDeleteTarget(null); }} title="Borrar ficha"
      footer={<><Button variant="secondary" disabled={deleting} onClick={() => setDeleteTarget(null)}>Cancelar</Button><Button variant="danger" loading={deleting} onClick={deleteOpportunity}><Trash2 size={15} /> Borrar ficha</Button></>}>
      {deleteTarget && <div className="space-y-3 text-sm text-slate-700">
        <p className="font-medium">¿Estás seguro de que quieres borrar la ficha de «{deleteTarget.company_name || deleteTarget.contact_name || 'esta oportunidad'}»?</p>
        <p>Se borrarán la oportunidad, sus seguimientos y sus cotizaciones. La ficha del cliente principal no se borrará.</p>
        <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">No se permite borrar fichas con contratos, proyectos, servicios de área o que ya hayan sido entregadas.</p>
        <p className="text-xs text-rose-700">Esta acción es permanente.</p>
      </div>}
    </Modal>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><h2 className="text-lg font-semibold text-white">Embudo comercial</h2><p className="text-sm text-slate-400">Arrastra cualquier parte de una tarjeta para moverla a otra fase u ordenar la columna.</p></div>
      <Button variant="secondary" onClick={load} loading={loading}><RefreshCw size={15} /> Actualizar</Button>
    </div>
    <DragDropProvider onDragStart={onDragStart} onDragEnd={(event) => { setTimeout(() => { suppressClick.current = false; }, 120); void onDragEnd(event); }}>
      <div className="flex snap-x gap-3 overflow-x-auto pb-3">
        {PHASES.map(([phase, title], index) => {
          const cards = grouped[phase] || [];
          const amount = cards.reduce((sum, row) => sum + Number(row.contract_amount || row.estimated_value || 0), 0);
          return <PhaseColumn key={phase} phase={phase} title={title} index={index} cards={cards} clientNames={clientNames} owners={owners} canManage={canManage && !moving} onOpen={openCard} onFill={setEditRecord} onDelete={setDeleteTarget} amount={amount} tone={PHASE_COLORS[index]} />;
        })}
      </div>
    </DragDropProvider>
    <ResourcePage entity="leads" compact hideFilters hideRecords clientRecords={clientRecords} initialDetailId={detailId} initialEditRecord={editRecord} onEditHandled={() => setEditRecord(null)} onDetailClose={() => setDetailId(null)} generateContract completeHandoff onChanged={load} />
  </section>;
}
