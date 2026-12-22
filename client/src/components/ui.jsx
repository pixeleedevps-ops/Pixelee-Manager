import { Children, forwardRef, isValidElement, lazy, Suspense, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Loader2, AlertTriangle, CircleHelp } from 'lucide-react';
const DataTable = lazy(() => import('./DataTable'));

/* ---------------- Modal ---------------- */
export function Modal({ open, onClose, title, children, footer, wide }) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const scrollY = window.scrollY;
    const previousBodyOverflow = document.body.style.overflow;
    const previousRootOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    const onKey = (e) => e.key === 'Escape' && onCloseRef.current?.();
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overflow = previousRootOverflow;
      window.scrollTo(0, scrollY);
    };
  }, [open]);

  if (!open) return null;
  return createPortal((
    <div className="fixed inset-0 z-[70] grid place-items-center overflow-y-auto overscroll-contain p-4 sm:p-6">
      <div className="absolute inset-0 bg-slate-950/35 backdrop-blur-xl" onClick={onClose} />
      <div
        className={`app-modal relative my-auto flex w-full min-h-0 max-h-[calc(100dvh-2rem)] sm:max-h-[90dvh] flex-col overflow-hidden rounded-2xl border border-white/70 bg-white/80 shadow-[0_24px_80px_rgba(0,0,0,0.32)] backdrop-blur-2xl ${wide ? 'max-w-3xl' : 'max-w-lg'}`}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-white/70 bg-white/45 px-5 py-4 sm:px-6">
          <h3 className="font-semibold text-slate-800">{title}</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 transition" aria-label="Cerrar">
            <X size={18} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6">{children}</div>
        {footer && (
          <div className="flex shrink-0 justify-end gap-2 border-t border-white/70 bg-white/55 px-5 py-4 sm:px-6">
            {footer}
          </div>
        )}
      </div>
    </div>
  ), document.body);
}

/* ---------------- Botón ---------------- */
export function Button({ children, variant = 'primary', loading, className = '', ...props }) {
  const variants = {
    primary: 'bg-[#b4ff1e] text-[#101208] hover:bg-[#c9ff52] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b4ff1e]/40 focus-visible:ring-offset-2',
    secondary: 'bg-[#171a15] text-slate-200 border border-slate-700 hover:bg-[#20241d]',
    danger: 'bg-red-600 text-white hover:bg-red-700',
    ghost: 'text-slate-300 hover:bg-white/5',
    success: 'bg-emerald-600 text-white hover:bg-emerald-700',
  };
  return (
    <button
      className={`inline-flex cursor-pointer items-center justify-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition disabled:opacity-50 disabled:cursor-not-allowed ${variants[variant]} ${className}`}
      disabled={loading || props.disabled}
      {...props}
    >
      {loading && <Loader2 size={15} className="animate-spin" />}
      {children}
    </button>
  );
}

/* ---------------- Campos ---------------- */
function FieldHelp({ label, help }) {
  const buttonRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState(null);
  const updatePosition = () => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    setPosition({ left: Math.min(Math.max(12, rect.left + rect.width / 2), window.innerWidth - 12), top: Math.max(12, rect.top - 8) });
  };
  useEffect(() => {
    if (!open) return undefined;
    updatePosition();
    const onScroll = () => updatePosition();
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    return () => { window.removeEventListener('scroll', onScroll, true); window.removeEventListener('resize', onScroll); };
  }, [open]);
  return (
    <>
      <button ref={buttonRef} type="button" aria-label={`Ayuda para ${label}`} aria-expanded={open}
        onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex h-4 w-4 items-center justify-center rounded-full text-slate-400 hover:text-[#b4ff1e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b4ff1e]">
        <CircleHelp size={14} aria-hidden="true" />
      </button>
      {open && position && createPortal(
        <span role="tooltip" style={{ left: position.left, top: position.top, transform: 'translate(-50%, -100%)' }}
          className="pointer-events-none fixed z-[9999] w-64 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2.5 text-left text-xs font-normal leading-relaxed text-white opacity-100 shadow-2xl">
          {help}
        </span>, document.body
      )}
    </>
  );
}

export function Field({ label, children, hint, required, help = hint || `Indica aquí ${String(label).toLowerCase()}.` }) {
  return (
    <label className="block mb-3">
      <span className="block text-xs font-semibold text-slate-600 mb-1">
        {label} {required && <span className="text-red-500">*</span>}{' '}
        <span className="inline-flex align-middle"><FieldHelp label={label} help={help} /></span>
      </span>
      {children}
      {hint && <span className="block text-xs text-slate-400 mt-1">{hint}</span>}
    </label>
  );
}

