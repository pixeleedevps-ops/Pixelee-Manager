import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Plus, Pencil, Trash2, Eye, ChevronLeft, ChevronRight, ArrowLeft, ArrowRight,
  X, Inbox, ExternalLink, FolderKanban, Building2, FileSignature,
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
  EmptyState, Spinner, ConfirmDialog, Toast,
} from './ui';
import DataTable from './DataTable';
import PautaRedesContracts from './PautaRedesContracts';

const COMMERCIAL_PHASES = [
  'prospecto_recibido', 'contacto_calificacion', 'alcance_definido',
  'propuesta_aprobada', 'contrato_firmado', 'anticipo_confirmado',
];
const COMMERCIAL_PHASE_LABELS = [
  'Nuevo prospecto', 'Contacto y reunión', 'Cotización', 'Propuesta aceptada', 'Contrato', 'Anticipo y entrega',
];
const LEAD_PHASE_FIELDS = [
  ['company_name', 'contact_name', 'email', 'phone', 'source', 'interest', 'assigned_to', 'converted_client_id', 'status', 'loss_reason', 'notes'],
  ['approximate_budget', 'estimated_timeline', 'decision_maker', 'meeting_date', 'meeting_summary', 'status', 'loss_reason', 'notes'],
  ['status', 'loss_reason', 'notes'],
  ['status', 'loss_reason', 'notes'],
  ['status', 'loss_reason', 'contract_amount', 'contract_url', 'contract_sent_at', 'contract_signed_at', 'notes'],
  ['destination_areas', 'agreed_scope', 'deposit_percentage', 'deposit_received', 'deposit_confirmed_at', 'deposit_receipt_url', 'notes'],
];
const LEAD_PHASE_ONE_LABELS = {
  company_name: 'Nombre de la empresa o cliente',
  contact_name: 'Nombre completo del contacto principal',
  email: 'Correo electrónico del contacto principal',
  phone: 'Teléfono del contacto principal',
  source: '¿Cómo llegó este prospecto?',
  interest: 'Servicio solicitado o necesidad del cliente',
  assigned_to: 'Comercial responsable',
  notes: 'Notas del prospecto',
};

function draftKeyFor(entity, mode, item, defaults = {}, userId = '') {
  const context = Object.entries(defaults || {}).sort(([a], [b]) => a.localeCompare(b));
  return `pixelee:form-draft:${userId || 'session'}:${entity}:${mode}:${item?.id || JSON.stringify(context)}`;
}

function readFormDraft(key, allowedFields) {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(key) || 'null');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return Object.fromEntries(Object.entries(parsed).filter(([field, value]) => allowedFields.includes(field) && (value === null || typeof value !== 'object' || Array.isArray(value))));
  } catch { return null; }
}
const LEAD_SOURCE_OPTIONS = ['Referido', 'Formulario web', 'Instagram', 'Evento', 'Otro'];
const IDENTIFICATION_DOCUMENT_TYPES = [
  ['RC', 'Registro civil de nacimiento (RC)'],
  ['TI', 'Tarjeta de identidad (TI)'],
  ['CC', 'Cédula de ciudadanía (CC)'],
  ['CRSI', 'Certificado de Registraduría sin identificación'],
  ['CE', 'Cédula de extranjería (CE)'],
  ['NIT', 'NIT'],
  ['PA', 'Pasaporte (PA)'],
  ['DIE', 'Documento de identificación extranjero'],
  ['SDE', 'Sin identificación del exterior / uso DIAN'],
  ['PPT', 'Permiso por Protección Temporal (PPT)'],
  ['CPA', 'Código de patrimonio autónomo'],
  ['Otro', 'Otro'],
];
const INTERNAL_FIELDS = new Set(['kanban_position']);
const FILE_DOCUMENT_TYPES = [
  'Contrato', 'Cotización o propuesta', 'Factura', 'Comprobante de pago',
  'Acta', 'Brief o alcance', 'Informe', 'Diseño o entregable', 'Otro',
];
const todayInBogota = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date());

function editableLeadFieldsThrough(phase) {
  const phaseIndex = Math.max(0, COMMERCIAL_PHASES.indexOf(phase || COMMERCIAL_PHASES[0]));
  return [...new Set(LEAD_PHASE_FIELDS.slice(0, phaseIndex + 1).flat())];
}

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
    const signedContract = field === 'contract_url' && String(value).match(/^\/api\/contracts\/pauta-redes\/([0-9a-f-]{36})\/signed$/i);
    if (signedContract) return <button type="button" onClick={async () => {
      const popup = window.open('about:blank', '_blank');
      try {
        const links = await get(`/contracts/pauta-redes/${signedContract[1]}/links`);
        if (!links.signedPdfUrl) throw new Error('No se ha cargado el contrato firmado.');
        if (popup) popup.location = links.signedPdfUrl;
        else window.location.assign(links.signedPdfUrl);
      } catch (error) {
        popup?.close();
        window.alert(error.message || 'No se pudo abrir el contrato firmado.');
      }
    }} className="inline-flex items-center gap-1 text-[#5170ff] hover:underline">Ver contrato firmado <ExternalLink size={12} /></button>;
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
  const entries = Object.entries(def.fields).filter(([k]) => !skip.test(k) && !INTERNAL_FIELDS.has(k));
  return entries.length ? entries : Object.entries(def.fields);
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
  const gridColumns = keys.map((field) => ({
    field,
    headerName: def?.fields?.[field]?.label || label(field),
    minWidth: 140,
    flex: 1,
    renderCell: (params) => name === 'projects' && field === 'project_name' && params.row.id
      ? <Link to={`/proyectos/${params.row.id}`} className="font-medium text-[#b4ff1e] hover:underline">{params.value || 'Proyecto'}</Link>
      : renderValue(field, params.value, def?.fields?.[field], options),
  }));
  return (
    <div className="mb-5 min-w-0">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">
          {def?.label || label(name)} <span className="text-slate-400">({rows.length})</span>
        </h4>
        {resourceUrl(table, { filters }) && <Link to={resourceUrl(table, { filters })} className="text-xs font-semibold text-[#5170ff] hover:underline">Abrir administración</Link>}
      </div>
      <DataTable rows={rows.slice(0, 100)} columns={gridColumns} height="340px" pageSizeOptions={[5, 10, 25, 50, 100]} />
    </div>
  );
}

