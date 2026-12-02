import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Search, Plus, Pencil, Trash2, Eye, ChevronLeft, ChevronRight, ArrowRight,
  X, Inbox, ExternalLink, FolderKanban, Building2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { get, post, put, del } from '../lib/api';
import { resourceUrl } from '../lib/resourceNavigation';
import {
  fmtMoney, fmtNum, fmtDate, fmtDateTime, label, isMoneyField,
  toDateInput, toDateTimeInput,
} from '../lib/format';
import {
  Modal, Button, Field, Input, Select, Textarea, Badge, statusColor,
  Table, EmptyState, Spinner, ConfirmDialog, Toast,
} from './ui';

const COMMERCIAL_PHASES = [
  'prospecto_recibido', 'contacto_calificacion', 'alcance_definido',
  'propuesta_aprobada', 'contrato_firmado', 'anticipo_confirmado',
];

/* ─── Formateo de celdas según el tipo real del campo ─────────────────────── */
export function renderValue(field, value, fieldDef, options = {}, opts = {}) {
  if (value === null || value === undefined || value === '') return <span className="text-slate-300">—</span>;
  const type = fieldDef?.type || 's';
  const base = type.replace('!', '');

  if (base.startsWith('e:')) return <Badge color={statusColor(String(value))}>{label(value)}</Badge>;
  if (base.startsWith('a:')) return <span className="flex flex-wrap gap-1">{(Array.isArray(value) ? value : []).map((item) => <Badge key={item} color="blue">{label(item)}</Badge>)}</span>;
  if (base === 'b') return value ? <Badge color="green">Sí</Badge> : <Badge color="gray">No</Badge>;
  if (base === 'u') {
    const found = (options[field] || []).find((o) => o.id === value);
    return <span className="text-slate-700">{found?.label || String(value).slice(0, 8) + '…'}</span>;
  }
  if (base === 'd') return <span className="whitespace-nowrap">{fmtDate(value)}</span>;
  if (base === 'dt') return <span className="whitespace-nowrap">{fmtDateTime(value)}</span>;
  if (base === 'n' || base === 'i') {
    if (isMoneyField(field)) return <span className="tabular-nums whitespace-nowrap">{fmtMoney(value)}</span>;
    return <span className="tabular-nums">{fmtNum(value, 2)}</span>;
  }
  if (/(_url|^site_url|^file_url|^quote_url|^invoice_url|^contract_url|^receipt_url|^delivery_url|^panel_url|^admin_url)/.test(field)) {
    return (
      <a href={String(value)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[#5170ff] hover:underline">
        Ver enlace <ExternalLink size={12} />
      </a>
    );
  }
  const s = String(value);
  return <span className={opts.truncate !== false ? 'line-clamp-2' : ''}>{s.length > 90 ? s.slice(0, 90) + '…' : s}</span>;
}

/* ─── Columnas visibles: derivadas del esquema, sin columnas ficticias ────── */
function visibleColumns(def, items) {
  // Entidades de solo lectura generadas por triggers (activity_logs,
  // schema_migrations) no declaran campos editables: se derivan de la fila real.
  if (!Object.keys(def.fields).length && items?.length) {
    return Object.keys(items[0])
      .filter((k) => !['id', 'created_at', 'updated_at', 'old_data', 'new_data'].includes(k))
      .slice(0, 6)
      .map((k) => [k, { type: 's', label: label(k) }]);
  }
  const skip = /notes|description|_url$/i;
  const entries = Object.entries(def.fields).filter(([k]) => !skip.test(k));
  return (entries.length ? entries : Object.entries(def.fields)).slice(0, 6);
}

const RELATED_TABLE = {
  items: 'profit_distribution_items',
  metrics: 'campaign_metrics',
  quotes: 'quotes',
  follow_ups: 'follow_ups',
};

export function RelatedTable({ name, rows, schema, options, filters = {} }) {
  const table = RELATED_TABLE[name] || name;
  const def = schema?.entities.find((e) => e.table === table);
  if (!rows?.length) return null;
  const keys = Object.keys(rows[0])
    .filter((k) => !['id', 'created_at', 'updated_at', 'notes', 'old_data', 'new_data'].includes(k))
    .filter((k) => !k.endsWith('_id') || !Object.keys(rows[0]).some((x) => x === k.slice(0, -3)))
    .slice(0, 5);
  return (
    <div className="mb-5">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">
          {def?.label || label(name)} <span className="text-slate-400">({rows.length})</span>
        </h4>
        {resourceUrl(table, { filters }) && <Link to={resourceUrl(table, { filters })} className="text-xs font-semibold text-[#5170ff] hover:underline">Abrir administración</Link>}
      </div>
      <div className="overflow-x-auto border border-slate-200 rounded-lg">
        <table className="w-full text-xs">
          <thead className="bg-slate-50">
            <tr>{keys.map((k) => <th key={k} className="px-3 py-2 text-left font-semibold text-slate-500">{def?.fields?.[k]?.label || label(k)}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.slice(0, 12).map((r, i) => (
              <tr key={r.id || i} className="hover:bg-slate-50">
                {keys.map((k) => (
                  <td key={k} className="px-3 py-2 text-slate-600">
                    {name === 'projects' && k === 'project_name' && r.id
                      ? <Link to={`/proyectos/${r.id}`} className="font-medium text-[#5170ff] hover:underline">{r[k] || 'Proyecto'}</Link>
                      : renderValue(k, r[k], def?.fields?.[k], options)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ─── Control de formulario generado desde el tipo real ───────────────────── */
function FormField({ name, def, value, onChange, options }) {
  const type = def.type.replace('!', '');
  const common = { value: value ?? '', onChange: (e) => onChange(name, e.target.value) };
  const opts = options[name] || [];
  const fieldHelp = {
    code: 'Código interno para identificar el registro. Ejemplo: CLI-001 o PRY-2026-014.',
    company_name: 'Nombre legal de la empresa o nombre completo si es persona natural. Ejemplo: Pixelée S.A.S.',
    client_type: 'Elige Persona para una persona natural o Empresa para una organización.',
    document_type: 'Tipo de identificación del cliente. Ejemplo: NIT, CC o pasaporte.',
    document_number: 'Número de identificación sin puntos ni espacios. Ejemplo: 901234567-8.',
    email: 'Correo de contacto válido. Ejemplo: nombre@empresa.com.',
    phone: 'Teléfono con indicativo de país cuando aplique. Ejemplo: +57 300 123 4567.',
    website: 'Dirección pública del sitio, incluyendo https://. Ejemplo: https://empresa.com.',
    address: 'Dirección física principal, incluyendo ciudad o referencias si ayudan a ubicarla.',
    city: 'Ciudad donde está ubicado el cliente o donde se presta el servicio.',
    country: 'País del cliente. Ejemplo: Colombia.',
    industry: 'Actividad económica o sector del cliente. Ejemplo: salud, educación o comercio.',
    notes: 'Información adicional útil para el equipo. Evita contraseñas, tokens y datos sensibles.',
    name: 'Nombre breve y reconocible. Ejemplo: Campaña Meta Ads – lanzamiento junio.',
    channel: 'Canal usado para la campaña o el contacto. Ejemplo: Instagram, Google Ads, correo o llamada.',
    objective: 'Resultado que se busca. Ejemplo: generar 30 prospectos o aumentar solicitudes de cotización.',
    budget: 'Presupuesto planeado en la moneda indicada; registra solo el valor numérico.',
    start_date: 'Fecha en que inicia la campaña, periodo o actividad.',
    end_date: 'Fecha prevista de cierre. Debe ser igual o posterior a la fecha de inicio.',
    company_name_lead: 'Empresa del prospecto. Si aún no tiene empresa, puedes dejarlo vacío.',
    contact_name: 'Nombre de la persona con quien se habló o a quien se contactará.',
    source: 'Dónde se conoció el prospecto. Ejemplo: referido, formulario web, Instagram o evento.',
    interest: 'Producto o servicio que busca el prospecto y necesidad que manifestó.',
    estimated_value: 'Valor aproximado de la oportunidad comercial, antes de cerrar la venta.',
    approximate_budget: 'Presupuesto aproximado que el cliente tiene disponible para resolver esta necesidad. Ejemplo: 2500000 para $2.500.000 COP. Confirma la moneda en las notas si no es COP.',
    estimated_timeline: 'Cuándo necesita iniciar o recibir el servicio. Ejemplo: “Iniciar en febrero” o “entrega en 6 semanas”.',
    decision_maker: 'Nombre y cargo de quien aprueba la compra o firma el contrato. Ejemplo: “Laura Gómez, gerente de mercadeo”.',
    sales_phase: 'Fase del proceso comercial. Avanza una fase a la vez; el servidor valida reuniones, cotización, contrato y anticipo antes de permitir el cierre.',
    destination_area: 'Área que recibirá el servicio después del cierre comercial: Marketing, Desarrollo u Operaciones. Desarrollo crea un proyecto; Marketing y Operaciones reciben un servicio activo.',
    destination_areas: 'Selecciona todas las áreas que recibirán trabajo de esta venta. Si eliges Desarrollo, se crea un proyecto; Marketing y Operaciones reciben sus propios registros de servicio. Una venta puede llegar a más de un equipo.',
    meeting_date: 'Fecha y hora acordadas para la reunión comercial. Ejemplo: selecciona el día y la hora confirmados con el contacto.',
    meeting_summary: 'Resume la necesidad, los acuerdos y los próximos pasos de la reunión. Ejemplo: “Requiere tienda en línea; enviamos alcance el jueves y revisamos presupuesto el viernes”.',
    agreed_scope: 'Describe exactamente qué se vendió y qué resultado se entregará. Evita frases generales; incluye servicios, alcance y límites acordados.',
    accepted_quote_id: 'Selecciona la cotización de este prospecto que el cliente aceptó. La fase no avanzará si está en borrador o pertenece a otra oportunidad.',
    contract_amount: 'Único valor del proyecto, en COP. Lo registra Comercial una vez; al ganar la oportunidad se copia automáticamente al proyecto y a los reportes. Las demás áreas solo pueden consultarlo.',
    contract_url: 'Enlace seguro al contrato firmado, por ejemplo un archivo de Drive con acceso para el equipo. No incluyas contraseñas en el enlace.',
    contract_sent_at: 'Fecha y hora en que se envió el contrato al cliente.',
    contract_signed_at: 'Fecha y hora en que el cliente firmó el contrato.',
    deposit_percentage: 'Porcentaje de anticipo que exige el contrato. Se usa para calcular el mínimo que debe estar confirmado antes del traspaso. Ejemplo: 50.',
    deposit_received: 'Valor del anticipo efectivamente recibido y verificado, en COP. Debe alcanzar el porcentaje acordado del contrato.',
    deposit_confirmed_at: 'Fecha y hora en que el equipo verificó que el anticipo se recibió.',
    deposit_receipt_url: 'Enlace al comprobante del anticipo recibido. Guárdalo en el espacio documental autorizado para el equipo.',
    closed_at: 'Se completa automáticamente al cerrar como Ganado o Perdido.',
    loss_reason: 'Motivo concreto por el que no se concretó la oportunidad. Ejemplo: eligió otro proveedor o aplazó el proyecto.',
    handed_off_at: 'Se completa automáticamente cuando el cliente y el servicio se entregan al área responsable.',
    status: 'Para oportunidades abiertas, el estado se sincroniza con la fase comercial. Usa Ganado solo cuando el anticipo esté confirmado; usa Perdido con su motivo.',
    assigned_to: 'Persona del equipo responsable de atender este registro o realizar el siguiente paso.',
    project_id: 'Proyecto que ejecutará el equipo de Desarrollo. Es obligatorio para Desarrollo; los servicios de Marketing y Operaciones no necesitan proyecto.',
    converted_client_id: 'Cliente creado a partir de este prospecto. Selecciónalo cuando la oportunidad se convierta.',
    follow_up_date: 'Día y hora del próximo contacto o de la actividad de seguimiento.',
    description: 'Describe qué se hizo o qué debe hacerse. Ejemplo: llamar para revisar la propuesta enviada.',
    result: 'Resumen del resultado del contacto. Ejemplo: pidió una cotización y espera respuesta el viernes.',
    impressions: 'Cantidad de veces que se mostró el anuncio; usa el dato del periodo que estás registrando.',
    clicks: 'Cantidad de clics recibidos en ese mismo periodo.',
    leads: 'Cantidad de prospectos atribuidos a la campaña durante ese periodo.',
    conversions: 'Cantidad de prospectos que completaron el objetivo definido para la campaña.',
    spent: 'Dinero realmente invertido en el periodo. No es el presupuesto planeado.',
    recorded_at: 'Fecha del periodo al que corresponden estas métricas.',
    renewal_date: 'Fecha en que se completó o se completará la renovación.',
    expiration_date: 'Fecha en que vence el dominio, servicio, documento o licencia.',
    domain_name: 'Dominio sin protocolo ni ruta. Ejemplo: empresa.com.',
    site_url: 'URL completa del sitio, incluyendo https://. Ejemplo: https://empresa.com.',
    panel_url: 'Enlace para entrar al panel del proveedor. No escribas contraseñas aquí.',
    admin_url: 'Enlace a la pantalla administrativa del sitio. No incluyas credenciales en la URL.',
    amount: 'Valor monetario del movimiento; registra solo el número y confirma la moneda del registro.',
    percentage: 'Porcentaje de participación entre 0 y 100. Ejemplo: 25 para 25%.',
    rating: 'Calificación entre 1 y 5, donde 1 es muy baja y 5 es excelente.',
    priority: 'Nivel de urgencia para organizar el trabajo: baja, media, alta o urgente.',
  };
  const help = fieldHelp[name] || (type.startsWith('e:')
    ? `Selecciona una de las opciones disponibles para “${def.label}”.`
    : type === 'u'
      ? `Vincula este registro con el elemento relacionado. Ejemplo: selecciona el cliente al que corresponde. Si no aparece, créalo primero en su módulo.`
      : type === 'b'
        ? `Activa esta casilla si ${String(def.label).toLowerCase()} aplica; déjala desactivada si no aplica.`
        : type === 'd' || type === 'dt'
          ? `Indica la fecha${type === 'dt' ? ' y hora' : ''} correspondiente a “${def.label}”.`
          : type === 'n' || type === 'i'
            ? `Escribe el valor numérico de “${def.label}”${type === 'i' ? ' como un número entero' : ''}. Usa 0 si no aplica y el campo lo permite.`
            : /url/.test(name)
              ? `Pega una dirección web completa que comience con https://. No incluyas usuarios, contraseñas ni tokens.`
              : /description|notes|comments|reason|objective|interest|result/i.test(name)
                ? `Resume la información de “${def.label}” con contexto suficiente para que otra persona del equipo pueda entenderla. Ejemplo: qué pasó, qué se necesita y cuál es el siguiente paso.`
                : `Escribe ${String(def.label).toLowerCase()} de forma clara y específica. Ejemplo: usa un nombre o dato que el equipo pueda reconocer y buscar después.`);

  if (type.startsWith('a:')) {
    const values = def.values || type.slice(2).split(',');
    const selected = Array.isArray(value) ? value : [];
    return <Field label={def.label} required={def.required} help={help}>
      <div className="flex flex-wrap gap-2">{values.map((option) => <label key={option} className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${selected.includes(option) ? 'border-[#5170ff] bg-[#eef1ff] text-[#405ee8]' : 'border-slate-200 text-slate-600'}`}>
        <input type="checkbox" checked={selected.includes(option)} onChange={(e) => onChange(name, e.target.checked ? [...selected, option] : selected.filter((item) => item !== option))} />{label(option)}
      </label>)}</div>
    </Field>;
  }
  if (type.startsWith('e:')) {
    const values = def.values || type.slice(2).split(',');
    return (
      <Field label={def.label} required={def.required} help={help}>
        <Select {...common}>
          <option value="">— Seleccionar —</option>
          {values.map((v) => <option key={v} value={v}>{label(v)}</option>)}
        </Select>
      </Field>
    );
  }
  if (type === 'u') {
    return (
      <Field label={def.label} required={def.required} help={help}
        hint={opts.length ? undefined : name === 'accepted_quote_id'
          ? 'No hay cotizaciones aceptadas para este prospecto. En Fase 3 crea o edita su cotización y actualiza su estado cuando el cliente la apruebe.'
          : 'No hay registros relacionados todavía. Créalos primero en su módulo.'}>
        <Select {...common}>
          <option value="">— Seleccionar —</option>
          {opts.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
        </Select>
      </Field>
    );
  }
  if (type === 'b') {
    return (
      <Field label={def.label} required={def.required} help={help}>
        <label className="inline-flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" className="w-4 h-4" checked={!!value}
            onChange={(e) => onChange(name, e.target.checked)} />
          Sí / activo
        </label>
      </Field>
    );
  }
  if (type === 'd') return <Field label={def.label} required={def.required} help={help}><Input type="date" {...common} /></Field>;
  if (type === 'dt') return <Field label={def.label} required={def.required} help={help}><Input type="datetime-local" {...common} /></Field>;
  if (type === 'n' || type === 'i') {
    return <Field label={def.label} required={def.required} help={help}><Input type="number" step={type === 'i' ? '1' : '0.01'} {...common} /></Field>;
  }
  if (/_url$/.test(name)) return <Field label={def.label} required={def.required} help={help}><Input type="url" placeholder="https://drive.google.com/…" {...common} /></Field>;
  if (/notes|description|summary|scope/i.test(name)) return <Field label={def.label} required={def.required} help={help}><Textarea rows={3} {...common} /></Field>;
  return <Field label={def.label} required={def.required} help={help}><Input type="text" {...common} /></Field>;
}

/* ─── Página de recurso ───────────────────────────────────────────────────── */
export default function ResourcePage({
  entity, title, description, compact = false,
  defaultFilters = {}, onChanged, onFiltersCleared, display = 'table', summaryFields = [], autoCreate = false, onAutoCreateHandled,
  visibleFields, allowCreate, allowEdit, allowDelete, hideFilters = false,
}) {
  const { schema, schemaLoading, options, reloadOptions, can, user } = useAuth();
  const def = useMemo(
    () => schema?.entities.find((e) => e.entity === entity) || null,
    [schema, entity]
  );
  useEffect(() => {
    if (!def) return;
    const keys = (def.filters || []).filter((key) => def.fields[key]?.type.replace('!', '') === 'u');
    if (keys.length) reloadOptions(keys);
  }, [def, reloadOptions]);

  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 25;
  const [searchInput, setSearchInput] = useState('');
  const [q, setQ] = useState('');
  const [filters, setFilters] = useState(defaultFilters);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [form, setForm] = useState(null);
  const [formValues, setFormValues] = useState({});
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [detail, setDetail] = useState(null);
  const [confirm, setConfirm] = useState(null);

  // Debounce de búsqueda
  useEffect(() => {
    const t = setTimeout(() => { setQ(searchInput); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const load = useCallback(async (signal) => {
    if (!def) return;
    setLoading(true);
    setError('');
    try {
      const data = await get(`/resources/${entity}`, { q, page, pageSize, ...filters }, { signal });
      setItems(data.items || []);
      setTotal(data.total || 0);
    } catch (e) {
      if (e.name !== 'AbortError') setError(e.message);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [def, entity, q, page, pageSize, filters]);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const optionKeys = Object.entries(def?.fields || {}).filter(([, field]) => field.type.replace('!', '') === 'u').map(([key]) => key);
  const openCreate = async () => {
    if (!def) return;
    await reloadOptions(optionKeys);
    const initial = {};
    for (const [k, f] of Object.entries(def.fields)) {
      initial[k] = f.type.replace('!', '') === 'b' ? false : '';
    }
    for (const [k, v] of Object.entries(defaultFilters)) if (k in initial) initial[k] = v;
    setFormValues(initial);
    setFormError('');
    setForm({ mode: 'create' });
  };

  const canManage = !!def && !def.readonly && !!def.manage && can(def.manage);
  const canDelete = allowDelete === false ? false : entity === 'clients'
    ? !!def?.deleteRoles?.includes(user?.role)
    : canManage && !!def?.deletable;
  const canCreate = allowCreate !== false && !!def?.creatable && canManage;
  const canEdit = allowEdit !== false && canManage;
  const autoCreateHandled = useRef(false);
  useEffect(() => {
    if (!autoCreate) {
      autoCreateHandled.current = false;
      return;
    }
    if (!def || autoCreateHandled.current) return;
    autoCreateHandled.current = true;
    if (!canCreate) {
      onAutoCreateHandled?.();
      return;
    }
    openCreate().finally(() => onAutoCreateHandled?.());
  }, [autoCreate, def, canCreate, reloadOptions, onAutoCreateHandled]);

  if (!def) {
    if (schemaLoading) return <Spinner />;
    return <EmptyState icon={Inbox} title="Esquema no disponible" description="No se pudo cargar la definición de esta entidad desde Supabase." />;
  }

  const columns = visibleColumns(def, items);
  const hasRowIdentity = items.some((row) => row.id !== null && row.id !== undefined);
  const detailFields = Object.keys(def.fields).length
    ? Object.entries(def.fields)
    : Object.entries(detail?.item || {})
        .filter(([k]) => !['old_data', 'new_data'].includes(k))
        .map(([k]) => [k, { type: k.includes('date') || k.includes('_at') ? 'dt' : 's', label: label(k) }]);
  const pages = Math.max(1, Math.ceil(total / pageSize));

  const openEdit = async (item) => {
    await reloadOptions(optionKeys, true, entity === 'leads' ? { lead_id: item.id } : {});
    const vals = {};
    for (const [k, f] of Object.entries(def.fields)) {
      const t = f.type.replace('!', '');
      let v = item[k] ?? '';
      if (t === 'd') v = toDateInput(v);
      else if (t === 'dt') v = toDateTimeInput(v);
      else if (t === 'b') v = !!v;
      else if (v === null) v = '';
      vals[k] = v;
    }
    setFormValues(vals);
    setFormError('');
    setForm({ mode: 'edit', item });
  };

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setFormError('');
    try {
      const payload = Object.fromEntries(Object.entries(formValues).filter(([key]) =>
        (!visibleFields?.length || visibleFields.includes(key)) && !(entity === 'projects' && key === 'total_amount') &&
        !(entity === 'leads' && form?.item?.status === 'ganado' && key === 'status')
      ));
      if (form.mode === 'edit') await put(`/resources/${entity}/${form.item.id}`, payload);
      else await post(`/resources/${entity}`, payload);
      setForm(null);
      setToast(form.mode === 'edit' ? 'Registro actualizado.' : 'Registro creado.');
      await reloadOptions(optionKeys, true);
      await load();
      onChanged?.();
    } catch (err) {
      setFormError(err.message + (err.details?.length ? ` — ${err.details.join(' · ')}` : ''));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    try {
      await del(`/resources/${entity}/${confirm.id}`);
      setToast('Registro eliminado.');
      setConfirm(null);
      await reloadOptions(optionKeys, true);
      await load();
      onChanged?.();
    } catch (e) {
      setToast(e.message);
      setConfirm(null);
    }
  };

  const advanceLead = async (row) => {
    const phaseIndex = COMMERCIAL_PHASES.indexOf(row.sales_phase || 'prospecto_recibido');
    const nextPhase = COMMERCIAL_PHASES[phaseIndex + 1];
    if (entity !== 'leads' || !nextPhase) return;
    try {
      await put(`/resources/leads/${row.id}`, { sales_phase: nextPhase });
      setToast(`Oportunidad avanzada a Fase ${phaseIndex + 2}.`);
      await load();
      onChanged?.();
    } catch (e) {
      setToast(e.message);
    }
  };

  const openDetail = async (id) => {
    try { setDetail(await get(`/resources/${entity}/${id}/detail`)); }
    catch (e) { setToast(e.message); }
  };

  const filterFields = def.filters.map((f) => {
    const fd = def.fields[f];
    const values = fd?.type.startsWith('e:') ? (fd.values || fd.type.slice(2).split(',')) : def.filterValues?.[f] || null;
    return { key: f, label: fd?.label || label(f), values, options: options[f] || [] };
  });

  return (
    <div className={compact ? '' : 'space-y-5'}>
      <Toast message={toast} onClose={() => setToast('')} />

      {!compact && (
        <div className="flex flex-wrap justify-between items-end gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">{title || def.label}</h1>
            <p className="text-sm text-slate-500 mt-0.5">{description || `Gestión de ${def.label.toLowerCase()} · datos reales de Supabase`}</p>
          </div>
          {canCreate && <Button onClick={openCreate}><Plus size={16} /> Nuevo</Button>}
        </div>
      )}
      {compact && canCreate && (
        <div className="flex justify-end mb-3"><Button onClick={openCreate}><Plus size={16} /> Nuevo</Button></div>
      )}

      {def.hint && <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">{def.hint}</p>}

      {/* Barra de búsqueda y filtros */}
      {!hideFilters && <div className="resource-filters flex flex-wrap gap-2 items-center">
        <div className="relative min-w-[220px] flex-1">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input className="pl-9" placeholder={`Buscar en ${def.label.toLowerCase()}…`}
            value={searchInput} onChange={(e) => setSearchInput(e.target.value)} />
        </div>
        {filterFields.map((f) => (
          <div key={f.key} className="min-w-[150px]">
            {f.values ? (
              <Select value={filters[f.key] || ''} onChange={(e) => { setFilters({ ...filters, [f.key]: e.target.value }); setPage(1); }}>
                <option value="">{f.label}: todos</option>
                {f.values.map((v) => <option key={v} value={v}>{label(v)}</option>)}
              </Select>
            ) : f.options.length ? (
              <Select value={filters[f.key] || ''} onChange={(e) => { setFilters({ ...filters, [f.key]: e.target.value }); setPage(1); }}>
                <option value="">{f.label}: todos</option>
                {f.options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
              </Select>
            ) : null}
          </div>
        ))}
        {(q || Object.values(filters).some(Boolean)) && (
          <Button variant="ghost" className="!px-3 !py-2" onClick={() => { setSearchInput(''); setQ(''); setFilters({}); setPage(1); onFiltersCleared?.(); }}>
            <X size={14} /> Limpiar
          </Button>
        )}
      </div>}

      {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg px-4 py-3">{error}</div>}

      {loading ? <Spinner /> : items.length === 0 ? (
        <EmptyState icon={Inbox} title="Sin registros"
          description={q || Object.values(filters).some(Boolean)
            ? 'No hay resultados con esos filtros. Prueba a limpiar la búsqueda.'
            : `Todavía no hay ${def.label.toLowerCase()} en la base de datos. Crea el primero con el botón «Nuevo».`}
          action={canCreate ? <Button onClick={openCreate}><Plus size={16} /> Crear registro</Button> : null} />
      ) : display === 'cards' ? (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {items.map((row) => {
              const fields = summaryFields.map((key) => [key, def.fields[key]]).filter(([, field]) => field);
              const primary = fields[0];
              const secondary = fields.slice(1, 5);
              return (
                <article key={row.id} className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 flex flex-col min-w-0">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-10 h-10 shrink-0 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center">
                      {entity === 'clients' ? <Building2 size={19} /> : <FolderKanban size={19} />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="font-semibold text-slate-800 truncate">{primary ? row[primary[0]] || 'Sin nombre' : def.label}</h3>
                      {primary && <p className="text-xs text-slate-400 mt-0.5">{primary[1].label}</p>}
                    </div>
                  </div>
                  <dl className="mt-4 space-y-2 flex-1">
                    {secondary.map(([field, fieldDef]) => (
                      <div key={field} className="flex justify-between gap-3 text-sm">
                        <dt className="text-slate-400 shrink-0">{fieldDef.label}</dt>
                        <dd className="text-right text-slate-700 min-w-0">{renderValue(field, row[field], fieldDef, options)}</dd>
                      </div>
                    ))}
                  </dl>
                  <div className="flex items-center justify-between gap-2 border-t border-slate-100 mt-4 pt-3">
                    <button onClick={() => openDetail(row.id)} className="inline-flex items-center gap-1.5 text-sm font-medium text-[#5170ff] hover:text-[#405ee8]">
                      <Eye size={15} /> Ver ficha y relaciones
                    </button>
                    <div className="flex items-center">
                      {canEdit && <button onClick={() => openEdit(row)} className="p-1.5 text-slate-400 hover:text-slate-800" title="Editar"><Pencil size={15} /></button>}
                      {canDelete && <button onClick={() => setConfirm({ id: row.id, name: row[primary?.[0]] })} className="p-1.5 text-slate-400 hover:text-red-600" title="Eliminar"><Trash2 size={15} /></button>}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-500">
            <span>{total} registro(s) · página {page} de {pages}</span>
            <div className="flex items-center gap-2">
              <Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft size={15} /> Anterior</Button>
              <Button variant="secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>Siguiente <ChevronRight size={15} /></Button>
            </div>
          </div>
        </>
      ) : (
        <>
          <Table columns={[...columns.map(([, f]) => ({ label: f.label })), ...((hasRowIdentity || canEdit || canDelete) ? [{ label: 'Acciones', align: 'right' }] : [])]}>
            {items.map((row, index) => (
              <tr key={row.id ?? row.filename ?? `${entity}-${index}`} className="resource-row hover:bg-slate-50/70">
                {columns.map(([k, f]) => <td key={k} className="px-4 py-3 text-slate-600">{renderValue(k, row[k], f, options)}</td>)}
                {(hasRowIdentity || canEdit || canDelete) && <td className="px-4 py-3 text-right whitespace-nowrap">
                  {row.id != null && <button onClick={() => openDetail(row.id)} className="p-1.5 text-slate-400 hover:text-[#5170ff]" title="Ver detalle"><Eye size={15} /></button>}
                  {canEdit && <button onClick={() => openEdit(row)} className="p-1.5 text-slate-400 hover:text-slate-800" title="Editar"><Pencil size={15} /></button>}
                  {entity === 'leads' && canManage && COMMERCIAL_PHASES.indexOf(row.sales_phase || 'prospecto_recibido') >= 0 && COMMERCIAL_PHASES.indexOf(row.sales_phase || 'prospecto_recibido') < COMMERCIAL_PHASES.length - 1 && <button onClick={() => advanceLead(row)} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[#5170ff] hover:bg-[#eef1ff]" title={`Avanzar a Fase ${COMMERCIAL_PHASES.indexOf(row.sales_phase || 'prospecto_recibido') + 2}`}><ArrowRight size={14} /> Fase {COMMERCIAL_PHASES.indexOf(row.sales_phase || 'prospecto_recibido') + 2}</button>}
                  {entity === 'leads' && canManage && row.sales_phase === 'alcance_definido' && <button onClick={() => openDetail(row.id)} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[#5170ff] hover:bg-[#eef1ff]">Preparar cotización</button>}
                  {canDelete && <button onClick={() => setConfirm({ id: row.id, name: row[columns[0][0]] })} className="p-1.5 text-slate-400 hover:text-red-600" title="Eliminar"><Trash2 size={15} /></button>}
                </td>}
              </tr>
            ))}
          </Table>

          <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-500">
            <span>{total} registro(s) · página {page} de {pages}</span>
            <div className="flex items-center gap-2">
              <Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft size={15} /> Anterior</Button>
              <Button variant="secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>Siguiente <ChevronRight size={15} /></Button>
            </div>
          </div>
        </>
      )}

      {/* Formulario crear/editar */}
      <Modal open={!!form} onClose={() => setForm(null)} wide
        title={form?.mode === 'edit' ? `Editar ${def.label.toLowerCase()}` : `Nuevo ${def.label.toLowerCase()}`}
        footer={<>
          <Button variant="secondary" onClick={() => setForm(null)}>Cancelar</Button>
          <Button onClick={save} loading={saving}>Guardar</Button>
        </>}>
        <form onSubmit={save} className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
          {Object.entries(def.fields).map(([name, f]) => {
            if (visibleFields?.length && !visibleFields.includes(name)) return null;
            if (entity === 'projects' && name === 'total_amount') return null;
            if (entity === 'leads' && form?.item?.status === 'ganado' && name === 'status') return null;
            if (entity === 'client_service_engagements' && name === 'project_id' && formValues.department === 'Marketing') return null;
            const fieldDef = entity === 'client_service_engagements' && name === 'project_id' && formValues.department === 'Desarrollo'
              ? { ...f, required: true }
              : f;
            return <FormField key={name} name={name} def={fieldDef} value={formValues[name]}
              onChange={(k, v) => setFormValues((prev) => ({ ...prev, [k]: v, ...(entity === 'client_service_engagements' && k === 'department' && v === 'Marketing' ? { project_id: '' } : {}) }))} options={options} />;
          })}
          {formError && <div className="sm:col-span-2 bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg px-3 py-2">{formError}</div>}
        </form>
      </Modal>

      {/* Vista de detalle con relaciones */}
      <Modal open={!!detail} onClose={() => setDetail(null)} wide title={`Detalle · ${def.label}`}>
        {detail && (
          <>
            {entity === 'leads' && detail.item.sales_phase === 'alcance_definido' && (
              <section className="mb-6 rounded-xl border border-indigo-100 bg-indigo-50/40 p-4">
                <h3 className="mb-1 text-sm font-bold text-slate-800">Cotización de esta oportunidad</h3>
                <p className="mb-3 text-xs text-slate-600">Créala aquí, agrega sus conceptos y actualiza la misma cotización si el cliente pide cambios. Márcala como enviada y luego como aceptada cuando el cliente la apruebe.</p>
                <ResourcePage entity="quotes" compact hideFilters defaultFilters={{ lead_id: detail.item.id }} />
              </section>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 mb-6">
              {detailFields.map(([k, f]) => (
                <div key={k} className="py-2 border-b border-slate-100">
                  <p className="text-xs text-slate-400">{f.label}</p>
                  <div className="text-sm text-slate-800 mt-0.5">{renderValue(k, detail.item[k], f, options, { truncate: false })}</div>
                </div>
              ))}
            </div>
            {entity === 'quotes' ? (
              <section className="mt-5 rounded-xl border border-slate-200 p-4">
                <h3 className="mb-1 text-sm font-bold text-slate-800">Conceptos de la cotización</h3>
                <p className="mb-3 text-xs text-slate-500">Agrega servicios, cantidades y precios. Los cambios se guardan en esta cotización vigente.</p>
                <ResourcePage entity="quote_items" compact hideFilters defaultFilters={{ quote_id: detail.item.id }} />
              </section>
            ) : entity !== 'leads' || detail.item.sales_phase !== 'alcance_definido' ? <>
              <h3 className="text-sm font-bold text-slate-700 mb-3">Información relacionada</h3>
              {Object.entries(detail.related).filter(([, rows]) => rows?.length).length === 0
                ? <p className="text-sm text-slate-400">No hay registros relacionados todavía.</p>
                : Object.entries(detail.related).map(([key, rows]) => (
                      <RelatedTable key={key} name={key} rows={rows} schema={schema} options={options}
                        filters={def.entity === 'clients' ? { client_id: detail.item.id } : def.entity === 'projects' ? { project_id: detail.item.id } : {}} />
                ))}
            </> : null}
            {Object.keys(detail.related).length > 0 && (
              <div className="mt-5 border-t border-slate-100 pt-4">
                <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Administrar información relacionada</h4>
                <div className="flex flex-wrap gap-2">
                  {Object.keys(detail.related).map((key) => {
                    const table = RELATED_TABLE[key] || key;
                    const contextualFilters = def.entity === 'clients' ? { client_id: detail.item.id } : def.entity === 'projects' ? { project_id: detail.item.id } : {};
                    const destination = resourceUrl(table, { filters: contextualFilters });
                    const relatedDef = schema?.entities.find((item) => item.entity === table || item.table === table);
                    return destination ? <Link key={key} to={destination} className="rounded-full border border-slate-200 px-3 py-1.5 text-xs font-medium text-[#5170ff] hover:border-[#5170ff]/40 hover:bg-[#5170ff]/5">{relatedDef?.label || label(key)}</Link> : null;
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </Modal>

      <ConfirmDialog open={!!confirm} onClose={() => setConfirm(null)} onConfirm={remove}
        title="Eliminar registro"
        message={`¿Eliminar «${confirm?.name || 'este registro'}»? Esta acción no se puede deshacer. Si tiene registros relacionados, la base de datos impedirá el borrado.`} />
    </div>
  );
}