const inputCls =
  'w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#b4ff1e]/20 focus:border-[#b4ff1e] placeholder:text-slate-400';

export const Input = forwardRef(function Input(props, ref) {
  return <input {...props} ref={ref} className={`${inputCls} ${props.className || ''}`} />;
});

export function Select({ children, ...props }) {
  return (
    <select {...props} className={`${inputCls} ${props.className || ''}`}>
      {children}
    </select>
  );
}

export function Textarea(props) {
  return <textarea {...props} className={`${inputCls} ${props.className || ''}`} />;
}

/* ---------------- Badges ---------------- */
const badgeColors = {
  gray: 'bg-[#22271f] text-slate-300',
  green: 'bg-[#1a2912] text-[#c3ff6b]',
  red: 'bg-[#30191b] text-rose-300',
  yellow: 'bg-[#302714] text-amber-200',
  blue: 'bg-[#14272a] text-cyan-200',
  purple: 'bg-[#281d32] text-purple-200',
};

export function Badge({ color = 'gray', children }) {
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${badgeColors[color] || badgeColors.gray}`}>
      {children}
    </span>
  );
}

/** Colores para los valores REALES de los CHECK de Supabase. */
export const statusColor = (status) =>
  ({
    // positivos
    activo: 'green', activa: 'green', confirmado: 'green', firmado: 'green',
    aplicada: 'green', aprobada: 'green', pagada: 'green', pagado: 'green',
    aceptada: 'green', entregada: 'green', completada: 'green', finalizada: 'green',
    finalizado: 'green', ganado: 'green', resuelto: 'green', resuelta: 'green',
    cerrado: 'blue', cerrada: 'blue', renovado: 'green',
    // en curso / neutros
    pendiente: 'yellow', en_proceso: 'blue', en_revision: 'blue', enviada: 'blue',
    prospecto: 'blue', borrador: 'gray', pausado: 'yellow', pausada: 'yellow',
    planificada: 'blue', contactado: 'blue', calificado: 'blue', propuesta: 'blue',
    esperando_cliente: 'yellow', notificado: 'yellow', en_desarrollo: 'blue',
    // negativos
    cancelado: 'red', rechazada: 'red', vencida: 'red', vencido: 'red',
    anulada: 'red', bloqueado: 'red', bloqueada: 'red', perdido: 'red',
    reembolsado: 'red', suspendido: 'red', retirado: 'red', inactivo: 'gray',
    abierto: 'yellow', abierta: 'yellow', critica: 'red', alta: 'red', urgente: 'red',
  }[status] || 'gray');

/* ---------------- Stat card ---------------- */
export function StatCard({ icon: Icon, label, value, hint, tone = 'default' }) {
  const tones = {
    default: 'text-slate-100',
    green: 'text-[#b4ff1e]',
    red: 'text-rose-400',
    blue: 'text-cyan-300',
    amber: 'text-amber-300',
  };
  return (
    <div className={`app-stat-card bg-white rounded-xl border border-slate-200 p-5 flex items-start gap-4 shadow-sm tone-${tone}`}>
      {Icon && (
        <div className="stat-icon p-2.5 rounded-lg bg-slate-100 text-slate-600">
          <Icon size={18} />
        </div>
      )}
      <div className="min-w-0">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</p>
        <p className={`text-xl font-bold mt-1 truncate ${tones[tone]}`}>{value}</p>
        {hint && <p className="text-xs text-slate-400 mt-1">{hint}</p>}
      </div>
    </div>
  );
}

/* ---------------- Tabla ---------------- */
export function Table({ columns, children }) {
  const cellText = (node) => {
    if (node === null || node === undefined || typeof node === 'boolean') return '';
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(cellText).join(' ');
    if (isValidElement(node)) return cellText(node.props.children);
    return Children.toArray(node).map(cellText).join(' ');
  };
  const rows = Children.toArray(children).filter((row) => isValidElement(row)).map((row, index) => {
    const cells = Children.toArray(row.props.children).filter((cell) => isValidElement(cell));
    const data = { id: row.key ?? `summary-${index}` };
    cells.forEach((cell, cellIndex) => { data[`cell_${cellIndex}`] = cellText(cell.props.children); });
    data.__cells = cells.map((cell) => cell.props.children);
    return data;
  });
  const gridColumns = columns.map((column, index) => ({
    field: `cell_${index}`,
    headerName: column.label,
    minWidth: Math.max(110, Math.min(220, String(column.label || '').length * 9 + 42)),
    flex: 1,
    align: column.align === 'right' ? 'right' : 'left',
    headerAlign: column.align === 'right' ? 'right' : 'left',
    sortable: true,
    filterable: true,
    renderCell: (params) => <div className="min-w-0 max-w-full truncate">{params.row.__cells?.[index]}</div>,
  }));
  return <Suspense fallback={<div className="h-[360px] animate-pulse rounded-2xl border border-[#b4ff1e]/10 bg-[#10130f]" />}>
    <DataTable rows={rows} columns={gridColumns} height="360px" pageSizeOptions={[5, 10, 25, 50]} />
  </Suspense>;
}

export function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <div className="bg-white rounded-xl border border-dashed border-slate-300 p-12 text-center">
      {Icon && (
        <div className="mx-auto w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 mb-3">
          <Icon size={22} />
        </div>
      )}
      <p className="font-semibold text-slate-700">{title}</p>
      {description && <p className="text-sm text-slate-400 mt-1 max-w-md mx-auto">{description}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function Spinner({ className = '' }) {
  return (
    <div className={`flex items-center justify-center py-16 ${className}`}>
      <Loader2 className="animate-spin text-slate-400" size={26} />
    </div>
  );
}

/* ---------------- Confirm ---------------- */
export function ConfirmDialog({ open, onClose, onConfirm, title, message, confirmLabel = 'Eliminar', danger = true }) {
  const [loading, setLoading] = useState(false);
  const handle = async () => {
    setLoading(true);
    try {
      await onConfirm();
      onClose();
    } finally {
      setLoading(false);
    }
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title || 'Confirmar acción'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button variant={danger ? 'danger' : 'primary'} loading={loading} onClick={handle}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex gap-3 items-start">
        <div className="p-2 rounded-full bg-red-50 text-red-600 shrink-0">
          <AlertTriangle size={18} />
        </div>
        <p className="text-sm text-slate-600">{message}</p>
      </div>
    </Modal>
  );
}

/* ---------------- Toast simple ---------------- */
export function Toast({ message, onClose }) {
  const timer = useRef();
  useEffect(() => {
    if (!message) return;
    timer.current = setTimeout(onClose, 3200);
    return () => clearTimeout(timer.current);
  }, [message, onClose]);
  if (!message) return null;
  return (
    <div className="fixed bottom-5 right-5 z-[60] bg-slate-900 text-white text-sm px-4 py-3 rounded-lg shadow-xl">
      {message}
    </div>
  );
}

/* ---------------- Tabs ---------------- */
export function Tabs({ tabs, active, onChange, variant = 'primary', ariaLabel = 'Secciones' }) {
  const primary = variant === 'primary';
  const phaseNavigation = !primary && tabs.length === 6 && tabs.every((tab, index) => tab.id === `fase-${index + 1}`);
  return (
    <div role="tablist" aria-label={ariaLabel} className={primary
      ? 'flex flex-wrap items-center gap-2'
      : phaseNavigation
        ? 'grid grid-cols-3 gap-x-1 border-b border-slate-200 md:grid-cols-6'
      : 'flex gap-1 overflow-x-auto border-b border-slate-200'}>
      {tabs.map((t) => (
        <button
          key={t.id}
          onClick={() => onChange(t.id)}
          type="button"
          role="tab"
          aria-selected={active === t.id}
          className={primary
            ? `inline-flex min-h-10 cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl border px-4 py-2 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b4ff1e]/40 ${active === t.id
              ? 'border-[#b4ff1e] bg-[#b4ff1e] text-[#101208] shadow-sm'
              : 'border-slate-200 bg-white text-slate-600 hover:border-[#b4ff1e]/40 hover:text-[#b4ff1e]'}`
            : `inline-flex cursor-pointer items-center gap-2 border-b-2 ${phaseNavigation ? 'w-full min-w-0 justify-center whitespace-normal px-2 text-center text-xs sm:text-sm' : 'whitespace-nowrap px-4 text-sm'} py-2.5 font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b4ff1e]/30 ${active === t.id
              ? 'border-[#b4ff1e] text-[#b4ff1e]'
              : 'border-transparent text-slate-500 hover:text-slate-200'}`}
        >
          {primary && active === t.id && <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#101208]" />}
          {t.label}
          {t.count !== undefined && (
            <span className="ml-1.5 text-xs text-slate-400">({t.count})</span>
          )}
        </button>
      ))}
    </div>
  );
}