/* ─── Control de formulario generado desde el tipo real ───────────────────── */
function FormField({ name, def, value, onChange, options, entity, expenseCategory, paymentType, readOnly = false, placeholder }) {
  const type = def.type.replace('!', '');
  const common = { value: value ?? '', onChange: (e) => onChange(name, e.target.value) };
  const opts = options[name] || [];
  const expenseProjectAutocomplete = entity === 'expenses' && name === 'project_id' && expenseCategory === 'Gastos de proyecto';
  const categoryAutocomplete = entity === 'extra_expenses' && name === 'category'
    || entity === 'project_costs' && name === 'cost_type';
  const [categorySuggestions, setCategorySuggestions] = useState([]);
  const [projectQuery, setProjectQuery] = useState('');
  const [projectSuggestions, setProjectSuggestions] = useState([]);
  const [selectedProject, setSelectedProject] = useState(null);
  const [staffQuery, setStaffQuery] = useState('');
  const [staffSuggestions, setStaffSuggestions] = useState([]);
  const [selectedStaff, setSelectedStaff] = useState(null);
  const [staffSearchError, setStaffSearchError] = useState('');
  const [staffSearching, setStaffSearching] = useState(false);
  useEffect(() => {
    if (!expenseProjectAutocomplete) return;
    if (!value) { setSelectedProject(null); return; }
    if (selectedProject?.id === value) return;
    const selected = opts.find((option) => option.id === value);
    if (selected) setSelectedProject(selected);
  }, [expenseProjectAutocomplete, value, opts, selectedProject]);
  useEffect(() => {
    const term = String(projectQuery || '').trim();
    if (!expenseProjectAutocomplete || term.length < 2) { setProjectSuggestions([]); return undefined; }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const result = await get('/accounting/expense-projects', { q: term });
        if (!cancelled) setProjectSuggestions(result.items || []);
      } catch { if (!cancelled) setProjectSuggestions([]); }
    }, 220);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [expenseProjectAutocomplete, projectQuery]);
  useEffect(() => {
    const term = String(staffQuery || '').trim();
    if (entity !== 'expenses' || name !== 'supplier' || expenseCategory !== 'Nómina' || term.length < 2) {
      setStaffSuggestions([]);
      setStaffSearchError('');
      setStaffSearching(false);
      if (entity === 'expenses' && name === 'supplier' && expenseCategory !== 'Nómina') {
        setStaffQuery('');
        setSelectedStaff(null);
      }
      return undefined;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setStaffSearching(true);
      setStaffSearchError('');
      try {
        const result = await get('/accounting/payroll-employees', { q: term });
        if (!cancelled) setStaffSuggestions(result.items || []);
      } catch (error) {
        if (!cancelled) { setStaffSuggestions([]); setStaffSearchError(error.message || 'Error consultando el equipo.'); }
      } finally {
        if (!cancelled) setStaffSearching(false);
      }
    }, 220);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [entity, name, expenseCategory, staffQuery]);
  useEffect(() => {
    const term = String(value || '').trim();
    if (!categoryAutocomplete || term.length < 2) { setCategorySuggestions([]); return undefined; }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const result = await get('/accounting/expense-categories', { q: term });
        if (!cancelled) setCategorySuggestions(result.items || []);
      } catch { if (!cancelled) setCategorySuggestions([]); }
    }, 220);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [categoryAutocomplete, value]);
  const fieldHelp = {
    project_code: 'ID asignado automáticamente al crear la oportunidad. Se mantiene igual en el proyecto y en la carpeta del contrato firmado.',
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
    client_document_number: 'Número de identificación del cliente. Busca por NIT para empresas o cédula para personas naturales; evita puntos y espacios.',
    client_city: 'Ciudad de la empresa. Si la ficha ya existe, este dato solo completa el campo cuando está vacío.',
    client_address: 'Dirección principal de la empresa. Si la ficha ya existe, este dato solo completa el campo cuando está vacío.',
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
    accepted_quote_id: 'Se vincula automáticamente con la cotización aceptada de esta oportunidad y su cliente principal.',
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
    lead_id: 'Prospecto comercial del cliente. Al seleccionar un cliente, aquí solo aparecerán sus oportunidades.',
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
  if (readOnly && type === 'u') {
    const selectedOption = opts.find((option) => option.id === value);
    return <Field label={def.label} help={fieldHelp[name]}>
      <Input value={selectedOption?.label || (value ? 'Cliente principal vinculado' : '')} readOnly disabled placeholder="Sin cliente vinculado"
        className="!bg-slate-100 !text-slate-500 disabled:cursor-not-allowed" />
    </Field>;
  }
  if (readOnly) return <Field label={def.label} help={fieldHelp[name]}><Input value={value || ''} readOnly disabled placeholder={placeholder || 'Se asigna automáticamente al guardar'} /></Field>;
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

  if (entity === 'payments' && paymentType === 'ingreso_anterior' && name === 'payment_date') {
    return <Field label="Fecha de registro" required={def.required} help="Se registra con la fecha de hoy; el ingreso corresponde a trabajos anteriores."><Input type="date" value={value || ''} readOnly disabled /></Field>;
  }

  if (entity === 'expenses' && name === 'category') {
    const categories = ['Gastos de proyecto', 'Nómina', 'Software', 'Publicidad', 'Servicios profesionales', 'Gastos administrativos', 'Otro'];
    return <Field label="Categoría del gasto" required={def.required} help="Elige el tipo de gasto. Si es un gasto de proyecto, podrás vincularlo al proyecto correspondiente.">
      <Select value={value || ''} onChange={(e) => onChange(name, e.target.value)}>
        <option value="">— Seleccionar categoría —</option>
        {value && !categories.includes(value) && <option value={value}>{value} (categoría anterior)</option>}
        {categories.map((category) => <option key={category} value={category}>{category}</option>)}
      </Select>
    </Field>;
  }

  if (expenseProjectAutocomplete) {
    return <Field label="Proyecto" required help="Busca por nombre del proyecto o del cliente y selecciona el resultado para vincular el gasto.">
      <div className="relative">
        <Input type="text" autoComplete="off" value={selectedProject?.label || projectQuery}
          placeholder="Escribe el nombre del proyecto o cliente"
          onChange={(e) => { setSelectedProject(null); setProjectQuery(e.target.value); onChange(name, ''); }} />
        {projectSuggestions.length > 0 && !selectedProject && <div className="absolute z-20 mt-1 max-h-52 w-full overflow-auto rounded-lg border border-slate-600 bg-[#171a15] shadow-xl" role="listbox" aria-label="Proyectos coincidentes">
          {projectSuggestions.map((project) => <button type="button" key={project.id}
            onClick={() => { setSelectedProject(project); setProjectQuery(''); setProjectSuggestions([]); onChange(name, project.id); }}
            className="block w-full border-b border-white/5 px-3 py-2 text-left last:border-0 hover:bg-white/5">
            <span className="block text-sm font-medium text-white">{project.projectName}</span>
            {project.clientName && <span className="text-xs text-slate-400">{project.clientName}</span>}
          </button>)}
        </div>}
      </div>
    </Field>;
  }

  if (entity === 'expenses' && name === 'supplier' && expenseCategory === 'Nómina') {
    return <Field label="Empleado" required help="Busca y selecciona a una persona activa del equipo PIXELÉE. Los clientes no aparecen en esta lista.">
      <div className="relative">
        <Input type="text" autoComplete="off" value={selectedStaff?.fullName || staffQuery || value || ''}
          placeholder="Escribe el nombre de la persona"
          onChange={(e) => { setSelectedStaff(null); setStaffQuery(e.target.value); onChange(name, ''); }} />
        {staffSuggestions.length > 0 && !selectedStaff && <div className="absolute z-20 mt-1 max-h-52 w-full overflow-auto rounded-lg border border-slate-600 bg-[#171a15] shadow-xl" role="listbox" aria-label="Empleados coincidentes">
          {staffSuggestions.map((staff) => <button type="button" key={staff.id}
            onClick={() => { setSelectedStaff(staff); setStaffQuery(''); setStaffSuggestions([]); onChange(name, staff.fullName); }}
            className="block w-full border-b border-white/5 px-3 py-2 text-left last:border-0 hover:bg-white/5">
            <span className="block text-sm font-medium text-white">{staff.fullName}</span>
            <span className="text-xs text-slate-400">{staff.role}</span>
          </button>)}
        </div>}
        {staffSearching && <p className="mt-1 text-xs text-slate-400">Buscando en el equipo…</p>}
        {!staffSearching && staffSearchError && <p role="alert" className="mt-1 text-xs text-red-300">No se pudo consultar el equipo: {staffSearchError}</p>}
        {!staffSearching && !staffSearchError && staffQuery.trim().length >= 2 && staffSuggestions.length === 0 && <p className="mt-1 text-xs text-slate-400">No se encontraron personas activas del equipo con ese nombre.</p>}
      </div>
    </Field>;
  }

  if (name === 'document_type' && entity === 'clients') {
    const knownType = IDENTIFICATION_DOCUMENT_TYPES.some(([code]) => code === value);
    return <Field label={def.label} required={def.required} help="Selecciona el tipo de identificación que corresponde al cliente. Para empresas, selecciona NIT.">
      <Select {...common}>
        <option value="">— Seleccionar tipo de identificación —</option>
        {!knownType && value && <option value={value}>{value} (valor existente)</option>}
        {IDENTIFICATION_DOCUMENT_TYPES.map(([code, title]) => <option key={code} value={code}>{title}</option>)}
      </Select>
    </Field>;
  }
  if (name === 'document_type' && entity === 'documents') {
    const knownType = FILE_DOCUMENT_TYPES.includes(value);
    return <Field label={def.label} required={def.required} help="Clasifica el archivo para facilitar su búsqueda en la ficha del cliente o proyecto.">
      <Select {...common}>
        <option value="">— Seleccionar categoría —</option>
        {!knownType && value && <option value={value}>{value} (valor existente)</option>}
        {FILE_DOCUMENT_TYPES.map((documentType) => <option key={documentType} value={documentType}>{documentType}</option>)}
      </Select>
    </Field>;
  }

  if (name === 'source') {
    const knownSource = LEAD_SOURCE_OPTIONS.slice(0, -1).includes(value);
    const selected = value === '' || value == null ? '' : knownSource ? value : 'Otro';
    return <Field label={def.label} required={def.required} help={help}>
      <Select value={selected} onChange={(e) => onChange(name, e.target.value)}>
        <option value="">— Seleccionar —</option>
        {LEAD_SOURCE_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
      </Select>
      {selected === 'Otro' && <Input className="mt-2" value={knownSource ? '' : value === 'Otro' ? '' : value || ''}
        placeholder="Especifica el origen" onChange={(e) => onChange(name, e.target.value || 'Otro')} />}
    </Field>;
  }
  if (name === 'interest') {
    const serviceNames = (options.interest || []).map((option) => option.label);
    const otherValue = '__otro_interes__';
    const selectedInterest = !value ? '' : serviceNames.includes(value) ? value : otherValue;
    return <Field label={def.label} required={def.required} help={help}>
      <Select value={selectedInterest} onChange={(e) => onChange(name, e.target.value)}>
        <option value="">— Seleccionar servicio —</option>
        {serviceNames.map((service) => <option key={service} value={service}>{service}</option>)}
        <option value={otherValue}>Otro</option>
      </Select>
      {selectedInterest === otherValue && <Input className="mt-2" value={value === otherValue ? '' : value || ''}
        placeholder="Describe la necesidad" onChange={(e) => onChange(name, e.target.value || otherValue)} />}
    </Field>;
  }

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
          : entity === 'quotes' && name === 'lead_id'
            ? 'Elige un cliente para ver únicamente sus prospectos vinculados.'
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
  if (categoryAutocomplete) {
    const listId = `category-suggestions-${entity}-${name}`;
    return <Field label={def.label} required={def.required} help="Escribe una categoría para ver coincidencias usadas anteriormente; también puedes registrar una nueva.">
      <Input type="text" list={listId} autoComplete="off" placeholder="Ej.: Nómina, software, publicidad" {...common} />
      <datalist id={listId}>{categorySuggestions.map((category) => <option key={category} value={category} />)}</datalist>
    </Field>;
  }
  if (/_url$/.test(name)) return <Field label={def.label} required={def.required} help={help}><Input type="url" placeholder="https://drive.google.com/…" {...common} /></Field>;
  if (/notes|description|summary|scope/i.test(name)) return <Field label={def.label} required={def.required} help={help}><Textarea rows={3} {...common} /></Field>;
  return <Field label={def.label} required={def.required} help={help}><Input type="text" {...common} /></Field>;
}

/* ─── Página de recurso ───────────────────────────────────────────────────── */
export default function ResourcePage({
  entity, title, description, compact = false,
  defaultFilters = {}, onChanged, onFiltersCleared, onDetailClose, display = 'table', summaryFields = [], autoCreate = false, onAutoCreateHandled,
  visibleFields, allowCreate, allowEdit, allowDelete, hideFilters = false, hideRecords = false, clientRecords = {}, initialDetailId = null, initialEditRecord = null, onEditHandled, generateContract = false, completeHandoff = false,
}) {
  const location = useLocation();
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
  const [pageSize, setPageSize] = useState(25);
  const [searchInput, setSearchInput] = useState('');
  const [q, setQ] = useState('');
  const [filters, setFilters] = useState(defaultFilters);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [form, setForm] = useState(null);
  const [formValues, setFormValues] = useState({});
  const [identityMatches, setIdentityMatches] = useState([]);
  const [identitySearching, setIdentitySearching] = useState(false);
  const [identitySearchDone, setIdentitySearchDone] = useState(false);
  const [identitySearchError, setIdentitySearchError] = useState('');
  const [selectedExistingClient, setSelectedExistingClient] = useState(false);
  const [identityQuery, setIdentityQuery] = useState('');
  const [identityQueryField, setIdentityQueryField] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [formDraftRestored, setFormDraftRestored] = useState(false);
  const [detail, setDetail] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [contractOpportunity, setContractOpportunity] = useState(null);
  const [handoffing, setHandoffing] = useState(false);
  const [quoteLeadOptions, setQuoteLeadOptions] = useState([]);
  const [quoteLeadOptionsClientId, setQuoteLeadOptionsClientId] = useState('');

  const formDraftKey = form ? draftKeyFor(entity, form.mode, form.item, defaultFilters, user?.id) : '';
  useEffect(() => {
    if (!formDraftKey || !form) return;
    try { sessionStorage.setItem(formDraftKey, JSON.stringify(formValues)); } catch { /* no bloquear el formulario si el navegador limita el almacenamiento */ }
  }, [formDraftKey, form, formValues]);

  useEffect(() => {
    if (entity !== 'quotes' || form?.mode !== 'create' || !formValues.client_id) {
      setQuoteLeadOptions([]);
      setQuoteLeadOptionsClientId('');
      return undefined;
    }
    let cancelled = false;
    setQuoteLeadOptions([]);
    setQuoteLeadOptionsClientId('');
    get('/options', { keys: 'lead_id', client_id: formValues.client_id })
      .then((result) => {
        if (!cancelled) {
          setQuoteLeadOptions(result.options?.lead_id || []);
          setQuoteLeadOptionsClientId(formValues.client_id);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setQuoteLeadOptions([]);
          setQuoteLeadOptionsClientId(formValues.client_id);
        }
      });
    return () => { cancelled = true; };
  }, [entity, form?.mode, formValues.client_id]);

  useEffect(() => {
    const isPhaseOneForm = entity === 'leads' && (form?.mode === 'create' || (form?.mode === 'edit' && COMMERCIAL_PHASES.indexOf(form.item?.sales_phase || COMMERCIAL_PHASES[0]) === 0));
    if (!isPhaseOneForm) { setIdentityMatches([]); setIdentitySearching(false); setIdentitySearchDone(false); setIdentitySearchError(''); return undefined; }
    if (selectedExistingClient) { setIdentityMatches([]); setIdentitySearching(false); setIdentitySearchDone(false); setIdentitySearchError(''); return undefined; }
    const documentType = String(formValues.client_document_type || '').trim().toUpperCase();
    const documentNumber = String(formValues.client_document_number || '').trim();
    const normalized = documentNumber.replace(/[^\p{L}\p{N}]/gu, '');
    const query = String(identityQuery || '').trim();
    if ((!documentType || normalized.length < 4) && query.length < 2) { setIdentityMatches([]); setIdentitySearching(false); setIdentitySearchDone(false); setIdentitySearchError(''); return undefined; }
    let cancelled = false;
    setIdentitySearchDone(false);
    setIdentitySearchError('');
    const timer = setTimeout(async () => {
      setIdentitySearching(true);
      try {
        const result = await get('/commercial/client-search', {
          document_type: documentType, document_number: documentNumber, q: query,
        });
        if (!cancelled) setIdentityMatches(result.items || []);
      } catch (error) {
        if (!cancelled) { setIdentityMatches([]); setIdentitySearchError(error?.message || 'No se pudo consultar la lista de clientes.'); }
      }
      finally { if (!cancelled) { setIdentitySearching(false); setIdentitySearchDone(true); } }
    }, 220);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [entity, form?.mode, form?.item?.sales_phase, formValues.client_document_type, formValues.client_document_number, identityQuery, selectedExistingClient]);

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

  const optionKeys = [
    ...Object.entries(def?.fields || {}).filter(([, field]) => field.type.replace('!', '') === 'u').map(([key]) => key),
    ...(entity === 'leads' ? ['interest'] : []),
  ];
  const openCreate = async () => {
    if (!def) return;
    await reloadOptions(entity === 'quotes' ? optionKeys.filter((key) => key !== 'lead_id') : optionKeys);
    const initial = {};
    for (const [k, f] of Object.entries(def.fields)) {
      initial[k] = f.type.replace('!', '') === 'b' ? false : '';
    }
    if (entity === 'leads') {
      initial.client_type = 'empresa';
      initial.assigned_to = user?.id || '';
      initial.status = 'nuevo';
      initial.client_document_type = 'NIT';
      initial.client_document_number = '';
      initial.client_city = '';
      initial.client_address = '';
      initial.kanban_position = 0;
    }
    for (const [k, v] of Object.entries(defaultFilters)) if (k in initial) initial[k] = v;
    if (entity === 'leads') {
      initial.client_type = defaultFilters.client_type || 'empresa';
      initial.client_document_type = defaultFilters.client_document_type || (initial.client_type === 'empresa' ? 'NIT' : 'CC');
      initial.client_document_number = defaultFilters.client_document_number || '';
    }
    const key = draftKeyFor(entity, 'create', null, defaultFilters, user?.id);
    const draft = readFormDraft(key, Object.keys(initial));
    setFormValues(draft ? { ...initial, ...draft } : initial);
    setFormDraftRestored(!!draft);
    setIdentityMatches([]);
    setIdentityQuery('');
    setIdentityQueryField('');
    setIdentitySearchDone(false);
    setIdentitySearchError('');
    setSelectedExistingClient(Boolean(entity === 'leads' && defaultFilters.converted_client_id));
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
    ? Object.entries(def.fields).filter(([key]) => !INTERNAL_FIELDS.has(key))
    : Object.entries(detail?.item || {})
        .filter(([k]) => !['old_data', 'new_data'].includes(k))
        .map(([k]) => [k, { type: k.includes('date') || k.includes('_at') ? 'dt' : 's', label: label(k) }]);
  const pages = Math.max(1, Math.ceil(total / pageSize));

  const openEdit = (item, { fromDetail = false } = {}) => {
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
    const key = draftKeyFor(entity, 'edit', item, defaultFilters, user?.id);
    const draft = readFormDraft(key, Object.keys(vals));
    const initialValues = draft ? { ...vals, ...draft } : vals;
    if (entity === 'leads' && COMMERCIAL_PHASES.indexOf(item.sales_phase || COMMERCIAL_PHASES[0]) === 0) {
      // A draft may outlive a changed option list. Keep reference UUIDs from
      // the server record instead of restoring stale/label text into selects.
      for (const field of ['assigned_to', 'converted_client_id']) initialValues[field] = vals[field] ?? '';
      // Empty saved drafts must not hide values already stored on the opportunity.
      for (const field of ['company_name', 'contact_name', 'email', 'phone']) {
        if (!String(initialValues[field] || '').trim() && String(vals[field] || '').trim()) initialValues[field] = vals[field];
      }
      const client = clientRecords[item.converted_client_id];
      if (client) {
        if (!String(initialValues.company_name || '').trim()) initialValues.company_name = client.company_name || '';
        if (!String(initialValues.contact_name || '').trim()) initialValues.contact_name = client.contact_name || '';
        if (!String(initialValues.email || '').trim()) initialValues.email = client.contact_email || client.email || '';
        if (!String(initialValues.phone || '').trim()) initialValues.phone = client.contact_phone || client.phone || '';
      }
    }
    setFormValues(initialValues);
    setFormDraftRestored(!!draft);
    setIdentityMatches([]);
    setIdentityQuery('');
    setIdentityQueryField('');
    setIdentitySearchDone(false);
    setIdentitySearchError('');
    setIdentitySearching(false);
    setSelectedExistingClient(false);
    setFormError('');
    setForm({ mode: 'edit', item, fromDetail,
      ...(fromDetail && entity === 'leads' ? { allowedFields: editableLeadFieldsThrough(item.sales_phase) } : {}) });
    // Abre primero con los datos que ya tiene la tarjeta. Cargar listas de
    // referencia en segundo plano evita que la latencia de red bloquee el modal.
    reloadOptions(optionKeys, true, entity === 'leads' ? { lead_id: item.id } : {}).catch(() => {});
  };

  const save = async (e) => {
    e.preventDefault();
    if (entity === 'payments' && formValues.payment_type === 'ingreso_anterior') {
      if (!Number(formValues.amount) || !formValues.payment_date) {
        setFormError('Ingresa el monto y la fecha de registro del ingreso anterior.');
        return;
      }
    } else if (entity === 'payments' && (!formValues.client_id || !formValues.project_id)) {
      setFormError('Los recaudos normales requieren cliente y proyecto. Para ingresos de trabajos previos, selecciona “Ingreso anterior”.');
      return;
    }
    if (entity === 'expenses' && !String(formValues.category || '').trim()) {
      setFormError('Selecciona una categoría para el gasto.');
      return;
    }
    if (entity === 'expenses' && formValues.category === 'Gastos de proyecto' && !formValues.project_id) {
      setFormError('Busca y selecciona el proyecto al que corresponde este gasto.');
      return;
    }
    if (entity === 'expenses' && formValues.category === 'Nómina' && !String(formValues.supplier || '').trim()) {
      setFormError('Indica el empleado o beneficiario que recibió el pago de nómina.');
      return;
    }
    if (entity === 'leads' && form?.mode === 'create' && !String(formValues.client_document_number || '').trim()) {
      setFormError('Ingresa el número de identificación. Lo usaremos para encontrar o crear la ficha principal.');
      return;
    }
    setSaving(true);
    setFormError('');
    try {
      const editingForm = form;
      const payload = Object.fromEntries(Object.entries(formValues).filter(([key]) =>
        (editingForm?.allowedFields ? editingForm.allowedFields.includes(key) : (!visibleFields?.length || visibleFields.includes(key))) && !(entity === 'projects' && key === 'total_amount') &&
        !(entity === 'leads' && key === 'project_code') &&
        !(entity === 'leads' && editingForm.mode === 'edit' && COMMERCIAL_PHASES.indexOf(editingForm.item?.sales_phase || COMMERCIAL_PHASES[0]) === 0 && key === 'converted_client_id') &&
        !(entity === 'leads' && form?.item?.status === 'ganado' && key === 'status')
      ));
      if (entity === 'payments' && formValues.payment_type === 'ingreso_anterior') {
        payload.client_id = null;
        payload.project_id = null;
        payload.payment_method = null;
        payload.receipt_url = null;
        payload.status = 'confirmado';
        payload.notes = String(payload.notes || 'Ingreso recibido por trabajos anteriores al uso de PIXELÉE MANAGER; sin cliente ni proyecto identificable.').trim();
      }
      if (entity === 'leads' && editingForm.mode === 'create') {
        payload.clientProfile = {
          client_type: formValues.client_type,
          document_type: formValues.client_document_type, document_number: formValues.client_document_number,
          city: formValues.client_city || '', address: formValues.client_address || '',
        };
      }
      if (entity === 'leads' && payload.interest === '__otro_interes__') payload.interest = null;
      let response;
      if (editingForm.mode === 'edit') response = await put(`/resources/${entity}/${editingForm.item.id}`, payload);
      else response = await post(`/resources/${entity}`, payload);
      try { sessionStorage.removeItem(draftKeyFor(entity, editingForm.mode, editingForm.item, defaultFilters, user?.id)); } catch { /* el guardado ya terminó */ }
      setForm(null);
      const clientLink = entity === 'leads' && editingForm.mode === 'create' ? response?.item?.client_link : null;
      const createdClient = entity === 'clients' && editingForm.mode === 'create';
      const folderWarning = (createdClient || !!clientLink) && response?.storageFolder?.ready === false;
      setToast(folderWarning
        ? 'Cliente creado, pero no se pudo preparar su carpeta de contratos. Revisa las políticas de Storage.'
        : clientLink
          ? clientLink.action === 'linked' ? `Oportunidad vinculada a ${clientLink.name}.` : `Cliente principal ${clientLink.name} y oportunidad creados.`
          : createdClient && response?.storageFolder?.ready ? 'Cliente y carpeta privada de contratos creados.'
            : editingForm.mode === 'edit' ? 'Registro actualizado.' : 'Registro creado.');
      await reloadOptions(optionKeys, true);
      setSelectedExistingClient(false);
      await load();
      if (editingForm.fromDetail) {
        try { setDetail(await get(`/resources/${entity}/${editingForm.item.id}/detail`)); } catch { /* mantener el detalle abierto con los datos mostrados */ }
      }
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

  const moveLeadPhase = async (row, direction) => {
    const phaseIndex = COMMERCIAL_PHASES.indexOf(row.sales_phase || 'prospecto_recibido');
    const targetIndex = phaseIndex + direction;
    const targetPhase = COMMERCIAL_PHASES[targetIndex];
    if (entity !== 'leads' || !targetPhase) return;
    try {
      await put(`/resources/leads/${row.id}`, { sales_phase: targetPhase });
      setToast(`Oportunidad movida a Fase ${targetIndex + 1}.`);
      await load();
      onChanged?.();
    } catch (e) {
      setToast(e.message);
    }
  };

  const finishHandoff = async (row) => {
    if (handoffing) return;
    setHandoffing(true);
    try {
      await post(`/commercial/opportunities/${row.id}/handoff`, {});
      setToast('Proyecto enviado al área responsable.');
      await load();
      onChanged?.();
    } catch (e) { setToast(e.message || 'No se pudo finalizar la entrega.'); }
    finally { setHandoffing(false); }
  };

  const openDetail = async (id) => {
    try { setDetail(await get(`/resources/${entity}/${id}/detail`)); }
    catch (e) { setToast(e.message); }
  };

  useEffect(() => {
    const recordId = new URLSearchParams(location.search).get('open');
    if ((recordId || initialDetailId) && entity) openDetail(initialDetailId || recordId);
    // A search deep link should open a record once when its destination changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entity, location.search, initialDetailId]);

  useEffect(() => {
    if (!initialEditRecord || entity !== 'leads') return;
    if (typeof initialEditRecord !== 'object' || !initialEditRecord.id) {
      setToast('No se pudo abrir la ficha: faltan los datos de la oportunidad. Actualiza el tablero e inténtalo de nuevo.');
      onEditHandled?.();
      return;
    }
    openEdit(initialEditRecord, { fromDetail: true });
    onEditHandled?.();
    // La tarjeta ya contiene el registro. El editor abre de inmediato y sus
    // listas de referencia terminan de cargarse en segundo plano.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entity, initialEditRecord]);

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

      {!hideRecords && <>
      {def.hint && <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">{def.hint}</p>}

      {/* Barra de búsqueda y filtros */}
      {!hideFilters && <div className="resource-filters flex flex-wrap gap-2 items-center">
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

      {error && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"><span>{error}</span><button onClick={() => load()} className="rounded-md px-2 py-1 font-semibold underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5170ff]">Reintentar</button></div>}

      {display === 'cards' ? loading ? <Spinner /> : items.length === 0 ? (
        <EmptyState icon={Inbox} title="Sin registros"
          description={q || Object.values(filters).some(Boolean)
            ? 'No hay resultados con esos filtros. Prueba a limpiar la búsqueda.'
            : `Todavía no hay ${def.label.toLowerCase()} en la base de datos. Crea el primero con el botón «Nuevo».`}
          action={canCreate ? <Button onClick={openCreate}><Plus size={16} /> Crear registro</Button> : null} />
      ) : (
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
      ) : <DataTable
        rows={items}
        loading={loading}
        rowCount={total}
        paginationMode="server"
        paginationModel={{ page: Math.max(0, page - 1), pageSize }}
        onPaginationModelChange={(model) => { setPage(model.page + 1); if (model.pageSize !== pageSize) { setPageSize(model.pageSize); setPage(1); } }}
        pageSizeOptions={[25, 50, 100, 200]}
        initialState={{
          columns: { columnVisibilityModel: Object.fromEntries(columns.slice(6).map(([field]) => [field, false])) },
        }}
        quickFilterValue={q}
        onQuickFilterChange={(value) => setSearchInput(value)}
        emptyMessage={q || Object.values(filters).some(Boolean) ? 'No hay resultados con esos filtros.' : `Todavía no hay ${def.label.toLowerCase()}.`}
        height={compact ? 'min(430px, 55vh)' : 'clamp(450px, 68vh, 760px)'}
        columns={[
          ...columns.map(([field, fieldDef]) => ({
            field,
            headerName: fieldDef.label,
            flex: 1,
            minWidth: fieldDef.type.replace('!', '') === 'u' ? 180 : 140,
            sortable: true,
            filterable: true,
            ...(fieldDef.type.replace('!', '').startsWith('e:') ? {
              type: 'singleSelect',
              valueOptions: fieldDef.values || fieldDef.type.replace('!', '').slice(2).split(','),
            } : fieldDef.type.replace('!', '') === 'b' ? { type: 'boolean' }
              : ['n', 'i'].includes(fieldDef.type.replace('!', '')) ? { type: 'number', valueGetter: (value) => value === '' || value == null ? null : Number(value) }
                : {}),
            valueGetter: fieldDef.type.replace('!', '') === 'u'
              ? (_value, row) => (options[field]?.find((option) => option.id === row[field])?.label || row[field] || '')
              : undefined,
            renderCell: (params) => renderValue(field, params.row[field], fieldDef, options),
          })),
          ...((hasRowIdentity || canEdit || canDelete || (entity === 'leads' && generateContract && canManage) || (entity === 'leads' && completeHandoff && canManage)) ? [{
            field: '__actions', headerName: 'Acciones', sortable: false, filterable: false,
            minWidth: entity === 'leads' ? 300 : 120, flex: entity === 'leads' ? 1.5 : 0.45,
            renderCell: ({ row }) => <div className="flex min-w-0 items-center gap-1 overflow-x-auto py-1">
              {row.id != null && <button onClick={() => openDetail(row.id)} className="rounded-md p-1.5 text-slate-400 hover:bg-white/5 hover:text-[#b4ff1e]" title="Ver detalle" aria-label="Ver detalle"><Eye size={15} /></button>}
              {canEdit && <button onClick={() => openEdit(row)} className="rounded-md p-1.5 text-slate-400 hover:bg-white/5 hover:text-white" title="Editar" aria-label="Editar"><Pencil size={15} /></button>}
              {entity === 'leads' && canManage && COMMERCIAL_PHASES.indexOf(row.sales_phase || 'prospecto_recibido') > 0 && (!['ganado', 'perdido'].includes(row.status) || (row.sales_phase === 'anticipo_confirmado' && row.status === 'ganado' && !row.handed_off_at)) && <button onClick={() => moveLeadPhase(row, -1)} className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[#b4ff1e] hover:bg-white/5" title={`Volver a ${COMMERCIAL_PHASE_LABELS[COMMERCIAL_PHASES.indexOf(row.sales_phase || 'prospecto_recibido') - 1]}`} aria-label={`Volver a ${COMMERCIAL_PHASE_LABELS[COMMERCIAL_PHASES.indexOf(row.sales_phase || 'prospecto_recibido') - 1]}`}><ArrowLeft size={14} /> Anterior</button>}
              {entity === 'leads' && canManage && row.status !== 'perdido' && COMMERCIAL_PHASES.indexOf(row.sales_phase || 'prospecto_recibido') >= 0 && COMMERCIAL_PHASES.indexOf(row.sales_phase || 'prospecto_recibido') < COMMERCIAL_PHASES.length - 1 && <button onClick={() => moveLeadPhase(row, 1)} className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[#b4ff1e] hover:bg-white/5" title={`Avanzar a ${COMMERCIAL_PHASE_LABELS[COMMERCIAL_PHASES.indexOf(row.sales_phase || 'prospecto_recibido') + 1]}`} aria-label={`Avanzar a ${COMMERCIAL_PHASE_LABELS[COMMERCIAL_PHASES.indexOf(row.sales_phase || 'prospecto_recibido') + 1]}`}><ArrowRight size={14} /> Siguiente</button>}
              {entity === 'leads' && canManage && row.sales_phase === 'alcance_definido' && <button onClick={() => openDetail(row.id)} className="shrink-0 rounded-md px-2 py-1 text-xs font-medium text-cyan-300 hover:bg-white/5">Cotizar</button>}
              {entity === 'leads' && generateContract && canManage && row.sales_phase === 'contrato_firmado' && <button onClick={() => setContractOpportunity(row)} className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[#b4ff1e] px-2.5 py-1 text-xs font-semibold text-[#101208] hover:bg-[#c9ff52]" title="Generar contrato para esta oportunidad"><FileSignature size={13} /> Generar</button>}
              {entity === 'leads' && completeHandoff && canManage && row.status === 'ganado' && !row.handed_off_at && <button onClick={() => finishHandoff(row)} disabled={handoffing} className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[#b4ff1e] px-2.5 py-1 text-xs font-semibold text-[#101208] disabled:opacity-50">{handoffing ? 'Enviando…' : 'Finalizar y enviar'}</button>}
              {canDelete && <button onClick={() => setConfirm({ id: row.id, name: row[columns[0][0]] })} className="rounded-md p-1.5 text-slate-400 hover:bg-red-500/10 hover:text-red-400" title="Eliminar" aria-label="Eliminar"><Trash2 size={15} /></button>}
            </div>,
          }] : []),
        ]}
      />}
      </>}

      {generateContract && entity === 'leads' && contractOpportunity && <PautaRedesContracts
        opportunity={contractOpportunity}
        onClose={() => setContractOpportunity(null)}
        onCompleted={() => { load(); onChanged?.(); }}
      />}

      {/* Formulario crear/editar */}
      <Modal open={!!form} onClose={() => setForm(null)} wide
        title={form?.mode === 'edit' ? `Editar ${def.label.toLowerCase()}` : `Nuevo ${def.label.toLowerCase()}`}
        footer={<>
          <Button variant="secondary" onClick={() => setForm(null)}>Cancelar</Button>
          <Button onClick={save} loading={saving}>Guardar</Button>
        </>}>
        <form onSubmit={save} className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
          {formDraftRestored && <p className="sm:col-span-2 my-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800">Recuperamos el borrador de este formulario de esta pestaña. Al guardar se eliminará.</p>}
          {entity === 'leads' && form?.mode === 'create' && <section className="sm:col-span-2 my-2 rounded-xl border border-[#b4ff1e]/20 bg-[#b4ff1e]/5 p-4">
            <h3 className="text-sm font-semibold text-slate-100">Cliente principal</h3>
            <p className="mt-1 mb-3 text-xs text-slate-400">Indica si el cliente es empresa o persona natural y busca por su NIT, cédula u otro documento. Si ya existe, selecciónalo para vincular la oportunidad a su ficha principal. Al crearla se programa un primer seguimiento para mañana; luego puedes cambiar la fecha y descripción en Seguimientos.</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
              <Field label="Tipo de cliente" help="Empresa utiliza NIT. Persona natural utiliza cédula u otro documento personal.">
                <Select value={formValues.client_type || 'empresa'} onChange={(e) => {
                  const clientType = e.target.value;
                  setSelectedExistingClient(false); setIdentityMatches([]);
                  setIdentityQuery(''); setIdentityQueryField('');
                  setFormValues((prev) => ({ ...prev, client_type: clientType, client_document_type: clientType === 'empresa' ? 'NIT' : 'CC', client_document_number: '', converted_client_id: '' }));
                }}>
                  <option value="empresa">Empresa</option><option value="persona">Persona natural</option>
                </Select>
              </Field>
              <Field label="Tipo de documento" required help="Para empresa selecciona NIT. Para persona natural, cédula de ciudadanía (CC) u otro documento disponible.">
                <Select value={formValues.client_document_type || ''} onChange={(e) => {
                  setSelectedExistingClient(false); setIdentityMatches([]);
                  setIdentityQuery(''); setIdentityQueryField('');
                  setFormValues((prev) => ({ ...prev, client_document_type: e.target.value, client_document_number: '', converted_client_id: '' }));
                }}>
                  {(formValues.client_type === 'empresa' ? [['NIT','NIT']] : IDENTIFICATION_DOCUMENT_TYPES.filter(([code]) => code !== 'NIT'))
                    .map(([code,title]) => <option key={code} value={code}>{title}</option>)}
                </Select>
              </Field>
              <div className="relative sm:col-span-2">
                <FormField name="client_document_number" def={{ type: 's!', label: formValues.client_document_type === 'NIT' ? 'NIT' : 'Número de documento' }} value={formValues.client_document_number}
                  onChange={(k, v) => { setSelectedExistingClient(false); setIdentityMatches([]); setIdentitySearchDone(false); setIdentitySearchError(''); setIdentityQuery(v); setIdentityQueryField(k); setFormValues((prev) => ({ ...prev, [k]: v, converted_client_id: '' })); }} options={options} />
                {identityQueryField === 'client_document_number' && identitySearching && <p className="mt-1 text-xs text-slate-400">Buscando por documento…</p>}
                {identityQueryField === 'client_document_number' && identityMatches.length > 0 && !selectedExistingClient && <div className="mt-1 max-h-48 overflow-auto rounded-lg border border-slate-600 bg-[#171a15] shadow-xl" role="listbox" aria-label="Clientes coincidentes">
                  {identityMatches.map((client) => <button type="button" key={client.id} onClick={() => {
                    setSelectedExistingClient(true); setIdentityMatches([]);
                    setIdentityQuery(''); setIdentityQueryField('');
                    setFormValues((prev) => ({ ...prev, client_type: client.client_type || prev.client_type, client_document_type: client.document_type || prev.client_document_type, client_document_number: client.document_number || prev.client_document_number,
                      company_name: client.company_name || prev.company_name, client_city: client.city || '', client_address: client.address || '',
                      contact_name: client.contact_name || prev.contact_name, email: client.contact_email || client.email || prev.email,
                      phone: client.contact_phone || client.phone || prev.phone, converted_client_id: client.id }));
                  }} className="block w-full border-b border-white/5 px-3 py-2 text-left last:border-0 hover:bg-white/5">
                    <span className="block text-sm font-medium text-white">{client.company_name}</span>
                    <span className="block text-xs text-slate-400">{client.contact_name ? `Contacto: ${client.contact_name} · ` : ''}{client.document_type} {client.document_number}{client.city ? ` · ${client.city}` : ''}</span>
                  </button>)}
                </div>}
                {identityQueryField === 'client_document_number' && identitySearchError && <p role="alert" className="mt-1 text-xs text-red-300">Error al buscar clientes: {identitySearchError}</p>}
                {selectedExistingClient && <p className="mt-1 text-xs text-[#b4ff1e]">Cliente vinculado. Sus datos disponibles se cargaron en los campos de empresa, contacto, correo, teléfono y ubicación.</p>}
              </div>
              <FormField name="client_city" def={{ type: 's', label: 'Ciudad del cliente' }} value={formValues.client_city}
                onChange={(k, v) => setFormValues((prev) => ({ ...prev, [k]: v }))} options={options} />
              <FormField name="client_address" def={{ type: 's', label: 'Dirección' }} value={formValues.client_address}
                onChange={(k, v) => setFormValues((prev) => ({ ...prev, [k]: v }))} options={options} />
            </div>
          </section>}
          {entity === 'payments' && formValues.payment_type === 'ingreso_anterior' && <section className="sm:col-span-2 my-2 rounded-xl border border-amber-400/30 bg-amber-400/10 p-4 text-sm text-amber-100">
            Este recaudo se registrará con fecha de hoy y quedará identificado como ingreso por trabajos anteriores. No se asociará a ningún cliente ni proyecto.
          </section>}
          {Object.entries(def.fields).sort(([a], [b]) => {
            if (entity === 'payments') {
              const order = ['payment_type', 'payment_date', 'amount', 'payment_reference', 'client_id', 'project_id', 'payment_method', 'status', 'receipt_url', 'notes'];
              return order.indexOf(a) - order.indexOf(b);
            }
            if (entity !== 'expenses') return 0;
            const order = ['category', 'project_id', 'description', 'amount', 'expense_date', 'supplier', 'payment_method', 'receipt_url'];
            return order.indexOf(a) - order.indexOf(b);
          }).filter(([name]) => !form?.allowedFields || form.allowedFields.includes(name)).map(([name, f]) => {
            if (INTERNAL_FIELDS.has(name)) return null;
            if (!form?.allowedFields && visibleFields?.length && !visibleFields.includes(name)) return null;
            if (entity === 'projects' && name === 'total_amount') return null;
            if (entity === 'expenses' && name === 'project_id' && formValues.category !== 'Gastos de proyecto') return null;
            if (entity === 'payments' && formValues.payment_type === 'ingreso_anterior' && ['project_id', 'client_id', 'payment_method', 'receipt_url'].includes(name)) return null;
            if (entity === 'leads' && name === 'status' && (!form?.item || form.item.handed_off_at)) return null;
            if (entity === 'leads' && name === 'loss_reason' && formValues.status !== 'perdido' && form?.item?.status !== 'perdido') return null;
            if (entity === 'client_service_engagements' && name === 'project_id' && formValues.department === 'Marketing') return null;
            let fieldDef = entity === 'client_service_engagements' && name === 'project_id' && formValues.department === 'Desarrollo'
              ? { ...f, required: true } : f;
            if (entity === 'leads' && (form?.mode === 'create' || form?.item?.sales_phase === COMMERCIAL_PHASES[0]) && LEAD_PHASE_ONE_LABELS[name]) {
              fieldDef = { ...fieldDef, label: LEAD_PHASE_ONE_LABELS[name] };
            }
            if (entity === 'leads' && form?.mode === 'create' && name === 'assigned_to') fieldDef = { ...fieldDef, required: true, help: 'Responsable del contacto y del próximo paso. El sistema te selecciona por defecto.' };
            if (entity === 'leads' && name === 'status') {
              const phase = form?.item?.sales_phase || COMMERCIAL_PHASES[0];
              const phaseStatus = ({ prospecto_recibido: 'nuevo', contacto_calificacion: 'contactado', alcance_definido: 'calificado', propuesta_aprobada: 'propuesta', contrato_firmado: 'abierta', anticipo_confirmado: 'ganado' })[phase] || form?.item?.status || 'nuevo';
              const values = !form?.item
                ? ['nuevo']
                : phase === 'contrato_firmado'
                ? ['abierta', 'ganado', 'perdido']
                : phase === 'anticipo_confirmado'
                  ? ['ganado', 'perdido']
                  : [...new Set([phaseStatus, 'perdido'])];
              const phaseStatusHelp = !form?.item
                ? 'Toda oportunidad nueva empieza en Nuevo. Podrás marcarla Perdido si se descarta.'
                : phase === 'contrato_firmado'
                ? 'En fase 5 puedes dejarla Abierta, marcarla Ganado cuando el contrato esté firmado, o Perdido.'
                : phase === 'anticipo_confirmado'
                  ? 'En fase 6 el estado queda Ganado o Perdido; el anticipo se registra en sus campos propios.'
                  : `En esta fase el estado es ${label(phaseStatus)} o Perdido. Ganado se habilita en fase 5.`;
              fieldDef = { ...f, type: `e:${values.join(',')}`, values, label: 'Estado comercial', help: phaseStatusHelp };
            }
            if (entity === 'expenses' && name === 'supplier' && formValues.category === 'Nómina') fieldDef = { ...fieldDef, required: true };
            if (entity === 'payments' && formValues.payment_type === 'ingreso_anterior' && name === 'payment_date') fieldDef = { ...fieldDef, label: 'Fecha de registro', help: 'Se registra con la fecha de hoy; el ingreso corresponde a trabajos anteriores.' };
            if (entity === 'payments' && formValues.payment_type === 'ingreso_anterior' && name === 'status') fieldDef = { ...fieldDef, type: 'e:confirmado', values: ['confirmado'] };
            const phaseOneLeadForm = entity === 'leads' && (form?.mode === 'create' || (form?.mode === 'edit' && COMMERCIAL_PHASES.indexOf(form.item?.sales_phase || COMMERCIAL_PHASES[0]) === 0));
            const identityField = phaseOneLeadForm && ['company_name', 'contact_name', 'email', 'phone'].includes(name);
            if (phaseOneLeadForm && name === 'converted_client_id') return null;
            return <div key={name} className={identityField ? 'relative' : undefined}><FormField name={name} def={identityField ? { ...fieldDef, help: 'Escribe al menos 2 caracteres para buscar clientes y contactos existentes.' } : fieldDef} value={formValues[name]} entity={entity} expenseCategory={formValues.category} paymentType={formValues.payment_type}
              readOnly={entity === 'leads' && (name === 'project_code' || name === 'sales_phase')
                || entity === 'payments' && formValues.payment_type === 'ingreso_anterior' && (name === 'payment_date' || name === 'status')
                || entity === 'quotes' && form?.mode === 'create' && ((name === 'client_id' && defaultFilters.client_id) || (name === 'lead_id' && defaultFilters.lead_id) || (name === 'quote_number' && defaultFilters.quote_number))}
              placeholder={name === 'project_code' ? 'Se genera al crear la oportunidad' : undefined}
              onChange={(k, v) => {
                if (identityField) { setSelectedExistingClient(false); setIdentityMatches([]); setIdentitySearchDone(false); setIdentitySearchError(''); setIdentityQuery(v); setIdentityQueryField(k); }
                setFormValues((prev) => ({ ...prev, [k]: v,
                ...(identityField && form?.mode === 'create' ? { converted_client_id: '' } : {}),
                ...(entity === 'client_service_engagements' && k === 'department' && v === 'Marketing' ? { project_id: '' } : {}),
                ...(entity === 'expenses' && k === 'category' && v !== 'Gastos de proyecto' ? { project_id: '' } : {}),
                ...(entity === 'expenses' && k === 'category' ? { supplier: '' } : {}),
                ...(entity === 'payments' && k === 'payment_type' && v === 'ingreso_anterior' ? {
                  client_id: '', project_id: '', payment_date: todayInBogota(), payment_method: '', status: 'confirmado',
                  payment_reference: 'Ingreso por trabajos anteriores',
                  notes: 'Ingreso recibido por trabajos realizados antes de usar PIXELÉE MANAGER; sin cliente ni proyecto identificable.',
                } : {}),
                ...(entity === 'payments' && k === 'payment_type' && v !== 'ingreso_anterior' && prev.payment_type === 'ingreso_anterior' ? {
                  client_id: '', project_id: '', payment_method: '', status: '',
                } : {}),
                ...(entity === 'quotes' && k === 'client_id' && form?.mode === 'create' && !defaultFilters.lead_id ? { lead_id: '' } : {}),
              })); }} options={entity === 'quotes' && form?.mode === 'create' ? {
                ...options,
                lead_id: quoteLeadOptionsClientId === formValues.client_id ? quoteLeadOptions : [],
              } : options} />
              {identityField && identityQueryField === name && identitySearching && <p className="absolute z-20 mt-1 w-full rounded-lg border border-slate-600 bg-[#171a15] px-3 py-2 text-xs text-slate-300">Buscando clientes y contactos…</p>}
              {identityField && identityQueryField === name && identityMatches.length > 0 && !selectedExistingClient && <div className="absolute z-20 mt-1 max-h-48 w-full overflow-auto rounded-lg border border-slate-600 bg-[#171a15] shadow-xl" role="listbox" aria-label="Clientes y contactos coincidentes">
                {identityMatches.map((client) => <button type="button" key={client.id} onClick={() => {
                  setSelectedExistingClient(true); setIdentityMatches([]); setIdentityQuery(''); setIdentityQueryField('');
                  setIdentitySearchError('');
                  setFormValues((prev) => ({ ...prev, client_type: client.client_type || prev.client_type,
                    client_document_type: client.document_type || prev.client_document_type, client_document_number: client.document_number || prev.client_document_number,
                    company_name: client.company_name || prev.company_name, client_city: client.city || '', client_address: client.address || '',
                    contact_name: client.contact_name || prev.contact_name, email: client.contact_email || client.email || prev.email,
                    phone: client.contact_phone || client.phone || prev.phone, converted_client_id: client.id }));
                }} className="block w-full border-b border-white/5 px-3 py-2 text-left last:border-0 hover:bg-white/5">
                  <span className="block text-sm font-medium text-white">{client.company_name}</span>
                  <span className="block text-xs text-slate-300">{client.contact_name ? `Contacto: ${client.contact_name}` : 'Sin contacto principal registrado'}{client.document_number ? ` · ${client.document_type || 'Documento'} ${client.document_number}` : ''}</span>
                  <span className="block text-xs text-slate-400">{[client.contact_email || client.email, client.contact_phone || client.phone, client.city].filter(Boolean).join(' · ') || 'Sin correo, teléfono ni ciudad registrados'}</span>
                </button>)}
              </div>}
              {identityField && identityQueryField === name && !identitySearching && identitySearchDone && !identitySearchError && identityMatches.length === 0 && <p className="absolute z-20 mt-1 w-full rounded-lg border border-slate-600 bg-[#171a15] px-3 py-2 text-xs text-slate-300">No encontramos clientes o contactos coincidentes. Puedes continuar y registrar uno nuevo.</p>}
              {identityField && identityQueryField === name && identitySearchError && <p role="alert" className="absolute z-20 mt-1 w-full rounded-lg border border-red-500/40 bg-[#271719] px-3 py-2 text-xs text-red-200">Error al buscar clientes: {identitySearchError}</p>}
            </div>;
          })}
          {formError && <div className="sm:col-span-2 bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg px-3 py-2">{formError}</div>}
        </form>
      </Modal>

      {/* Vista de detalle con relaciones */}
      <Modal open={!!detail} onClose={() => { setDetail(null); onDetailClose?.(); }} wide title={`Detalle · ${def.label}`}
        footer={entity === 'leads' && detail
          ? <div className="flex flex-wrap gap-2">
            {canEdit && <Button variant="secondary" onClick={() => openEdit(detail.item, { fromDetail: true })}><Pencil size={15} /> Editar prospecto</Button>}
            {generateContract && canManage && detail.item.sales_phase === 'contrato_firmado' && <Button onClick={() => setContractOpportunity(detail.item)}><FileSignature size={15} /> Generar contrato</Button>}
            {completeHandoff && canManage && detail.item.status === 'ganado' && !detail.item.handed_off_at && <Button loading={handoffing} onClick={() => finishHandoff(detail.item)}>Finalizar y enviar</Button>}
          </div>
          : entity === 'clients' && detail ? <div className="flex flex-wrap gap-2">
            {can('sales.manage') && (() => {
              const primaryContact = detail.related?.contacts?.find((contact) => contact.is_primary) || detail.related?.contacts?.[0];
              const params = new URLSearchParams({ section: 'fase-1', create: 'leads' });
              const defaults = { company_name: detail.item.company_name, client_type: detail.item.client_type || 'empresa', client_document_type: detail.item.document_type || 'NIT', client_document_number: detail.item.document_number, client_city: detail.item.city, client_address: detail.item.address, contact_name: primaryContact?.full_name, email: primaryContact?.email, phone: primaryContact?.phone, converted_client_id: detail.item.id };
              Object.entries(defaults).forEach(([key, value]) => { if (value) params.set(`filter_${key}`, value); });
              return <Link to={`/comercial?${params.toString()}`} className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-[#171a15] px-4 py-2 text-sm font-medium text-slate-200 hover:border-[#b4ff1e]/40 hover:text-[#b4ff1e]"><Plus size={15} /> Nueva oportunidad</Link>;
            })()}
            {can('services.manage') && <Link to={resourceUrl('client_service_engagements', { create: true, filters: { client_id: detail.item.id } })} className="inline-flex items-center gap-2 rounded-lg bg-[#b4ff1e] px-4 py-2 text-sm font-semibold text-[#101208] hover:bg-[#c9ff52]"><Plus size={15} /> Añadir servicio contratado</Link>}
          </div> : undefined}>
        {detail && (
          <>
            {entity === 'clients' && (() => {
              const related = detail.related || {};
              const projects = related.projects || [];
              const payments = related.payments || [];
              const confirmed = payments.filter((payment) => payment.status === 'confirmado');
              const collected = confirmed.reduce((sum, payment) => sum + (payment.payment_type === 'reembolso' ? -Number(payment.amount || 0) : Number(payment.amount || 0)), 0);
              const contracted = projects.reduce((sum, project) => sum + Number(project.total_amount || 0), 0);
              const outstanding = Math.max(0, contracted - collected);
              const timeline = [
                ...projects.map((row) => ({ id: `project-${row.id}`, date: row.created_at, title: row.project_name, type: 'Proyecto' })),
                ...payments.map((row) => ({ id: `payment-${row.id}`, date: row.payment_date || row.created_at, title: `Recaudo · ${fmtMoney(row.amount)}`, type: label(row.status) })),
                ...(related.tickets || []).map((row) => ({ id: `ticket-${row.id}`, date: row.created_at, title: row.subject, type: `Ticket · ${label(row.status)}` })),
              ].filter((row) => row.date).sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 6);
              return <section className="mb-6 space-y-4" aria-label="Resumen 360 del cliente">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {[['Proyectos', fmtNum(projects.length)], ['Contratado', fmtMoney(contracted)], ['Recaudado', fmtMoney(collected)], ['Saldo estimado', fmtMoney(outstanding)]].map(([name, value]) => <article key={name} className="rounded-xl border border-slate-200 bg-slate-50 p-3"><p className="text-[11px] text-slate-500">{name}</p><p className="mt-1 text-sm font-bold tabular-nums text-slate-900">{value}</p></article>)}
                </div>
                {timeline.length > 0 && <div className="rounded-xl border border-slate-200 p-4"><h3 className="mb-3 text-sm font-bold text-slate-800">Actividad reciente</h3><ol className="space-y-2">{timeline.map((event) => <li key={event.id} className="flex items-start justify-between gap-3 text-xs"><div className="min-w-0"><p className="truncate font-medium text-slate-800">{event.title || event.type}</p><p className="text-slate-500">{event.type}</p></div><time className="shrink-0 text-slate-500">{fmtDate(event.date)}</time></li>)}</ol></div>}
              </section>;
            })()}
            {entity === 'leads' && detail.item.sales_phase === 'propuesta_aprobada' && (() => {
              const acceptedQuote = detail.related?.quotes?.find((quote) => quote.status === 'aceptada');
              return <section className="mb-6 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
                <h3 className="mb-1 text-sm font-bold text-emerald-900">Propuesta aceptada</h3>
                <p className="text-xs text-emerald-800">La cotización aceptada se vinculó automáticamente con esta oportunidad y su cliente principal.</p>
                {acceptedQuote?.quote_number && <p className="mt-2 text-xs font-semibold text-emerald-900">Cotización: {acceptedQuote.quote_number}</p>}
              </section>;
            })()}
            {entity === 'leads' && detail.item.sales_phase === 'alcance_definido' && (
              <section className="mb-6 rounded-xl border border-indigo-100 bg-indigo-50/40 p-4">
                <h3 className="mb-1 text-sm font-bold text-slate-800">Cotización de esta oportunidad</h3>
                <p className="mb-3 text-xs text-slate-600">Créala aquí, agrega sus conceptos y actualiza la misma cotización si el cliente pide cambios. Márcala como enviada y luego como aceptada cuando el cliente la apruebe.</p>
                {detail.item.converted_client_id && detail.item.project_code
                  ? <ResourcePage entity="quotes" compact hideFilters defaultFilters={{ lead_id: detail.item.id, client_id: detail.item.converted_client_id, quote_number: detail.item.project_code }} />
                  : <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                    Esta oportunidad no tiene cliente principal o ID de proyecto vinculado. Vincula una ficha de cliente existente y verifica el ID antes de crear la cotización; no se creará otro cliente desde aquí.
                  </p>}
              </section>
            )}
            {entity === 'leads' && (() => {
              const item = detail.item;
              const phaseIndex = COMMERCIAL_PHASES.indexOf(item.sales_phase || 'prospecto_recibido');
              const acceptedQuote = detail.related?.quotes?.some((quote) => quote.status === 'aceptada' && quote.client_id === item.converted_client_id);
              const signedContract = detail.related?.contracts?.some((contract) => contract.signed_file_path || contract.signed_file_url || contract.signed_at);
              const requirements = phaseIndex === 0 ? []
                : phaseIndex === 1 ? [
                  ['Necesidad del cliente', !!item.interest], ['Presupuesto mayor que cero', Number(item.approximate_budget) > 0],
                  ['Plazo estimado', !!item.estimated_timeline], ['Persona que decide', !!item.decision_maker],
                  ['Fecha y resumen de reunión', !!item.meeting_date && !!item.meeting_summary],
                ]
                  : phaseIndex === 2 ? [['Cliente principal vinculado', !!item.converted_client_id], ['ID de proyecto', !!item.project_code]]
                    : phaseIndex === 3 ? [['Cotización aceptada para este cliente', acceptedQuote || !!item.accepted_quote_id]]
                      : phaseIndex === 4 ? [
                        ['Cotización aceptada vinculada', acceptedQuote || !!item.accepted_quote_id],
                        ['PDF firmado cargado', signedContract || !!item.contract_url],
                        ['Fechas de envío y firma', !!item.contract_sent_at && !!item.contract_signed_at],
                        ['Valor contratado', Number(item.contract_amount) > 0],
                        ['Estado comercial Ganado', item.status === 'ganado'],
                      ]
                        : [['Contrato firmado registrado', signedContract || !!item.contract_url], ['Valor contratado', Number(item.contract_amount) > 0], ['Anticipo y comprobante', !!item.deposit_confirmed_at && !!item.deposit_receipt_url], ['Alcance y área de entrega', !!item.agreed_scope && Boolean(item.destination_areas?.length || item.destination_area)]];
              const next = phaseIndex >= 0 && phaseIndex < COMMERCIAL_PHASE_LABELS.length - 1 ? COMMERCIAL_PHASE_LABELS[phaseIndex + 1] : null;
              return <section className="mb-5 rounded-xl border border-slate-200 bg-slate-50 p-4" aria-label="Avance y requisitos de la oportunidad">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div><h3 className="text-sm font-bold text-slate-800">Avance del proceso</h3><p className="text-xs text-slate-500">Fase {phaseIndex + 1} de {COMMERCIAL_PHASE_LABELS.length}{next ? ` · Siguiente: ${next}` : ''}</p></div>
                  <div className="flex gap-1" aria-hidden="true">{COMMERCIAL_PHASE_LABELS.map((name, index) => <span key={name} title={name} className={`h-1.5 w-8 rounded-full ${index <= phaseIndex ? 'bg-[#5170ff]' : 'bg-slate-200'}`} />)}</div>
                </div>
                {requirements.length > 0 && <ul className="grid gap-1.5 sm:grid-cols-2">{requirements.map(([name, complete]) => <li key={name} className={`text-xs ${complete ? 'text-emerald-700' : 'text-amber-700'}`}><span aria-hidden="true">{complete ? '✓' : '○'}</span> <span className="font-medium">{name}</span>{!complete && <span className="sr-only">, pendiente</span>}</li>)}</ul>}
              </section>;
            })()}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 mb-6">
              {detailFields.filter(([key]) => !(entity === 'leads' && key === 'accepted_quote_id' && detail.item.sales_phase === 'propuesta_aprobada')).map(([k, f]) => (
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
                : Object.entries(detail.related).map(([key, rows]) => {
                  const table = RELATED_TABLE[key] || key;
                  const contextualFilters = def.entity === 'clients' ? (table === 'leads' ? { converted_client_id: detail.item.id } : { client_id: detail.item.id }) : def.entity === 'projects' ? { project_id: detail.item.id } : def.entity === 'leads' && table === 'follow_ups' ? { lead_id: detail.item.id } : {};
                  return <RelatedTable key={key} name={key} rows={rows} schema={schema} options={options} filters={contextualFilters} />;
                })}
            </> : null}
            {Object.keys(detail.related).length > 0 && (
              <div className="mt-5 border-t border-slate-100 pt-4">
                <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Administrar información relacionada</h4>
                <div className="flex flex-wrap gap-2">
                  {Object.keys(detail.related).map((key) => {
                    const table = RELATED_TABLE[key] || key;
                    const contextualFilters = def.entity === 'clients' ? (table === 'leads' ? { converted_client_id: detail.item.id } : { client_id: detail.item.id }) : def.entity === 'projects' ? { project_id: detail.item.id } : def.entity === 'leads' && table === 'follow_ups' ? { lead_id: detail.item.id } : {};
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
